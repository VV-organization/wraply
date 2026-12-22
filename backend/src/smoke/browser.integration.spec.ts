import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium, type Browser, type Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { commerceFixture, type CommerceFixture } from '../test-support/commerce-fixture';
import { FulfillmentOperationService } from '../modules/fulfillment/fulfillment-operation.service';
import { WalletService } from '../modules/wallet/wallet.service';

async function localPort() {
  const listener = createServer().listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const address = listener.address();
  listener.close();
  await once(listener, 'close');
  if (!address || typeof address === 'string') throw new Error('Missing port');
  return address.port;
}

describe.skipIf(process.env.WRAPLY_BROWSER_ACCEPTANCE !== '1')('Built storefront with Nest and isolated PostgreSQL', () => {
  let fixture: CommerceFixture;
  let site: ChildProcess;
  let browser: Browser;
  let origin: string;
  const shutdown: (() => unknown)[] = [];

  beforeAll(async () => {
    const databaseUrl = process.env.WRAPLY_TEST_DATABASE_URL;
    if (!databaseUrl) throw new Error('Missing test database');
    fixture = await commerceFixture(databaseUrl);
    shutdown.push(() => fixture.close());
    if (!fixture.config.commerce) throw new Error('Missing commerce settings');
    fixture.config.commerce.guestSteamRefillEnabled = true;
    await fixture.catalog();
    const port = await localPort();
    origin = 'http://127.0.0.1:' + String(port);
    site = spawn(process.execPath, ['.next/standalone/server.js'], {
      cwd: resolve('../frontend'),
      env: { NODE_ENV: 'production', HOSTNAME: '127.0.0.1', PORT: String(port), NEXT_TELEMETRY_DISABLED: '1', WRAPLY_BACKEND_ORIGIN: await fixture.app.getUrl() },
      stdio: 'inherit',
    });
    shutdown.push(() => site.kill());
    for (let attempt = 0; attempt < 60; attempt++) {
      const probe = await fetch(origin + '/api/storefront/config').catch(() => null);
      if (probe?.ok) break;
      if (site.exitCode !== null || attempt === 59) throw new Error('Run npm run build in frontend before browser acceptance');
      await delay(200);
    }
    browser = await chromium.launch();
    shutdown.push(() => browser.close());
  });
  afterAll(async () => {
    for (const close of shutdown.reverse()) await close();
  });

  async function visit(width: number, height: number) {
    const page = await browser.newPage({ baseURL: origin, viewport: {width, height}, reducedMotion: 'reduce' });
    page.setDefaultTimeout(7500);
    page.on('pageerror', err => { console.error(err.message); });
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin === origin) return route.continue();
      if (url.origin === 'https://checkout.example.test') return route.fulfill({ contentType: 'text/html', body: 'Test checkout' });
      return route.abort();
    });
    return page;
  }
  async function hosted(page: Page, submit: () => Promise<void>) {
    const pending = page.waitForRequest('https://checkout.example.test/**');
    await submit();
    const post = await pending;
    expect(post.method()).toBe('POST');
    const form = new URLSearchParams(post.postData() ?? '');
    const success = new URL(form.get('successUrl') ?? '');
    expect(success.origin + success.pathname).toBe(origin + '/payments/return');
    expect(new URL(form.get('failUrl') ?? '').searchParams.get('payment')).toBe('failed');
    const id = success.searchParams.get('session');
    if (!id) throw new Error('Missing payment ID');
    await page.waitForURL('https://checkout.example.test/**');
    return { id, url: success.href };
  }

  it('prevents edits before the calculators can react to input on a slow connection', async () => {
    const page = await visit(390, 844);
    let resume!: () => void;
    const paused = new Promise<void>(resolve => { resume = resolve; });
    await page.route(origin + '/_next/static/**/*.js*', async route => {
      await paused;
      await route.continue();
    });
    const steam = page.getByLabel('На баланс Steam');
    const tab = page.locator('.topup-tabs').getByRole('button', {name:'Wraps'});
    const wraps = page.locator('.converter [aria-label="Wraps"]');
    try {
      await page.goto('/', {waitUntil:'commit'});
      await steam.waitFor({state:'attached'});
      expect(await steam.isEditable()).toBe(false);
      expect(await tab.isDisabled()).toBe(true);
      expect(await wraps.isEditable()).toBe(false);
    } finally {
      resume();
    }
    await steam.fill('2000');
    expect((await page.locator('#steam .topup-total').innerText()).replace(/\s/g, '')).toContain('2100₽');
    await tab.click();
    await page.getByLabel('Сколько Wraps зачислить').fill('555');
    expect((await page.locator('#balance .topup-total').innerText()).replace(/\s/g, '')).toContain('999₽');
    await wraps.fill('555');
    expect(Number((await page.locator('.converter [aria-label="Рубли"]').inputValue()).replace(',', '.'))).toBe(999);
    await page.close();
  });

  it('keeps totals aligned on desktop and the submit button visible on small phones', async () => {
    const page = await visit(1440, 900);
    await page.goto('/#topups');
    await page.evaluate('document.fonts.ready.then(() => true)');
    for (const selector of ['.topup-total', 'button[type=submit]']) {
      const controls = await page.locator('#topups ' + selector).all();
      expect(controls).toHaveLength(2);
      const [left, right] = await Promise.all(controls.map(control => control.boundingBox()));
      if (!left || !right) throw new Error('Both payment cards should be visible');
      expect(Math.abs(left.y - right.y)).toBeLessThan(1);
    }
    await page.setViewportSize({width:320, height:568});
    const panel = page.locator('#topups');
    await panel.getByRole('button', {name:'Steam', exact:true}).waitFor();
    const bounds = await panel.boundingBox();
    const submit = await panel.getByRole('button', {name:'Пополнить Steam'}).boundingBox();
    if (!bounds || !submit) throw new Error('Missing mobile Steam panel');
    expect(submit.y + submit.height).toBeLessThanOrEqual(bounds.y + bounds.height + 1);
    expect(submit.height).toBeGreaterThanOrEqual(44);
    await panel.getByRole('button', {name:'Wraps', exact:true}).click();
    await panel.getByLabel('Сколько Wraps зачислить').fill('1000');
    expect((await panel.locator('#balance .topup-total').innerText()).replace(/\s/g, '')).toContain('1800₽');
    await page.close();
  });

  it('keeps guest favourites across reload and supports removal', async () => {
    const page = await visit(390, 844);
    await page.goto('/catalog');
    await page.getByRole('button', {name:/^В избранное:/}).first().click();
    const saved = page.getByRole('button', {name:/^Убрать из избранного:/});
    await saved.waitFor();
    await page.goto('/catalog?saved=1');
    await saved.waitFor();
    expect(await page.locator('.favorite-button').count()).toBe(1);
    await saved.click();
    await saved.waitFor({state:'detached'});
    await page.reload();
    await page.locator('.catalog-results[aria-busy=false]').waitFor();
    expect(await page.locator('.favorite-button').count()).toBe(0);
    await page.close();
  });

  it('mobile guest Steam top-up has 5% fee and a return URL alone never credits funds', async () => {
    const page = await visit(390, 844);
    await page.goto('/#steam');
    await page.getByLabel('Логин Steam', {exact:true}).fill('wraply_guest');
    await page.getByLabel('Почта для чека').fill('browser@example.test');
    await page.getByLabel('На баланс Steam').fill('1000');
    expect((await page.locator('#steam .topup-total').innerText()).replace(/\s/g, '')).toContain('1050₽');
    const result = await hosted(page, () => page.getByRole('button', { name: 'Пополнить Steam' }).click());
    await page.goto(result.url);
    await page.getByText('Ожидаем подтверждения платежа').waitFor();
    expect((await fixture.pool.query('SELECT id FROM top_up_payments')).rowCount).toBe(0);
    expect((await fixture.captured(result.id, 105000)).body).toMatchObject({status: 'processed'});
    await page.reload();
    await page.getByText(/Оплата получена/).waitFor();
    expect((await fixture.app.get(FulfillmentOperationService).submitNext()).status).toBe('completed');
    await page.reload();
    await page.getByText('Баланс Steam пополнен').waitFor();
    await page.close();
  });

  it('guest basket, Steam session, deficit, email verification, wallet credit and skin delivery', async () => {
    const page = await visit(1440, 900);
    const button = (name: string) => page.getByRole('button', {name, exact:true});
    await page.goto('/catalog/fixture-knife');
    await button('В корзину').click();
    await page.goto('/cart');
    await button('Купить предметы').click();
    await button('Войти через Steam').waitFor();
    const owner = await fixture.identity('browser-customer');
    await page.route(origin + '/test-steam-return', route => route.fulfill({
      status: 302, headers: {location: '/cart', 'set-cookie': owner.cookie + '; Path=/; HttpOnly; Secure; SameSite=Lax'},
    }));
    await page.goto('/test-steam-return');
    await page.getByText(/Не хватает .*Wraps/).waitFor();
    await page.getByRole('link', {name:'Пополнить баланс',exact:true}).click();
    const amount = page.getByLabel('Сколько Wraps зачислить');
    await amount.waitFor();
    expect(new URL(page.url()).searchParams.get('returnTo')).toBe('cart');
    const submit = page.locator('form').getByRole('button', {name:'Пополнить баланс'});
    await amount.fill('1000');
    await submit.click();
    await page.locator('#auth-email').fill('browser@example.test');
    await button('Получить код').click();
    await page.locator('#auth-code').waitFor();
    const code = (await fixture.pool.query<{otp:string}>(
      "SELECT payload->>'otp' AS otp FROM notification_outbox WHERE event_type='email.verification'",
    )).rows[0]?.otp;
    if (!code) throw new Error('No verification challenge');
    await page.locator('#auth-code').fill(code);
    await button('Подтвердить').click();
    await page.locator('#auth-code').waitFor({state:'hidden'});
    const result = await hosted(page, () => submit.click());
    expect((await fixture.captured(result.id, 180000)).body).toMatchObject({status:'processed'});
    await fixture.captured(result.id, 180000);
    const wallet = fixture.app.get(WalletService);
    expect((await wallet.getBalance(owner.userId)).availableCoinMinor).toBe(100000);
    await page.goto(result.url);
    await page.waitForURL(origin + '/cart');
    await button('Купить предметы').click();
    await page.locator('#trade-url').fill('https://steamcommunity.com/tradeoffer/new/?partner=' +
      String(BigInt(owner.steamId) - 76561197960265728n) + '&token=fixToken');
    await button('Сохранить').click();
    await page.getByRole('link', { name:'Продолжить покупку' }).click();
    await button('Купить предметы').click();
    await page.getByRole('heading', {name:'Мои покупки'}).waitFor();
    const engine = fixture.app.get(FulfillmentOperationService);
    expect((await engine.submitNext()).status).toBe('submitted');
    await fixture.pool.query('UPDATE fulfillment_commands SET available_at=now()');
    expect((await engine.reconcileNext()).status).toBe('completed');
    const balance = await wallet.getBalance(owner.userId);
    expect(balance.heldCoinMinor).toBe(0);
    expect(balance.availableCoinMinor).toBeLessThan(100000);
    await page.close();
  }, 45000);
});
