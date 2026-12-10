import type { Go } from './go';

/**
 * What the amber dot is for, said in words (his "had to hunt it down", 2026-12-05): one row per thing, from the
 * purchases the iPhone app holds (`ledgerApp.tap.held`) and the kinds of fault the app counted (`ledgerApp.notify.fix`:
 * "bank-again", "bank-stale", "bank-failed", "low"). Banks are named when Settings knows which (`banks`). Purchase
 * rows open the "Add the amount" pop-up; the others land on the place with "Show me". Wording by the designer and
 * marketing. Pure, for tests/needsrows.test.mjs.
 */
export type HeldLike = { merchant?: string; choices?: unknown[] | null };
export type BankLike = { institution: string; state: string };
export type NeedsRow = { key: string; text: string; link: string; go?: Go; held?: boolean };

const BANKS: Go = { page: 'connections', fold: 'accounts', at: '[data-go="sync-bank-off"]' };
const named = (banks: BankLike[], state: string) => banks.filter((b) => b.state === state).map((b) => b.institution);

export function needsRows(held: HeldLike[], fix: string[], banks: BankLike[] = []): NeedsRow[] {
  const rows: NeedsRow[] = [];
  const amount = held.filter((h) => !h.choices?.length);
  const card = held.filter((h) => h.choices?.length);
  if (amount.length) {
    const what = amount.every((h) => h.merchant) ? 'amount' : 'details';
    rows.push({ key: 'held', held: true, link: 'Add it', text: amount.length === 1 ? `A purchase needs its ${what}.` : `${amount.length} purchases need their ${what}.` });
  }
  if (card.length) rows.push({ key: 'card', held: true, link: 'Choose it', text: card.length === 1 ? 'Choose the card for a purchase.' : `Choose the card for ${card.length} purchases.` });
  const kinds = new Set(fix);
  if (kinds.has('bank-again')) {
    const n = named(banks, 'again');
    rows.push({ key: 'bank-again', link: 'Show me', go: BANKS, text: n.length === 1 ? `${n[0]} needs you to sign in again.` : n.length > 1 ? `${n.length} banks need you to sign in again.` : 'A bank needs you to sign in again.' });
  }
  if (kinds.has('bank-failed')) rows.push({ key: 'bank-failed', link: 'Show me', go: BANKS, text: "Bank updates aren't getting through." });
  if (kinds.has('bank-stale')) {
    const n = named(banks, 'quiet');
    rows.push({ key: 'bank-stale', link: 'Show me', go: BANKS, text: n.length === 1 ? `${n[0]} has stopped updating.` : n.length > 1 ? `${n.length} banks have stopped updating.` : 'A bank has stopped updating.' });
  }
  if (kinds.has('low')) rows.push({ key: 'low', link: 'Show me', go: { page: 'dashboard', at: '#outlook' }, text: 'Checking may run low before payday.' });
  return rows.slice(0, 4);
}
