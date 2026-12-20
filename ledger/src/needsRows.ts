import type { Go } from './go';
import { t } from './i18n.ts';

/**
 * What the amber dot is for, said in words (it was hard to find what the dot meant): one row per thing, from the
 * purchases the iPhone app holds (`ledgerApp.tap.held`) and the kinds of fault the app counted (`ledgerApp.notify.fix`:
 * "bank-again", "bank-stale", "bank-failed", "low"). Banks are named when Settings knows which (`banks`). Purchase
 * rows open the "Add the amount" pop-up; the others land on the place with "Show me". Pure, for tests/needsrows.test.mjs.
 */
export type HeldLike = { merchant?: string; choices?: unknown[] | null };
export type BankLike = { institution: string; state: string };
export type NeedsRow = { key: string; text: string; link: string; go?: Go; held?: boolean; seen?: boolean };

const BANKS: Go = { page: 'connections', fold: 'accounts', at: '[data-go="sync-bank-off"]' };
const named = (banks: BankLike[], state: string) => banks.filter((b) => b.state === state).map((b) => b.institution);

export function needsRows(held: HeldLike[], fix: string[], banks: BankLike[] = [], lowSeen = false): NeedsRow[] {
  const rows: NeedsRow[] = [];
  const amount = held.filter((h) => !h.choices?.length);
  const card = held.filter((h) => h.choices?.length);
  if (amount.length) {
    const shop = amount.every((h) => h.merchant);
    const text = amount.length === 1 ? (shop ? t('A purchase needs its amount.') : t('A purchase needs its details.'))
      : shop ? t('{n} purchases need their amount.', { n: amount.length }) : t('{n} purchases need their details.', { n: amount.length });
    rows.push({ key: 'held', held: true, link: t('Add it'), text });
  }
  if (card.length) rows.push({ key: 'card', held: true, link: t('Choose it'), text: card.length === 1 ? t('Choose the card for a purchase.') : t('Choose the card for {n} purchases.', { n: card.length }) });
  const kinds = new Set(fix);
  if (kinds.has('bank-again')) {
    const n = named(banks, 'again');
    rows.push({ key: 'bank-again', link: t('Show me'), go: BANKS, text: n.length === 1 ? t('{bank} needs you to sign in again.', { bank: n[0] }) : n.length > 1 ? t('{n} banks need you to sign in again.', { n: n.length }) : t('A bank needs you to sign in again.') });
  }
  if (kinds.has('bank-failed')) rows.push({ key: 'bank-failed', link: t('Show me'), go: BANKS, text: t("Bank updates aren't getting through.") });
  if (kinds.has('bank-stale')) {
    const n = named(banks, 'quiet');
    rows.push({ key: 'bank-stale', link: t('Show me'), go: BANKS, text: n.length === 1 ? t('{bank} has stopped updating.', { bank: n[0] }) : n.length > 1 ? t('{n} banks have stopped updating.', { n: n.length }) : t('A bank has stopped updating.') });
  }
  // Once looked at, the low-checking line stays here without its dot, so it can still be found.
  if (kinds.has('low') || lowSeen) rows.push({ key: 'low', link: t('Show me'), go: { page: 'dashboard', at: '#outlook' }, text: t('Checking may run low before payday.'), ...(kinds.has('low') ? {} : { seen: true }) });
  return rows.slice(0, 4);
}
