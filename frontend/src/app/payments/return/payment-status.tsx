"use client";

import {useEffect, useRef, useState} from "react";
import {useRouter} from "next/navigation";
import {CommerceError, type Payment} from "@/lib/commerce";
import {consumeCartReturn, openCheckout, paymentLabel, readPayment, resumableCheckout, shouldPollPayment} from "@/lib/checkout-payment";
import {formatMinor} from "@/lib/money";
import Link, {MotionButton} from "@/components/motion-button";
import {useShop} from "@/components/shop-provider";
import styles from "./payment-status.module.css";

type Action = "read" | "check" | "resume";

export function PaymentStatus({id}: {id: string}) {
  const {user} = useShop();
  return <Status key={JSON.stringify([id, user?.id])} id={id}/>;
}

function Status({id}: {id: string}) {
  const {user, csrf, sessionLoading, sessionError, refreshSession, refreshWallet, login} = useShop();
  const router = useRouter();
  const [payment, setPayment] = useState<Payment | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const next = useRef<Action>("read");
  const refreshed = useRef(false);
  const valid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);

  function run(action: Action) {
    next.current = action;
    setRevision(n => n + 1);
  }

  useEffect(() => {
    if (!valid || sessionLoading || sessionError) return;
    const controller = new AbortController();
    const {signal} = controller;
    let timer: ReturnType<typeof setTimeout>;
    async function load(action: Action) {
      setBusy(true);
      setMessage("");
      try {
        // Only the authenticated session endpoint can confirm payment and fulfillment.
        const result = await readPayment(id, action !== "read", csrf, signal);
        if (signal.aborted) return;
        if (result.id !== id) throw new Error("Invalid payment");
        refreshed.current = false;
        setPayment(result);
        const checkout = resumableCheckout(result);
        if (action === "resume" && checkout) {
          openCheckout(id, checkout);
        } else if (result.purpose === "wallet_topup" && result.paymentStatus === "paid") {
          refreshWallet();
          if (consumeCartReturn(id)) router.replace("/cart");
        } else if (shouldPollPayment(result)) {
          timer = setTimeout(() => void load("read"), 10_000);
        }
      } catch (error) {
        if (signal.aborted) return;
        if (error instanceof CommerceError && [401, 403, 404].includes(error.status)) {
          setPayment(null);
          if (csrf && error.status !== 404 && !refreshed.current) {
            // The session may have rotated in another tab. Retry a read, never a payment.
            refreshed.current = true;
            refreshSession();
            return;
          }
          setMessage("Платёж недоступен. Войдите в свой аккаунт или откройте ссылку в браузере, где вы его создали.");
        } else {
          setMessage("Не удалось проверить платёж. Повторите запрос.");
        }
      } finally {
        if (!signal.aborted) setBusy(false);
      }
    }
    const action = next.current;
    next.current = "read";
    void load(action);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [valid, id, csrf, sessionLoading, sessionError, revision, router, refreshWallet, refreshSession]);

  return <div className={`page-container account-page ${styles.page}`}>
    <div className="page-heading"><h1>Статус платежа</h1></div>
    <section className="account-panel ym-hide-content" aria-live="polite">
      {!valid ? <p>Не указан номер платежа.</p> : sessionError ? <>
        <p role="alert">{sessionError}</p>
        <MotionButton className="text-link" onClick={refreshSession}>Повторить</MotionButton>
      </> : <>
        {payment ? <>
          <h2>{paymentLabel(payment.paymentStatus, payment.purpose, payment.fulfillmentStatus, payment.failureReason, payment.refundStatus)}</h2>
          <p>{formatMinor(payment.fiatAmountMinor)} ₽</p>
          {payment.steamLogin && <p>Логин Steam: {payment.steamLogin}</p>}
          {resumableCheckout(payment) &&
            <MotionButton className="button primary" disabled={busy || sessionLoading} onClick={() => run("resume")}>Перейти к оплате</MotionButton>}
        </> : !message && <p>Проверяем платёж…</p>}
        {message && <p className="form-message" role="alert">{message}</p>}
        {!user && message && <MotionButton className="button primary" onClick={() => login("steam")}>Войти через Steam</MotionButton>}
        <MotionButton className="text-link" disabled={busy || sessionLoading} onClick={() => run("check")}>Обновить статус</MotionButton>
      </>}
      {payment?.purpose === "steam_refill" && !user?.email?.verified && <p className="muted">
        Чтобы увидеть пополнение в истории, подтвердите в личном кабинете почту, указанную для чека.{" "}
        {user && <MotionButton className="text-link" onClick={() => login("email")}>Подтвердить почту</MotionButton>}
      </p>}
      <nav aria-label="После платежа">
        {payment?.purpose === "steam_refill" ? <Link href="/#steam" className="text-link">Пополнение Steam</Link> :
          <Link href="/cart" className="text-link">Вернуться в корзину</Link>}
        <Link href="/account?tab=transactions" className="text-link">История операций</Link>
      </nav>
    </section>
  </div>;
}
