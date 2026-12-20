// A third way to the AI features: an AI service the household chooses, on a key of its own (any service that
// takes the common request shape, not only one).
//
// Almost every AI service now accepts one request shape, the "chat completions" format OpenAI made common: Grok
// (xAI), ChatGPT (OpenAI), Gemini (Google), Mistral, OpenRouter (which reaches many models), and programs that run a
// model on the household's own computer (Ollama, LM Studio). So this is one route, not one per company.
//
// It carries the BASIC set, exactly as Home Assistant's AI does (server/haai.js): the dashboard recap, category
// suggestions, and a plain-spoken CFO that answers from one bundle of figures. Everything that leans on Claude's own
// service (reading receipts, statements and pay stubs, logos, the CFO's look-ups, official-site searches and proposed
// changes) still needs an Anthropic key, as it does with Home Assistant's AI. Claude stays the default; this is off
// until the household chooses it, and the household's names are hidden from it like from any AI (mask/unmask in the
// callers).
//
//   settings   ai_via ('other' when chosen; 'ha' is Home Assistant's), ai_other_service (an id in SERVICES),
//              ai_other_model, ai_other_url (only for 'own'), ai_other_key (a secret: never sent to the page,
//              left out of shared backups, gone from a look-only copy)
//
// Where the key goes: only to the address of the service chosen. The known services' addresses are fixed here. An
// address of the household's own (a model on their own computer) is offered only where the household runs Ledger
// itself; on a copy someone else hosts it is refused, so a household can't point the host's server at the host's own
// network. Redirects are never followed, so the key never goes on to another address.
import { db, getSetting, setSetting, ledgerMark, replacedAnswer, stillSame, LedgerReplaced } from './db.js';
import { guardedRequest } from './safefetch.js';
import { say, fail, sayError } from './i18n.js';

const ADDON = () => process.env.LEDGER_INGRESS === '1';   // the Home Assistant app

export const SERVICES = [
  { id: 'xai', name: 'Grok', maker: 'xAI', base: 'https://api.x.ai/v1', keys: 'https://console.x.ai/', hint: 'xai-…' },
  { id: 'openai', name: 'ChatGPT', maker: 'OpenAI', base: 'https://api.openai.com/v1', keys: 'https://platform.openai.com/api-keys', hint: 'sk-…' },
  { id: 'gemini', name: 'Gemini', maker: 'Google', base: 'https://generativelanguage.googleapis.com/v1beta/openai', keys: 'https://aistudio.google.com/apikey', hint: 'AIza…' },
  { id: 'mistral', name: 'Mistral', maker: 'Mistral AI', base: 'https://api.mistral.ai/v1', keys: 'https://console.mistral.ai/api-keys', hint: '' },
  { id: 'openrouter', name: 'OpenRouter', maker: 'OpenRouter', base: 'https://openrouter.ai/api/v1', keys: 'https://openrouter.ai/settings/keys', hint: 'sk-or-…' },
  { id: 'own', name: 'A model on your own computer', maker: '', base: '', keys: '', hint: '' },
];
const serviceOf = (id) => SERVICES.find((s) => s.id === id);

/** Whether an address of the household's own may be used here: not on a copy someone else hosts. */
// Nor on the public demo (2026-12-08, the second model's security review): there only the demo's list of allowed
// changes stood between a stranger and the demo machine's inside addresses.
export const ownAllowed = () => !process.env.LEDGER_SETUP_CODE && process.env.LEDGER_DEMO !== '1';   // familyCopy() in ai.js, read here without importing it

/** An address of the household's own, as typed: http or https, no name and password in it. Null if unusable. */
export function ownAddress(text) {
  const t = String(text || '').trim().replace(/\/+$/, '');
  if (!t || t.length > 300) return null;
  let u;
  try { u = new URL(/^[a-z]+:\/\//i.test(t) ? t : `http://${t}`); } catch { return null; }
  if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password || !u.hostname) return null;
  // No ?query or #part: Ledger adds /models or /chat/completions, and a query would let the address choose the whole path.
  if (u.search || u.hash || /[?#]/.test(t)) return null;
  return u.href.replace(/\/+$/, '');
}

const chosen = () => serviceOf(getSetting('ai_other_service'));
/** The key already saved, offered again only to the same service at the same address (2026-12-08, the security review:
 *  before, a new own address with no key typed was sent the saved key). */
function savedKeyFor(service, url) {
  if (getSetting('ai_other_service') !== service.id) return '';
  if (service.id === 'own' && ownAddress(url) !== ownAddress(getSetting('ai_other_url'))) return '';
  return getSetting('ai_other_key');
}
/** The address requests go to, or '' when none can be used. */
function baseOf(service, url) {
  if (!service) return '';
  if (service.id !== 'own') return service.base;
  return ownAllowed() ? ownAddress(url) || '' : '';
}

/** Where a request noted in ai_usage went, from its `model` ("xai:grok-…"), for "What has been sent". */
export const sentTo = (model) => { const s = serviceOf(String(model || '').split(':')[0]); return s && s.id !== 'own' ? s.name : 'your own AI'; };

/** Whether the household has chosen another AI service for the basic features. */
// A known service needs its key too: a Ledger brought in from a file made without its connections keeps the choice but
// not the key, and must not start sending the month's figures without one (2026-12-08, the security review).
export const viaOther = () => getSetting('ai_paused') !== '1' && getSetting('ai_via') === 'other' && !!baseOf(chosen(), getSetting('ai_other_url')) && !!getSetting('ai_other_model') && (chosen()?.id === 'own' || !!getSetting('ai_other_key'));

/** What to call it on screen: the service's own product name, or "your AI" when Ledger can't know what it is. */
export function otherName() {
  const s = chosen();
  return !s || s.id === 'own' || s.id === 'openrouter' ? 'your AI' : s.name;
}
/** Who receives what is sent, for the line under the CFO's question box: the company, or the household's own computer. */
export function otherTo() { const s = chosen(); return !s || s.id === 'own' ? 'the AI on your own computer' : s.maker; }
/** Whether the model chosen is Claude after all (through OpenRouter, say): then Claude keeps its name. */
export const otherIsClaude = () => /claude|anthropic/i.test(getSetting('ai_other_model'));

const thisMonth = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const label = (s) => (s && s.id !== 'own' ? s.name : 'Your AI');

// At most 4 MB of an answer is read, so a wrong address that answers with something huge can't use up the phone's memory.
const MAX = 4 * 1024 * 1024;

/** The answer's text, read in pieces and dropped as soon as it passes `most` bytes (an error marked `tooLarge`).
 *  Through a web stream reader, which Node's own fetch and the phone engine's (an ordinary Response made from what the
 *  app's networking handed back, phone-shim/phone-prelude.js) both give. */
async function readCapped(res, most, stop) {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const parts = []; let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > most) { stop(); reader.cancel().catch(() => {}); throw Object.assign(new Error('too large'), { tooLarge: true }); }
    parts.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
  }
  return Buffer.concat(parts).toString('utf8');
}

/** One request to the service. Errors are turned into plain words here; the service's own text is never logged. */
async function call(service, base, key, path, body) {
  const who = label(service);
  const tooBig = () => fail('{service} sent back far more than an answer. Check the address.', { service: who });
  const slow = () => fail('{service} took too long to answer.', { service: who });
  const unreachable = () => (service.id === 'own' ? new Error("Ledger couldn't reach that address. Check the program is running and the address is right.") : fail("Ledger couldn't reach {service}. Try again in a moment.", { service: service.name }));
  // A redirect is never followed, so the key can't be carried to another address.
  const moved = () => fail('{service} sent Ledger to another address. Type the address it ends up at.', { service: who });
  const headers = { 'Content-Type': 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}) };
  const method = body ? 'POST' : 'GET', payload = body ? JSON.stringify(body) : null, wait = body ? 120_000 : 20_000;
  let status, text = '';
  if (service.id === 'own' && ADDON()) {
    // In the Home Assistant app an address of the household's own goes under the same rules as the calendar and
    // team-website readers (server/safefetch.js), checked as the connection is made: never the Supervisor, its network,
    // Home Assistant, or this Ledger itself.
    let r;
    try { r = await guardedRequest(new URL(`${base}${path}`), { method, headers, body: payload, most: MAX, timeout: wait }); } catch (e) {
      if (e.refused) throw new Error(e.message);
      if (e.tooLarge) throw tooBig();
      if (e.timedOut) throw slow();
      throw unreachable();
    }
    if (r.location || (r.status >= 300 && r.status < 400)) throw moved();
    status = r.status; text = r.body.toString('utf8');
  } else {
    const stop = new AbortController();
    let late = false;
    const timer = setTimeout(() => { late = true; stop.abort(); }, wait);
    try {
      let res;
      // 'manual' rather than 'error': the phone's engine hands requests to the app's own networking, which honors only
      // 'manual' (NetBridge.swift).
      try { res = await fetch(`${base}${path}`, { method, redirect: 'manual', signal: stop.signal, headers, ...(payload ? { body: payload } : {}) }); } catch {
        throw late ? slow() : unreachable();
      }
      if ((res.status >= 300 && res.status < 400) || res.type === 'opaqueredirect') { stop.abort(); throw moved(); }
      if (Number(res.headers.get('content-length')) > MAX) { stop.abort(); throw tooBig(); }
      status = res.status;
      // Read in pieces and stopped at the cap (2026-12-09; before, the whole answer was read
      // first and only then measured).
      try { text = await readCapped(res, MAX, () => stop.abort()); } catch (e) {
        if (e.tooLarge) throw tooBig();
        if (late) throw slow();
        text = '';   // unreadable: said below
      }
    } finally { clearTimeout(timer); }
  }
  let data = null;
  try { data = JSON.parse(text); } catch { /* read below */ }
  const ok = status >= 200 && status < 300;
  if (ok && data) return data;
  // The service's own explanation is shown, cut short, because it is often the useful part ("model not found",
  // "credit balance too low"); it is never written to a log.
  const said = typeof data?.error?.message === 'string' ? data.error.message : typeof data?.error === 'string' ? data.error : typeof data?.message === 'string' ? data.message : '';
  const theirs = said ? [' It said: "{said}"', { said: [said.replace(/\s+/g, ' ').trim().slice(0, 160)] }] : '';
  if (status === 401 || status === 403) throw fail("{service} didn't accept that key.{theirs}", { service: who, theirs });
  if (status === 404) throw fail("{service} doesn't know that model, or that address isn't an AI service.{theirs}", { service: who, theirs });
  if (status === 402 || status === 429) throw fail('{service} turned the request down: out of credit, or too many requests for now.{theirs}', { service: who, theirs });
  if (!ok) throw fail('{service} answered with an error ({status}).{theirs}', { service: who, status, theirs });
  throw fail("{service} gave an answer Ledger couldn't read.", { service: who });
}

// Models that can't hold a conversation, left out of the menu.
const NOT_CHAT = /embed|tts|whisper|dall-e|image|audio|moderation|realtime|transcri|speech|rerank|ocr|guard|vision-preview/i;
// The one chosen first in the menu, so "Check and use" works without a choice: an everyday, low-cost model of each
// service, by name pattern (names change; a pattern that no longer matches simply falls through to the next).
const SUGGEST = {
  xai: [/^grok-4(-[\d.]+)?(-fast)?$/, /^grok-4/, /^grok-3-mini/, /^grok/],
  openai: [/^gpt-5(\.\d+)?-mini$/, /^gpt-5(\.\d+)?$/, /^gpt-4\.1-mini$/, /^gpt-4o-mini$/, /^gpt-/],
  gemini: [/^gemini-[\d.]+-flash$/, /^gemini-[\d.]+-flash/, /^gemini/],
  mistral: [/^mistral-medium-latest$/, /^mistral-small-latest$/, /^mistral-large-latest$/, /latest$/],
};
export function suggestModel(id, models) {
  for (const p of SUGGEST[id] || []) { const m = models.find((x) => p.test(x)); if (m) return m; }
  return models[0] || '';
}

/** The models the service offers to this key, for the menu. */
export async function otherModels({ service: id, key, url } = {}) {
  const service = serviceOf(id);
  if (!service) throw new Error('Choose a service first.');
  if (service.id === 'own' && !ownAllowed()) throw new Error("A model on your own computer can't be used on a copy someone else runs for you.");
  const base = baseOf(service, url);
  if (!base) throw new Error('Type the address the program on your computer gives, such as http://localhost:11434/v1 for Ollama.');
  const useKey = String(key || '').trim() || savedKeyFor(service, url);
  if (service.id !== 'own' && !useKey) throw fail('Paste your {service} key first.', { service: service.name });
  const data = await call(service, base, useKey, '/models');
  const list = Array.isArray(data?.data) ? data.data : Array.isArray(data?.models) ? data.models : [];
  return [...new Set(list.map((m) => String(m?.id || m?.name || '').replace(/^models\//, '')).filter((m) => m && m.length < 120 && !NOT_CHAT.test(m)))].sort().slice(0, 300);
}

/**
 * One request: instructions in, text out, like haAsk. `sent` says in plain words what went, for the household's own
 * record (Settings, "What has been sent"). What it costs is billed by the service; Ledger records the request only.
 */
export async function otherAsk(_task, instructions, feature, sent = '') {
  if (!viaOther()) throw new Error('No other AI is switched on for Ledger.');
  return askService(chosen(), getSetting('ai_other_url'), getSetting('ai_other_key'), getSetting('ai_other_model'), instructions, feature, sent);
}

/** One request to a given service, saved or not yet: choosing one checks it this way before anything is saved. */
async function askService(service, url, key, model, instructions, feature, sent, same = ledgerMark()) {
  const data = await call(service, baseOf(service, url), key, '/chat/completions', {
    model, messages: [{ role: 'user', content: String(instructions).slice(0, 60000) }],
  });
  // The record of what was sent belongs to the Ledger it was sent for; if another has replaced it meanwhile, nothing is written.
  stillSame(same);
  const content = data?.choices?.[0]?.message?.content;
  const text = typeof content === 'string' ? content : Array.isArray(content) ? content.map((p) => (typeof p === 'string' ? p : p?.text || '')).join('') : '';
  try {
    db.prepare('INSERT INTO ai_usage (at, month, feature, model, source, input_tokens, output_tokens, cost, sent) VALUES (?,?,?,?,?,?,?,0,?)')
      .run(Date.now(), thisMonth(), feature, `${service.id}:${model}`.slice(0, 120), 'other', Number(data?.usage?.prompt_tokens) || 0, Number(data?.usage?.completion_tokens) || 0, String(sent).slice(0, 300));
  } catch { /* the reply still stands */ }
  // Some models think aloud between <think> marks before answering; only the answer is kept.
  const answer = text.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
  if (!answer) throw fail('{service} gave no answer. Try again.', { service: label(service) });
  return answer;
}

/** What Settings shows. The key itself never leaves the server. */
export function otherStatus() {
  const s = chosen();
  return {
    on: viaOther(), service: s?.id || '', model: getSetting('ai_other_model'), url: s?.id === 'own' ? getSetting('ai_other_url') : '',
    hasKey: !!getSetting('ai_other_key'), name: otherName(), claude: otherIsClaude(), ownAllowed: ownAllowed(),
    services: SERVICES.filter((x) => x.id !== 'own' || ownAllowed()).map(({ id, name, maker, keys, hint }) => ({ id, name, maker, keys, hint })),
  };
}

function forget() {
  for (const k of ['ai_other_key', 'ai_other_service', 'ai_other_model', 'ai_other_url']) setSetting(k, '');
  if (getSetting('ai_via') === 'other') setSetting('ai_via', '');
}

export function installOtherAi(app) {
  app.get('/api/ai/other', (_req, res) => res.json(otherStatus()));
  app.post('/api/ai/other/models', async (req, res) => {
    try { const models = await otherModels(req.body || {}); res.json({ models, suggested: suggestModel(String(req.body?.service || ''), models) }); } catch (e) { res.status(400).json({ error: sayError(req, e) }); }
  });
  app.put('/api/ai/other', async (req, res) => {
    const b = req.body || {};
    if (b.on === false) { forget(); return res.json(otherStatus()); }
    const service = serviceOf(String(b.service || ''));
    if (!service) return res.status(400).json({ error: 'Choose which AI to use.' });
    if (service.id === 'own' && !ownAllowed()) return res.status(400).json({ error: "A model on your own computer can't be used on a copy someone else runs for you." });
    const url = service.id === 'own' ? ownAddress(b.url) : '';
    if (service.id === 'own' && !url) return res.status(400).json({ error: 'Type the address the program on your computer gives, such as http://localhost:11434/v1 for Ollama.' });
    const key = String(b.key || '').trim() || savedKeyFor(service, url);
    if (service.id !== 'own' && !key) return res.status(400).json({ error: say(req, 'Paste your {service} key.', { service: service.name }) });
    if (key.length > 400 || /\s/.test(key)) return res.status(400).json({ error: "That doesn't look like a key. Copy it again, without spaces." });
    const model = String(b.model || '').trim();
    if (!model || model.length > 120) return res.status(400).json({ error: 'Choose a model.' });
    // Prove it answers before anything is saved: the choice is checked as it stands, and only an answer saves it, all
    // at once, ending a pause (server/ai.js, aiPaused) in the same step. Nothing saved before means nothing to put
    // back if it fails, and a stop part-way through leaves the Ledger as it was.
    const same = ledgerMark();
    try { await askService(service, url || '', key, model, 'Reply with the single word: ready', 'check', 'a one-word test, to see that it answers', same); } catch (e) {
      if (replacedAnswer(res, e)) return;
      return res.status(502).json({ error: sayError(req, e) });
    }
    if (!same()) return replacedAnswer(res, new LedgerReplaced());
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const [k, v] of [['ai_other_service', service.id], ['ai_other_key', key], ['ai_other_model', model], ['ai_other_url', url || ''], ['ai_via', 'other'], ['ai_paused', '']]) setSetting(k, v);
      db.exec('COMMIT');
    } catch (e) { try { db.exec('ROLLBACK'); } catch { /* nothing open */ } throw e; }
    res.json(otherStatus());
  });
}
