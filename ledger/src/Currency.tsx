// Choosing the household's currency (server/money.js): Settings, "Currency", and the setup guide's first
// step. It changes how every amount is written, on every device, in emails and in what the AI is told.
// Nothing is converted.
import { Tuck } from './ui';
import { useState } from 'react';
import { api, forgetLoaded, setCurrency, useData } from './lib';
import { t, lang, locale } from './i18n';

// A currency's name in the chosen language, from the browser's own list; English keeps the names it always had.
const nameOf = (c: { code: string; name: string }) => {
  if (lang() === 'en') return c.name;
  try { const n = new Intl.DisplayNames([locale()], { type: 'currency' }).of(c.code); return n ? n.charAt(0).toUpperCase() + n.slice(1) : c.name; } catch { return c.name; }
};

export function CurrencyPick({ reload = false, label }: { reload?: boolean; label?: string }) {
  const { data, reload: again } = useData<{ currency: string; list: { code: string; name: string }[] }>('/api/currencies');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  if (!data) return null;
  const pick = async (code: string) => {
    setBusy(true); setErr('');
    try {
      await api('/api/settings', { method: 'PUT', body: { currency: code, currency_locale: navigator.language || '' } });
      setCurrency(code);
      forgetLoaded();
      // Every figure on screen was drawn in the old currency: the page is drawn again from scratch.
      if (reload) { location.reload(); return; }
      again();
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };
  return (
    <>
      <label className="field currency-pick" data-go="currency"><span>{label ?? t('Currency')}</span>
        <select value={data.currency} disabled={busy} onChange={(e) => pick(e.target.value)}>
          {data.list.map((c) => <option key={c.code} value={c.code}>{nameOf(c)} ({c.code})</option>)}
        </select>
      </label>
      {err && <p className="error" role="alert">{err}</p>}
    </>
  );
}

export function CurrencySettings() {
  return (
    <section className="card">
      <p className="sub first">{t("The money your household uses. Display only: amounts aren't converted.")}</p>
      <CurrencyPick reload />
      <p className="sub">{t('Bank sync through SimpleFIN covers banks in the United States and Canada, and the tax estimate covers the United States only.')}</p>
      <Tuck q={t('More about currencies')}>{t("Every amount is written with the currency's symbol: here, in the summary email and in what the AI features are told. Everything in a household is in one currency. Amounts are typed with a point for the decimals, such as 12.50. Outside the United States and Canada, add purchases by hand, from a receipt, or from a bank's file.")}</Tuck>
    </section>
  );
}
