// Every change a device notes for its replay (server/localmark.js), and every place in it that names a record by number.
// A Ledger kept in an app makes the household's unsent changes again on a newer copy from another device, where a
// record may have another number, or a number may now belong to another record. A change is made again only when every
// number in it can be pointed at the right record, so each route says here where its numbers are and what it makes. A
// route that changes something and isn't listed is never made again: it is held and shown as not kept.
// tests/replayroutes.test.mjs walks the routes the server registers and fails on any that isn't listed.
//
// Each entry, keyed by method and address as the server registers it:
//   path   the address's named parts that are record numbers: { id: 'transactions!' }
//   body   the places in what was sent: 'a', 'a.b' (inside an object), 'a[]' (a list of numbers), 'a[].b' (in each of
//          a list of objects): { category_id: 'categories', 'items[].id': 'transactions!' }
//   query  the same for the part after "?"
//   makes  the kinds of record it can add (for a list noted before changes carried the highest numbers)
//   id     the kind of record whose new number it answers with, as `id`
// A kind ending in "!" is the record the change is about: it is made again only if that record is still as the person
// saw it. Without "!" the record is only pointed at, and needs only to be the same thing ("Groceries", "Checking").
// " csv" after a kind: the number is in a comma list in a string ("3,5"). 0 and empty mean none, and stay as they are.
// `hold`: never made again on another copy, for the reason given (it acts outside the Ledger, or on something only
// this device has), and shown as not kept.
// `removes`: whether the change takes away a record or an entry the household made (a row, a saved key, password or
// connection, a set of entries), by DELETE or as part of another change; a function of what was sent when that decides
// it (an empty link takes the link away). Choices switched on or off, and a value replaced where it stands, are edits.
// A removal is never made again on another copy: it is held, and the page lists it as still there to remove again
// (server/localmark.js). Every route that isn't held must say, so a new one can't be left out by default.
export const ROUTES = {
  'PUT /ai/private': {body:{'ids[]':'categories'},makes:['settings'],removes:false},
  'PUT /ai/models': {makes:['settings'],removes:false},
  'PUT /ai/included': {makes:['settings'],removes:false},
  'POST /ai/resume': {makes:['settings'],removes:false},
  'PUT /alerts': {makes:['settings'],removes:false},
  'PUT /allowance': {makes:['kid_entries','kids','settings'],removes:false},
  'POST /allowance/kids': {makes:['kid_entries','kids'],removes:false},
  'PATCH /allowance/kids/:id': {path:{id:'kids!'},makes:['kid_entries','kids'],removes:false},
  'DELETE /allowance/kids/:id': {path:{id:'kids!'},makes:['kid_entries','kids'],removes:true},
  'POST /allowance/kids/:id/entries': {path:{id:'kids'},makes:['kid_entries','kids'],removes:false},
  'DELETE /allowance/entries/:id': {path:{id:'kid_entries!'},makes:['kid_entries','kids'],removes:true},
  'PUT /budget-plan': {body:{category_id:'categories'},makes:['budget_plan'],removes:false},
  'DELETE /budget-plan': {removes:true},
  'POST /card-credits': {body:{account_id:'accounts'},makes:['card_credits'],id:'card_credits',removes:false},
  'PATCH /card-credits/:id': {path:{id:'card_credits!'},removes:false},
  'DELETE /card-credits/:id': {path:{id:'card_credits!'},removes:true},
  'POST /card-credits/:id/quiet': {path:{id:'card_credits!'},removes:false},
  'POST /card-credits/:id/not': {path:{id:'card_credits'},body:{transaction_id:'transactions!'},makes:['card_credit_not'],removes:(b) => !!b?.undo},
  'PUT /accounts/:id/annual-fee': {path:{id:'accounts!'},removes:false},
  'PUT /cashflow/amount': {makes:['outlook_amounts','outlook_dates'],removes:(b) => (b?.to !== undefined && (b.to === null || b.to === '' || b.to === b.date)) || b?.amount === null || b?.amount === '' || (b?.amount === undefined && b?.to === undefined)},
  'POST /cashflow/pending': {body:{account_id:'accounts'},makes:['transactions','tx_seq'],removes:false},
  'POST /categories/suggest/apply': {body:{'items[].category_id':'categories'},makes:['rules'],removes:false},
  'POST /cfo/act': { hold: "a proposal kept only in this device's memory" },
  // A planned change to a payday names it by number; one to a bill names the bill by its name, and its `id` means nothing.
  'POST /changes': {body: (b) => (b?.kind === 'pay' ? { id: 'pay_schedules' } : {}), makes: ['planned_changes'],removes:false},
  'DELETE /changes/:id': {path:{id:'planned_changes!'},removes:true},
  'POST /deposits/review': {body:{'ids[]':'transactions!'},makes:['categories'],removes:false},
  'POST /transactions/:id/income': {path:{id:'transactions!'},removes:false},
  'PUT /accounts/:id/depreciate': {path:{id:'accounts!'},removes:false},
  'POST /errors': {makes:['error_log'],removes:false},
  'DELETE /errors': {removes:true},
  'PUT /family/open': { hold: 'a family copy or the demo, kept on the server' },
  'POST /family/requests/:id/:answer': { hold: 'a family copy or the demo, kept on the server' },
  'POST /family/reports/:id': { hold: 'a family copy or the demo, kept on the server' },
  'POST /family/copies/:name/emails': { hold: 'a family copy or the demo, kept on the server' },
  'POST /family/copies/:name/ai': { hold: 'a family copy or the demo, kept on the server' },
  'POST /family/copies/:name/reset': { hold: 'a family copy or the demo, kept on the server' },
  'POST /feedback': {makes:['feedback'],removes:false},
  'PUT /fly/token': { hold: 'a family copy or the demo, kept on the server' },
  'DELETE /fly/token': { hold: 'a family copy or the demo, kept on the server' },
  'POST /fly/refresh': { hold: 'a family copy or the demo, kept on the server' },
  'PATCH /gigs/:id': {path:{id:'extra_gigs!'},removes:false},
  'DELETE /gigs/:id': {path:{id:'extra_gigs!'},removes:true},
  'PUT /gig': {makes:['categories','extra_gigs','gig_jobs','settings','transactions'],removes:false},
  'PUT /gig/more': {makes:['extra_gigs','gig_jobs','settings','transactions'],removes:false},
  'POST /gigs': {makes:['categories','extra_gigs'],removes:false},
  'PUT /gig/pay': {body:{gig:'extra_gigs'},makes:['extra_gigs','gig_jobs','gig_pay','gig_seen','gig_sessions','transactions'],removes:(b) => b?.calendar === '' || b?.haCalendar === ''},
  'POST /gig/pay/sync': { hold: "a call to another service" },
  'POST /gig/jobs': {body:{gig:'extra_gigs'},makes:['extra_gigs','gig_jobs','gig_seen','transactions'],removes:false},
  'PATCH /gig/jobs/:id': {path:{id:'gig_jobs!'},makes:['extra_gigs','gig_jobs','gig_seen','transactions'],removes:false},
  'DELETE /gig/jobs/:id': {path:{id:'gig_jobs!'},makes:['extra_gigs','gig_jobs','gig_seen','transactions'],removes:true},
  'POST /gig/jobs/match': {body:{tx:'transactions!',job:'gig_jobs!'},makes:['extra_gigs','gig_jobs','gig_seen','transactions'],removes:false},
  'PATCH /transactions/:id/gig-claim': {path:{id:'transactions!'},body:{gig:'extra_gigs'},removes:false},
  'POST /gig-miles': {body:{gig:'extra_gigs'},makes:['gig_miles'],id:'gig_miles',removes:false},
  'DELETE /gig-miles/:id': {path:{id:'gig_miles!'},removes:true},
  'PUT /gig-miles/rate': {makes:['settings'],removes:false},
  'PUT /gig-miles/estimate': {makes:['settings'],removes:false},
  'POST /glance/keys': { hold: "a new key shown once" },
  'DELETE /glance/keys/:id': {path:{id:'glance_keys!'},removes:true},
  'PATCH /goals/:id': {path:{id:'goals!'},body:{account_id:'accounts'},removes:false},
  'POST /goals/:id/move': {path:{id:'goals!'},removes:false},
  'DELETE /goals/:id': {path:{id:'goals!'},removes:true},
  'POST /goals': {body:{account_id:'accounts'},makes:['goals'],removes:false},
  'PUT /ai/ha': {makes:['settings'],removes:false},
  'PUT /ha/sensors': {makes:['settings'],removes:false},
  'PUT /ai/names': {removes:false},
  'POST /highlight/ignore': {makes:['settings'],removes:false},
  'PUT /highlight': {makes:['settings'],removes:(b) => !!b?.forget},
  'PATCH /holdings/:id': {path:{id:'holdings!'},makes:['balance_history'],figures:{'*':['shares','value']},removes:false},
  'DELETE /holdings/:id': {path:{id:'holdings!'},makes:['balance_history'],removes:true},
  'POST /investments/:account/holdings': {path:{account:'accounts'},makes:['accounts','balance_history','holdings'],id:'holdings',removes:false},
  'PUT /home-value/key': {makes:['settings'],removes:false},
  'DELETE /home-value/key': {makes:['settings'],removes:true},
  'PUT /accounts/:id/value-auto': {path:{id:'accounts!'},makes:['balance_history','settings'],removes:false},
  'POST /accounts/:id/value-check': { hold: "a call to another service" },
  'PUT /tax/on': {makes:['tax_docs'],removes:false},
  'POST /deductions': {makes:['deductions'],id:'deductions',removes:false},
  'DELETE /deductions/:id': {path:{id:'deductions!'},removes:true},
  'PUT /debts/order': {body:{'ids[]':'accounts!'},makes:['accounts'],removes:false},
  'POST /debts/:id/move': {path:{id:'accounts!'},makes:['accounts'],removes:false},
  'POST /accounts': {makes:['accounts','balance_history'],id:'accounts',removes:false},
  'PATCH /accounts/:id': {path:{id:'accounts!'},makes:['balance_history'],figures:{balance:['balance','base_balance','base_date']},removes:false},
  'PUT /accounts/:id/balance': {path:{id:'accounts!'},makes:['balance_history'],figures:{balance:['balance','base_balance','base_date']},removes:false},
  'PUT /accounts/:id/value-link': {path:{id:'accounts!'},removes:false},
  'DELETE /accounts/:id': {path:{id:'accounts! +statement_checks'},removes:true},
  'PUT /clock': {removes:false},
  'POST /simplefin/connect': { hold: "a one-time bank code" },
  'POST /simplefin/disconnect': {removes:true},
  'POST /import': {body:{account_id:'accounts'},makes:['accounts','categories','rules','transactions'],removes:false},
  'PATCH /accounts/:id/name': {path:{id:'accounts!'},removes:false},
  'PATCH /accounts/:id/type': {path:{id:'accounts!'},removes:false},
  'POST /transactions/:id/refund': {path:{id:'transactions!'},removes:false},
  'POST /transactions/categorize': {body:{'ids[]':'transactions!',category_id:'categories'},makes:['rules'],removes:false},
  'POST /transactions/restore': {body:{'items[].id':'transactions!','items[].category_id':'categories','rule.previous':'categories'},makes:['rules'],removes:(b) => !!b?.rule?.merchant && b.rule.previous == null},
  'POST /transactions': {body:{category_id:'categories',account_id:'accounts'},makes:['transactions'],id:'transactions',removes:false},
  'POST /transfers': {body:{from:'accounts',to:'accounts'},makes:['transactions'],removes:false},
  'POST /transactions/deduct': {body:{id:'transactions!',gig:'extra_gigs'},makes:['deduct_rules'],removes:(b) => !!b?.applyToMerchant && !(Number(b?.pct) > 0)},
  'DELETE /transactions/:id': {path:{id:'transactions! +receipts'},removes:true},
  'POST /transactions/:id/leave-out': {path:{id:'transactions!'},removes:false},
  'PATCH /transactions/:id': {path:{id:'transactions!'},body:{account_id:'accounts'},removes:false},
  'POST /categories': {makes:['categories'],id:'categories',removes:false},
  'DELETE /categories/:id': {path:{id:'categories!'},removes:true},
  'PATCH /categories/:id': {path:{id:'categories!'},makes:['budget_months'],removes:(b) => b?.rollover !== undefined && !b.rollover && b?.budget === undefined},
  'PUT /holidays': {removes:false},
  'PUT /settings': {body:{tax_account:'accounts',debt_own:'accounts'},removes:false},
  'PUT /tax/more': {makes:['tax_docs'],removes:false},
  'POST /join/request': { hold: "a request to another service" },
  'PUT /logos/finder': {removes:false},
  'POST /logos/finder/run': { hold: "a search on the internet" },
  'PUT /logos/merchant': {makes:['logos','merchant_logos'],removes:false},
  'PUT /logos/key': {makes:['logos'],removes:false},
  'DELETE /logos/key': {removes:true},
  'PUT /mail': {removes:false},
  'DELETE /mail/password': {removes:true},
  'POST /mail/test': { hold: "an email" },
  'POST /bills/rename': {body:{id:'recurrings!'},makes:['bill_names','recurrings','rules'],removes:false},
  'POST /vehicles/:id/odometer': {path:{id:'accounts'},makes:['accounts','odometer'],removes:false},
  'DELETE /vehicles/:id/odometer': {path:{id:'accounts!'},makes:['accounts'],removes:true},
  'PATCH /accounts/:id/budget': {path:{id:'accounts!'},removes:false},
  'POST /categories/:id/hide': {path:{id:'categories!'},makes:['budget_months'],removes:true},
  'POST /categories/:id/aside': {path:{id:'categories!'},makes:['budget_months'],removes:true},
  'POST /categories/:id/merge': {path:{id:'categories!'},body:{into:'categories'},removes:true},
  'POST /category-groups': {makes:['cat_groups'],id:'cat_groups',removes:false},
  'PATCH /category-groups/:id': {path:{id:'cat_groups!'},removes:false},
  'DELETE /category-groups/:id': {path:{id:'cat_groups!'},removes:true},
  'POST /category-groups/:id/move': {path:{id:'cat_groups!'},removes:false},
  'POST /accounts/:id/move': {path:{id:'accounts!'},removes:false},
  'POST /categories/:id/move': {path:{id:'categories!'},removes:false},
  'POST /categories/:id/place': {path:{id:'categories!'},body:{list:'cat_groups'},removes:false},
  'POST /ai/other/models': { hold: "a call to the AI" },
  'PUT /ai/other': {makes:['ai_usage'],removes:false},
  'PATCH /accounts/:id/owner': {path:{id:'accounts!'},removes:false},
  'PUT /owners/names': {removes:(b) => b?.remove === true},
  'POST /passkeys/options': { hold: "a sign-in key for this device" },
  'POST /passkeys': { hold: "a sign-in key for this device" },
  'DELETE /passkeys/:id': { hold: "a sign-in key for this device" },
  'PUT /paychecks/move': {makes:['paycheck_moves'],removes:(b) => Number(b?.back) === 0},
  'POST /paychecks/aside': {makes:['paycheck_aside','zero_assign'],removes:false},
  'POST /paydays': {makes:['pay_schedules'],removes:false},
  'PUT /paydays/:id': {path:{id:'pay_schedules!'},removes:false},
  'DELETE /paydays/:id': {path:{id:'pay_schedules!'},removes:true},
  'PUT /paydays/:id/calendar': {path:{id:'pay_schedules!'},makes:['pay_dates'],removes:true},
  'PUT /paystub/remind': {makes:['transactions'],removes:false},
  'PUT /paystub/names': {makes:['transactions'],removes:false},
  'POST /paystub/apply': {makes:['transactions'],removes:(b) => !!b?.replaces},
  'PUT /paystub/skip': {makes:['transactions'],removes:false},
  'DELETE /paystub/:id': { hold: "a pay stub named by this device alone" },
  'PUT /budget-month': {makes:['settings'],removes:true},
  'PUT /prices': {makes:['settings'],removes:false},
  'POST /recap/refresh': { hold: "a call to the AI" },
  'POST /recap/settings': {makes:['settings'],removes:false},
  'DELETE /recap/key': {makes:['settings'],removes:true},
  'POST /transactions/:id/receipt': {path:{id:'transactions'},makes:['receipts'],removes:false},
  'DELETE /transactions/:id/receipt': {path:{id:'transactions! +receipts'},removes:true},
  'POST /accounts/:id/statement': {path:{id:'accounts'},makes:['statement_checks'],removes:false},
  'DELETE /accounts/:id/statement': {path:{id:'accounts! +statement_checks'},removes:true},
  'POST /bills/not-paid': {body:{tx_id:'transactions!'},makes:['bill_unpaired','recurrings'],removes:false},
  'PUT /bills/link': {makes:['bill_links','recurrings'],removes:(b) => !String(b?.url ?? '').trim()},
  'PUT /bills/pay-from': {body:{account_id:'accounts'},makes:['bill_pay_from','recurrings'],removes:(b) => !Number(b?.account_id)},
  'POST /recurrings': {body:{category_id:'categories'},makes:['recurrings'],removes:false},
  'PATCH /recurrings/:id': {path:{id:'recurrings!'},body:{category_id:'categories'},removes:false},
  'DELETE /recurrings/:id': {path:{id:'recurrings!'},removes:true},
  'POST /recurrings/ignore': {makes:['recurring_ignores'],removes:false},
  'DELETE /recurrings/ignore/:id': {path:{id:'recurring_ignores!'},removes:true},
  'POST /repo/refresh': { hold: "a call to another service" },
  'PUT /repo': {makes:['repo_days','settings'],removes:(b) => b?.token !== undefined && !String(b.token || '').trim()},
  'POST /rules/forget': {removes:true},
  'POST /setup/account': {makes:['accounts','balance_history','categories'],id:'accounts',removes:false},
  'POST /setup/work': { hold: "a call to the AI" },
  'POST /setup/budgets/apply': {body:{'budgets[].id':'categories!'},makes:['accounts','categories'],removes:false},
  'POST /setup/done': {makes:['accounts','categories','settings'],removes:false},
  'POST /transactions/:id/split': {path:{id:'transactions!'},body:{'parts[].category_id':'categories'},makes:['balance_history','transactions'],removes:false},
  'POST /transactions/:id/unsplit': {path:{id:'transactions!'},makes:['balance_history'],removes:true},
  'POST /debts/:id/statement': {path:{id:'accounts'},makes:['accounts','debt_history'],removes:false},
  'PUT /statements/remind': {makes:['accounts','settings','transactions'],removes:false},
  'POST /statements/apply': {body:{'items[].account_id':'accounts'},makes:['accounts','debt_history','transactions'],removes:false},
  'POST /tap': {body:{account_id:'accounts'},makes:['balance_history','tap_log','transactions'],removes:false},
  'POST /taps': { hold: "a new key shown once" },
  'DELETE /taps/:id': {path:{id:'tap_keys!'},removes:true},
  'PUT /tax/docs/on': {makes:['settings','tax_docs'],removes:(b) => b?.on !== true},
  'POST /tax/docs': {makes:['tax_docs'],removes:false},
  'DELETE /tax/docs/:id': {path:{id:'tax_docs!'},makes:['tax_docs'],removes:true},
  'POST /tax/hints/answer': {body:{id:'transactions!'},makes:['deduct_rules','tax_docs','tax_hint_rules'],removes:false},
  'POST /tax/hints/ask': {body:{id:'transactions!'},makes:['tax_docs','tax_questions'],removes:(b) => !!b?.off},
  'PUT /tax/preparer': {makes:['settings','tax_docs'],removes:false},
  'POST /tax/hints/email': { hold: "an email" },
  'POST /tax/hints/asked': {makes:['tax_docs'],removes:false},
  'POST /tax/hints/use': {makes:['settings','tax_docs'],removes:false},
  'POST /tax/hints/clear': {makes:['settings','tax_docs'],removes:true},
  'POST /tax/pack/notes': {makes:['settings','tax_docs'],removes:false},
  'DELETE /tax/pack/notes/:id': { hold: "a note named by this device alone" },
  'POST /tax/pack/email': { hold: "an email" },
  'POST /undo': { hold: "an undo kept only in this device's memory" },
  'PUT /update': {makes:['settings'],removes:false},
  'POST /vehicles/vin': {makes:['accounts'],removes:false},
  'POST /vipkid/connect': { hold: "a sign-in to another service" },
  'POST /vipkid/sync': { hold: "a call to another service" },
  'POST /vipkid/goal': {makes:['deductions','extra_gigs','settings','transactions'],removes:false},
  'POST /vipkid/schedule': {makes:['deductions','extra_gigs','settings','transactions','vk_classes','vk_marks'],removes:false},
  'POST /vipkid/no-show': {makes:['deductions','extra_gigs','transactions'],removes:false},
  'POST /vipkid/disconnect': {makes:['deductions','extra_gigs','settings','transactions'],removes:true},
  'POST /export/ledger': { hold: "a saved copy" },
  'POST /moved': {makes:['settings'],removes:(b) => b?.on === false},
  'POST /import/ledger': { hold: "a whole Ledger brought in" },
  'POST /import/ledger/unlock': { hold: "a whole Ledger brought in" },
  'POST /import/ledger/apply': { hold: "a whole Ledger brought in" },
  'POST /import/ledger/undo': { hold: "a whole Ledger brought in" },
  'PUT /zero/assign': {body:{category_id:'categories'},makes:['zero_assign'],removes:false},
  'POST /zero/move': {body:{from:'categories',to:'categories'},makes:['zero_assign'],removes:false},
  'POST /zero/fill': {makes:['zero_assign'],removes:false},
  'PUT /zero': {makes:['settings'],removes:false},
  'POST /zero/reset': {makes:['settings'],removes:false},
};

// What "as the person saw it" is, for each kind of record: `whole` for the record a change is about, `ident` for a
// record only pointed at. Figures that move by themselves (balances, prices, times used) are left out of both, so a
// bank update alone doesn't hold a change back. A kind not listed compares every field but its number.
// A purchase added, as it was saved, whole: what it was filed under (an account left out of spending files it as a
// transfer), its deduction and gig, whether it waits for the bank. Kept with the note of an add (server/localmark.js),
// so the add made again on another copy is compared with the row this copy saved, and held if it would differ.
export const ADD_LOOK = ['date', 'merchant', 'amount', 'notes', 'category_id', 'account_id', 'deduct_pct', 'deduct_kind', 'gig_id', 'acct_out', 'waiting', 'pending'];
export const SEEN = {
  // `seq` only ever goes up (server/tap.js), so a purchase removed and typed again under its freed number, alike in
  // every other field, is still told apart; moving a purchase to another account gives it a new one too.
  transactions: { whole: ['date', 'merchant', 'amount', 'notes', 'category_id', 'account_id', 'deduct_pct', 'deduct_kind', 'seq'], ident: ['date', 'merchant', 'amount', 'seq'] },
  accounts: { whole: ['name', 'institution', 'type', 'apr', 'min_payment', 'manual'], ident: ['name', 'type'] },
  categories: { whole: ['name', 'icon', 'color', 'kind', 'fixed', 'budget', 'rollover', 'hidden', 'group_id'], ident: ['name', 'kind'] },
  holdings: { whole: ['account_id', 'key', 'name', 'symbol', 'cost', 'manual'], ident: ['account_id', 'key', 'name'] },
  glance_keys: { whole: ['name', 'hash'], ident: ['name', 'hash'] },
  tap_keys: { whole: ['name', 'hash', 'account_id'], ident: ['name', 'hash'] },
  tax_docs: { whole: ['year', 'name', 'type', 'size'], ident: ['year', 'name', 'type', 'size'], digest: ['data'] },
};
// What a change takes with a record (a route's spec names it after "+"): every row of it that belongs to the record,
// its files by their bytes, compared as a whole, "none" when there are none. A receipt or a statement check replaced on
// the other device is then not removed by a change that saw the one before.
// `figures` on a route: when what was sent has the field named ("*": whatever was sent, for a handler that writes them
// every time), the figures listed are the ones the change writes over
// (a balance typed in, a holding's shares). The note keeps them as they were, and the change is held if they differ
// there now: an older edit never quietly replaces a newer figure.
export const CHILDREN = {
  // A split part's receipt is its whole purchase's.
  receipts: { parent: 'transactions', by: 'transaction_id', of: 'SELECT COALESCE(split_of, id) n FROM transactions WHERE id = ?', cols: ['type', 'at'], digest: ['image'] },
  statement_checks: { parent: 'accounts', by: 'account_id', cols: ['start', 'end', 'opening', 'closing', 'gap', 'created'] },
};

// A route's entry and the values of its named parts, for an address as noted (without "/api").
const compiled = Object.entries(ROUTES).map(([key, decl]) => {
  const [method, address] = key.split(' ');
  const names = [];
  const re = new RegExp('^' + address.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\?:([A-Za-z_]+)/g, (_, n) => { names.push(n); return '([^/]+)'; }) + '/?$');
  return { key, method, address, re, names, decl };
});
// What is made again on another copy by itself: only these, and only bodies that change the one record named. Anything
// else, a route that is unknown, new or not listed here, or a body that could touch a second row, is held and listed for
// the person to enter again. A wrong declaration elsewhere then costs a held change, never a silent write. Each entry
// names the kept test that proves its whole write effect by comparing every table of a diverged copy before and after
// (tests/replayallow.test.mjs); a route joins only with such a test. `side` lists what else it may write: a setting
// ("settings.key") or a whole table, each for a reason given beside it.
// Emptying this list leaves nothing made again: every change is listed, nothing written.
const only = (b, keys) => !!b && typeof b === 'object' && !Array.isArray(b) && Object.keys(b).every((k) => keys.includes(k));
// 0.2.14 makes nothing again by itself: every change made before a device caught up is listed for the person to make
// again. The three purchase changes below are kept, with their proofs, for 0.2.15 (REPLAY_NEXT); a test Ledger can run
// with them (LEDGER_TEST=1 and LEDGER_REPLAY_NEXT=1) so the catch-up's own workings stay proven until then.
export const REPLAY = {};
export const REPLAY_NEXT = {
  // A purchase typed in: one row. The account it was typed onto is remembered for the household's add form, and the
  // purchases' running count moves on by one (tx_seq, server/tap.js).
  // `added`: held as well when it was added past the "the bank already lists this charge" check (`force`) onto an
  // account the bank fills in on this copy: there it could be the same charge twice (server/localmark.js, addBusy).
  'POST /transactions': { test: 'a purchase added is made again, and nothing else changes', side: ['settings.add_account_last', 'tx_seq'], added: true,
    ok: (b) => only(b, ['date', 'merchant', 'amount', 'category_id', 'account_id', 'notes', 'direction', 'force']) && b.category_id != null && b.account_id != null },
  // Its name, amount, date or note. Moving it to another account (balances and history) and "keep" on a split's parts
  // touch other rows, and are held.
  // `purchase`: held as well when the purchase on this copy is one an edit could leave wrong while changing only its own
  // row (server/localmark.js, purchaseBusy): split, a transfer's side, waiting for the bank, paying a bill or a gig, or
  // a credit on a card with statement credits.
  'PATCH /transactions/:id': { test: 'a purchase edited is made again, and nothing else changes', side: [], purchase: true,
    ok: (b) => only(b, ['merchant', 'amount', 'date', 'notes']) && Object.keys(b).length > 0 },
  // One purchase's category. For every purchase at that shop ("apply to all") it is held: it changes rows and a rule
  // the other copy may have that this device never saw.
  'POST /transactions/categorize': { test: 'a purchase\'s category set is made again, and nothing else changes', side: [], purchase: true,
    ok: (b) => only(b, ['ids', 'category_id', 'applyToMerchant']) && Array.isArray(b.ids) && b.ids.length === 1 && !b.applyToMerchant },
};
// Read once per change; an environment that asks for none (a test of the floor) makes nothing again.
// The list in force: empty as released; the next release's only on a test Ledger that asks for it.
export const replayList = () => (process.env.LEDGER_TEST === '1' && process.env.LEDGER_REPLAY_NEXT === '1' ? REPLAY_NEXT : REPLAY);
export const replayable = (route, body) => {
  if (!route || route.decl.hold || process.env.LEDGER_REPLAY_NONE === '1') return false;
  const list = replayList();
  const allow = Object.hasOwn(list, route.key) ? list[route.key] : null;
  try { return !!allow && allow.ok(body); } catch { return false; }
};

export function findRoute(method, p) {
  const address = p.split('?')[0];
  for (const c of compiled) {
    if (c.method !== method) continue;
    const m = c.re.exec(address);
    if (m) return { key: c.key, decl: c.decl, params: Object.fromEntries(c.names.map((n, i) => [n, m[i + 1]])) };
  }
  return null;
}

const bodyOf = (route, b) => (typeof route.decl.body === 'function' ? route.decl.body(b) : route.decl.body) || {};
const isNum = (v) => (Number.isInteger(v) && v > 0) || (typeof v === 'string' && /^[1-9]\d*$/.test(v));
const kindOf = (spec) => { const [t, ...more] = spec.split(' '); return { table: t.replace(/!$/, ''), about: t.endsWith('!'), csv: more.includes('csv'), children: more.filter((w) => w.startsWith('+')).map((w) => w.slice(1)) }; };

// Every record number in a change, each with what replaces it. `p` is the address as noted, `b` what was sent. Gives
// the places, and `build()` that puts the replacements in and returns the address and body to send.
export function numbersIn(route, p, b) {
  const out = [];
  // A declared place holding something number-like that isn't a plain record number ("008", "+8", " 8", -8, 8.5):
  // the route may still read it as a number, so the change is held rather than sent unchecked.
  let odd = false;
  const oddNumber = (v) => (typeof v === 'number' && v !== 0) || (typeof v === 'string' && /^\s*[+-]?\d/.test(v));
  const [address, ...rest] = p.split('?');
  const query = new URLSearchParams(rest.join('?'));
  const body = b === undefined ? undefined : JSON.parse(JSON.stringify(b));
  const add = (spec, get, set) => {
    const k = kindOf(spec);
    const v = get();
    if (k.csv) {
      if (typeof v !== 'string' || !v.trim()) return;
      const parts = v.split(',');
      parts.forEach((x, i) => { if (isNum(x)) out.push({ ...k, n: Number(x), set: (to) => { parts[i] = String(to); set(parts.join(',')); } }); else if (oddNumber(x)) odd = true; });
      return;
    }
    if (isNum(v)) out.push({ ...k, n: Number(v), set: (to) => set(typeof v === 'string' ? String(to) : to) });
    else if (oddNumber(v)) odd = true;
  };
  // Named parts of the address.
  const segs = address.split('/');
  const shape = route.key.split(' ')[1].split('/');
  for (const [name, spec] of Object.entries(route.decl.path || {})) {
    const i = shape.indexOf(':' + name);
    if (i >= 0) add(spec, () => decodeURIComponent(segs[i]), (to) => { segs[i] = String(to); });
  }
  for (const [name, spec] of Object.entries(route.decl.query || {})) add(spec, () => query.get(name), (to) => query.set(name, String(to)));
  // Places in what was sent: walked step by step, so every item of a list is found.
  const walk = (node, steps, spec, set) => {
    if (!steps.length) return add(spec, () => node, set);
    if (node == null || typeof node !== 'object') return;
    const [step, ...more] = steps;
    if (step === '[]') {
      if (Array.isArray(node)) node.forEach((x, i) => walk(x, more, spec, (to) => { node[i] = to; }));
      return;
    }
    if (Array.isArray(node) || !Object.hasOwn(node, step)) return;
    walk(node[step], more, spec, (to) => { node[step] = to; });
  };
  for (const [where, spec] of Object.entries(bodyOf(route, b))) walk(body, where.replace(/\[\]/g, '.[]').split('.').filter(Boolean), spec, () => {});
  const build = () => {
    const q = query.toString();
    return { p: segs.join('/') + (q ? '?' + q : ''), b: body };
  };
  return { places: out, build, odd };
}

// A field that looks like a record number but isn't declared for its route: the change is held rather than sent with a
// number that may now name something else.
export function strayNumbers(route, b) {
  const declared = new Set(Object.keys(bodyOf(route, b)).map((w) => w.replace(/\[\]/g, '')));
  const stray = [];
  const look = (v, at) => {
    if (Array.isArray(v)) return v.forEach((x) => look(x, at));
    if (!v || typeof v !== 'object') return;
    for (const [k, x] of Object.entries(v)) {
      const here = at ? `${at}.${k}` : k;
      const numeric = isNum(x) || (Array.isArray(x) && x.length && x.every(isNum));
      if (numeric && /(^|_)(id|ids)$/.test(k) && !declared.has(here)) stray.push(here);
      look(x, here);
    }
  };
  look(b, '');
  return stray;
}

// Every figure some route writes over, by table: kept in the look of a record a replay made, with its children.
export const FIGURES = {};
for (const d of Object.values(ROUTES)) {
  const table = d.figures && Object.values(d.path || {})[0]?.split(' ')[0].replace(/!$/, '');
  if (table) FIGURES[table] = [...new Set([...(FIGURES[table] || []), ...Object.values(d.figures).flat()])];
}

/** Whether the change takes something away (`removes` above). */
export const removesBy = (decl, body) => (typeof decl?.removes === 'function' ? !!decl.removes(body || {}) : decl?.removes === true);
