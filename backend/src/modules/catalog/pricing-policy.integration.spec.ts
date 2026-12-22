import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DatabaseService } from '../../common/database/database.service';
import { loadAppConfig } from '../../config/app-config';
import { CatalogPricingService } from './catalog-pricing.service';
import { CatalogService } from './catalog.service';
import { StorefrontService } from '../storefront/storefront.service';
import { configureSkinPricing, hasConfirmedPricing } from './pricing-policy';

const url=process.env.WRAPLY_TEST_DATABASE_URL;
describe.skipIf(!url)('production skin pricing activation', () => {
  let database: DatabaseService;
  let storefront: StorefrontService;
  let catalog: CatalogService;
  let pricing: CatalogPricingService;
  beforeAll(() => {
    if (!url) throw new Error('Fixture database missing');
    database = new DatabaseService({enabled:true,databaseUrl:url});
    const config=loadAppConfig({ NODE_ENV:'production',DATABASE_URL:url,
      COOKIE_HMAC_SECRET:'a'.repeat(32), EMAIL_OTP_PEPPER:'p'.repeat(32), DATA_ENCRYPTION_SECRET:'b'.repeat(32),
      WRAPLY_CHECKOUT_ENABLED:'true',WRAPLY_FULFILLMENT_ENABLED:'true',SIH_API_KEY_FILE:__filename,
    });
    storefront = new StorefrontService(config, database);
    catalog = new CatalogService(database, config);
    pricing = new CatalogPricingService(database, config);
  });
  afterAll(async () => {await database.onModuleDestroy();});
  it('keeps images, products and saved items visible without publishing sample prices', async () => {
    const run = await database.query<{id: string}>(`
      INSERT INTO catalog_sync_runs(source,game,status,observed_at,finished_at,row_count)
      VALUES ('sih','cs2','promoted',now(),now(),1) RETURNING id`);
    await database.query(`INSERT INTO supplier_listings
      (supplier,game,market_hash_name,active,available_quantity,price_microusd,last_seen_at,last_sync_run_id)
      VALUES ('sih','cs2','Example',true,1,1000000,now(),$1)`, [run.rows[0]?.id]);
    await database.query(`INSERT INTO catalog_products
      (id,slug,kind,category,game,product_type,title,description,price_coin_minor,availability,
       fulfillment_mode,popularity,meta,keywords,details,public_enabled,supplier_provider,supplier_item_id,category_id,image)
      VALUES ('example','example','skins','Skins','cs2','fixture','Example','description',1,'available',
       'steam-trade',5,'{}','{}','{"specifications":[],"fulfillment":{"title":"","description":"","requirements":[]}}',
       true,'sih','Example','rifle','https://example.test/skin.png')`);
    const publicItem = {
      slug: 'example', image: 'https://example.test/skin.png', availability: 'unavailable',
      pricingSettingId: 'unconfigured', price: {amountMinor: 0, display: ''},
    };
    expect(await catalog.list({})).toMatchObject({items: [publicItem], pagination: {total: 1}});
    expect(await catalog.preview({})).toMatchObject({items: [publicItem]});
    expect(await catalog.getBySlug('example')).toMatchObject(publicItem);
    expect(await catalog.lookup(['example'])).toMatchObject({items: [publicItem]});
    expect(await catalog.byHash('cs2', ['Example'])).toMatchObject({items: [publicItem]});
    expect(await catalog.listPublishedById(null, 10)).toMatchObject([publicItem]);
    for (const filter of [{status: 'available'}, {min: '0'}, {max: '100'}]) {
      expect(await catalog.list(filter)).toMatchObject({items: [], pagination: {total: 0}});
    }
    await expect(pricing.quoteSupplierPrice({scope: 'sih-skins', supplierAmountMicrounit: 1000000n}))
      .rejects.toMatchObject({status: 503});
    const version = await configureSkinPricing(database, 9000, 0);
    try {
      expect(await catalog.list({status: 'available'})).toMatchObject({
        items: [{slug: 'example', availability: 'available', pricingSettingId: version, price: {amountMinor: 5000}}],
        pagination: {total: 1},
      });
      expect(await pricing.quoteSupplierPrice({scope: 'sih-skins', supplierAmountMicrounit: 1000000n}))
        .toMatchObject({amountMinor: 5000, pricingSettingId: version});
      await database.query("UPDATE pricing_settings SET coin_rate_denominator=1 WHERE id=$1", [version]);
      expect((await storefront.getConfig()).capabilities.checkoutEnabled).toBe(false);
      expect(await catalog.getBySlug('example')).toMatchObject(publicItem);
    } finally {
      await database.query("DELETE FROM pricing_settings WHERE id=$1", [version]);
      await database.query("UPDATE pricing_settings SET superseded_at=NULL WHERE id='pricing-wraply-v1'");
    }
  });
  it('requires explicit terms, replays identical updates, and preserves superseded versions', async () => {
    expect(await hasConfirmedPricing(database)).toBe(false);
    expect((await storefront.getConfig()).capabilities.checkoutEnabled).toBe(false);
    await expect(configureSkinPricing(database,0,100)).rejects.toThrow();
    const [a,b]=await Promise.all([configureSkinPricing(database,8754,1250), configureSkinPricing(database,8754,1250)]);
    expect(a).toBe(b);
    expect((await storefront.getConfig()).capabilities.checkoutEnabled).toBe(true);
    const updated=await configureSkinPricing(database,9000,0);
    expect(updated).not.toBe(a);
    expect((await database.query<{id:string}>("SELECT id FROM pricing_settings WHERE scope='sih-skins' AND superseded_at IS NULL")).rows).toEqual([{id:updated}]);
    expect((await database.query<{rate:number}>('SELECT supplier_to_fiat_rate_minor::int AS rate FROM pricing_settings WHERE id=$1 AND superseded_at IS NOT NULL',[a])).rows[0]?.rate).toBe(8754);
  });
});
