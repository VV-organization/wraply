import { expect, it } from 'vitest';
import { rubToWrapsMinor, wrapsToRubReferenceMinor, topUpFiatMinor, sumWrapsMinor, MAX_MONEY_MINOR } from './wraps';

it('rounds rational conversions once including order totals', () => {
  expect(wrapsToRubReferenceMinor(100)).toBe(180);
  expect(rubToWrapsMinor(180)).toBe(100);
  expect(rubToWrapsMinor(5)).toBe(3);
  expect(rubToWrapsMinor(1000)).toBe(556);
  expect(wrapsToRubReferenceMinor(sumWrapsMinor([1, 1]))).toBe(4);
  expect(wrapsToRubReferenceMinor(3_782_378_348)).toBe(6_808_281_026);
});
it('accepts fractional Wraps from the minimum and enforces the bound', () => {
  expect(topUpFiatMinor(556)).toBe(1001);
  expect(topUpFiatMinor(557)).toBe(1003);
  for (const value of [555, 1_000_000_000, 1.1, Infinity, NaN, MAX_MONEY_MINOR + 1]) {
    expect(() => topUpFiatMinor(value)).toThrow();
  }
  expect(() => sumWrapsMinor([MAX_MONEY_MINOR, 1])).toThrow();
});
