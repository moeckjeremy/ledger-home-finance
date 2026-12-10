// A claimed purchase's kind of cost, as chips (2026-12-07, server/gigreport.js): Equipment, Meals, Supplies, Fees and
// dues, Other. Nothing is picked until the household picks one; the expense report lists those as Other. Shown in
// a claimed purchase's fine print on a computer, and in a small window from its sheet on a phone. Design: the
// designer's (chips, wrapping rather than shrinking); wording: marketing's.
import { useState } from 'react';
import { api, cents } from './lib';
import { Modal } from './ui';

export const COST_KINDS: [string, string][] = [['equipment', 'Equipment'], ['meals', 'Meals'], ['supplies', 'Supplies'], ['fees', 'Fees and dues'], ['other', 'Other']];
export const kindLabel = (k?: string | null) => COST_KINDS.find(([id]) => id === k)?.[1] || '';
export const MEALS_NOTE = 'Work meals are often only partly deductible. Set the share in the % box, and ask a tax preparer.';
export const MEALS_WINDOW_NOTE = 'Work meals are often only partly deductible. Set the share above, and ask a tax preparer.';

export function KindChips({ t, onDone }: { t: any; onDone: (kind: string | null) => void }) {
  const [busy, setBusy] = useState(false);
  const pick = async (k: string) => {
    const next = t.cost_kind === k ? null : k;
    setBusy(true);
    try { await api(`/api/transactions/${t.id}/gig-claim`, { method: 'PATCH', body: { kind: next } }); onDone(next); } finally { setBusy(false); }
  };
  return (
    <span className="cost-kinds" role="group" aria-label={`Kind of cost for ${t.merchant}`}>
      {COST_KINDS.map(([id, label]) => (
        <button key={id} type="button" className={`chip ${t.cost_kind === id ? 'on' : ''}`} aria-pressed={t.cost_kind === id} disabled={busy} onClick={() => pick(id)}>{label}</button>
      ))}
    </span>
  );
}

/** On a phone: the same chips in a small window, opened from the purchase's sheet. Picking a kind closes it, except
 * Meals, which keeps it open with the share to claim right there (the designer's fix, 2026-12-07: a share in one step). */
export function KindWindow({ t, onClose, onDone }: { t: any; onClose: () => void; onDone: () => void }) {
  const [kind, setKind] = useState<string | null>(t.cost_kind ?? null);
  const [pct, setPct] = useState(String(t.deduct_pct || 100));
  const [err, setErr] = useState('');
  const saveShare = async () => {
    const v = Number(pct);
    if (!(v > 0 && v <= 100)) { setErr('Enter a share from 1 to 100.'); return; }
    setErr('');
    try {
      if (v !== t.deduct_pct) await api('/api/transactions/deduct', { method: 'POST', body: { id: t.id, pct: v, kind: t.deduct_kind || 'vipkid', gig: t.gig_id ?? null } });
      onDone(); onClose();
    } catch (e: any) { setErr(e.message); }
  };
  return (
    <Modal title="Kind of cost" onClose={onClose}>
      <div className="kind-window">
        <p className="sub first">{t.merchant}: what kind of cost it was, for the expense report.</p>
        <KindChips t={{ ...t, cost_kind: kind }} onDone={(k) => { setKind(k); onDone(); if (k !== 'meals') onClose(); }} />
        {kind === 'meals' && (
          <>
            <label className="field kind-share"><span>Share to claim</span>
              <span className="pct-box"><input type="number" inputMode="decimal" min="1" max="100" value={pct} aria-label={`Share of ${t.merchant} to claim, in percent`} onChange={(e) => setPct(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && saveShare()} />%{Number(pct) > 0 && Number(pct) <= 100 && <span className="share-money"> · {cents(Math.round(Math.abs(t.amount) * Number(pct)) / 100)} of {cents(Math.abs(t.amount))}</span>}</span>
            </label>
            <p className="sub"><small>{MEALS_WINDOW_NOTE}</small></p>
            {err && <p className="error" role="alert">{err}</p>}
            <button type="button" className="primary" onClick={saveShare}>Done</button>
          </>
        )}
      </div>
    </Modal>
  );
}
