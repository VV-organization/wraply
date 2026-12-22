export const STEAM_REFILL_MIN_RUB = 50;
export const STEAM_REFILL_MAX_RUB = 9_433;

const steamRefillSlugPattern = /^steam-top-up-([1-9][0-9]*)-rub$/;

export function parseSteamRefillAmountRub(slug: string): number | null {
  const match = steamRefillSlugPattern.exec(slug);
  if (match === null || match[1] === undefined) return null;
  const amountRub = Number(match[1]);
  if (!Number.isSafeInteger(amountRub)) return null;
  if (amountRub < STEAM_REFILL_MIN_RUB || amountRub > STEAM_REFILL_MAX_RUB) return null;
  return amountRub;
}

export const STEAM_REFILL_FEE_BASIS_POINTS = 500;
const BASIS_POINTS_DENOMINATOR = 10_000;

export function isSteamLogin(value: string): boolean {
  return /^[A-Za-z0-9_-]{3,64}$/.test(value) && !/^\d{17}$/.test(value);
}

export function steamRefillPaymentTerms(amountRub: number): { amountRubMinor: number; feeRubMinor: number; fiatAmountMinor: number } {
  const amountRubMinor = amountRub * 100;
  const feeRubMinor = Math.ceil((amountRubMinor * STEAM_REFILL_FEE_BASIS_POINTS) / BASIS_POINTS_DENOMINATOR);
  return {
    amountRubMinor,
    feeRubMinor,
    fiatAmountMinor: amountRubMinor + feeRubMinor,
  };
}
