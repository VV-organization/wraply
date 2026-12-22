/** Integer hundredths of Wraps and RUB. Round once at the transaction boundary. */
export const WRAPS_RATE = { fiatMinor: 180, coinMinor: 100 } as const;
export const WALLET_TOP_UP = {
  minimumCoinMinor: 556, // First cent of Wraps worth at least 10 RUB.
  maximumCoinMinor: 999_999_999,
  stepCoinMinor: 1,
} as const;
export const MAX_MONEY_MINOR = 999_999_999_999;

function minor(value: number): bigint {
  if (!Number.isSafeInteger(value) || value < 0 || value > MAX_MONEY_MINOR) {
    throw new RangeError('MONEY_AMOUNT_INVALID');
  }
  return BigInt(value);
}
function bounded(value: bigint): number {
  if (value > BigInt(MAX_MONEY_MINOR)) throw new RangeError('MONEY_AMOUNT_OVERFLOW');
  return Number(value);
}
function convert(value: number, numerator: number, denominator: number): number {
  const divisor = BigInt(denominator);
  return bounded((minor(value) * BigInt(numerator) + divisor / 2n) / divisor);
}
export function rubToWrapsMinor(rubMinor: number): number {
  return convert(rubMinor, WRAPS_RATE.coinMinor, WRAPS_RATE.fiatMinor);
}
export function wrapsToRubReferenceMinor(wrapsMinor: number): number {
  return convert(wrapsMinor, WRAPS_RATE.fiatMinor, WRAPS_RATE.coinMinor);
}
export function topUpFiatMinor(wrapsMinor: number): number {
  if (wrapsMinor < WALLET_TOP_UP.minimumCoinMinor || wrapsMinor > WALLET_TOP_UP.maximumCoinMinor) {
    throw new RangeError('TOP_UP_AMOUNT_INVALID');
  }
  return wrapsToRubReferenceMinor(wrapsMinor);
}
export function sumWrapsMinor(amounts: readonly number[]): number {
  return bounded(amounts.reduce((total, value) => total + minor(value), 0n));
}
