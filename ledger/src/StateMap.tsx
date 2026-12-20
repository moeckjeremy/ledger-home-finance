// A map of the United States to choose a state from, an easier way to pick one's state
// than a long list. Tap a state, see its name, press the button. The small north-eastern
// states are hard to hit on a map, so they are also offered as buttons beside it.
import { useState } from 'react';
import { US_MAP } from './usmap';
import { t } from './i18n';

type State = { code: string; name: string; none?: boolean };
const SMALL = ['CT', 'DC', 'DE', 'MA', 'MD', 'NH', 'NJ', 'RI', 'VT'];

export function StateMap({ states, onPick }: { states: State[]; onPick: (code: string) => void }) {
  const [sel, setSel] = useState('');
  const [busy, setBusy] = useState(false);
  const by = new Map(states.map((s) => [s.code, s]));
  const chosen = by.get(sel);
  // On a phone the button that confirms the choice sits below the map, off the screen: bring it into view,
  // or a tap on a state looks as if it did nothing.
  const pick = (code: string) => { if (!by.has(code)) return; setSel(code); setTimeout(() => document.querySelector('.state-chosen')?.scrollIntoView({ block: 'center' }), 60); };
  return (
    <div className="state-map">
      <svg viewBox="0 0 975 610" role="group" aria-label={t('Map of the United States. Choose your state.')}>
        {Object.entries(US_MAP).map(([code, [d, x, y]]) => (
          <g key={code} className={`state ${sel === code ? 'on' : ''}`} role="button" tabIndex={0} aria-label={by.get(code)?.name ?? code} aria-pressed={sel === code}
            onClick={() => pick(code)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(code); } }}>
            <path d={d} />
            {!SMALL.includes(code) && <text x={x} y={y} textAnchor="middle" dominantBaseline="central">{code}</text>}
          </g>
        ))}
      </svg>
      <div className="state-small" aria-label={t('The smaller states')}>
        {SMALL.filter((c) => by.has(c)).map((c) => <button key={c} type="button" className={sel === c ? 'on' : ''} onClick={(e) => { pick(c); e.currentTarget.blur(); }}>{by.get(c)!.name}</button>)}
      </div>
      <div className="state-chosen" aria-live="polite">
        {chosen ? (
          <>
            <span><b>{chosen.name}</b>{chosen.none ? <small> {t('has no state income tax, so the estimate will be federal only.')}</small> : null}</span>
            <button type="button" className="primary" disabled={busy} onClick={() => { setBusy(true); onPick(chosen.code); }}>{t('Use {state}', { state: chosen.name })}</button>
          </>
        ) : <span className="sub">{t('Tap your state on the map.')}</span>}
      </div>
    </div>
  );
}
