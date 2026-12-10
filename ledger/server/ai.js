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
import { db, getSetting, setSetting } from './db.js';
import { STATES, stateOf } from './states.js';
import { sentTo } from './otherai.js';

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
/** A piece of SQL that leaves those categories out; empty when there are none. The ids are whole numbers. */
export const notPrivate = (col = 't.category_id') => { const ids = privateCats(); return ids.length ? ` AND ${col} NOT IN (${ids.join(',')})` : ''; };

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

/** 'own', 'included', or '' when no AI is available right now. */
export function aiSource() {
  if (getSetting('anthropic_api_key')) return 'own';
  if (includedOn() && !overLimit()) return 'included';
  return '';
}

/** The key to call Anthropic with, or '' when there is none or this month's included amount is used up. */
export const activeKey = () => { const s = aiSource(); return s === 'own' ? getSetting('anthropic_api_key') : s === 'included' ? includedKey() : ''; };

/** The model the included AI is held to, or null when the household's own choice applies. */
// A family copy always runs on the basic model, whichever key it uses (The owner, 2026-11-18: "don't give them the
// option to choose a more enhanced Claude, the basic is fine"); only his own copy chooses a model.
export const familyCopy = () => !!process.env.LEDGER_SETUP_CODE;
export const forcedModel = () => (aiSource() === 'included' || familyCopy() ? includedModel() : null);

// Which model does which job (2026-12-03, the owner's design): two models, the quick one and the careful one,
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
function modelsView() {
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
      { id: 'haiku', name: 'Haiku', tag: 'Best for basic reading and analysis', line: 'Best for basic reading and analysis. The cheaper of the two.' },
      { id: 'sonnet', name: 'Sonnet', tag: 'Best for more careful reading and analysis', line: 'Best for more careful reading and analysis. Costs more.' },
    ],
    jobs: JOBS.map((j) => ({
      id: j.id, name: j.name, what: j.what, on: kindFor(j.id), usual: j.usual,
      cost: round(used[j.id]?.cost || 0, 1000), requests: used[j.id]?.n || 0,
      each: { haiku: seen[j.id]?.haiku ?? each(j.tokens, 'haiku'), sonnet: seen[j.id]?.sonnet ?? each(j.tokens, 'sonnet') },
      measured: { haiku: seen[j.id]?.haiku != null, sonnet: seen[j.id]?.sonnet != null },
    })),
  };
}

/** Why the AI features are off, when the reason is the monthly limit. */
export const limitMessage = () => (!getSetting('anthropic_api_key') && includedOn() && overLimit()
  ? `This month's included AI use ($${includedLimit().toFixed(2)}) is used up. It starts again on the 1st, or you can add your own Anthropic key on the Settings page.`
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
export function aiStatus() {
  const month = thisMonth();
  const rows = db.prepare('SELECT feature, COUNT(*) n, SUM(cost) cost FROM ai_usage WHERE month = ? GROUP BY feature ORDER BY cost DESC').all(month);
  const last = db.prepare('SELECT month, SUM(cost) cost, COUNT(*) n FROM ai_usage WHERE month < ? GROUP BY month ORDER BY month DESC LIMIT 1').get(month);
  return {
    source: aiSource(),
    ownKey: !!getSetting('anthropic_api_key'),
    // Shown the steps for making a key of their own: a family copy with no AI available to it.
    bringOwn: familyCopy() && !getSetting('anthropic_api_key') && (hostOff() || !includedKey()),
    included: includedKey() && !hostOff() ? { on: includedOn(), limit: includedLimit(), used: round(spent('included')), usedUp: overLimit(), model: includedModel() } : null,
    models: modelsView(),
    usage: {
      month,
      cost: round(rows.reduce((a, r) => a + r.cost, 0)),
      requests: rows.reduce((a, r) => a + r.n, 0),
      by: rows.map((r) => ({ feature: FEATURES[r.feature] || r.feature, requests: r.n, cost: round(r.cost) })),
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
  app.get('/api/ai', (_req, res) => res.json(aiStatus()));
  // What was sent lately, and which categories are kept away from Claude.
  const sentView = () => ({
    log: db.prepare('SELECT at, feature, sent, source, model FROM ai_usage ORDER BY id DESC LIMIT 40').all().map((r) => ({ at: r.at, feature: FEATURES[r.feature] || r.feature, sent: r.sent || '', to: r.source === 'ha' ? "Home Assistant's AI" : r.source === 'other' ? sentTo(r.model) : 'Claude' })),
    private: privateCats(),
    categories: db.prepare("SELECT id, name, icon FROM categories WHERE kind = 'expense' AND hidden = 0 ORDER BY sort, name").all(),
  });
  app.get('/api/ai/sent', (_req, res) => res.json(sentView()));
  app.put('/api/ai/private', (req, res) => {
    const known = new Set(db.prepare("SELECT id FROM categories WHERE kind = 'expense'").all().map((c) => c.id));
    const ids = [...new Set((Array.isArray(req.body?.ids) ? req.body.ids : []).map(Number).filter((n) => known.has(n)))];
    setSetting('ai_private_cats', JSON.stringify(ids));
    res.json(sentView());
  });
  // Move a job to the other model, or put every job back where it started.
  app.put('/api/ai/models', (req, res) => {
    if (forcedModel()) return res.status(400).json({ error: 'The model is set by whoever hosts this copy.' });
    if (req.body?.reset) { setSetting('ai_models', '{}'); return res.json(aiStatus()); }
    const j = JOBS.find((x) => x.id === req.body?.job); const to = String(req.body?.model || '');
    if (!j || !KINDS[to]) return res.status(400).json({ error: 'Choose a job and one of the two models.' });
    const m = moved(); if (to === j.usual) delete m[j.id]; else m[j.id] = to;
    setSetting('ai_models', JSON.stringify(m));
    res.json(aiStatus());
  });
  app.put('/api/ai/included', (req, res) => { if (hostOff()) return res.status(400).json({ error: "The included AI isn't offered on this copy. Add your own Anthropic key to use the AI features." }); setSetting('ai_included', req.body?.on ? '1' : '0'); res.json(aiStatus()); });
}
