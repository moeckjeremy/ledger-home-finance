// "Log miles" (2026-12-07, server/gigreport.js): a short form from the + menu, and from the expense report on Taxes.
// The gig (the last one used is remembered on this device), the date (today), the miles, "Round trip (doubles the
// miles)", and an optional "What for". Miles are not purchases: they touch no budget or spending total. Opened
// anywhere by the event 'ledger-miles' (window.ledgerGo('miles') in src/base.ts).
import { useState } from 'react';
import { api, useGig } from './lib';
import { Modal } from './ui';
import { t } from './i18n';

const LAST = 'ledger-miles-gig';
const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

export function MilesForm({ onClose, onSaved }: { onClose: () => void; onSaved?: () => void }) {
  const gig = useGig();
  const gigs: { id: number | null; name: string }[] = gig.on ? [{ id: null, name: gig.name }, ...(gig.extras || []).map((x: any) => ({ id: x.id, name: x.name }))] : [];
  const [which, setWhich] = useState(() => { try { return localStorage.getItem(LAST) || ''; } catch { return ''; } });
  const [date, setDate] = useState(todayIso());
  const [miles, setMiles] = useState('');
  const [round, setRound] = useState(false);
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const chosen = gigs.some((g) => String(g.id ?? '') === which) ? which : '';
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr('');
    try {
      await api('/api/gig-miles', { method: 'POST', body: { gig: chosen ? Number(chosen) : null, date, miles: Number(miles), round, note } });
      try { localStorage.setItem(LAST, chosen); } catch { /* private window */ }
      dispatchEvent(new Event('ledger-refresh'));
      onSaved?.(); onClose();
    } catch (e2: any) { setErr(e2.message); }
    setBusy(false);
  };
  return (
    <Modal title={t('Log miles')} onClose={onClose}>
      <form className="miles-form" onSubmit={save} noValidate>
        {gigs.length > 1 && (
          <label className="field"><span>{t('Gig')}</span>
            <select value={chosen} onChange={(e) => setWhich(e.target.value)}>
              {gigs.map((g) => <option key={g.id ?? 0} value={String(g.id ?? '')}>{g.name}</option>)}
            </select>
          </label>
        )}
        <label className="field"><span>{t('Date')}</span><input type="date" value={date} max={todayIso()} onChange={(e) => setDate(e.target.value)} /></label>
        <label className="field"><span>{t('Miles')}</span><input type="number" inputMode="decimal" min="0" step="0.1" value={miles} autoFocus onChange={(e) => setMiles(e.target.value)} /></label>
        <label className="check"><input type="checkbox" checked={round} onChange={(e) => setRound(e.target.checked)} /> {t('Round trip (doubles the miles)')}</label>
        <label className="field"><span>{t('What for (optional)')}</span><input value={note} maxLength={200} placeholder={t('For example, game at Lincoln High')} onChange={(e) => setNote(e.target.value)} /></label>
        {err && <p className="error" role="alert">{err}</p>}
        <button type="submit" className="primary" disabled={busy || !(Number(miles) > 0)}>{t('Save miles')}</button>
      </form>
    </Modal>
  );
}
