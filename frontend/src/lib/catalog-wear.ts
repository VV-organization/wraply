import type { GameId } from './games.ts';

const conditions: Record<string, string> = {
  FN: 'Прямо с завода',
  MW: 'Немного поношенное',
  FT: 'После полевых испытаний',
  WW: 'Поношенное',
  BS: 'Закалённое в боях',
};
const labels: Record<string, string> = {
  'Factory New': conditions.FN,
  'Minimal Wear': conditions.MW,
  'Field-Tested': conditions.FT,
  'Well-Worn': conditions.WW,
  'Battle-Scarred': conditions.BS,
  'Закаленное в боях': conditions.BS,
};

export function splitWear(game: GameId, title: string, code = '') {
  if (game !== 'cs2') return {title, condition: ''};
  const match = /\s*\(([^()]+)\)$/.exec(title);
  const suffix = match?.[1] ?? '';
  const label = Object.hasOwn(labels, suffix) ? labels[suffix] : Object.values(conditions).includes(suffix) ? suffix : '';
  return {
    title: label && match ? title.slice(0, match.index) : title,
    condition: Object.hasOwn(conditions, code) ? conditions[code] : label,
  };
}
