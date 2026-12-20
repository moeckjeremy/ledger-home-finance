// The server's own sentences (errors and notices the page shows as written) in the language of the device that
// asked. The page sends it as X-Ledger-Lang (src/lib.ts); anything without it, such as the widget, Siri, emails
// and Home Assistant, gets English. A sentence is looked up by its English text, so one not yet translated stays
// English. Stored data, values the page compares and what is sent to an AI are never translated here.
import one from './lang/one.js';
import two from './lang/two.js';

// Two parts, so the server's files can be translated side by side.
const BOOKS = { es: { ...one.es, ...two.es }, fr: { ...one.fr, ...two.fr } };

export function langOf(req) {
  const l = String(req?.headers?.['x-ledger-lang'] || '').toLowerCase();
  return Object.hasOwn(BOOKS, l) ? l : 'en';
}

export function say(req, en, vars) {
  const l = langOf(req);
  const s = l === 'en' ? en : Object.hasOwn(BOOKS[l], en) ? BOOKS[l][en] : en;
  return vars ? s.replace(/\{(\w+)\}/g, (m, k) => (Object.hasOwn(vars, k) ? String(vars[k]) : m)) : s;
}

/** Every `{ error: '…' }` a route answers with is put in the asker's language on its way out. */
export function translateErrors(req, res, next) {
  if (langOf(req) === 'en') return next();
  const json = res.json.bind(res);
  res.json = (body) => {
    if (body && typeof body === 'object' && typeof body.error === 'string') body = { ...body, error: say(req, body.error) };
    return json(body);
  };
  next();
}

/** For tests: the dictionaries. */
export const books = () => BOOKS;

// A sentence with blanks made deep inside a function that has no request at hand: the error's message is the
// English, and the route that catches it puts it in the asker's language with sayError. A blank's value may itself be
// [sentence, values], said the same way.
const fillIn = (req, en, vars) => say(req, en, vars && Object.fromEntries(Object.entries(vars).map(([k, v]) => [k, Array.isArray(v) ? fillIn(req, v[0], v[1]) : typeof v === 'string' ? say(req, v) : v])));
export function fail(en, vars) { return Object.assign(new Error(fillIn(null, en, vars)), { say: [en, vars] }); }
// A thrown value with no message gives none, as `e.message` did before, so an answer never gains an error it lacked.
export function sayError(req, e) { return Array.isArray(e?.say) ? fillIn(req, e.say[0], e.say[1]) : e?.message === undefined ? undefined : say(req, String(e.message)); }
