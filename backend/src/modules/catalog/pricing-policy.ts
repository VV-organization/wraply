import { randomUUID } from 'node:crypto';
import type { DatabaseService } from '../../common/database/database.service';

// The migration seeds a local example. Only an explicit operator decision approves live pricing.
export const confirmedSkinTermsSql = `source='sih' AND supplier_currency='USD' AND fiat_currency='RUB'
  AND supplier_to_fiat_rate_minor BETWEEN 1 AND 1000000 AND markup_bps BETWEEN 0 AND 100000
  AND coin_rate_numerator=5 AND coin_rate_denominator=9 AND metadata @> '{"confirmedForWraply":true}'::jsonb`;

type Queryable = Pick<DatabaseService,'query'>;

export async function hasConfirmedPricing(database?: Queryable): Promise<boolean> {
  if (!database) return false;
  try {
    const result = await database.query<{ ready: boolean }>(`
      SELECT count(*) = 1 AND bool_and(${confirmedSkinTermsSql}) AS ready
      FROM pricing_settings WHERE scope='sih-skins' AND superseded_at IS NULL`);
    return result.rows[0]?.ready === true;
  } catch { return false; }
}

export async function configureSkinPricing(database: Pick<DatabaseService, 'transaction'>, usdRubMinor: number, markupBps: number): Promise<string> {
  if (!Number.isSafeInteger(usdRubMinor) || usdRubMinor < 1 || usdRubMinor > 1_000_000 ||
      !Number.isSafeInteger(markupBps) || markupBps < 0 || markupBps > 100_000) {
    throw new RangeError('Provide USD/RUB kopecks (1..1000000) and markup basis points (0..100000)');
  }
  return database.transaction(async client => {
    await client.query("SELECT pg_advisory_xact_lock(hashtext('wraply-skin-pricing'))");
    const active = await client.query<{id:string; supplier_to_fiat_rate_minor:number; markup_bps:number;confirmed:boolean}>(`
      SELECT id,supplier_to_fiat_rate_minor,markup_bps,${confirmedSkinTermsSql} AS confirmed
      FROM pricing_settings WHERE scope='sih-skins' AND superseded_at IS NULL FOR UPDATE`);
    const previous = active.rows[0];
    if (active.rowCount === 1 && previous?.confirmed &&
      previous.supplier_to_fiat_rate_minor === usdRubMinor && previous.markup_bps === markupBps) return previous.id;
    await client.query("UPDATE pricing_settings SET superseded_at=clock_timestamp() WHERE scope='sih-skins' AND superseded_at IS NULL");
    const id = `pricing-wraply-${randomUUID()}`;
    await client.query(`INSERT INTO pricing_settings(id,scope,source,supplier_currency,fiat_currency,
      supplier_to_fiat_rate_minor,coin_rate_numerator,coin_rate_denominator,markup_bps,min_price_coin_minor,
      round_to_coin_minor,valid_from,metadata)
      VALUES ($1,'sih-skins','sih','USD','RUB',$2,5,9,$3,1,1,clock_timestamp(),'{"confirmedForWraply":true}')`,
    [id, usdRubMinor, markupBps]);
    return id;
  });
}
