"use client";

import {useEffect, useRef, useState} from "react";
import {useRouter} from "next/navigation";
import {categoryLabel} from "@/lib/catalog-labels";
import {balanceLink, cartTopUp, validCartQuote} from "@/lib/checkout-payment";
import {CommerceError, commitInstruction, errorText, pendingInstruction, request, type CheckoutQuote} from "@/lib/commerce";
import {gameName, hasWear, productHref} from "@/lib/games";
import {formatMinor, sumPrices} from "@/lib/money";
import type {Product} from "@/lib/types";
import {EmptyInventory} from "./empty-inventory";
import {Icon} from "./icon";
import Link, {MotionButton} from "./motion-button";
import {Price} from "./price";
import {ProductImage} from "./product-image";
import {posterTone} from "./products";
import {useShop} from "./shop-provider";
import styles from "./cart-view.module.css";

const tradeLink = "/account?trade=1&returnTo=cart";
const changedPrice = "Цена изменилась. Проверьте новый итог перед покупкой.";

function CartItem({product, disabled, onRemove}: {product: Product; disabled: boolean; onRemove: () => void}) {
  const href = productHref(product);
  return (
    <article className={`cart-item ${styles.item}`}>
      <Link className={`${styles.image} poster-tone-${posterTone(product)}`} href={href} tabIndex={-1} aria-hidden="true">
        <ProductImage src={product.imageUrl} alt="" width={320} height={240}/>
      </Link>
      <div className={styles.name}>
        <span>{categoryLabel(product.weapon)}{product.stattrak && " · StatTrak™"}</span>
        <h3><Link href={href}>{product.finish}</Link></h3>
        <p>{gameName(product)}{hasWear(product) && ` · ${product.condition}`}</p>
        {hasWear(product) && product.float !== null && <p>Float {product.float.toFixed(6)}</p>}
      </div>
      {product.availability === "available" ? <Price minor={product.priceMinor}/> : <span className={styles.unavailable}>Недоступен</span>}
      <MotionButton className={`icon-button ${styles.remove}`} aria-label={`Удалить ${product.name}`} disabled={disabled} onClick={onRemove}>
        <Icon name="trash"/>
      </MotionButton>
    </article>
  );
}

export function CartView() {
  const shop = useShop();
  return <CustomerCart key={shop.user?.id ?? "guest"}/>;
}

function CustomerCart() {
  const shop = useShop();
  const router = useRouter();
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [review, setReview] = useState<CheckoutQuote | null>(null);
  const owner = shop.user?.id;
  const connected = !!shop.user?.steam.connected;
  const {refreshWallet, refreshCart} = shop;
  useEffect(() => {
    if (connected) { refreshWallet(); refreshCart(); }
  }, [owner, connected, refreshWallet, refreshCart]);

  const pending = pendingInstruction(owner, "checkout");
  const currentQuote = review?.cartVersion === shop.cartVersion ? review : null;
  const products = shop.cart.map(product => {
    const item = currentQuote?.items.find(row => row.slug === product.slug);
    return item ? {...product, priceMinor: item.price.amountMinor} : product;
  });
  const count = products.length + shop.guestMissing.length;
  const complete = !shop.guestMissing.length && products.every(product => product.availability === "available");
  const totals = complete ? sumPrices(products.map(product => product.priceMinor)) : null;
  const shortfall = totals && shop.wallet ? Math.max(0, totals.wraps - shop.wallet.availableCoinMinor) : 0;
  const topupAmount = cartTopUp(shortfall, shop.config?.walletTopUp);
  const topup = balanceLink(topupAmount, true);
  const waiting = shop.sessionLoading || (shop.cartLoading && !count);
  const disabled = busy || shop.cartLoading;

  function remove(id: string) {
    setMessage("");
    setReview(null);
    shop.remove(id);
  }

  async function checkout() {
    if (!owner || !connected) { shop.login("steam"); return; }
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setMessage("");
    const slugs = products.map(p => p.slug ?? p.id);
    try {
      let body = pending?.body;
      if (!pending) {
        if (!shop.tradeConfigured) { router.push(tradeLink); return; }
        if (!shop.config?.capabilities.checkoutEnabled) { setMessage("Покупка временно недоступна. Попробуйте позже."); return; }
        if (!shop.canCheckout || !totals) { setMessage("Проверьте наличие и цену предметов в корзине."); return; }
        const quote = currentQuote && Date.parse(currentQuote.expiresAt) > Date.now() ? currentQuote :
          await request<CheckoutQuote>("/checkout/quotes", {cartVersion: shop.cartVersion}, {csrf: shop.csrf});
        if (!validCartQuote(quote, shop.cartVersion, slugs)) throw new Error("Invalid checkout quote");
        if (quote.totalCoinMinor !== totals.wraps || quote.items.some(item =>
          products.find(p => p.slug === item.slug)?.priceMinor !== item.price.amountMinor
        )) {
          setReview(quote);
          setMessage(changedPrice);
          return;
        }
        body = {quoteId: quote.id, cartVersion: quote.cartVersion};
      }
      await commitInstruction(owner, "checkout", "/checkout/cart", body, shop.csrf);
      refreshWallet();
      refreshCart();
      router.push("/account?tab=orders");
    } catch (error) {
      const updated = error instanceof CommerceError && error.code === "CHECKOUT_PRICE_CHANGED" && error.updatedQuote;
      if (updated && validCartQuote(updated, shop.cartVersion, slugs)) {
        setReview(updated);
        setMessage(changedPrice);
      } else {
        setReview(null);
        if (error instanceof CommerceError && error.code === "STEAM_TRADE_URL_REQUIRED") router.push(tradeLink);
        else if (error instanceof CommerceError && error.code === "CHECKOUT_INSUFFICIENT_BALANCE") setMessage("Баланс изменился. Проверьте сумму в корзине.");
        else setMessage(errorText(error, "Не удалось получить результат покупки. Повторите проверку."));
        if (error instanceof CommerceError && [401, 403].includes(error.status)) shop.refreshSession();
      }
      refreshWallet();
      refreshCart();
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  const action = (
    <MotionButton className="button primary full"
      disabled={disabled || (!pending && (!complete || shop.cartReadFailed || (connected && !shop.wallet)))}
      onClick={checkout}>
      {busy ? "Проверяем покупку…" : pending ? "Проверить покупку" : "Купить предметы"}
    </MotionButton>
  );

  return (
    <div className={`page-container cart-page ${styles.page}`}>
      <div className="page-heading">
        <h1>Корзина<sup>{String(count).padStart(2, "0")}</sup></h1>
        <Link className="text-link" href="/catalog">Вернуться в каталог <Icon name="arrow"/></Link>
      </div>
      {shop.retryMerge && <p className="form-message" role="alert">Гостевая корзина сохранена. <MotionButton className="text-link" disabled={disabled} onClick={shop.retryMerge}>Повторить перенос</MotionButton></p>}
      {shop.cartReadFailed && <p className="form-message" role="alert">Не удалось загрузить корзину. <MotionButton className="text-link" onClick={refreshCart}>Повторить</MotionButton></p>}
      {shop.sessionError ? <p role="alert">{shop.sessionError} <MotionButton className="text-link" onClick={shop.refreshSession}>Повторить</MotionButton></p> :
        waiting ? <p role="status">Загружаем корзину…</p> :
        !count ? (pending ? <section className="account-panel">{action}{message && <p role="status">{message}</p>}</section> :
          shop.cartReadFailed || shop.retryMerge ? null : <EmptyInventory/>) : (
        <div className={styles.layout}>
          <section className={styles.items} aria-labelledby="cart-items-title">
            <h2 id="cart-items-title">Товары</h2>
            {products.map(product => (
              <CartItem key={product.id} product={product} disabled={disabled} onRemove={() => remove(product.slug ?? product.id)}/>
            ))}
            {shop.guestMissing.map(({saved}) => (
              <article key={saved.id} className={`cart-item ${styles.missing}`}>
                <div className={styles.name}><h3>{saved.name}</h3><p>Недоступен</p></div>
                <MotionButton className="icon-button" disabled={disabled} aria-label={`Удалить ${saved.name}`} onClick={() => remove(saved.id)}><Icon name="trash"/></MotionButton>
              </article>
            ))}
          </section>
          <aside className={styles.summary} aria-labelledby="cart-summary-title">
            <h2 id="cart-summary-title">Сумма и оплата</h2>
            <dl className={styles.totals}>
              <div><dt>Предметы</dt><dd>{count} шт.</dd></div>
              <div>
                <dt>Итого</dt>
                <dd>
                  <strong>{totals ? formatMinor(totals.wraps) : "—"} <small>Wraps</small></strong>
                  {totals && <span>≈ {formatMinor(totals.rub)} ₽</span>}
                </dd>
              </div>
            </dl>
            <p className={styles.method}>Способ оплаты: <span>баланс Wraps</span></p>
            {connected ? <div className={styles.balance}><Icon name="wallet" size={18}/>Ваш баланс
              {shop.wallet ? <span>{formatMinor(shop.wallet.availableCoinMinor)} Wraps</span> :
                shop.walletError ? <p role="alert">Не удалось загрузить баланс. <MotionButton className="text-link" onClick={refreshWallet}>Повторить</MotionButton></p> :
                <span role="status">Загружаем…</span>}
            </div> : <p className={styles.balance}>Войдите через Steam, чтобы узнать баланс и купить предметы.</p>}
            {!complete && <p className={styles.shortfall}>Удалите недоступные предметы из корзины.</p>}
            {shortfall > 0 && !pending ? (
              <>
                <p className={styles.shortfall} role="status">Не хватает {formatMinor(shortfall)} Wraps</p>
                {topupAmount < shortfall && <p className={styles.shortfall}>За один раз можно пополнить до {formatMinor(topupAmount)} Wraps.</p>}
                <Link className="button primary full" href={topup}>Пополнить баланс</Link>
              </>
            ) : action}
            {message && <p className="form-message" role="status">{message}</p>}
            {connected && !shop.tradeConfigured && <Link className="text-link" href={tradeLink}>Добавить ссылку на обмен <Icon name="diagonal" size={16}/></Link>}
          </aside>
        </div>
      )}
    </div>
  );
}
