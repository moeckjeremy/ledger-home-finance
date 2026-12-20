// Which Anthropic key the AI features use, and what they have cost.
//
// Two possible keys:
//   - the household's own, saved on the Settings page (setting `anthropic_api_key`)
//   - an "included" one, given to this copy by whoever hosts it through the
//     environment variable LEDGER_AI_KEY. The household never sees it. Its use
//     is limited to LEDGER_AI_MONTHLY_LIMIT dollars a calendar month (3 unless
//     set) and to the model in LEDGER_AI_MODEL (Claude Haiku 5.5 unless set),
//     because the host pays for it.
// A saved key of their own always comes first. Every call is written to
// `ai_usage` with its estimated cost, which is what the limit is checked against.
import Anthropic from '@anthropic-ai/sdk';
import { db, getSetting, setSetting, once, LedgerReplaced } from './db.js';
// recurring.js (and what it imports) must never import this file back: the two would then load in a cycle. Use only inside functions.
import { getRecurringsWithout } from './recurring.js';
import { STATES, stateOf } from './states.js';
import { sentTo } from './otherai.js';
import { say } from './i18n.js';

/** The state the household lives in, by name, for prompts that read bank descriptions or talk about tax. */
export const homeState = () => { const c = stateOf(getSetting('tax_state')); return STATES[c].unset ? 'the United States' : STATES[c].name; };

db.exec(`CREATE TABLE IF NOT EXISTS ai_usage (
  id INTEGER PRIMARY KEY, at INTEGER NOT NULL, month TEXT NOT NULL, feature TEXT NOT NULL, model TEXT NOT NULL,
  source TEXT NOT NULL, input_tokens INTEGER NOT NULL, output_tokens INTEGER NOT NULL, cost REAL NOT NULL)`);

// What each call carried, in plain words ("120 shop names"), so a household can see what left its copy.
// Never the content itself. Added 2026-11-23.
if (!db.prepare('PRAGMA table_info(ai_usage)').all().some((c) => c.name === 'sent')) db.exec('ALTER TABLE ai_usage ADD COLUMN sent TEXT');

/** Categories the household keeps away from Claude (setting `ai_private_cats`, a list of ids). */
export const privateCats = () => { try { const a = JSON.parse(getSetting('ai_private_cats', '[]')); return Array.isArray(a) ? [...new Set(a.map(Number).filter(Number.isInteger))] : []; } catch { return []; } };
/** Called when the private list changes: whatever an AI was already given under the old list is forgotten (the CFO's open
 *  conversations register here; the recap's cache is emptied below), so it is never sent again or shown from a cache. */
const privateHooks = [];
export const onPrivateChange = (fn) => { privateHooks.push(fn); };
const runPrivateHooks = () => { for (const fn of privateHooks) { try { fn(); } catch { /* the change itself stands */ } } };
// The guarantee is a mark, not the hooks: the list can also change by sync, a restore or a
// bring-in, and a purchase, bill or rule can be moved INTO a private category by any route. A conversation carries the mark
// it was made under and is dropped when it differs. The mark is worked out from the data itself (no triggers: the phone's
// stand-in for SQLite reopens its database at each snapshot, which would lose temporary ones), so any new row in a private
// category also changes it; ending a conversation then is the safe side. The recap's saved text is keyed on the list alone
// (`privateList`): it is shown only to the household, never sent again, and a key that moved with every bank reading would
// ask the AI afresh each time.
export const privateList = () => [...privateCats()].sort((a, b) => a - b).join(',');
/** The private list and what is in it: what a conversation was made under. Empty when nothing is private. */
export function privateMark() {
  const list = privateList();
  if (!list) return '';
  const parts = ['transactions', 'recurrings', 'rules'].map((t) => {
    const r = db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(${t === 'rules' ? 'length(merchant)' : 'id'}), 0) s FROM ${t} WHERE category_id IN (${list})`).get();
    return `${r.n}.${r.s}`;
  });
  return `${list}|${parts.join('|')}`;
}
for (const ev of ['ledger-data-replaced', 'ledger-data-reopened']) process.on(ev, runPrivateHooks);
/** A Claude client for work begun in one Ledger (`same`, from ledgerMark in server/db.js). Every request it makes, its own
 *  automatic retry included, first checks that Ledger is still the one here, so nothing more is sent for a household
 *  that has been replaced. An answer or a failure that arrives after the Ledger changed comes back as LedgerReplaced,
 *  never as a connection error a caller would note in the new Ledger. It wraps whatever `fetch` the engine has, looked up
 *  at each request: inside the phone app that is the one server/phone-prelude.js puts in place, through the app's
 *  network bridge. */
export const claude = (same, options) => {
  const client = new Anthropic({ ...options, fetch: (url, init) => (same() ? globalThis.fetch(url, init) : Promise.reject(new LedgerReplaced())) });
  for (const api of [client.messages, client.beta.messages]) {
    const create = api.create.bind(api);
    api.create = (...args) => create(...args).then((r) => { if (!same()) throw new LedgerReplaced(); return r; }, (e) => { throw same() ? e : new LedgerReplaced(); });
  }
  return client;
};
/** A piece of SQL that leaves those categories out; empty when there are none. The ids are whole numbers. */
export const notPrivate = (col = 't.category_id') => { const ids = privateCats(); return ids.length ? ` AND ${col} NOT IN (${ids.join(',')})` : ''; };

// ---- What an AI may be shown (a code review, 2026-12-12): the one place AI-bound code asks, so a new feature can't forget.
// Private is a category's name, its purchases and its bills. A purchase in an open category is open, its shop's name included.
// Where a shop is named with no category guarding it (category suggestions, icons, found bills), a shop is private when the
// household's rule files it into a private category or half or more of its purchases are there (privateShops, below).
// Totals may still include private money ("month totals still include them", the CFO's note and About).
/** The household's categories an AI may see, as { id, name, kind } rows (optionally one kind). */
export function aiCategories(kind) {
  const hidden = new Set(privateCats());
  return db.prepare(`SELECT id, name, kind FROM categories WHERE hidden = 0${kind ? ' AND kind = ?' : ''} ORDER BY sort, name`).all(...(kind ? [kind] : []))
    .filter((c) => !hidden.has(c.id));
}
/** Lower-cased names of the shops an AI is never told about: one the household's own rule files into a private category,
 *  or one with at least half of its purchases in private categories (chosen 2026-12-12: only when mostly
 *  private). A big store with one private purchase stays visible; that purchase itself never is. Worked out once per
 *  change of the data (one grouped pass, too slow to repeat for every question on a phone). */
export function privateShops() {
  const list = privateList();
  if (!list) return new Set();
  return once('ai-private-shops', () => new Set(db.prepare(`
    SELECT lower(merchant) m FROM transactions WHERE merchant != '' GROUP BY lower(merchant)
      HAVING SUM(category_id IN (${list})) > 0 AND SUM(category_id IN (${list})) * 2 >= COUNT(*)
    UNION SELECT lower(merchant) FROM rules WHERE category_id IN (${list}) AND merchant != ''`).all().map((r) => r.m)), list);
}
/** Whether a shop's name may be shown to an AI. */
export const shopShowable = (name, shops = privateShops()) => !shops.has(String(name || '').toLowerCase());
/** A test for bills an AI may see, on a row already made fit for it (billsForAI): not in a private category, and not a
 *  bill found from a private shop. Hand-added bills go by their category. */
export function aiBillTest() {
  const hidden = new Set(privateCats()), shops = privateShops();
  return (r) => !hidden.has(r.category_id) && !(r.source === 'found' && (shops.has(String(r.merchant || '').toLowerCase()) || shops.has(String(r.name || '').toLowerCase())));
}
/** Bill rows (getRecurrings' or the month summary's `upcoming`, which carries the same fields) as an AI may see them: a found
 *  bill takes its amount, earlier price and category from purchases outside the private categories, and is left out when
 *  none remain; then aiBillTest. */
export function billsForAI(rows) {
  const skip = privateCats();
  if (!skip.length) return rows;
  const found = new Map(getRecurringsWithout(skip).filter((r) => r.source === 'found').map((r) => [String(r.name).toLowerCase(), r]));
  const ok = aiBillTest();
  const catOf = db.prepare('SELECT name, icon FROM categories WHERE id = ?');
  return rows.flatMap((r) => {
    if (r.source === 'found') {
      const a = found.get(String(r.name).toLowerCase());
      if (!a) return [];
      const c = a.category_id !== r.category_id ? catOf.get(a.category_id) : null;
      r = { ...r, amount: a.amount, previous: a.previous, variable: a.variable, count: a.count, category_id: a.category_id, ...(c ? { category: c.name, icon: c.icon } : {}) };
    }
    return ok(r) ? [r] : [];
  });
}

// Dollars per million tokens, in and out (Anthropic's list prices, November 2026).
const PRICES = [
  ['claude-haiku-5-5', 0.1, 0.5],
  ['claude-sonnet-5-5', 2, 10],
  ['claude-opus-5-5', 4, 20],
];
const DEAREST = [0, 5, 25];
const priceOf = (model) => PRICES.find(([id]) => String(model).startsWith(id)) || DEAREST;

const thisMonth = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const round = (n, p = 100) => Math.round(n * p) / p;

const includedKey = () => String(process.env.LEDGER_AI_KEY || '').trim();
export const includedLimit = () => { const n = Number(process.env.LEDGER_AI_MONTHLY_LIMIT); return Number.isFinite(n) && n > 0 ? n : 3; };
const includedModel = () => (PRICES.some(([id]) => id === process.env.LEDGER_AI_MODEL) ? process.env.LEDGER_AI_MODEL : 'claude-haiku-5-5');
// The person who hosts this copy can keep their key out of it (setting `ai_host_off`, set from their own
// Ledger: Settings, Family requests). The household then brings its own Anthropic key or goes without AI,
// and can't switch the included AI back on from here.
const hostOff = () => getSetting('ai_host_off', '0') === '1';
const includedOn = () => includedKey() !== '' && !hostOff() && getSetting('ai_included', '1') === '1';
const spent = (source, month = thisMonth()) => db.prepare('SELECT COALESCE(SUM(cost), 0) s FROM ai_usage WHERE month = ? AND source = ?').get(month, source).s;
const overLimit = () => spent('included') >= includedLimit();

// Paused after a Ledger was brought in from a file that had another AI on (server/wholeledger.js): nothing AI runs,
// Claude included, until the household chooses again in Settings, so a bring-in never moves its figures to an AI
// nobody chose. Cleared by "Turn AI back on" or any deliberate AI choice (a key saved, a service chosen).
export const aiPaused = () => getSetting('ai_paused') === '1';
// The household's own key, left waiting when the pause was ended by switching on the included AI: that switch starts
// the included AI only, never a key that may have come in with the file. The key starts again only when the household
// chooses it ("Use Claude with my key", or a key saved).
const ownWaits = () => getSetting('ai_own_waits') === '1';
export const resumeAi = () => { if (aiPaused()) setSetting('ai_paused', ''); if (ownWaits()) setSetting('ai_own_waits', ''); };
/** Ends a pause for the included AI alone: a saved key of the household's own stays waiting. */
export const resumeIncludedOnly = () => {
  if (!aiPaused()) return;
  if (getSetting('anthropic_api_key')) setSetting('ai_own_waits', '1');
  setSetting('ai_paused', '');
};

/** 'own', 'included', or '' when no AI is available right now. */
export function aiSource() {
  return aiPaused() ? '' : unpausedSource();
}
/** What aiSource() would be without the pause: the Claude that "Turn AI back on" would start using. */
function unpausedSource() {
  if (getSetting('anthropic_api_key') && !ownWaits()) return 'own';
  if (includedOn() && !overLimit()) return 'included';
  return '';
}

/** The key to call Anthropic with, or '' when there is none or this month's included amount is used up. */
export const activeKey = () => { const s = aiSource(); return s === 'own' ? getSetting('anthropic_api_key') : s === 'included' ? includedKey() : ''; };

/** The model the included AI is held to, or null when the household's own choice applies. */
// A family copy always runs on the basic model, whichever key it uses (decided 2026-11-18: a
// family copy has no choice of a more capable model); only the host's own copy chooses a model.
export const familyCopy = () => !!process.env.LEDGER_SETUP_CODE;
export const forcedModel = () => (aiSource() === 'included' || familyCopy() ? includedModel() : null);

// Which model does which job: two models, the quick one and the careful one,
// with every job starting where it gets the most out of the household's credit. Opus is not offered: nothing
// in Ledger needs it. Setting `ai_models` holds only the jobs someone has moved, as { job: 'haiku' | 'sonnet' }.
const KINDS = { haiku: 'claude-haiku-5-5', sonnet: 'claude-sonnet-5-5' };
// `usual` is where a job starts; `tokens` is a typical request (in, out), for the "about this much each" figure
// shown before a copy has any of its own to average.
const JOBS = [
  { id: 'recap', name: 'Dashboard recap', what: 'Writes the summary of your month at the top of the dashboard.', usual: 'haiku', tokens: [3000, 400] },
  { id: 'scan', name: 'Receipts and bank screenshots', what: 'Reads a receipt or a screenshot of your bank and turns it into purchases.', usual: 'haiku', tokens: [2500, 700] },
  { id: 'categories', name: 'Category suggestions', what: 'Suggests where the shops sitting in Other belong.', usual: 'haiku', tokens: [2500, 1500] },
  { id: 'budgets', name: 'Budget suggestions', what: 'Fine-tunes the amounts in "Suggest budgets for me".', usual: 'haiku', tokens: [1500, 600] },
  { id: 'logos', name: 'Finding logos', what: "Works out a shop's website from its name, so its logo can be shown.", usual: 'haiku', tokens: [2500, 2000] },
  { id: 'work', name: 'Work questions', what: 'Reads what you typed about your work in the setup guide.', usual: 'haiku', tokens: [800, 400] },
  { id: 'team', name: 'Team names', what: 'Reads the name written on a team logo you uploaded.', usual: 'haiku', tokens: [1500, 20] },
  { id: 'cfo', name: 'Ask your CFO', what: 'Answers your questions, looks up tax rules and proposes changes.', usual: 'sonnet', tokens: [12000, 600] },
  { id: 'statements', name: 'Statements', what: 'Reads a bank, card or loan statement, line by line.', usual: 'sonnet', tokens: [6000, 2500] },
  { id: 'paystub', name: 'Pay stubs', what: 'Reads a pay stub: pay, deductions and tax withheld.', usual: 'sonnet', tokens: [3000, 500] },
  { id: 'paydays', name: 'Pay calendars', what: "Reads your employer's calendar of pay dates.", usual: 'sonnet', tokens: [3000, 600] },
  { id: 'icon', name: 'Drawing icons', what: 'Draws an icon when you ask for one in place of a logo.', usual: 'sonnet', tokens: [800, 1500] },
];
// A look-up is part of a CFO answer; a check is one word when a key is saved.
const JOB_OF = { lookup: 'cfo', check: 'recap' };
const moved = () => { try { const o = JSON.parse(getSetting('ai_models', '{}')); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch { return {}; } };
// A copy that had been set to the basic model for everything keeps that: its household chose the cheapest.
if (getSetting('recap_model') === KINDS.haiku && !getSetting('ai_models')) setSetting('ai_models', JSON.stringify(Object.fromEntries(JOBS.filter((j) => j.usual !== 'haiku').map((j) => [j.id, 'haiku']))));
const kindFor = (job) => { const j = JOBS.find((x) => x.id === (JOB_OF[job] || job)); const m = j && moved()[j.id]; return KINDS[m] ? m : j ? j.usual : 'haiku'; };
/** The model a job runs on: the host's on a family copy or the included key, else where the household keeps that job. */
export const modelFor = (job) => forcedModel() || KINDS[kindFor(job)];
const each = (tokens, kind) => { const [, pin, pout] = priceOf(KINDS[kind]); return (tokens[0] * pin + tokens[1] * pout) / 1e6; };
/** The two models with their jobs, what each job has cost this month, and about what one request costs on either. */
function modelsView(req) {
  const month = thisMonth();
  const used = {}; const seen = {};
  for (const r of db.prepare('SELECT feature, COUNT(*) n, SUM(cost) cost FROM ai_usage WHERE month = ? GROUP BY feature').all(month)) { const id = JOB_OF[r.feature] || r.feature; (used[id] ||= { n: 0, cost: 0 }); if (r.feature !== 'lookup') used[id].n += r.n; used[id].cost += r.cost; }
  // What a request has really cost here lately, by job and model, once there are three to go on.
  for (const r of db.prepare("SELECT feature, model, COUNT(*) n, AVG(cost) c FROM ai_usage WHERE at > ? AND feature NOT IN ('lookup', 'check') GROUP BY feature, model").all(Date.now() - 120 * 864e5)) {
    const kind = Object.keys(KINDS).find((k) => String(r.model).startsWith(KINDS[k])); if (kind && r.n >= 3) (seen[r.feature] ||= {})[kind] = r.c;
  }
  const fixed = forcedModel();
  return {
    fixed: fixed ? (PRICES.find(([id]) => id === fixed) ? fixed : '') : '',
    kinds: [
      { id: 'haiku', name: 'Haiku', tag: say(req, 'Best for basic reading and analysis'), line: say(req, 'Best for basic reading and analysis. The cheaper of the two.') },
      { id: 'sonnet', name: 'Sonnet', tag: say(req, 'Best for more careful reading and analysis'), line: say(req, 'Best for more careful reading and analysis. Costs more.') },
    ],
    jobs: JOBS.map((j) => ({
      id: j.id, name: say(req, j.name), what: say(req, j.what), on: kindFor(j.id), usual: j.usual,
      cost: round(used[j.id]?.cost || 0, 1000), requests: used[j.id]?.n || 0,
      each: { haiku: seen[j.id]?.haiku ?? each(j.tokens, 'haiku'), sonnet: seen[j.id]?.sonnet ?? each(j.tokens, 'sonnet') },
      measured: { haiku: seen[j.id]?.haiku != null, sonnet: seen[j.id]?.sonnet != null },
    })),
  };
}

/** Why the AI features are off, when the reason is the monthly limit. */
export const limitMessage = (req) => (!getSetting('anthropic_api_key') && includedOn() && overLimit()
  ? say(req, "This month's included AI use ({amount}) is used up. It starts again on the 1st, or you can add your own Anthropic key on the Settings page.", { amount: `$${includedLimit().toFixed(2)}` })
  : '');

/** Writes down what one reply from Anthropic cost and returns that cost in dollars. Never throws: a missed note mustn't lose the reply. */
export function noteUsage(feature, response, source = aiSource() || 'own', sent = '') {
  try {
    const u = response?.usage || {};
    const input = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);
    const output = u.output_tokens || 0;
    const [, pin, pout] = priceOf(response?.model);
    // Anthropic also charges $10 per 1,000 web searches (reading a page costs only its tokens).
    const cost = (input * pin + output * pout) / 1e6 + (u.server_tool_use?.web_search_requests || 0) * 0.01;
    db.prepare('INSERT INTO ai_usage (at, month, feature, model, source, input_tokens, output_tokens, cost, sent) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(Date.now(), thisMonth(), feature, String(response?.model || ''), source, input, output, cost, String(sent || '').slice(0, 300));
    return cost;
  } catch { return 0; /* the reply still stands */ }
}

const FEATURES = { team: 'Team names read from a logo', check: 'A check that the AI answers', cfo: 'Ask your CFO', lookup: 'Tax rules looked up', recap: 'Dashboard recap', scan: 'Screenshots read', icon: 'Icons drawn', paydays: 'Pay calendars read', paystub: 'Pay stubs read', statements: 'Statements read', work: 'Work questions', budgets: 'Budget suggestions', logos: 'Logo searches', categories: 'Category suggestions' };

/** What the Settings page shows: which key is in use, the included allowance, and this month's use. */
export function aiStatus(req) {
  const month = thisMonth();
  const rows = db.prepare('SELECT feature, COUNT(*) n, SUM(cost) cost FROM ai_usage WHERE month = ? GROUP BY feature ORDER BY cost DESC').all(month);
  const last = db.prepare('SELECT month, SUM(cost) cost, COUNT(*) n FROM ai_usage WHERE month < ? GROUP BY month ORDER BY month DESC LIMIT 1').get(month);
  return {
    source: aiSource(),
    paused: aiPaused(),
    // While paused, which Claude ending the pause would use, so the button can say so ('' offers no button).
    resumes: aiPaused() ? unpausedSource() : '',
    // A key of the household's own, saved but not in use until they choose it (see ownWaits).
    ownWaits: ownWaits() && !!getSetting('anthropic_api_key'),
    ownKey: !!getSetting('anthropic_api_key'),
    // Shown the steps for making a key of their own: a family copy with no AI available to it.
    bringOwn: familyCopy() && !getSetting('anthropic_api_key') && (hostOff() || !includedKey()),
    included: includedKey() && !hostOff() ? { on: includedOn(), limit: includedLimit(), used: round(spent('included')), usedUp: overLimit(), model: includedModel() } : null,
    models: modelsView(req),
    usage: {
      month,
      cost: round(rows.reduce((a, r) => a + r.cost, 0)),
      requests: rows.reduce((a, r) => a + r.n, 0),
      by: rows.map((r) => ({ feature: FEATURES[r.feature] ? say(req, FEATURES[r.feature]) : r.feature, requests: r.n, cost: round(r.cost) })),
      last: last ? { month: last.month, cost: round(last.cost), requests: last.n } : null,
    },
  };
}

/** What the host's Ledger is told about this copy's AI, and how it switches its key on or off here. Nothing private. */
export function hostAi(change) {
  if (typeof change?.included === 'boolean') setSetting('ai_host_off', change.included ? '0' : '1');
  const lookups = db.prepare("SELECT COUNT(*) n, COALESCE(SUM(cost), 0) cost FROM ai_usage WHERE month = ? AND feature = 'lookup'").get(thisMonth());
  return { included: includedKey() !== '' && !hostOff(), ownKey: !!getSetting('anthropic_api_key'), used: round(spent('included')), limit: includedLimit(), month: thisMonth(), lookups: lookups.n, lookupCost: round(lookups.cost) };
}

export function installAi(app) {
  app.get('/api/ai', (req, res) => res.json(aiStatus(req)));
  // What was sent lately, and which categories are kept away from Claude.
  const sentView = (req) => ({
    log: db.prepare('SELECT at, feature, sent, source, model FROM ai_usage ORDER BY id DESC LIMIT 40').all().map((r) => ({ at: r.at, feature: FEATURES[r.feature] ? say(req, FEATURES[r.feature]) : r.feature, sent: r.sent || '', to: r.source === 'ha' ? "Home Assistant's AI" : r.source === 'other' ? sentTo(r.model) : 'Claude' })),
    private: privateCats(),
    categories: db.prepare("SELECT id, name, icon FROM categories WHERE kind = 'expense' AND hidden = 0 ORDER BY sort, name").all(),
  });
  app.get('/api/ai/sent', (req, res) => res.json(sentView(req)));
  app.put('/api/ai/private', (req, res) => {
    const known = new Set(db.prepare("SELECT id FROM categories WHERE kind = 'expense'").all().map((c) => c.id));
    const ids = [...new Set((Array.isArray(req.body?.ids) ? req.body.ids : []).map(Number).filter((n) => known.has(n)))];
    const before = JSON.stringify([...privateCats()].sort((a, b) => a - b));
    setSetting('ai_private_cats', JSON.stringify(ids));
    if (JSON.stringify([...ids].sort((a, b) => a - b)) !== before) {
      setSetting('recap_cache', '{}');
      runPrivateHooks();
    }
    res.json(sentView(req));
  });
  // Move a job to the other model, or put every job back where it started.
  app.put('/api/ai/models', (req, res) => {
    if (forcedModel()) return res.status(400).json({ error: 'The model is set by whoever hosts this copy.' });
    if (req.body?.reset) { setSetting('ai_models', '{}'); return res.json(aiStatus(req)); }
    const j = JOBS.find((x) => x.id === req.body?.job); const to = String(req.body?.model || '');
    if (!j || !KINDS[to]) return res.status(400).json({ error: 'Choose a job and one of the two models.' });
    const m = moved(); if (to === j.usual) delete m[j.id]; else m[j.id] = to;
    setSetting('ai_models', JSON.stringify(m));
    res.json(aiStatus(req));
  });
  app.put('/api/ai/included', (req, res) => { if (hostOff()) return res.status(400).json({ error: "The included AI isn't offered on this copy. Add your own Anthropic key to use the AI features." }); setSetting('ai_included', req.body?.on ? '1' : '0'); if (req.body?.on) resumeIncludedOnly(); res.json(aiStatus(req)); });
  app.post('/api/ai/resume', (req, res) => { resumeAi(); res.json(aiStatus(req)); });
}
