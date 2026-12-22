import {test, type TestContext} from "node:test";
import assert from "node:assert/strict";
import {
  balanceLink, cartTopUp, consumeCartReturn, createPayment, openCheckout, paymentContext, paymentLabel, readPayment,
  rememberCartReturn, resumableCheckout, shouldPollPayment, steamProblem, validCartQuote, walletProblem, walletRequirement,
} from "../src/lib/checkout-payment.ts";
import {CommerceError, type CheckoutQuote, type Payment} from "../src/lib/commerce.ts";
import {steamQuote, sumPrices, wrapsToRub} from "../src/lib/money.ts";

const walletLimits = {minimumCoinMinor: 556, maximumCoinMinor: 999_999_999, stepCoinMinor: 1};
const steamLimits = {minimumRubMinor: 5_000, maximumRubMinor: 943_300, stepRubMinor: 100};
const user = {id: "customer", steam: {connected: true}};
const email = "receiver@example.test";
const steamBody = {steamLogin: "steam_name", amountRub: 1000, email};
const steamTerms = {
  purpose: "steam_refill", currency: "RUB", amountRub: 1000, feeRubMinor: 5000, fiatAmountMinor: 105000,
  contactEmail: email, steamLogin: "steam_name",
};
const walletTerms = {purpose: "wallet_topup", currency: "RUB", coinAmountMinor: 1000, fiatAmountMinor: 1800};
const expiry = () => new Date(Date.now() + 60_000).toISOString();

function fakeBrowser(t: TestContext) {
  const values = new Map<string, string>();
  const globals = {
    window: {location: {origin: "https://store.example.test"}},
    sessionStorage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    },
  };
  for (const [key, value] of Object.entries(globals)) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, {configurable: true, value});
    t.after(() => {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
  return values;
}

function api(t: TestContext, responses: (Response | Error)[]) {
  const calls: {path: string; method: string; body: unknown; csrf: string | null; key: string | null}[] = [];
  t.mock.method(globalThis, "fetch", async (path: string, options: RequestInit) => {
    const headers = new Headers(options.headers);
    calls.push({
      path, method: options.method!, body: options.body ? JSON.parse(String(options.body)) : null,
      csrf: headers.get("X-CSRF-Token"), key: headers.get("Idempotency-Key"),
    });
    const response = responses.shift();
    assert.ok(response, "Unexpected API request to " + path);
    if (response instanceof Error) throw response;
    return response;
  });
  return calls;
}

test("Wraps requires Steam, then a confirmed email, without repeating verification", () => {
  assert.equal(walletRequirement(null), "steam");
  assert.equal(walletRequirement({...user, steam: {connected: false}, email: {address: email, verified: true}}), "steam");
  assert.equal(walletRequirement(user), "email");
  assert.equal(walletRequirement({...user, email: {address: email, verified: false}}), "email");
  assert.equal(walletRequirement({...user, email: {address: email, verified: true}}), null);
  assert.match(walletProblem(555, walletLimits), /5,56 Wraps/);
  assert.equal(walletProblem(556, walletLimits), "");
  assert.equal(wrapsToRub(556), 1001);
  assert.equal(walletProblem(999_999_999, walletLimits), "");
  assert.match(walletProblem(1_000_000_000, walletLimits), /Максимальное/);
  assert.equal(balanceLink(556, true), "/account?tab=balance&amount=5.56&returnTo=cart");
});

test("Steam accepts only a login, receipt email and whole rubles within configured bounds", () => {
  for (const amount of [5_000, 943_300]) assert.equal(steamProblem(amount, "user_1", email, steamLimits), "");
  for (const amount of [4_900, 5_001, 943_400]) assert.ok(steamProblem(amount, "user_1", email, steamLimits));
  for (const login of ["76561198000000000", "", "ab", "bad login", email]) {
    assert.match(steamProblem(10_000, login, email, steamLimits), /логин/);
  }
  assert.match(steamProblem(10_000, "user_1", "bad@example", steamLimits), /почту/);
});

test("guest Steam refill quotes the login and email without an OTP and uses its own CSRF", async t => {
  const storage = fakeBrowser(t);
  const calls = api(t, [
    Response.json({id: "guest1", csrfToken: "guest-csrf"}),
    Response.json({...steamTerms, quoteId: "q", expiresAt: expiry()}),
    Response.json({id: "payment-1", status: "checkout_pending"}),
  ]);
  const context = await paymentContext(null);
  const result = await createPayment(context, steamBody, steamQuote(100000).total, null);
  assert.equal(result.session?.id, "payment-1");
  assert.deepEqual(calls.map(c => c.path), [
    "/api/payments/guest/context", "/api/payments/guest/steam-refill/quotes", "/api/payments/guest/steam-refill/sessions",
  ]);
  assert.deepEqual(calls[1].body, steamBody);
  assert.deepEqual(calls[2].body, {quoteId: "q", acceptedFiatMinor: 105000});
  assert.equal(calls[1].csrf, "guest-csrf");
  assert.equal(calls[2].csrf, "guest-csrf");
  assert.ok(calls[2].key);
  assert.equal(storage.size, 0);
  await assert.rejects(createPayment(context, {coinAmountMinor: 1000}, 1800, null), /requires an account/);
});

test("changed Wraps quote requires another confirmation and cannot be reused for a different amount", async t => {
  fakeBrowser(t);
  const calls = api(t, [
    Response.json({...walletTerms, quoteId: "first", expiresAt: expiry(), fiatAmountMinor: 1801}),
    Response.json({...walletTerms, quoteId: "second", expiresAt: expiry(), coinAmountMinor: 2000, fiatAmountMinor: 3601}),
    Response.json({id: "session", status: "checkout_pending"}),
  ]);
  const ctx = await paymentContext({id: user.id, csrf: "user-csrf"});
  const first = await createPayment(ctx, {coinAmountMinor: 1000}, 1800, null);
  assert.ok(first.change);
  const second = await createPayment(ctx, {coinAmountMinor: 2000}, 3600, first.change);
  assert.ok(second.change);
  assert.deepEqual(calls.map(c => c.path), ["/api/payments/top-up/quotes", "/api/payments/top-up/quotes"]);
  const result = await createPayment(ctx, {coinAmountMinor: 2000}, 3600, second.change);
  assert.equal(result.session?.id, "session");
  assert.equal(calls[2].path, "/api/payments/top-up/sessions");
  assert.deepEqual(calls[2].body, {quoteId: "second", acceptedFiatMinor: 3601});
  assert.equal(calls[2].csrf, "user-csrf");
});

test("a lost response replays the original instruction and idempotency key before any new payment", async t => {
  const storage = fakeBrowser(t);
  const calls = api(t, [
    Response.json({...walletTerms, quoteId: "q", expiresAt: expiry()}),
    new TypeError("network disconnected"),
    Response.json({id: "session", status: "checkout_pending"}),
  ]);
  const ctx = await paymentContext({id: user.id, csrf: "csrf"});
  await assert.rejects(createPayment(ctx, {coinAmountMinor: 1000}, 1800, null), TypeError);
  assert.equal(storage.size, 1);
  const result = await createPayment(ctx, {coinAmountMinor: 2000}, 3600, null);
  assert.equal(result.recovered, true);
  assert.deepEqual(calls[1], calls[2]);
  assert.equal(storage.size, 0);
});

test("a different Steam recipient or an expired quote cannot be paid", async t => {
  const calls = api(t, [
    Response.json({...steamTerms, quoteId: "wrong", expiresAt: expiry(), steamLogin: "other"}),
    Response.json({...steamTerms, quoteId: "expired", expiresAt: "2001-01-01"}),
  ]);
  const ctx = await paymentContext({id: user.id, csrf: "csrf"});
  await assert.rejects(createPayment(ctx, steamBody, 105000, null), /Invalid payment quote/);
  await assert.rejects(createPayment(ctx, steamBody, 105000, null), /Invalid payment quote/);
  assert.equal(calls.length, 2);
});

test("skin checkout rejects a different cart version, duplicate or missing skins, expired terms and wrong total", () => {
  const quote = {
    id: "quote", cartVersion: 12, totalCoinMinor: 300, totalRubMinor: 540, expiresAt: expiry(),
    items: [{slug: "a", price: {amountMinor: 100}}, {slug: "b", price: {amountMinor: 200}}],
  } as CheckoutQuote;
  assert.ok(validCartQuote(quote, 12, ["b", "a"]));
  assert.ok(!validCartQuote(quote, 13, ["a", "b"]));
  assert.ok(!validCartQuote(quote, 12, ["a", "c"]));
  assert.ok(!validCartQuote({...quote, items: [quote.items[0], quote.items[0]], totalCoinMinor: 200}, 12, ["a", "b"]));
  assert.ok(!validCartQuote({...quote, expiresAt: "invalid"}, 12, ["a", "b"]));
  assert.ok(!validCartQuote({...quote, totalCoinMinor: 299}, 12, ["a", "b"]));
});

test("after login a guest payment can still be checked in the originating browser", async t => {
  const calls = api(t, [
    Response.json({}, {status: 404}), Response.json({csrfToken: "guest"}),
    Response.json({id: "p", paymentStatus: "paid"}),
    Response.json({}, {status: 503}),
  ]);
  const result = await readPayment("p", true, "user");
  assert.equal(result.paymentStatus, "paid");
  assert.deepEqual(calls.map(c => [c.method, c.path, c.csrf]), [
    ["POST", "/api/payments/sessions/p/check", "user"],
    ["GET", "/api/payments/guest/context", null],
    ["POST", "/api/payments/guest/steam-refill/sessions/p/check", "guest"],
  ]);
  await assert.rejects(readPayment("p", false, "user"), CommerceError);
  assert.equal(calls.length, 4);
});

test("only a delivered Steam refill shows success and cart return is bound to a single payment", t => {
  fakeBrowser(t);
  assert.equal(paymentLabel("paid", "wallet_topup", null), "Баланс Wraps пополнен");
  assert.match(paymentLabel("paid", "steam_refill", "pending"), /Ожидаем зачисления/);
  assert.match(paymentLabel("paid", "steam_refill", "failed"), /Не удалось пополнить/);
  assert.equal(paymentLabel("paid", "steam_refill", "delivered"), "Баланс Steam пополнен");
  assert.match(paymentLabel("failed", "steam_refill", "not_started", "expired"), /истёк/);
  rememberCartReturn("a");
  assert.equal(consumeCartReturn("b"), false);
  assert.equal(consumeCartReturn("a"), true);
  assert.equal(consumeCartReturn("a"), false);
  assert.throws(() => openCheckout("a", "http://example.test"), /Invalid hosted payment URL/);
  assert.throws(() => openCheckout("a", "https://user@example.test"), /Invalid hosted payment URL/);
});

test("cart totals round only after summing and the refill respects both limits without changing the shortfall", () => {
  const sums = sumPrices([102, 102]);
  assert.equal(sums.rub, 367);
  assert.equal(wrapsToRub(102) * 2, 368);
  const quote = {
    id: "quote", cartVersion: 1, totalCoinMinor: sums.wraps, totalRubMinor: sums.rub, expiresAt: expiry(),
    items: [{slug: "a", price: {amountMinor: 102}}, {slug: "b", price: {amountMinor: 102}}],
  } as CheckoutQuote;
  assert.ok(validCartQuote(quote, 1, ["a", "b"]));
  assert.ok(!validCartQuote({...quote, totalRubMinor: 368}, 1, ["a", "b"]));
  const shortfall = sums.wraps - 203;
  assert.equal(shortfall, 1);
  assert.equal(cartTopUp(shortfall, walletLimits), 556);
  assert.equal(cartTopUp(1234, walletLimits), 1234);
  assert.equal(cartTopUp(2_000_000_000, walletLimits), 999_999_999);
});

test("a stale CSRF keeps the pending instruction for exactly the same owner after reauthentication", async t => {
  const storage = fakeBrowser(t);
  const calls = api(t, [
    Response.json({...walletTerms, quoteId: "q", expiresAt: expiry()}),
    Response.json({}, {status: 403}),
    Response.json({id: "recovered", status: "checkout_pending"}),
  ]);
  const ctx = await paymentContext({id: user.id, csrf: "expired"});
  await assert.rejects(createPayment(ctx, {coinAmountMinor: 1000}, 1800, null), CommerceError);
  assert.equal(storage.size, 1);
  const recovered = await createPayment({...ctx, csrf: "fresh"}, {coinAmountMinor: 1000}, 1800, null);
  assert.equal(recovered.recovered, true);
  assert.equal(calls[2].csrf, "fresh");
  assert.deepEqual(calls[2], {...calls[1], csrf: "fresh"});
  assert.equal(storage.size, 0);
});

test("stale signed-in sessions cannot issue a guest check for a wallet payment", async t => {
  const calls = api(t, [Response.json({}, {status: 401}), Response.json({}, {status: 403})]);
  for (const status of [401, 403]) {
    await assert.rejects(readPayment("p", true, "stale"), {status});
  }
  assert.deepEqual(calls.map(c => c.path), ["/api/payments/sessions/p/check", "/api/payments/sessions/p/check"]);
});

test("payment retries distinguish provider creation, checkout, fulfillment, review, refund and expiry", () => {
  const pending: Payment = {
    id: "p", purpose: "steam_refill", fulfillmentStatus: "not_started", paymentStatus: "checkout_pending",
    fiatAmountMinor: 105000, checkoutUrl: "https://provider.example.test", canPay: true, failureReason: null,
    steamLogin: "steam_name", refundStatus: null,
  };
  assert.equal(resumableCheckout(pending), pending.checkoutUrl);
  assert.ok(shouldPollPayment(pending));
  assert.ok(shouldPollPayment({...pending, paymentStatus: "provider_creation_pending"}));
  assert.equal(resumableCheckout({...pending, canPay: false}), null);
  assert.equal(resumableCheckout({...pending, paymentStatus: "paid"}), null);
  assert.ok(shouldPollPayment({...pending, paymentStatus: "paid", fulfillmentStatus: "pending"}));
  assert.ok(!shouldPollPayment({...pending, paymentStatus: "paid", fulfillmentStatus: "delivered"}));
  assert.ok(!shouldPollPayment({...pending, paymentStatus: "manual_review"}));
  assert.ok(!shouldPollPayment({...pending, paymentStatus: "paid", refundStatus: "manual_refund_required"}));
  assert.match(paymentLabel("paid", "steam_refill", "manual_review", null, "manual_refund_required"), /возврат/);
  assert.match(paymentLabel("paid", "steam_refill", "partial"), /частично/);
  assert.match(paymentLabel("manual_review", "steam_refill", null), /Проверяем результат/);
  assert.match(paymentLabel("provider_creation_pending", "wallet_topup", null), /Готовим страницу/);
  assert.match(paymentLabel("provider_configuration_required", "wallet_topup", null), /временно недоступно/);
  assert.equal(resumableCheckout({...pending, failureReason: "expired"}), null);
});

test("quotes for a different receipt address, currency or purchase amount never create a payment session", async t => {
  const calls = api(t, [
    Response.json({...steamTerms, quoteId: "a", expiresAt: expiry(), contactEmail: "other@example.test"}),
    Response.json({...walletTerms, quoteId: "b", expiresAt: expiry(), currency: "USD"}),
    Response.json({...walletTerms, quoteId: "c", expiresAt: expiry(), coinAmountMinor: 900}),
  ]);
  const ctx = await paymentContext({id: user.id, csrf: "csrf"});
  await assert.rejects(createPayment(ctx, steamBody, 105000, null), /Invalid payment quote/);
  await assert.rejects(createPayment(ctx, {coinAmountMinor: 1000}, 1800, null), /Invalid payment quote/);
  await assert.rejects(createPayment(ctx, {coinAmountMinor: 1000}, 1800, null), /Invalid payment quote/);
  assert.ok(calls.every(call => call.path.endsWith("/quotes")));
});

test("an expired review compares a fresh quote with the last amount shown to the customer", async t => {
  const calls = api(t, [
    Response.json({...walletTerms, quoteId: "first", expiresAt: expiry(), fiatAmountMinor: 1850}),
    Response.json({...walletTerms, quoteId: "second", expiresAt: expiry()}),
  ]);
  const ctx = await paymentContext({id: user.id, csrf: "csrf"});
  const first = await createPayment(ctx, {coinAmountMinor: 1000}, 1800, null);
  assert.ok(first.change);
  first.change.quote.expiresAt = "2001-01-01";
  const updated = await createPayment(ctx, {coinAmountMinor: 1000}, 1800, first.change);
  assert.equal(updated.change?.quote.fiatAmountMinor, 1800);
  assert.ok(calls.every(call => call.path.endsWith("/quotes")));
});

test("hosted checkout posts success and failure routes for this session without any customer credentials", t => {
  fakeBrowser(t);
  const fields: Record<string, string> = {};
  let submissions = 0;
  const form = {
    method: "", action: "", hidden: false,
    appendChild(input: {name: string; value: string}) { fields[input.name] = input.value; },
    submit() { submissions++; },
  };
  Object.defineProperty(globalThis, "document", {configurable: true, value: {
    createElement(tag: string) { return tag === "form" ? form : {}; },
    body: {appendChild(node: unknown) { assert.equal(node, form); }},
  }});
  t.after(() => { Reflect.deleteProperty(globalThis, "document"); });
  openCheckout("session-1", "https://checkout.example.test/pay");
  assert.equal(submissions, 1);
  assert.equal(form.method, "POST");
  assert.equal(form.action, "https://checkout.example.test/pay");
  assert.deepEqual(fields, {
    successUrl: "https://store.example.test/payments/return?session=session-1&payment=success",
    failUrl: "https://store.example.test/payments/return?session=session-1&payment=failed",
  });
});
