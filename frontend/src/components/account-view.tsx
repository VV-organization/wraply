"use client";

import {useState, type CSSProperties} from "react";
import {formatMinor, parseAmount} from "@/lib/money";
import {paymentHref, paymentLabel} from "@/lib/checkout-payment";
import {validTradeUrl} from "@/lib/validation";
import {useResource} from "@/lib/use-resource";
import {useShop} from "./shop-provider";
import {Icon} from "./icon";
import Link, {MotionButton} from "./motion-button";
import {BalanceForm} from "./topups";
import {Price} from "./price";
import {RevealText} from "./motion";
import styles from "./account-view.module.css";

type Order = {
  id: string; createdAt: string; status: string; totalCoinMinor: number;
  lines: {id: string; title: string; kind: "skins" | "steam"; fulfillmentStage: string}[];
};
type Transaction = {id: string; createdAt: string; reason: string; direction: string; amountCoinMinor: number};
type PaymentRow = {
  id: string; createdAt: string; amountMinor: number; kind: "coins_top_up" | "steam_refill";
  status: string; fulfillmentStatus: string | null; failureReason: string | null;
};
const stages: Record<string, string> = {
  held: "В обработке", fulfilled: "Доставлен", failed: "Не выполнен", partially_fulfilled: "Доставлен частично",
  manual_review: "На проверке", pending: "Ожидает отправки", trade_offer_sent: "Обмен отправлен",
  trade_protection: "Под защитой обмена", delivered: "Доставлен", needs_review: "На проверке",
};
const tabs = [
  ["overview", "Обзор", "user", "ОБЗОР"],
  ["orders", "Мои покупки", "cart", "ПОКУПКИ"],
  ["transactions", "История операций", "clock", "ОПЕРАЦИИ"],
  ["balance", "Пополнить баланс", "wallet", "ПОПОЛНЕНИЕ"],
];

function TradeForm({returnToCart}: {returnToCart: boolean}) {
  const shop = useShop();
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (busy) return;
    if (!validTradeUrl(url.trim())) { setError("Укажите ссылку Steam с параметрами partner и token."); return; }
    setBusy(true);
    setError("");
    try {
      await shop.saveTradeUrl(url.trim());
      setUrl("");
    } catch {
      setError("Не удалось сохранить ссылку. Проверьте, что она принадлежит вашему аккаунту Steam.");
    } finally { setBusy(false); }
  }

  return <form className="trade-form ym-disable-submit" onSubmit={event => {event.preventDefault(); void submit();}}>
    <label className="field-label" htmlFor="trade-url">Ссылка на обмен Steam</label>
    <div className="trade-input-row">
      <input className="text-input ym-disable-keys" id="trade-url" type="url" maxLength={250} disabled={busy}
        placeholder="https://steamcommunity.com/tradeoffer/new/?partner=…" value={url} aria-invalid={!!error}
        onChange={event => {setUrl(event.target.value); setError("");}} required/>
      <MotionButton className="button primary" disabled={busy} type="submit">Сохранить <Icon name="check" size={18}/></MotionButton>
    </div>
    <a className="text-link" href="https://steamcommunity.com/my/tradeoffers/privacy" target="_blank" rel="noreferrer">Где найти trade-URL <Icon name="diagonal" size={15}/></a>
    {error ? <p className="form-message" role="alert">{error}</p> :
      shop.tradeConfigured && <p className="form-message success" role="status">Trade-URL сохранён. {returnToCart && <Link href="/cart" className="text-link">Продолжить покупку</Link>}</p>}
  </form>;
}

function EmptyHistory({text}: {text: string}) {
  return <div className="history-empty"><Icon name="clock"/><p>{text}</p></div>;
}

function Retry({reload}: {reload: () => void}) {
  return <p className="form-message" role="alert">Не удалось загрузить данные. <MotionButton className="text-link" onClick={reload}>Повторить</MotionButton></p>;
}

function Orders({owner, recent = false}: {owner: string; recent?: boolean}) {
  const result = useResource<{orders: Order[]}>("/orders/me", owner);
  if (result.failed) return <Retry reload={result.reload}/>;
  if (!result.data) return <p role="status">Загружаем покупки…</p>;
  const orders = recent ? result.data.orders.slice(0, 3) : result.data.orders;
  if (!orders.length) return <EmptyHistory text="Покупок пока нет."/>;
  return orders.map(order =>
    <article className={styles.record} key={order.id}>
      <h3>Заказ {order.id}</h3>
      <p>{new Date(order.createdAt).toLocaleString("ru-RU")} · {stages[order.status] ?? "В обработке"}</p>
      {order.totalCoinMinor > 0 && <Price minor={order.totalCoinMinor}/>}
      <ul>{order.lines.map(item =>
        <li key={item.id}>{item.title} · {item.kind === "steam" && item.fulfillmentStage === "pending"
          ? "В обработке" : stages[item.fulfillmentStage] ?? "В обработке"}</li>
      )}</ul>
    </article>
  );
}

function Transactions() {
  const {user} = useShop();
  const ledger = useResource<{transactions: Transaction[]}>(user?.steam.connected ? "/wallet/me/transactions" : null, user?.id);
  const history = useResource<{payments: PaymentRow[]}>("/payments/me/history", user?.id);
  if (ledger.failed || history.failed) return <Retry reload={() => {ledger.reload(); history.reload();}}/>;
  if (ledger.loading || history.loading) return <p role="status">Загружаем операции…</p>;
  const rows = [
    ...(ledger.data?.transactions ?? []).map(row => ({
      key: "ledger-" + row.id, date: row.createdAt, href: "",
      title: row.reason === "top_up" ? "Зачисление на баланс Wraps" : "Покупка предметов",
      description: (row.direction === "credit" ? "+" : "−") + formatMinor(row.amountCoinMinor) + " Wraps",
    })),
    ...(history.data?.payments ?? []).map(row => ({
      key: "payment-" + row.id, date: row.createdAt, href: paymentHref(row.id),
      title: row.kind === "coins_top_up" ? "Пополнение Wraps" : "Пополнение Steam",
      description: formatMinor(row.amountMinor) + " ₽ · " + paymentLabel(row.status,
        row.kind === "coins_top_up" ? "wallet_topup" : "steam_refill", row.fulfillmentStatus, row.failureReason),
    })),
  ].sort((a, b) => b.date.localeCompare(a.date));
  if (!rows.length) return <EmptyHistory text="Операций пока нет."/>;
  return rows.map(row => <article className={styles.record} key={row.key}>
    <h3>{row.title}</h3>
    <p>{new Date(row.date).toLocaleString("ru-RU")}</p>
    <p>{row.description}</p>
    {row.href && <Link href={row.href} className="text-link">Статус платежа <Icon name="arrow"/></Link>}
  </article>);
}

function EmailLink() {
  const shop = useShop();
  return shop.user?.email?.verified ? <p className={styles.email}>{shop.user.email.address}</p> : <>
    <p className="muted">Подтвердите почту для пополнения Wraps. В истории появятся прежние пополнения Steam с этим адресом.</p>
    <MotionButton className="text-link" onClick={() => shop.login("email")}>Подтвердить почту <Icon name="arrow" size={18}/></MotionButton>
  </>;
}

type Props = {initialTab?: string; amount?: string; returnToCart: boolean};
export function AccountView(props: Props) {
  const shop = useShop();
  if (shop.sessionError) return <div className="page-container"><Retry reload={shop.refreshSession}/></div>;
  if (shop.sessionLoading && !shop.user) return <div className="page-container"><p role="status">Загружаем кабинет…</p></div>;
  if (!shop.user) return <div className="page-container account-guest">
    <div className="account-entry">
      <h1>Личный кабинет</h1>
      <p className="account-entry-description">Сохраните ссылку на обмен Steam, пополните баланс Wraps и проверьте свои покупки.</p>
      <div className="account-entry-action">
        <MotionButton className="button primary" onClick={() => shop.login("steam")}>Войти через Steam <Icon name="arrow"/></MotionButton>
      </div>
    </div>
  </div>;
  return <Dashboard key={JSON.stringify([shop.user.id, props])} {...props}/>;
}

function Dashboard({initialTab, amount, returnToCart}: Props) {
  const shop = useShop();
  const user = shop.user!;
  const [tab, setTab] = useState(tabs.find(([id]) => id === initialTab)?.[0] ?? "overview");
  const initialAmount = typeof amount === "string" && parseAmount(amount, 10) !== null ? amount : "1 000";
  const minimum = shop.config?.walletTopUp.minimumCoinMinor;
  const balanceStyle = {"--digits": shop.wallet ? formatMinor(shop.wallet.availableCoinMinor).length + 2 : 6} as CSSProperties;
  return <div className={`page-container account-page ym-hide-content ${styles.page}`}>
    <div className="page-heading"><div><h1>Личный <span className="pink">кабинет</span></h1></div></div>
    <div className="account-layout">
      <aside className="account-sidebar">
        <div className="profile-avatar">W<span>↗</span></div>
        <h2>Мой профиль</h2>
        <p className="fine-print">Steam ID: <span className="steam-id">{user.steam.steamId64 ?? "Не подключён"}</span></p>
        <nav aria-label="Разделы кабинета">
          {tabs.map(([id, name, icon]) =>
            <MotionButton key={id} aria-current={tab === id ? "page" : undefined} className={tab === id ? "active" : ""} onClick={() => setTab(id)}>
              <Icon name={icon} size={18}/>{name}<Icon name="arrow" size={16}/>
            </MotionButton>
          )}
          <Link href="/cart"><Icon name="cart" size={18}/>Корзина<span>{shop.cart.length}</span></Link>
          <MotionButton onClick={shop.logout}><Icon name="logout" size={18}/>Выйти</MotionButton>
        </nav>
      </aside>
      <div className="account-main">
        <div className="account-section-label"><span><RevealText text={tabs.find(([id]) => id === tab)![3]}/></span><span>НАСТРОЙКИ АККАУНТА</span></div>
        <div className={`account-tab-content account-tab-${tab}`} key={tab}>
          {tab === "overview" && <>
            <section className={`account-balance ${styles.balance}`} style={balanceStyle}>
              <span className="balance-watermark" aria-hidden="true">W</span>
              <div>
                {shop.wallet ? <Price minor={shop.wallet.availableCoinMinor} large/> : shop.walletError ? <Retry reload={shop.refreshWallet}/> :
                  <p role="status">{user.steam.connected ? "Загружаем баланс…" : "Подключите аккаунт Steam"}</p>}
                <p>1 Wraps = 1,8 ₽</p>
              </div>
              <MotionButton className="button primary" onClick={() => setTab("balance")}>Пополнить <Icon name="plus"/></MotionButton>
            </section>
            <section className="account-panel trade-panel">
              <div className="panel-heading"><h2>Обмен через Steam</h2><Icon name="link"/></div>
              <p className="muted">Скопируйте ссылку со страницы предложений обмена в Steam.</p>
              {user.steam.connected ? <TradeForm returnToCart={returnToCart}/> :
                <MotionButton className="button primary" onClick={() => shop.login("steam")}>Подключить Steam</MotionButton>}
            </section>
            <section className="account-panel">
              <div className="panel-heading"><h2>Электронная почта</h2></div>
              <EmailLink/>
            </section>
            <section className="account-panel recent-panel">
              <div className="panel-heading"><h2>Последние покупки</h2><MotionButton className="text-link" onClick={() => setTab("orders")}>Все покупки <Icon name="arrow" size={18}/></MotionButton></div>
              <Orders key={user.email?.verified ? "verified" : "unverified"} owner={user.id} recent/>
            </section>
          </>}
          {tab === "balance" && <section className="account-panel account-topup">
            <h2>Пополнение <span className="pink">Wraps</span></h2>
            <p className="muted">1 Wraps = 1,8 ₽.{minimum && " Минимальное пополнение — " + formatMinor(minimum) + " Wraps."}</p>
            <BalanceForm initialAmount={initialAmount} returnToCart={returnToCart}/>
            {returnToCart && <Link href="/cart" className="text-link">Вернуться в корзину</Link>}
          </section>}
          {tab === "orders" && <section className="account-panel">
            <div className="panel-heading"><h2>Мои покупки</h2></div>
            <Orders owner={user.id}/>
          </section>}
          {tab === "transactions" && <section className="account-panel">
            <div className="panel-heading"><h2>История операций</h2></div>
            {!user.email?.verified && <EmailLink/>}
            <Transactions key={user.email?.verified ? "verified" : "unverified"}/>
          </section>}
        </div>
      </div>
    </div>
  </div>;
}
