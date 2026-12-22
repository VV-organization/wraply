"use client";

import {useEffect, useId, useRef, useState} from "react";
import {useRouter} from "next/navigation";
import {CommerceError, errorText} from "@/lib/commerce";
import {
  balanceLink, createPayment, openCheckout, paymentContext, paymentHref, rememberCartReturn,
  steamProblem, walletProblem, walletRequirement, type PaymentBody, type PriceChange,
} from "@/lib/checkout-payment";
import {parseAmount, wrapsToRub, steamQuote, formatMinor} from "@/lib/money";
import {useHydrated} from "@/lib/use-hydrated";
import {useShop} from "./shop-provider";
import {InkArrow} from "./ink";
import {MotionButton} from "./motion-button";
import {MotionHeading} from "./motion";
import {Icon} from "./icon";
import styles from "./topups.module.css";

function usePayment(returnToCart = false) {
  const hydrated = useHydrated();
  const shop = useShop();
  const router = useRouter();
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [review, setReview] = useState<PriceChange | null>(null);
  const [receipt, setReceipt] = useState<{id: string; userId?: string} | null>(null);
  const sessionId = receipt && receipt.userId === shop.user?.id ? receipt.id : null;

  function clear() { setMessage(""); setReview(null); setReceipt(null); }

  async function start(body: PaymentBody, total: number) {
    if (lock.current || shop.sessionLoading) return;
    // A second click while leaving for checkout, or Back from the bank, should reopen this payment.
    if (sessionId) { router.push(paymentHref(sessionId)); return; }
    setMessage("");
    if (shop.sessionError) {
      shop.refreshSession();
      setMessage("Обновляем сессию. Повторите через несколько секунд.");
      return;
    }
    const wallet = "coinAmountMinor" in body;
    if (wallet) {
      const requirement = walletRequirement(shop.user);
      if (requirement === "steam") { shop.login("steam", balanceLink(body.coinAmountMinor, returnToCart)); return; }
      if (requirement === "email") { shop.login("email"); return; }
    }
    const capability = wallet ? "walletTopUpEnabled" : shop.user ? "steamRefillEnabled" : "guestSteamRefillEnabled";
    if (!shop.config?.capabilities[capability] || !shop.config.paymentMethods.length) {
      setMessage("Пополнение временно недоступно. Попробуйте позже.");
      return;
    }
    lock.current = true;
    setBusy(true);
    try {
      const context = await paymentContext(shop.user ? {id: shop.user.id, csrf: shop.csrf} : null);
      const result = await createPayment(context, body, total, review);
      if (result.change) {
        setReview(result.change);
        setMessage("Итог изменился. К оплате " + formatMinor(result.change.quote.fiatAmountMinor) + " ₽. Нажмите ещё раз, чтобы подтвердить.");
        return;
      }
      const {session, recovered} = result;
      setReview(null);
      setReceipt({id: session.id, userId: shop.user?.id});
      if (returnToCart) rememberCartReturn(session.id);
      if (!recovered && session.status === "checkout_pending" && session.checkoutUrl) {
        try {
          openCheckout(session.id, session.checkoutUrl);
          return;
        } catch { /* The session exists. Continue on its status page. */ }
      }
      router.push(paymentHref(session.id));
    } catch (error) {
      setReview(null);
      if (error instanceof CommerceError) {
        if (error.code === "TOP_UP_EMAIL_VERIFICATION_REQUIRED") { shop.login("email"); return; }
        if (error.code === "STEAM_IDENTITY_REQUIRED" && wallet) { shop.login("steam", balanceLink(body.coinAmountMinor, returnToCart)); return; }
        if (error.code === "STEAM_LOGIN_REJECTED") { setMessage("Не удалось подтвердить логин Steam. Проверьте его и повторите попытку."); return; }
        if (error.code === "STEAM_CHECK_UNAVAILABLE") { setMessage("Не удалось проверить логин Steam. Попробуйте позже."); return; }
        if (error.code === "INVALID_TOP_UP_AMOUNT") { setMessage("Проверьте сумму пополнения Wraps."); return; }
        if (error.code === "QUOTE_EXPIRED") { setMessage("Расчёт устарел. Повторите пополнение, чтобы обновить сумму."); return; }
        if (error.code === "INVALID_STEAM_REFILL") { setMessage("Проверьте сумму и логин Steam."); return; }
        if (error.code === "EMAIL_REQUIRED") { setMessage("Укажите почту для чека."); return; }
        if (error.code === "COMMERCE_UNAVAILABLE") { setMessage("Пополнение временно недоступно. Попробуйте позже."); return; }
        if (error.status === 401 || error.status === 403) {
          shop.refreshSession();
          setMessage("Сессия устарела. Обновляем данные, повторите действие через несколько секунд.");
          return;
        }
      }
      setMessage(errorText(error, "Не удалось получить результат запроса. Повторите действие, чтобы проверить платёж."));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return {start, clear, message, setMessage, busy, disabled: busy || !hydrated, review, sessionId};
}

function PaymentAction({payment, wallet = false}: {payment: ReturnType<typeof usePayment>; wallet?: boolean}) {
  const {sessionLoading} = useShop();
  return <div className="topup-form-action">
    <MotionButton className={`button primary full${wallet ? " wraps-topup-button" : ""}`} type="submit" disabled={payment.disabled || sessionLoading}>
      {payment.busy ? "Готовим платёж…" : payment.sessionId ? "Статус платежа" : wallet ? "Пополнить баланс" : "Пополнить Steam"} <Icon name="arrow"/>
    </MotionButton>
    {payment.message && <p className="form-message" role="status">{payment.message}</p>}
  </div>;
}

export function BalanceForm({initialAmount = "1 000", returnToCart = false}: {initialAmount?: string; returnToCart?: boolean}) {
  const shop = useShop();
  const id = useId();
  const [amount, setAmount] = useState(initialAmount);
  const payment = usePayment(returnToCart);
  const minor = parseAmount(amount, 10);
  const total = minor === null ? null : wrapsToRub(minor);
  const methods = shop.config?.paymentMethods;
  const methodText = methods?.length === 1 ? methods[0] === "sbp" ? "СБП" : "Банковская карта" : "Банковская карта, СБП";
  function select(value: string) { setAmount(value); payment.clear(); }

  function submit() {
    if (!shop.config) { payment.setMessage("Не удалось загрузить условия пополнения. Обновите страницу."); return; }
    const problem = walletProblem(minor, shop.config.walletTopUp);
    if (problem || !minor || !total) { payment.setMessage(problem); return; }
    void payment.start({coinAmountMinor: minor}, total);
  }

  return <form onSubmit={event => {event.preventDefault(); submit();}}>
    <div className="topup-form-body">
      <div className="topup-amount">
        <label className="field-label" htmlFor={id}>Сколько Wraps зачислить</label>
        <div className="money-input">
          <input id={id} value={amount} disabled={payment.disabled} inputMode="decimal" maxLength={16} onChange={event => select(event.target.value)} required/>
          <span>Wraps</span>
        </div>
      </div>
      <div className="amount-presets">{[500, 1000, 2500, 5000].map(n =>
        <MotionButton type="button" disabled={payment.disabled} key={n} className={minor === n * 100 ? "selected" : ""} onClick={() => select(String(n))}>{n.toLocaleString("ru-RU")}</MotionButton>
      )}</div>
      <p className={`topup-options ${styles.method}`}>Способ оплаты: {methodText}</p>
    </div>
    <div className="topup-total"><span>К оплате</span><strong>{total === null ? "—" : formatMinor(payment.review?.quote.fiatAmountMinor ?? total)} ₽</strong></div>
    <PaymentAction payment={payment} wallet/>
  </form>;
}

export function SteamForm() {
  const shop = useShop();
  const id = useId();
  const payment = usePayment();
  const [amount, setAmount] = useState("1 000");
  const [login, setLogin] = useState("");
  const [contact, setContact] = useState<string | null>(null);
  const email = contact ?? shop.user?.email?.address ?? "";
  const minor = parseAmount(amount);
  const quote = minor === null ? null : steamQuote(minor);
  function select(value: string) { setAmount(value); payment.clear(); }

  function submit() {
    if (!shop.config) { payment.setMessage("Не удалось загрузить условия пополнения. Обновите страницу."); return; }
    const problem = steamProblem(minor, login.trim(), email.trim(), shop.config.steamRefill);
    if (problem || !minor || !quote) { payment.setMessage(problem); return; }
    void payment.start({steamLogin: login.trim(), amountRub: minor / 100, email: email.trim()}, quote.total);
  }

  return <form className="ym-hide-content ym-disable-submit" onSubmit={event => {event.preventDefault(); submit();}}>
    <div className="topup-form-body">
      <div className="steam-fields">
        <div>
          <label className="field-label" htmlFor={id + "amount"}>На баланс Steam</label>
          <div className="money-input">
            <input id={id + "amount"} value={amount} disabled={payment.disabled} inputMode="numeric" maxLength={12} onChange={event => select(event.target.value)} required/>
            <span>₽</span>
          </div>
        </div>
        <div>
          <label className="field-label" htmlFor={id + "login"}>Логин Steam</label>
          <input className="text-input ym-disable-keys" id={id + "login"} disabled={payment.disabled} autoComplete="off" autoCapitalize="none" spellCheck={false} value={login} maxLength={64} placeholder="steam_login" onChange={event => {setLogin(event.target.value); payment.clear();}} required/>
        </div>
      </div>
      <div className="amount-presets">{[500, 1000, 2000, 5000].map(n =>
        <MotionButton type="button" disabled={payment.disabled} key={n} className={minor === n * 100 ? "selected" : ""} onClick={() => select(String(n))}>{n.toLocaleString("ru-RU")} ₽</MotionButton>
      )}</div>
      <div className={`topup-options ${styles.receipt}`}>
        <div>
          <label className="field-label" htmlFor={id + "email"}>Почта для чека</label>
          <input className="text-input ym-disable-keys" id={id + "email"} type="email" autoComplete="email" maxLength={254} required disabled={payment.disabled} value={email} onChange={event => {setContact(event.target.value); payment.clear();}}/>
        </div>
        <dl className="steam-summary">
          <div><dt>На Steam</dt><dd>{quote ? formatMinor(quote.amount) : "—"} ₽</dd></div>
          <div><dt>Комиссия <span className="pink">5%</span></dt><dd>{quote ? formatMinor(payment.review?.quote.feeRubMinor ?? quote.fee) : "—"} ₽</dd></div>
        </dl>
      </div>
    </div>
    <div className="topup-total"><span>К оплате</span><strong>{quote ? formatMinor(payment.review?.quote.fiatAmountMinor ?? quote.total) : "—"} ₽</strong></div>
    <PaymentAction payment={payment}/>
  </form>;
}

export function Topups(){
  const hydrated = useHydrated();
  const [kind,setKind]=useState("steam");
  const section=useRef<HTMLElement>(null);

  useEffect(()=>{
    // On small screens the requested panel may be hidden when the browser resolves the hash.
    function showLinkedPanel(){
      const target=window.location.hash.slice(1);
      if(target!=="balance"&&target!=="steam")return;
      setKind(target);
      section.current?.scrollIntoView({block:"end",behavior:"instant"});
    }
    const frame=requestAnimationFrame(showLinkedPanel);
    window.addEventListener("hashchange",showLinkedPanel);
    return ()=>{
      cancelAnimationFrame(frame);
      window.removeEventListener("hashchange",showLinkedPanel);
    };
  },[]);

  return <section ref={section} className="section topup-section" id="topups" aria-labelledby="topup-heading">
    <div className="section-heading">
      <div><MotionHeading as="h2" id="topup-heading">Пополнение баланса</MotionHeading></div>
      <p>Узнайте стоимость пополнения Steam или баланса Wraps.</p>
    </div>
    <div className="topup-tabs" role="group" aria-label="Выберите баланс">
      {[["steam","Steam"],["balance","Wraps"]].map(([id,label])=>
        <MotionButton key={id} disabled={!hydrated} aria-pressed={kind===id} onClick={()=>setKind(id)}>{label}</MotionButton>
      )}
    </div>
    <div className={`topup-grid ${styles.grid}`} data-selected={kind}>
      <article className="topup-panel steam-panel" id="steam">
        <div className="topup-title"><Icon name="steam" size={24}/></div>
        <h3>Steam<span className="topup-ink" aria-hidden="true"><InkArrow/></span></h3>
        <p className="muted">Укажите сумму, логин Steam и почту для чека.</p>
        <SteamForm/>
      </article>
      <article className="topup-panel" id="balance">
        <div className="topup-title"><Icon name="wallet" size={24}/></div>
        <h3>Wraps<span className="topup-ink" aria-hidden="true"><InkArrow/></span></h3>
        <p className="muted">Введите количество Wraps, чтобы узнать стоимость в рублях.</p>
        <BalanceForm/>
      </article>
    </div>
  </section>;
}
