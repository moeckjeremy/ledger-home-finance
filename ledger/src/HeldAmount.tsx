import { useEffect, useState } from 'react';
import { api, cents } from './lib';
import { Modal, offerUndo } from './ui';
import { appTaps, deviceWord, inPhoneApp, tellApp } from './PhoneApp';
import { bankWillAdd, heldMatches, type Match } from './heldMatch';
import { t, locale, deviceLocale } from './i18n';

/**
 * "Add the amount" (2026-12-05): a tap to pay that reached the iPhone app without its amount is held by the app
 * (`Taps.Held`, never posted at $0), and the person is asked for it here: from the "A purchase needs its amount"
 * notification, or from Settings, Apple Pay and Siri. The amount goes back to the app, which sends the purchase
 * to Ledger the way every tap goes (/api/tap), so it lands on the account its card points to. A small pop-up
 * rather than the add form for that reason. Opened by the event `ledger-held`.
 */
type Held = { id: string; merchant: string; card: string; at: number; asked?: number; question?: string; amount?: string; choices?: { id: number; name: string; owner?: string }[] };

const when = (ms: number) => {
  const d = new Date(ms);
  return `${d.toLocaleDateString(deviceLocale(), { month: 'short', day: 'numeric' })}, ${d.toLocaleTimeString(deviceLocale(), { hour: 'numeric', minute: '2-digit' })}`;
};
const day = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString(deviceLocale(), { month: 'short', day: 'numeric' });
const what = (h: Held) => h.merchant || (h.card ? t('A purchase with your {card} card', { card: h.card.replace(/\s+card$/i, '') }) : t('A purchase'));

export function HeldAmount() {
  const [one, setOne] = useState<Held | null>(null);
  const [amount, setAmount] = useState('');
  const [shop, setShop] = useState('');
  const [matches, setMatches] = useState<Match[]>([]);
  const [err, setErr] = useState('');
  // With a bank connected, its download brings the purchase in on its own: the person may leave it to the bank
  // instead of typing the amount (a debit tap often arrives with nothing). Without one, nothing would bring it in, so
  // the choice isn't offered.
  const [bank, setBank] = useState(false);
  const [cardBank, setCardBank] = useState<boolean | null>(null);
  // Two cards of one name differ only in their digits: whose each one is, where "Whose is what" says and a name is
  // set. Asked only while "Which card is this?" is open.
  const [names, setNames] = useState<{ you?: string; spouse?: string }>({});
  const whose = (o?: string) => o === 'you' && names.you ? t("{name}'s", { name: names.you }) : o === 'spouse' && names.spouse ? t("{name}'s", { name: names.spouse }) : '';
  useEffect(() => {
    const open = () => {
      const list: Held[] = (appTaps() as any)?.held || [];
      setOne(list[0] || null); setAmount(''); setShop(''); setErr(''); setMatches([]);
    };
    addEventListener('ledger-held', open);
    // Ledger's answer can come back as a question (the account already has that amount that day): when the app puts
    // the purchase back with one, the pop-up opens on it by itself.
    const changed = () => {
      const asked = ((appTaps() as any)?.held || []).find((h: Held) => h.question);
      if (asked) setOne((now) => now || asked);
    };
    addEventListener('ledger-app-changed', changed);
    return () => { removeEventListener('ledger-held', open); removeEventListener('ledger-app-changed', changed); };
  }, []);
  useEffect(() => {
    if (!one) return;
    setCardBank(null);
    api<any>('/api/simplefin').then((s) => setBank(bankWillAdd(s))).catch(() => setBank(false));
    // The connection is the Ledger's, not the card's: a card whose account is kept by hand never comes in from the
    // bank, so the choice is not offered for it. A card the name doesn't settle keeps the choice (the person knows
    // their bank, and Undo is there), but the note on leaving it makes no promise.
    if (one.card) api<any>(`/api/taps/card-bank?card=${encodeURIComponent(one.card)}`).then((r) => setCardBank(r?.bank ?? null)).catch(() => setCardBank(null));
  }, [one?.id]);
  useEffect(() => {
    if (one?.choices?.some((c) => c.owner === 'you' || c.owner === 'spouse')) api<any>('/api/owners').then((o) => setNames(o?.names || {})).catch(() => { /* names left out */ });
  }, [one?.id]);
  // Is it in Ledger already? With its shop: that shop on the day or the next, from the bank or typed in. Without one:
  // a purchase typed in by hand that day or the next (src/heldMatch.ts).
  useEffect(() => {
    if (!one) return;
    setMatches([]);
    api<any[]>(one.merchant ? `/api/transactions?q=${encodeURIComponent(one.merchant)}` : '/api/transactions')
      .then((rows) => setMatches(heldMatches(one, rows))).catch(() => { /* no match shown */ });
  }, [one?.id]);
  if (!inPhoneApp() || !one) return null;
  const close = () => setOne(null);
  const next = () => setTimeout(() => dispatchEvent(new Event('ledger-held')), 400);   // another one waiting opens next
  const drop = (said: string) => {
    const item = one;
    tellApp({ type: 'held-drop', id: item.id });
    offerUndo(said, undefined, () => tellApp({ type: 'held-restore', item }));
    // The next one waiting is not opened here: its pop-up would sit over this Undo and catch the tap. The notice at the
    // top still says how many are left, with Add it.
    close();
  };
  const add = () => {
    // "12.34", "$12.34", "12,34" (a comma for the cents) and "1,234.56" are all understood; never 0 or less.
    const typed = amount.replace(/[$\s]/g, '');
    const n = Number(/^\d+,\d{1,2}$/.test(typed) ? typed.replace(',', '.') : typed.replace(/,/g, ''));
    if (!(n > 0) || n > 20000) return setErr(t('Type the amount you paid.'));
    tellApp({ type: 'held-amount', id: one.id, amount: n, ...(!one.merchant && shop.trim() ? { merchant: shop.trim() } : {}) });
    offerUndo(t('Saved.'));   // the app sends it at once, or keeps it until Ledger can be reached
    close(); next();
  };
  // "Which card is this?" (2026-12-05): two accounts fit the Wallet card's name (two cards of one name in a shared
  // Ledger). The answer goes to the app, which remembers it for that card on this phone and sends the purchase.
  if (one.choices?.length) return (
    <Modal title={t('Which card is this?')} onClose={close}>
      <div className="held-amount" data-go="held-card">
        <p className="held-what"><b>{what(one)}</b>{one.amount ? <> · {cents(Number(one.amount))}</> : null} · {when(one.at)}</p>
        <div className="held-choices">
          {one.choices.map((c) => <button type="button" key={c.id} onClick={() => { tellApp({ type: 'held-card', id: one.id, account: c.id }); offerUndo(t('Saved.')); close(); next(); }}>{c.name}{whose(c.owner) && <small>{whose(c.owner)}</small>}</button>)}
        </div>
        <p className="sub"><small>{t('Ledger remembers your answer for this card on this {device}.', { device: deviceWord() })}</small></p>
        <p className="held-quiet"><button type="button" className="link" onClick={() => drop(t('Removed the waiting purchase.'))}>{t('Not a purchase')}</button></p>
      </div>
    </Modal>
  );
  if (one.question && one.asked) return (
    <Modal title={t('Add the amount')} onClose={close}>
      <div className="held-amount" data-go="held-asked">
        <p className="held-what"><b>{what(one)}</b> · {when(one.at)}</p>
        <p>{one.question}</p>
        <div className="add-actions">
          <button type="button" className="primary" onClick={() => { tellApp({ type: 'held-amount', id: one.id, amount: one.asked, force: true }); offerUndo(t('Saved.')); close(); next(); }}>{t('Yes, add it too')}</button>
          <button type="button" onClick={() => drop(t('Kept the one already in Ledger.'))}>{t("No, it's the same one")}</button>
        </div>
      </div>
    </Modal>
  );
  // A tap that came with no shop either asks for both.
  return (
    <Modal title={one.merchant ? t('Add the amount') : t('Add the details')} onClose={close}>
      <div className="held-amount" data-go="held-amount">
        <p className="held-what"><b>{what(one)}</b> · {when(one.at)}</p>
        <label className="field held-box"><span>{t('Amount')}</span>
          <input type="text" inputMode="decimal" autoComplete="off" placeholder="0.00" value={amount} autoFocus onChange={(e) => { setAmount(e.target.value); setErr(''); }} />
        </label>
        {/* A tap whose bank gave Wallet no shop (an empty run on a proven phone comes with nothing): asked too, optional. */}
        {!one.merchant && (
          <label className="field held-box"><span>{t('Shop (optional)')}</span>
            <input type="text" autoComplete="off" maxLength={80} value={shop} onChange={(e) => setShop(e.target.value)} />
          </label>
        )}
        {!(appTaps() as any)?.on && <p className="sub over">{t('Ledger\'s “Apple Pay and Siri” setting is off on this {device}, so this waits until you turn it on.', { device: deviceWord() })}</p>}
        {err && <p className="error" role="alert">{err}</p>}
        <div className="add-actions">
          <button type="button" className="primary" onClick={add}>{t('Add it')}</button>
        </div>
        {matches.length === 1 && (
          <div className="held-match">
            <p className="sub">{one.merchant ? t('Already in Ledger: {amount} on {day}.', { amount: cents(matches[0].amount), day: day(matches[0].date) }) : t('Already in Ledger: {name}, {amount} on {day}.', { name: matches[0].name, amount: cents(matches[0].amount), day: day(matches[0].date) })}</p>
            <button type="button" onClick={() => drop(t('Kept the one already in Ledger.'))}>{t("That's the same one")}</button>
          </div>
        )}
        {/* No shop came, and more than one purchase was typed in that day or the next: the person picks it. */}
        {matches.length > 1 && (
          <div className="held-match">
            <p className="sub">{t('Already in Ledger? Choose it:')}</p>
            <div className="held-choices">
              {matches.map((m, i) => <button type="button" key={i} onClick={() => drop(t('Kept the one already in Ledger.'))}>{m.name}<small>{cents(m.amount)} · {day(m.date)}</small></button>)}
            </div>
          </div>
        )}
        {bank && cardBank !== false && <p className="held-quiet"><button type="button" className="link" data-go="held-bank" onClick={() => drop(cardBank ? t('Left for your bank. It comes in with the next bank update.') : t('Left for your bank.'))}>{t('Ignore, my bank will add it')}</button></p>}
        <p className="held-quiet"><button type="button" className="link" onClick={() => drop(t('Removed the waiting purchase.'))}>{t('Not a purchase')}</button></p>
      </div>
    </Modal>
  );
}
