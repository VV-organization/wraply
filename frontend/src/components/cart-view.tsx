"use client";

import {useState} from "react";
import {previewBalanceMinor} from "@/config/project";
import {categoryLabel} from "@/lib/catalog-labels";
import {gameName, hasWear, productHref} from "@/lib/games";
import {formatMinor, sumPrices} from "@/lib/money";
import type {Product} from "@/lib/types";
import {validTradeUrl} from "@/lib/validation";
import {EmptyInventory} from "./empty-inventory";
import {Icon} from "./icon";
import Link, {MotionButton} from "./motion-button";
import {Price} from "./price";
import {ProductImage} from "./product-image";
import {posterTone} from "./products";
import {useShop} from "./shop-provider";
import styles from "./cart-view.module.css";

function CartItem({product, onRemove}: {product: Product; onRemove: () => void}) {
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
      <Price minor={product.priceMinor}/>
      <MotionButton className={`icon-button ${styles.remove}`} aria-label={`Удалить ${product.name}`} onClick={onRemove}>
        <Icon name="trash"/>
      </MotionButton>
    </article>
  );
}

export function CartView() {
  const shop = useShop();
  const [message, setMessage] = useState("");
  const totals = sumPrices(shop.cart.map(product => product.priceMinor));
  const shortfall = totals.wraps - previewBalanceMinor;

  async function checkout() {
    if (!shop.loggedIn) {
      shop.login();
      return;
    }
    if (!validTradeUrl(shop.tradeUrl)) {
      setMessage("Сохраните корректный trade-URL в личном кабинете.");
      return;
    }
    if (process.env.NEXT_PUBLIC_STATIC_EXPORT === "true") {
      setMessage("Оплата недоступна. Выбранные предметы сохранены в корзине.");
      return;
    }
    try {
      const response = await fetch("/api/checkout", {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({productIds: shop.cart.map(product => product.id), method: "balance"}),
      });
      const data = await response.json();
      setMessage(data.error ?? "Не удалось оформить покупку. Заказ не создан.");
    } catch {
      setMessage("Не удалось связаться с сервером. Деньги не списаны.");
    }
  }

  return (
    <div className={`page-container cart-page ${styles.page}`}>
      <div className="page-heading">
        <h1>Корзина<sup>{String(shop.cart.length).padStart(2, "0")}</sup></h1>
        <Link className="text-link" href="/catalog">Вернуться в каталог <Icon name="arrow"/></Link>
      </div>
      {!shop.cart.length ? <EmptyInventory/> : (
        <div className={styles.layout}>
          <section className={styles.items} aria-labelledby="cart-items-title">
            <h2 id="cart-items-title">Товары</h2>
            {shop.cart.map(product => (
              <CartItem key={product.id} product={product} onRemove={() => {
                shop.remove(product.id);
                setMessage("");
              }}/>
            ))}
          </section>
          <aside className={styles.summary} aria-labelledby="cart-summary-title">
            <h2 id="cart-summary-title">Сумма и оплата</h2>
            <dl className={styles.totals}>
              <div><dt>Предметы</dt><dd>{shop.cart.length} шт.</dd></div>
              <div>
                <dt>Итого</dt>
                <dd>
                  <strong>{formatMinor(totals.wraps)} <small>Wraps</small></strong>
                  <span>≈ {formatMinor(totals.rub)} ₽</span>
                </dd>
              </div>
            </dl>
            <p className={styles.method}>Способ оплаты: <span>баланс Wraps</span></p>
            <p className={styles.balance}><Icon name="wallet" size={18}/>Ваш баланс <span>{formatMinor(previewBalanceMinor)} Wraps</span></p>
            {shortfall > 0 ? (
              <>
                <p className={styles.shortfall} role="status">Не хватает {formatMinor(shortfall)} Wraps</p>
                <Link className="button primary full" href="/#balance">Пополнить баланс</Link>
              </>
            ) : (
              <>
                <MotionButton className="button primary full" onClick={checkout}>Купить предметы</MotionButton>
                {message && <p className="form-message" role="status">{message}</p>}
                {message && !validTradeUrl(shop.tradeUrl) && <Link className="text-link" href="/account">Добавить trade-URL <Icon name="diagonal" size={16}/></Link>}
              </>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}
