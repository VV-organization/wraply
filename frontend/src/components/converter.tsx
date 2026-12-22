'use client';

import {useState} from 'react';
import {parseAmount, wrapsToRub, rubToWraps, inputAmount} from '@/lib/money';
import {useHydrated} from '@/lib/use-hydrated';

export function Converter() {
  const hydrated = useHydrated();
  const [rub, setRub] = useState('1 800');
  const [wraps, setWraps] = useState('1 000');
  const [error, setError] = useState(false);

  function change(value: string, type: 'rub' | 'wraps') {
    const update = type === 'rub' ? setRub : setWraps;
    const other = type === 'rub' ? setWraps : setRub;
    update(value);
    if (!value) {
      other('');
      setError(false);
      return;
    }
    const n = parseAmount(value);
    setError(n === null);
    other(n === null ? '' : inputAmount(type === 'rub' ? rubToWraps(n) : wrapsToRub(n)));
  }

  return <section className="converter section" aria-labelledby="converter-title">
    <div className="converter-heading">
      <h2 id="converter-title">Конвертер Wraps</h2>
      <p>Введите сумму в рублях или Wraps.</p>
    </div>
    <div className="converter-equation">
      <label>
        <input aria-label="Рубли" disabled={!hydrated} value={rub} inputMode="decimal" maxLength={12}
          onChange={e => change(e.target.value, 'rub')} aria-invalid={error}/>
        <span>рублей</span>
      </label>
      <span className="equation-equals" aria-hidden="true">=</span>
      <label>
        <input aria-label="Wraps" disabled={!hydrated} value={wraps} inputMode="decimal" maxLength={12}
          onChange={e => change(e.target.value, 'wraps')} aria-invalid={error}/>
        <span>Wraps</span>
      </label>
    </div>
    <div className="converter-rule"><span>Фиксированный курс</span><strong>1 Wraps = 1,8 ₽</strong></div>
    {error && <p className="form-message" role="status">Введите сумму до двух знаков после запятой.</p>}
  </section>;
}
