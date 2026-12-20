// A claimed purchase's kind of cost, as chips (2026-12-07, server/gigreport.js): Equipment, Meals, Supplies, Fees and
// dues, Other. Nothing is picked until the household picks one; the expense report lists those as Other. Shown in
// a claimed purchase's fine print on a computer, and in a small window from its sheet on a phone: chips, wrapping
// rather than shrinking.
import { useState } from 'react';
import { api, cents } from './lib';
import { Modal } from './ui';
import { t } from './i18n';

export const COST_KINDS: [string, string][] = [['equipment', t('Equipment')], ['meals', t('Meals')], ['supplies', t('Supplies')], ['fees', t('Fees and dues')], ['other', t('Other')]];
export const kindLabel = (k?: string | null) => COST_KINDS.find(([id]) => id === k)?.[1] || '';
export const MEALS_NOTE = t('Work meals are often only partly deductible. Set the share in the % box, and ask a tax preparer.');
export const MEALS_WINDOW_NOTE = t('Work meals are often only partly deductible. Set the share above, and ask a tax preparer.');

export function KindChips({ t: tx, onDone }: { t: any; onDone: (kind: string | null) => void }) {
  const [busy, setBusy] = useState(false);
  const pick = async (k: string) => {
    const next = tx.cost_kind === k ? null : k;
    setBusy(true);
    try { await api(`/api/transactions/${tx.id}/gig-claim`, { method: 'PATCH', body: { kind: next } }); onDone(next); } finally { setBusy(false); }
  };
  return (
    <span className="cost-kinds" role="group" aria-label={t('Kind of cost for {shop}', { shop: tx.merchant })}>
      {COST_KINDS.map(([id, label]) => (
        <button key={id} type="button" className={`chip ${tx.cost_kind === id ? 'on' : ''}`} aria-pressed={tx.cost_kind === id} disabled={busy} onClick={() => pick(id)}>{label}</button>
      ))}
    </span>
  );
}

/** On a phone: the same chips in a small window, opened from the purchase's sheet. Picking a kind closes it, except
 * Meals, which keeps it open with the share to claim right there. */
export function KindWindow({ t: tx, onClose, onDone }: { t: any; onClose: () => void; onDone: () => void }) {
  const [kind, setKind] = useState<string | null>(tx.cost_kind ?? null);
  const [pct, setPct] = useState(String(tx.deduct_pct || 100));
  const [err, setErr] = useState('');
  const saveShare = async () => {
    const v = Number(pct);
    if (!(v > 0 && v <= 100)) { setErr(t('Enter a share from 1 to 100.')); return; }
    setErr('');
    try {
      if (v !== tx.deduct_pct) await api('/api/transactions/deduct', { method: 'POST', body: { id: tx.id, pct: v, kind: tx.deduct_kind || 'vipkid', gig: tx.gig_id ?? null } });
      onDone(); onClose();
    } catch (e: any) { setErr(e.message); }
  };
  return (
    <Modal title={t('Kind of cost')} onClose={onClose}>
      <div className="kind-window">
        <p className="sub first">{t('{shop}: what kind of cost it was, for the expense report.', { shop: tx.merchant })}</p>
        <KindChips t={{ ...tx, cost_kind: kind }} onDone={(k) => { setKind(k); onDone(); if (k !== 'meals') onClose(); }} />
        {kind === 'meals' && (
          <>
            <label className="field kind-share"><span>{t('Share to claim')}</span>
              <span className="pct-box"><input type="number" inputMode="decimal" min="1" max="100" value={pct} aria-label={t('Share of {shop} to claim, in percent', { shop: tx.merchant })} onChange={(e) => setPct(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && saveShare()} />%{Number(pct) > 0 && Number(pct) <= 100 && <span className="share-money"> · {t('{part} of {whole}', { part: cents(Math.round(Math.abs(tx.amount) * Number(pct)) / 100), whole: cents(Math.abs(tx.amount)) })}</span>}</span>
            </label>
            <p className="sub"><small>{MEALS_WINDOW_NOTE}</small></p>
            {err && <p className="error" role="alert">{err}</p>}
            <button type="button" className="primary" onClick={saveShare}>{t('Done')}</button>
          </>
        )}
      </div>
    </Modal>
  );
}
