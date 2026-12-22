import {
  CommerceError, commitInstruction, pendingInstruction, request,
  type CheckoutQuote, type Customer, type Payment, type PaymentQuote, type StoreConfig,
} from "./commerce.ts";
import {formatMinor, inputAmount, wrapsToRub} from "./money.ts";

type GuestContext = {id: string; csrfToken: string};
type PaymentContext = {owner: string; csrf: string; prefix: string};
export type PaymentBody = {coinAmountMinor: number} | {steamLogin: string; email: string; amountRub: number};
type Session = {id: string; checkoutUrl: string | null; status: string};
export type PriceChange = {signature: string; quote: PaymentQuote};

export function walletRequirement(user: Customer | null) {
  if (!user?.steam.connected) return "steam";
  if (!user.email?.verified) return "email";
  return null;
}

export function balanceLink(minor: number, returnToCart = false) {
  const params = new URLSearchParams({tab: "balance", amount: inputAmount(minor).replace(",", ".")});
  if (returnToCart) params.set("returnTo", "cart");
  return "/account?" + params;
}

export function cartTopUp(shortfall: number, limits?: StoreConfig["walletTopUp"]) {
  if (!limits) return shortfall;
  const {minimumCoinMinor, maximumCoinMinor, stepCoinMinor} = limits;
  const amount = Math.ceil(Math.max(shortfall, minimumCoinMinor) / stepCoinMinor) * stepCoinMinor;
  return Math.min(amount, maximumCoinMinor);
}

export function walletProblem(minor: number | null, limits: StoreConfig["walletTopUp"]) {
  if (!minor) return "Укажите количество Wraps с точностью до двух знаков после запятой.";
  if (minor < limits.minimumCoinMinor) return "Минимальное пополнение — " + formatMinor(limits.minimumCoinMinor) + " Wraps.";
  if (minor > limits.maximumCoinMinor) return "Максимальное пополнение — " + formatMinor(limits.maximumCoinMinor) + " Wraps.";
  if (minor % limits.stepCoinMinor !== 0) return "Шаг пополнения — " + formatMinor(limits.stepCoinMinor) + " Wraps.";
  return "";
}

export function steamProblem(minor: number | null, login: string, email: string, limits: StoreConfig["steamRefill"]) {
  const {minimumRubMinor, maximumRubMinor, stepRubMinor} = limits;
  if (!minor || minor < minimumRubMinor || minor > maximumRubMinor || minor % stepRubMinor !== 0) {
    return "Укажите от " + formatMinor(minimumRubMinor) + " до " + formatMinor(maximumRubMinor) + " целых рублей.";
  }
  if (!/^[a-zA-Z0-9_-]{3,64}$/.test(login) || /^\d{17}$/.test(login)) return "Укажите логин, которым вы входите в Steam.";
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return "Укажите почту для чека.";
  return "";
}

export async function paymentContext(customer: {id: string; csrf: string} | null): Promise<PaymentContext> {
  if (customer) return {owner: customer.id, csrf: customer.csrf, prefix: "/payments"};
  const guest = await request<GuestContext>("/payments/guest/context", {});
  if (!guest.id || !guest.csrfToken) throw new Error("Missing guest payment context");
  return {owner: "guest:" + guest.id, csrf: guest.csrfToken, prefix: "/payments/guest"};
}

function matchesRequest(quote: PaymentQuote, body: PaymentBody) {
  if (!quote.quoteId || !(Date.parse(quote.expiresAt) > Date.now()) || quote.currency !== "RUB" ||
      !Number.isSafeInteger(quote.fiatAmountMinor) || quote.fiatAmountMinor < 1) return false;
  if ("coinAmountMinor" in body) {
    return quote.purpose === "wallet_topup" && quote.coinAmountMinor === body.coinAmountMinor;
  }
  return quote.purpose === "steam_refill" && quote.steamLogin === body.steamLogin &&
    quote.contactEmail === body.email.toLowerCase() && quote.amountRub === body.amountRub &&
    quote.feeRubMinor === quote.fiatAmountMinor - body.amountRub * 100 && quote.feeRubMinor >= 0;
}

// Reuse a changed quote only for the exact account, amount, login and receipt address shown.
export async function createPayment(context: PaymentContext, body: PaymentBody, total: number, review: PriceChange | null) {
  const {owner, csrf, prefix} = context;
  const kind = "coinAmountMinor" in body ? "top-up" : "steam-refill";
  if (kind === "top-up" && prefix !== "/payments") throw new Error("Wallet requires an account");
  const path = prefix + "/" + kind;
  const pending = pendingInstruction(owner, kind);
  let command = pending?.body;
  if (!pending) {
    const signature = JSON.stringify([owner, body]);
    const displayed = review?.signature === signature ? review.quote : null;
    const quote = displayed && Date.parse(displayed.expiresAt) > Date.now() ? displayed :
      await request<PaymentQuote>(path + "/quotes", body, {csrf});
    if (!matchesRequest(quote, body)) throw new Error("Invalid payment quote");
    if (quote.fiatAmountMinor !== (displayed?.fiatAmountMinor ?? total)) return {change: {signature, quote}} as const;
    command = {quoteId: quote.quoteId, acceptedFiatMinor: quote.fiatAmountMinor};
  }
  const session = await commitInstruction<Session>(owner, kind, path + "/sessions", command, csrf);
  return {session, recovered: !!pending} as const;
}

export function validCartQuote(quote: CheckoutQuote, version: number, slugs: string[]) {
  if (!quote.id || quote.cartVersion !== version || !(Date.parse(quote.expiresAt) > Date.now()) ||
      !Number.isSafeInteger(quote.totalCoinMinor) || quote.totalCoinMinor < 1 ||
      !Array.isArray(quote.items) || quote.items.length !== slugs.length) return false;
  const expected = new Set(slugs);
  let sum = 0;
  for (const item of quote.items) {
    if (!expected.delete(item.slug) || !Number.isSafeInteger(item.price?.amountMinor) || item.price.amountMinor < 1) return false;
    sum += item.price.amountMinor;
  }
  return sum === quote.totalCoinMinor && sum <= 999_999_999_999 && quote.totalRubMinor === wrapsToRub(sum);
}

export async function readPayment(id: string, check: boolean, csrf: string, signal?: AbortSignal): Promise<Payment> {
  const suffix = "/sessions/" + encodeURIComponent(id) + (check ? "/check" : "");
  const body = check ? {} : undefined;
  if (csrf) {
    try {
      return await request<Payment>("/payments" + suffix, body, {csrf, signal});
    } catch (error) {
      // A guest may have signed in since opening the payment page.
      if (!(error instanceof CommerceError) || error.status !== 404) throw error;
    }
  }
  const guest = check ? await request<GuestContext>("/payments/guest/context", undefined, {signal}) : null;
  return request<Payment>("/payments/guest/steam-refill" + suffix, body, {csrf: guest?.csrfToken, signal});
}

export function paymentLabel(status: string, purpose: Payment["purpose"], delivery: string | null,
  failure: string | null = null, refund: string | null = null) {
  if (status === "paid") {
    if (purpose === "wallet_topup") return "Баланс Wraps пополнен";
    if (refund === "manual_refund_required") return "Оплата получена. Не удалось пополнить Steam. Проверяем возврат средств.";
    if (refund === "outcome_review_required") return "Оплата получена. Проверяем зачисление на Steam.";
    if (delivery === "delivered" || delivery === "fulfilled") return "Баланс Steam пополнен";
    if (delivery === "failed") return "Оплата получена. Не удалось пополнить Steam.";
    if (["partial", "partially_fulfilled"].includes(delivery ?? "")) return "Оплата получена. Сумма зачислена на Steam частично.";
    if (delivery === "manual_review") return "Оплата получена. Проверяем зачисление на Steam.";
    return "Оплата получена. Ожидаем зачисления на Steam.";
  }
  if (failure === "expired") return "Срок оплаты истёк";
  if (status === "failed") return "Платёж не завершён";
  if (status === "provider_configuration_required") return "Пополнение временно недоступно";
  if (status === "provider_creation_pending") return "Готовим страницу оплаты";
  if (status === "manual_review") return "Проверяем результат платежа";
  return "Ожидаем подтверждения платежа";
}

export function shouldPollPayment(payment: Payment) {
  if (payment.failureReason === "expired" || payment.refundStatus) return false;
  return ["checkout_pending", "provider_creation_pending"].includes(payment.paymentStatus) ||
    payment.paymentStatus === "paid" && payment.purpose === "steam_refill" &&
    ["pending", "not_started"].includes(payment.fulfillmentStatus);
}

export function resumableCheckout(payment: Payment) {
  return payment.canPay && payment.paymentStatus === "checkout_pending" && !payment.failureReason &&
    !payment.refundStatus ? payment.checkoutUrl : null;
}

export function paymentHref(id: string) {
  return "/payments/return?session=" + encodeURIComponent(id);
}

const returnKey = (id: string) => "wraply:return-cart:" + id;
export function rememberCartReturn(id: string) {
  try { sessionStorage.setItem(returnKey(id), "1"); } catch { /* The status page also links to the cart. */ }
}
export function consumeCartReturn(id: string) {
  try {
    if (sessionStorage.getItem(returnKey(id)) !== "1") return false;
    sessionStorage.removeItem(returnKey(id));
    return true;
  } catch { return false; }
}

export function openCheckout(id: string, href: string) {
  const target = new URL(href);
  if (target.protocol !== "https:" || target.username || target.password) throw new Error("Invalid hosted payment URL");
  const returnUrl = new URL(paymentHref(id), window.location.origin);
  const form = document.createElement("form");
  form.method = "POST";
  form.action = target.href;
  form.hidden = true;
  for (const key of ["successUrl", "failUrl"]) {
    returnUrl.searchParams.set("payment", key === "successUrl" ? "success" : "failed");
    const field = document.createElement("input");
    field.type = "hidden";
    field.name = key;
    field.value = returnUrl.href;
    form.appendChild(field);
  }
  document.body.appendChild(form);
  form.submit();
}
