// VIPKid classes and pay.
//
// Reads the class schedule from VIPKid's calendar server (CalDAV) and turns it
// into expected pay, using VIPKid's pay rules as of 2026-11-15:
//   - $7 base per 25-minute class, $14 for a 50-minute class
//   - a monthly "participation incentive" per 25-minute unit that rises with the
//     number of units taught that month (a 50-minute class counts as two units)
//   - base pay arrives weekly on Fridays; a pay week runs Saturday 6 pm to the
//     next Saturday noon, Central time (it follows Beijing time)
//   - the month's incentive (counted over the calendar month, Beijing time) arrives with the
//     pay week that holds the month's last day
// Short-notice and other bonuses aren't on the calendar, so they aren't counted.
import { db, iso, getSetting, setSetting, once, ledgerMark, stillSame } from './db.js';
import { guardedRequest } from './safefetch.js';
import { fail, sayError } from './i18n.js';

db.exec('CREATE TABLE IF NOT EXISTS vk_classes (uid TEXT PRIMARY KEY, start TEXT NOT NULL, minutes INTEGER NOT NULL, summary TEXT NOT NULL DEFAULT \'\')');
// What the calendar can't say about a class, read from a pasted copy of the teacher's own schedule
// page or marked by hand: a trial class, one booked at short notice, a trial whose student didn't
// come. Keyed by the class's start time, because the calendar sync replaces its own rows.
// No student's name is ever kept.
db.exec('CREATE TABLE IF NOT EXISTS vk_marks (start TEXT PRIMARY KEY, trial INTEGER NOT NULL DEFAULT 0, short INTEGER NOT NULL DEFAULT 0, no_show INTEGER NOT NULL DEFAULT 0)');
// absent: the teacher missed the class, which costs a penalty.
if (!db.prepare('PRAGMA table_info(vk_marks)').all().some((c) => c.name === 'absent')) db.exec('ALTER TABLE vk_marks ADD COLUMN absent INTEGER NOT NULL DEFAULT 0');
// paid: what VIPKid's own payment page says the class paid; finish: how that page says it ended.
if (!db.prepare('PRAGMA table_info(vk_marks)').all().some((c) => c.name === 'paid')) db.exec("ALTER TABLE vk_marks ADD COLUMN paid REAL; ALTER TABLE vk_marks ADD COLUMN finish TEXT NOT NULL DEFAULT ''");

const BASE_25 = 7, BASE_50 = 14;
// VIPKid's rules as of 2026-11-28. Short notice adds $2 to a 25-minute class and $4 to a 50-minute
// one, and only on VIPEnglish and MC (Major Course) classes that aren't marked G-New; Global and
// Korea classes never get it. A trial whose student doesn't come pays $3.50 in all and doesn't
// count toward the incentive. A class the teacher misses pays nothing and costs $10, or $20 for
// a 50-minute one.
const SHORT_NOTICE = 2, TRIAL_NO_SHOW = 3.5, TEACHER_MISSED = 10;
const long = (c) => c.minutes >= 40;
// Incentive per class, by how many classes have been taught so far that month.
export const TIERS = [[20, 0.8], [40, 1.2], [60, 1.7], [90, 1.9], [130, 2.5], [180, 2.9], [Infinity, 3.2]];
const HOME_TZ = 'America/Chicago', VIPKID_TZ = 'Asia/Shanghai';
const DAY = 86400000;
const round = (n) => Math.round(n * 100) / 100;

export function incentiveFor(count) {
  let total = 0, floor = 0;
  for (const [top, rate] of TIERS) {
    if (count > floor) total += (Math.min(count, top) - floor) * rate;
    floor = top;
  }
  return round(total);
}
const baseFor = (c) => (c.paid != null ? c.paid : c.absent ? -TEACHER_MISSED * (long(c) ? 2 : 1) : c.noShow ? TRIAL_NO_SHOW : (long(c) ? BASE_50 : BASE_25) + (c.short ? SHORT_NOTICE * (long(c) ? 2 : 1) : 0));
// For the incentive, VIPKid counts 25-minute units: a 50-minute class is two.
// (Checked against a year of deposits: counting it as one came out low every month.)
const unitsFor = (c) => (c.noShow || c.absent ? 0 : long(c) ? 2 : 1);
const units = (list) => list.reduce((a, c) => a + unitsFor(c), 0);

// ---- Time zones -------------------------------------------------------------

/** The instant (ms) at which a wall-clock time occurs in a time zone. */
function zonedToUtc(y, mo, d, h, mi, s, tz) {
  const guess = Date.UTC(y, mo - 1, d, h, mi, s);
  let p;
  try {
    p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(guess)).map((x) => [x.type, x.value]));
  } catch { return guess; }
  const shown = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return guess - (shown - guess);
}
const monthIn = (ms, tz) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit' }).format(new Date(ms)).slice(0, 7);

// ---- Reading the calendar ---------------------------------------------------

const unescapeXml = (s) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#13;/g, '\r').replace(/&#10;/g, '\n').replace(/&amp;/g, '&');

function parseEvents(ics) {
  const lines = ics.replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '').split('\n');
  const events = [];
  let cur = null;
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') cur = {};
    else if (line === 'END:VEVENT') { if (cur) events.push(cur); cur = null; }
    else if (cur) {
      const i = line.indexOf(':');
      if (i < 0) continue;
      const [name, ...params] = line.slice(0, i).split(';');
      cur[name.toUpperCase()] = { value: line.slice(i + 1), tz: params.find((p) => /^TZID=/i.test(p))?.slice(5).replace(/"/g, ''), dateOnly: params.some((p) => /^VALUE=DATE$/i.test(p)) };
    }
  }
  const when = (p) => {
    const m = p?.value.match(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)(Z?)$/);
    if (!m || p.dateOnly) return null;
    const [, y, mo, d, h, mi, s, z] = m.map((x, i) => (i && i < 7 ? Number(x) : x));
    // Times with no zone are taken as Beijing time, VIPKid's own clock.
    return z ? Date.UTC(y, mo - 1, d, h, mi, s) : zonedToUtc(y, mo, d, h, mi, s, p.tz || VIPKID_TZ);
  };
  const out = [];
  for (const e of events) {
    if (/CANCEL/i.test(e.STATUS?.value || '')) continue;
    const start = when(e.DTSTART);
    if (start == null) continue;
    let minutes = 25;
    const end = when(e.DTEND);
    if (end != null) minutes = Math.round((end - start) / 60000);
    else {
      const d = e.DURATION?.value.match(/^PT(?:(\d+)H)?(?:(\d+)M)?/);
      if (d) minutes = Number(d[1] || 0) * 60 + Number(d[2] || 0);
    }
    if (minutes <= 0 || minutes > 180) continue;
    out.push({ uid: e.UID?.value || `${start}`, start: new Date(start).toISOString(), minutes, summary: (e.SUMMARY?.value || '').slice(0, 120) });
  }
  return out;
}

// The account's password goes only to the calendar server typed in: through server/safefetch.js's address rules, never
// along a redirect, and never to a calendar address on another server, whatever the server's own answer names.
async function dav(method, url, user, password, depth, body, origin) {
  if (url.origin !== origin) throw new Error("VIPKid's calendar pointed somewhere else. Check the server address in the Booking Calendar Sync guide.");
  let res;
  try {
    res = await guardedRequest(url, { method, body, most: 8_000_000, timeout: 25000,
      headers: { Authorization: `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`, Depth: String(depth), 'Content-Type': 'application/xml; charset=utf-8', 'User-Agent': 'Ledger calendar reader' } });
  } catch (e) {
    if (e.refused) throw new Error("That calendar server isn't one Ledger can reach from here.");
    if (e.tooLarge) throw new Error("VIPKid's calendar sent more than Ledger can read.");
    if (e.timedOut) throw new Error("VIPKid's calendar took too long to answer.");
    throw new Error("Ledger couldn't reach VIPKid's calendar.");
  }
  if (res.location) throw new Error("VIPKid's calendar sent Ledger to another address. Check the server address in the Booking Calendar Sync guide.");
  if (res.status === 401 || res.status === 403) throw new Error("VIPKid's calendar didn't accept that account and password. Check them in the Booking Calendar Sync guide.");
  if (res.status >= 400) throw fail("VIPKid's calendar returned an error (status {status}).", { status: res.status });
  return res.body.toString('utf8');
}

/** Reads the classes with the saved account, or with `typed` (being connected, not saved yet). Every request after the
 *  first and every write go only to the Ledger this began in (server/db.js, ledgerMark). */
export async function syncClasses(typed = null, same = ledgerMark()) {
  const server = typed ? typed.server : getSetting('vk_server'), user = typed ? typed.user : getSetting('vk_user'), password = typed ? typed.password : getSetting('vk_password');
  if (!server || !user) throw new Error('Connect your VIPKid calendar first.');
  const home = new URL(`${server.replace(/\/+$/, '').replace(/\/dav\.php$/, '')}/dav.php/calendars/${encodeURIComponent(user)}/`);
  const origin = home.origin;
  // 1. Which calendars does this account have?
  const listing = await dav('PROPFIND', home, user, password, 1,
    '<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/></d:prop></d:propfind>', origin);
  stillSame(same);
  const calendars = [...listing.matchAll(/<(?:\w+:)?response[\s>][\s\S]*?<\/(?:\w+:)?response>/g)]
    .filter((m) => /<(?:\w+:)?calendar[\s/>]/.test(m[0]))
    .map((m) => m[0].match(/<(?:\w+:)?href>([^<]+)</)?.[1]).filter(Boolean);
  if (!calendars.length) throw new Error('No calendars were found on that VIPKid account.');
  // 2. Every class from about ten weeks back to seven weeks ahead.
  const from = new Date(Date.now() - 75 * DAY), to = new Date(Date.now() + 50 * DAY);
  const stamp = (d) => d.toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  const query = `<?xml version="1.0"?><c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><c:calendar-data/></d:prop><c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"><c:time-range start="${stamp(from)}" end="${stamp(to)}"/></c:comp-filter></c:comp-filter></c:filter></c:calendar-query>`;
  const classes = new Map();
  for (const href of calendars) {
    let at; try { at = new URL(href, origin); } catch { continue; }
    if (at.origin !== origin) continue;   // a calendar on another server is skipped: the password goes nowhere else
    const xml = await dav('REPORT', at, user, password, 1, query, origin);
    stillSame(same);
    for (const m of xml.matchAll(/<(?:\w+:)?calendar-data[^>]*>([\s\S]*?)<\/(?:\w+:)?calendar-data>/g)) {
      for (const e of parseEvents(unescapeXml(m[1]))) classes.set(`${e.uid}|${e.start}`, e);
    }
  }
  // Replace what we hold for that window, so canceled classes disappear.
  db.exec('BEGIN');
  try {
    // VIPKid's calendar only lists upcoming classes, so classes already taught
    // are kept as they are; only the future part is replaced.
    db.prepare('DELETE FROM vk_classes WHERE start >= ? AND start < ?').run(new Date().toISOString(), to.toISOString());
    const ins = db.prepare('INSERT OR REPLACE INTO vk_classes (uid, start, minutes, summary) VALUES (?,?,?,?)');
    for (const [key, e] of classes) if (e.start < to.toISOString()) ins.run(key, e.start, e.minutes, e.summary);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  setSetting('vk_last_sync', Date.now());
  setSetting('vk_last_error', '');
  calibrate();
  return { classes: classes.size, calendars: calendars.length };
}

// ---- Pay --------------------------------------------------------------------

/**
 * Classes taught in a month before the calendar sync began, entered by hand.
 * They count toward that month's goal and incentive.
 */
function taughtBefore(ym) {
  try { const o = JSON.parse(getSetting('vk_taught_before', 'null')); return o && o.month === ym ? Math.max(0, Math.round(o.count) || 0) : 0; } catch { return 0; }
}

const allClasses = () => once('vipkid.allClasses', readClasses);
const readClasses = () => db.prepare('SELECT c.uid, c.start, c.minutes, m.trial, m.short, m.no_show, m.absent, m.paid FROM vk_classes c LEFT JOIN vk_marks m ON m.start = c.start ORDER BY c.start').all()
  .map((c) => ({ ms: Date.parse(c.start), minutes: c.minutes, trial: !!c.trial, short: !!c.short, // Only a TRIAL whose student doesn't come is cut and loses its incentive credit. A regular class
    // with a student no-show is paid in full (as VIPKid's payment page shows).
    noShow: !!c.no_show && !!c.trial, absent: !!c.absent, paid: c.paid == null ? null : Number(c.paid), pasted: String(c.uid).startsWith('paste|') }));

// ---- A pasted schedule ------------------------------------------------------

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

/**
 * Reads classes out of text copied from the teacher's schedule page. Each class starts with a
 * line like "Nov 28 2026 09:30PM", followed by "BJT Nov 29 11:30 AM", the course ("... Trial",
 * "... Major Course"), the lesson, 25 or 50, the student, then tags such as "Short Notice" and a
 * status. Only the time, the length and those two facts are taken; names are read past and dropped.
 */
export function parseSchedule(text) {
  // A page copied from a browser can arrive with its cells split by tabs instead of new lines, with
  // non-breaking spaces, or with the Beijing time on the same line as the local one.
  const lines = String(text || '').replace(/\r/g, '').replace(/[\u00a0\u2007\u202f]/g, ' ')
    .replace(/ *(BJT +[A-Za-z]{3})/g, '\n$1')
    .split(/[\n\t]+/).map((l) => l.replace(/ {2,}/g, ' ').trim());
  const head = /^([A-Za-z]{3})[a-z]*\.? +(\d{1,2}),? +(\d{4}),? +(\d{1,2}):(\d{2}) *([AP]M)$/i;
  const starts = lines.map((l, i) => (head.test(l) ? i : -1)).filter((i) => i >= 0);
  const out = [];
  starts.forEach((at, n) => {
    const block = lines.slice(at, n + 1 < starts.length ? starts[n + 1] : lines.length);
    const [, , , year] = block[0].match(head);
    const bjt = block.map((l) => l.match(/^BJT +([A-Za-z]{3})[a-z]*\.? +(\d{1,2}),? +(\d{1,2}):(\d{2}) *([AP]M)$/i)).find(Boolean);
    if (!bjt) return;
    const localMonth = MONTHS[block[0].slice(0, 3).toLowerCase()], mo = MONTHS[bjt[1].toLowerCase()];
    if (!localMonth || !mo) return;
    // Beijing is ahead of the teacher: late on Dec 31 at home is already January there.
    const y = Number(year) + (localMonth === 12 && mo === 1 ? 1 : localMonth === 1 && mo === 12 ? -1 : 0);
    const hour = (Number(bjt[3]) % 12) + (/pm/i.test(bjt[5]) ? 12 : 0);
    const start = new Date(zonedToUtc(y, mo, Number(bjt[2]), hour, Number(bjt[4]), 0, VIPKID_TZ)).toISOString();
    const len = block.find((l) => /^(25|50)$/.test(l));
    const body = block.slice(2).join('\n');
    out.push({
      start, minutes: len ? Number(len) : 25,
      trial: /\bTrial\b/i.test(block[2] || '') || /\bTrial\b/i.test(block[3] || ''),
      // Booked at short notice, and of a kind that is paid for it: a VIPEnglish or MC (Major Course)
      // class, not marked G-New, and not a Global or Korea one.
      tagged: /^Short Notice$/im.test(body),
      short: /^Short Notice$/im.test(body) && (/VIP ?English/i.test(body) || /\bMC\b|Major Course/i.test(body))
        && !/^G-? ?New$/im.test(body) && !/\b(Global|Korea)\b/i.test(body),
      // The page words a missed class its own way; these are guesses at it until one is seen.
      absent: /TEACHER[_ ]NO[_ ]?SHOW/i.test(body),
      noShow: !/TEACHER[_ ]NO[_ ]?SHOW/i.test(body) && /NO[_ ]?SHOW/i.test(body),
      canceled: /^CANCEL/im.test(body),
    });
  });
  return out;
}

/**
 * The other page that can be pasted: VIPKid's payment details, one class after another as
 *   2026-11-17 21:00 / the course code / the lesson / AS_SCHEDULED / a one-word label / 7.00
 * It has no students' names, and it says what each class really paid, so nothing has to be worked
 * out. Its clock isn't labeled: both Beijing time and home time are tried against the classes
 * already on the calendar, and the one that matches more of them is taken.
 */
export function parsePayments(text, known = new Set()) {
  const lines = String(text || '').replace(/\r/g, '').replace(/[\u00a0\u2007\u202f]/g, ' ').split(/[\n\t]+/).map((l) => l.replace(/ {2,}/g, ' ').trim()).filter(Boolean);
  const head = /^(\d{4})-(\d{2})-(\d{2}) (\d{1,2}):(\d{2})(?::\d{2})?$/;
  const starts = lines.map((l, i) => (head.test(l) ? i : -1)).filter((i) => i >= 0);
  const raw = [];
  starts.forEach((at, n) => {
    const block = lines.slice(at, n + 1 < starts.length ? starts[n + 1] : lines.length);
    const money = block.slice(1).filter((l) => /^-?\$?\d+(\.\d{1,2})?$/.test(l)).pop();
    if (money == null) return;
    const body = block.slice(1).join('\n');
    const finish = block.slice(1).find((l) => /^[A-Z]+(_[A-Z]+)+$/.test(l)) || '';
    raw.push({ when: block[0].match(head).slice(1, 6).map(Number), paid: Number(money.replace('$', '')), finish, trial: /\bTrial\b/i.test(body), tagged: /Short Notice/i.test(body) });
  });
  const at = (tz) => raw.map((c) => new Date(zonedToUtc(c.when[0], c.when[1], c.when[2], c.when[3], c.when[4], 0, tz)).toISOString());
  const bj = at(VIPKID_TZ), home = at(HOME_TZ);
  const hits = (list) => list.filter((x) => known.has(x)).length;
  const use = hits(home) > hits(bj) ? home : bj;
  return raw.map((c, i) => ({
    start: use[i], paid: c.paid, finish: c.finish, trial: c.trial, tagged: c.tagged, short: false,
    // Longer classes pay double; a class cut to half or less is still taken as the length the calendar has.
    minutes: c.paid >= BASE_50 ? 50 : 25,
    absent: /TEACHER/i.test(c.finish) && /NO_?SHOW|ABSEN/i.test(c.finish),
    noShow: !/TEACHER/i.test(c.finish) && /NO_?SHOW|ABSEN/i.test(c.finish),
    canceled: false,
  }));
}

/**
 * What the confirmed classes say about the calendar. Every class pasted from the payment page is
 * a class whose outcome is known, so comparing those with what the calendar alone would have said
 * (a 25-minute class is one unit and $7, a 50-minute one two and $14) gives three corrections for
 * the classes not confirmed yet: how much the pay runs above or below standard (short notice, late
 * feedback, no-shows), how many incentive units survive, and how many classes turn up that the
 * calendar never listed. Taken over the last 60 days, used once 40 classes are confirmed, and
 * held within 15% either way so a strange fortnight can't run off with the forecast.
 */
function learned(all, now) {
  const seen = all.filter((c) => c.paid != null && c.ms <= now && c.ms > now - 60 * DAY);
  const none = { on: false, confirmed: seen.length, pay: 1, units: 1, extra: 0, payAll: 1, unitsAll: 1 };
  if (seen.length < 40) return none;
  const std = (c) => (long(c) ? BASE_50 : BASE_25), stdUnits = (c) => (long(c) ? 2 : 1);
  const hold = (n) => Math.min(1.15, Math.max(0.85, n));
  const listed = seen.filter((c) => !c.pasted);
  if (!listed.length) return none;
  const pay = seen.reduce((a, c) => a + c.paid, 0) / seen.reduce((a, c) => a + std(c), 0);
  const unitsKept = seen.reduce((a, c) => a + unitsFor(c), 0) / seen.reduce((a, c) => a + stdUnits(c), 0);
  const extra = (seen.length - listed.length) / listed.length;
  return { on: true, confirmed: seen.length, pay, units: unitsKept, extra, payAll: hold(pay * (1 + extra)), unitsAll: hold(unitsKept * (1 + extra)) };
}

/** Keeps what a pasted schedule says, and adds any class the calendar doesn't have. */
function keepSchedule(text) {
  let found = parseSchedule(text).filter((c) => !c.canceled);
  let payments = false;
  if (!found.length) {
    found = parsePayments(text, new Set(db.prepare('SELECT start FROM vk_classes').all().map((r) => r.start)));
    payments = found.length > 0;
  }
  if (payments) {
    // The payment page settles a class: what it paid, and how it ended.
    const pay = db.prepare('INSERT INTO vk_marks (start, trial, no_show, absent, paid, finish) VALUES (?,?,?,?,?,?) ON CONFLICT(start) DO UPDATE SET trial = MAX(trial, excluded.trial), no_show = excluded.no_show, absent = excluded.absent, paid = excluded.paid, finish = excluded.finish');
    const has = db.prepare('SELECT 1 FROM vk_classes WHERE start = ?');
    const add = db.prepare("INSERT OR IGNORE INTO vk_classes (uid, start, minutes, summary) VALUES (?,?,?,'Pasted')");
    let added = 0;
    const kinds = {};
    for (const c of found) {
      pay.run(c.start, c.trial ? 1 : 0, c.noShow ? 1 : 0, c.absent ? 1 : 0, c.paid, c.finish);
      if (!has.get(c.start)) { add.run(`paste|${c.start}`, c.start, c.minutes); added++; }
      kinds[c.finish || 'no status'] = (kinds[c.finish || 'no status'] || 0) + 1;
    }
    return { read: found.length, payments: true, total: round(found.reduce((a, c) => a + c.paid, 0)), kinds, added, trials: found.filter((c) => c.trial).length, short: 0, unpaidShort: 0 };
  }
  const mark = db.prepare('INSERT INTO vk_marks (start, trial, short, no_show, absent) VALUES (?,?,?,?,?) ON CONFLICT(start) DO UPDATE SET trial = excluded.trial, short = excluded.short, no_show = MAX(no_show, excluded.no_show), absent = MAX(absent, excluded.absent)');
  const has = db.prepare('SELECT 1 FROM vk_classes WHERE start = ?');
  const add = db.prepare("INSERT OR IGNORE INTO vk_classes (uid, start, minutes, summary) VALUES (?,?,?,'Pasted')");
  let added = 0;
  for (const c of found) {
    mark.run(c.start, c.trial ? 1 : 0, c.short ? 1 : 0, c.trial && c.noShow ? 1 : 0, c.absent ? 1 : 0);
    if (!has.get(c.start)) { add.run(`paste|${c.start}`, c.start, c.minutes); added++; }
  }
  return { read: found.length, trials: found.filter((c) => c.trial).length, short: found.filter((c) => c.short).length, unpaidShort: found.filter((c) => c.tagged && !c.short).length, added };
}

/** The pay week a Friday's payment covers: Saturday 6 pm to Saturday noon, Central. */
function payWeek(friday, lagWeeks) {
  const [y, m, d] = friday.split('-').map(Number);
  const endDay = new Date(Date.UTC(y, m - 1, d - 6 - 7 * (lagWeeks - 1)));
  const startDay = new Date(endDay.getTime() - 7 * DAY);
  const at = (day, hour) => zonedToUtc(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), hour, 0, 0, HOME_TZ);
  return { start: at(startDay, 18), end: at(endDay, 12) };
}

/**
 * When last month's incentive is paid: with the pay week that holds that month's last day, so
 * the Friday after the Saturday on or after it. Checked against past deposits on
 * 2026-11-28. The rule before this, "the
 * Friday on or after the 5th", was a week early whenever a month ended on a Sunday.
 */
function incentiveFriday(ym) {
  const [y, m] = ym.split('-').map(Number);
  const last = Date.UTC(y, m - 1, 0);
  const saturday = last + ((6 - new Date(last).getUTCDay() + 7) % 7) * DAY;
  return new Date(saturday + 6 * DAY).toISOString().slice(0, 10);
}
const prevMonth = (ym) => { const [y, m] = ym.split('-').map(Number); return iso(new Date(y, m - 2, 1)).slice(0, 7); };
const lag = () => Number(getSetting('vk_pay_lag_weeks', '1')) || 1;

/** What a given Friday's VIPKid payment should be, from the classes on the calendar. */
export function expectedPayment(friday, classes = allClasses(), lagWeeks = lag()) {
  if (!classes.length) return null;
  const week = payWeek(friday, lagWeeks);
  // Only trust weeks the synced calendar actually covers.
  if (week.end < classes[0].ms) return null;
  const inWeek = classes.filter((c) => c.ms >= week.start && c.ms < week.end);
  // A class the payment page has confirmed is worth what it paid; the rest are adjusted by what
  // the confirmed ones have shown.
  const know = learned(classes, Date.now());
  const base = round(inWeek.reduce((a, c) => a + (c.paid != null ? c.paid : baseFor(c) * know.payAll), 0));
  const ym = friday.slice(0, 7);
  let incentive = 0, incentiveClasses = 0;
  if (incentiveFriday(ym) === friday) {
    incentiveClasses = units(classes.filter((c) => monthIn(c.ms, VIPKID_TZ) === prevMonth(ym))) + taughtBefore(prevMonth(ym));
    incentive = incentiveFor(incentiveClasses);
  }
  return {
    amount: round(base + incentive), base, incentive, incentiveClasses, classes: inWeek.length,
    weekOver: week.end <= Date.now(), weekStarted: week.start <= Date.now(),
  };
}

/** Work out, from past deposits, how many weeks after a pay week its Friday payment arrives. */
function calibrate() {
  const classes = allClasses();
  const deposits = db.prepare("SELECT date, amount FROM transactions WHERE category_id = ? AND amount > 0 AND date >= ? ORDER BY date").all(Number(getSetting('vipkid_category_id')), iso(new Date(Date.now() - 70 * DAY)));
  let best = null;
  for (const l of [1, 2]) {
    let error = 0, n = 0;
    for (const dep of deposits) {
      // Deposits land on Friday, occasionally Thursday.
      const d = new Date(`${dep.date}T12:00:00`);
      const friday = iso(new Date(d.getTime() + ((5 - d.getDay() + 7) % 7) * DAY));
      const e = expectedPayment(friday, classes, l);
      if (!e || !e.weekOver) continue;
      error += Math.abs(e.amount - dep.amount);
      n++;
    }
    if (n >= 3 && (!best || error / n < best.error)) best = { lag: l, error: error / n, n };
  }
  if (best) { setSetting('vk_pay_lag_weeks', best.lag); setSetting('vk_calibration', JSON.stringify(best)); }
}

const dayIn = (ms, tz) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
const utcDay = (t) => new Date(t).toISOString().slice(0, 10);
const weekdayOf = (day) => new Date(`${day}T00:00:00Z`).getUTCDay();

/**
 * Will the month reach the goal? Classes open for booking about three weeks ahead, so early
 * in a month its last days are still empty. Booked classes are counted as they stand; each day
 * after the last booked one is filled in with what that weekday has usually held over the last
 * eight weeks. Days and weekdays are VIPKid's own (Beijing), like the month itself.
 */
function onTarget(all, month, now, ym, target, booked) {
  const today = dayIn(now, VIPKID_TZ);
  const [y, m] = ym.split('-').map(Number);
  const lastOfMonth = `${ym}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
  // The last day anything is booked on, never earlier than today.
  const last = all.length ? dayIn(all[all.length - 1].ms, VIPKID_TZ) : today;
  const dayBefore = utcDay(Date.parse(`${ym}-01T00:00:00Z`) - DAY);
  let through = last < today ? today : last;
  through = through > lastOfMonth ? lastOfMonth : through < dayBefore ? dayBefore : through;
  // What each weekday usually holds: the last eight whole weeks before today, or as many as are on record.
  const todayMs = Date.parse(`${today}T00:00:00Z`);
  const firstDay = all.length ? Date.parse(`${dayIn(all[0].ms, VIPKID_TZ)}T00:00:00Z`) : todayMs;
  const weeks = Math.min(8, Math.floor((todayMs - firstDay) / (7 * DAY)));
  const usual = [0, 0, 0, 0, 0, 0, 0];
  if (weeks >= 2) {
    const from = utcDay(todayMs - weeks * 7 * DAY);
    for (const c of all) {
      const d = dayIn(c.ms, VIPKID_TZ);
      if (d >= from && d < today) usual[weekdayOf(d)] += unitsFor(c) / weeks;
    }
  }
  // Week by week (Monday to Sunday), so a thin week stands out.
  const byWeek = [];
  for (const c of month) {
    const d = dayIn(c.ms, VIPKID_TZ), t = Date.parse(`${d}T00:00:00Z`);
    const mon = utcDay(t - ((weekdayOf(d) + 6) % 7) * DAY);
    let w = byWeek.find((x) => x.from === mon);
    if (!w) byWeek.push(w = { from: mon, units: 0, taught: 0 });
    w.units += unitsFor(c);
    if (c.ms <= now) w.taught += unitsFor(c);
  }
  byWeek.sort((p, q) => (p.from < q.from ? -1 : 1));
  // The pace for the days not open yet. The recent weeks can be dragged down by time off (a trip),
  // so when this month's own fullest week, among the weeks wholly inside it and already open for
  // booking, is busier than that, its pace is used instead, keeping the usual shape of the week.
  const usualWeek = usual.reduce((p, q) => p + q, 0);
  const whole = byWeek.filter((w) => w.from >= `${ym}-01` && utcDay(Date.parse(`${w.from}T00:00:00Z`) + 6 * DAY) <= through);
  const fullest = Math.max(0, ...whole.map((w) => w.units));
  const byMonth = fullest > usualWeek;
  const pace = byMonth ? (usualWeek > 0 ? usual.map((u) => (u * fullest) / usualWeek) : usual.map(() => fullest / 7)) : usual;
  let openDays = 0, expected = 0;
  for (let t = Date.parse(`${through}T00:00:00Z`) + DAY; utcDay(t) <= lastOfMonth; t += DAY) { openDays++; expected += pace[new Date(t).getUTCDay()]; }
  expected = Math.round(expected);
  // Classes still ahead (booked, or expected on the days not open yet) are adjusted by what the
  // confirmed classes have shown; classes already taught count as they stand.
  const know = learned(all, now);
  const ahead = units(month.filter((c) => c.ms > now && c.paid == null));
  const adjust = Math.round((ahead + expected) * (know.unitsAll - 1));
  const projected = booked + expected + adjust;
  const verdict = booked >= target ? 'reached'
    : openDays === 0 ? 'short'
      : weeks < 2 && !byMonth ? 'unknown'
        : projected >= target ? 'on' : projected >= target * 0.95 ? 'close' : 'behind';
  return {
    verdict, through, openDays, expected, projected, short: Math.max(0, target - projected),
    perOpenDay: openDays ? Math.max(0, Math.ceil(((target - booked) / openDays) * 10) / 10) : 0,
    usualWeek: Math.round(usualWeek), basisWeeks: weeks, weeks: byWeek,
    // Which pace filled in the open days: this month's fullest booked week, or the recent weeks.
    basis: byMonth ? 'month' : 'recent', paceWeek: Math.round(byMonth ? fullest : usualWeek),
    // What the forecast is worth: base pay plus the month's incentive at that count.
    projectedPay: round(month.reduce((p, c) => p + (c.ms > now && c.paid == null ? baseFor(c) * know.payAll : baseFor(c)), 0)
      + (booked - units(month)) * BASE_25 + expected * BASE_25 * know.payAll + incentiveFor(projected)),
    // What the confirmed classes changed, for the card to say.
    learned: know.on ? { confirmed: know.confirmed, adjust, pay: Math.round(know.pay * 1000) / 10, kept: Math.round(know.units * 1000) / 10, extra: Math.round(know.extra * 1000) / 10 } : { confirmed: know.confirmed },
  };
}

/** Progress toward the monthly class goal (266 by default, the August total). */
function goalStatus(month, now, ym, all) {
  const target = Math.max(1, Math.round(Number(getSetting('vk_goal', '266')) || 266));
  const before = taughtBefore(ym);
  const booked = units(month) + before, taught = units(month.filter((c) => c.ms <= now)) + before;
  // Days left in the month on VIPKid's (Beijing) calendar, counting today.
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: VIPKID_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(now)).map((x) => [x.type, Number(x.value)]));
  const daysLeft = new Date(Date.UTC(parts.year, parts.month, 0)).getUTCDate() - parts.day + 1;
  const remaining = Math.max(0, target - booked);
  const first = db.prepare('SELECT MIN(start) s FROM vk_classes').get().s;
  return {
    target, booked, taught, remaining, daysLeft, perDay: daysLeft ? Math.ceil((remaining / daysLeft) * 10) / 10 : 0,
    payAtGoal: round(target * BASE_25 + incentiveFor(target)),
    // Classes entered by hand are valued at the 25-minute rate.
    payBooked: round(month.reduce((a, c) => a + baseFor(c), 0) + before * BASE_25 + incentiveFor(booked)),
    taughtBefore: before,
    outlook: onTarget(all, month, now, ym, target, booked),
    // Next month, once classes are booked in it: bookings open about three weeks ahead.
    next: (() => {
      const [y, m] = ym.split('-').map(Number);
      const nm = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7);
      const list = all.filter((c) => monthIn(c.ms, VIPKID_TZ) === nm);
      if (!list.length) return null;
      const n = units(list);
      return { month: nm, booked: n, remaining: Math.max(0, target - n), outlook: onTarget(all, list, now, nm, target, n) };
    })(),
    // The calendar has nothing from earlier in this month: offer the hand-entered count.
    trackedFrom: first && monthIn(Date.parse(first), VIPKID_TZ) === ym && new Date(Date.parse(first)).getUTCDate() > 2 ? first.slice(0, 10) : null,
  };
}

/** The month's confirmed earnings: what each verified class paid, plus the incentive on the units they count for. */
export function madeSoFar(month) {
  const seen = month.filter((c) => c.paid != null);
  const classes = round(seen.reduce((a, c) => a + c.paid, 0)), incentive = incentiveFor(units(seen));
  return { count: seen.length, classes, incentive, total: round(classes + incentive) };
}

export function status() {
  const classes = allClasses();
  const now = Date.now();
  const ym = monthIn(now, VIPKID_TZ);
  const month = classes.filter((c) => monthIn(c.ms, VIPKID_TZ) === ym);
  const taught = units(month.filter((c) => c.ms <= now));
  const base = month.reduce((a, c) => a + baseFor(c), 0);
  const before = taughtBefore(ym), count = units(month) + before;
  const nextTier = TIERS.find(([top]) => count < top);
  // How many 25-minute classes a month reach $2,000.
  let target = 0;
  while (target < 600 && target * BASE_25 + incentiveFor(target) < 2000) target++;
  let calibration = null;
  try { calibration = JSON.parse(getSetting('vk_calibration', 'null')); } catch { /* none yet */ }
  return {
    connected: getSetting('vk_user') !== '', server: getSetting('vk_server') || 'https://baikal.vipteacher.com',
    lastSync: Number(getSetting('vk_last_sync')) || null, error: getSetting('vk_last_error'),
    totalClasses: classes.length,
    month: { name: ym, booked: count, taught: taught + before, base: round(base + before * BASE_25), incentive: incentiveFor(count), total: round(base + before * BASE_25 + incentiveFor(count)), nextTierAt: nextTier && nextTier[0] !== Infinity ? nextTier[0] + 1 : null },
    goal: goalStatus(month, now, ym, classes),
    // Trials this month (to mark a no-show on) and what short notice has added.
    marks: {
      trials: month.filter((c) => c.trial).map((c) => ({ start: new Date(c.ms).toISOString(), past: c.ms <= now, noShow: c.noShow })),
      short: month.filter((c) => c.short && !c.noShow && !c.absent).length, shortPay: month.filter((c) => c.short && !c.noShow && !c.absent).reduce((a, c) => a + SHORT_NOTICE * (long(c) ? 2 : 1), 0),
      absent: month.filter((c) => c.absent).length,
      noShows: month.filter((c) => c.noShow).length, noShowPay: TRIAL_NO_SHOW, shortEach: SHORT_NOTICE,
      marked: db.prepare('SELECT COUNT(*) n FROM vk_marks').get().n,
      verified: month.filter((c) => c.paid != null).length, taughtCount: month.filter((c) => c.ms <= now).length,
      // What the payment page has confirmed this month: the classes' own pay, and the participation
      // incentive those classes have earned at the month's rates. Nothing estimated is in it.
      made: madeSoFar(month),
    },
    classesFor2000: target, lagWeeks: lag(), calibration, tiers: TIERS.map(([top, rate]) => ({ upTo: top === Infinity ? null : top, rate })),
  };
}

export function installVipkid(app) {
  app.get('/api/vipkid', (_req, res) => res.json(status()));
  app.post('/api/vipkid/connect', async (req, res) => {
    const server = String(req.body?.server || '').trim(), user = String(req.body?.user || '').trim(), password = String(req.body?.password || '');
    let url;
    try { url = new URL(server); } catch { return res.status(400).json({ error: 'Enter the server address from the VIPKid sync guide, starting with https://.' }); }
    const local = ['localhost', '127.0.0.1'].includes(url.hostname);
    if (url.protocol !== 'https:' && !local) return res.status(400).json({ error: 'The server address must start with https://.' });
    if (!user || !password) return res.status(400).json({ error: 'Enter the account and password from the VIPKid sync guide.' });
    // The details are tried before they are kept: only a reading that works saves them, so ones that don't are never
    // kept, and a Ledger brought in while it waits gets neither them nor anything put back.
    const typed = { server: url.origin + url.pathname.replace(/\/+$/, ''), user, password };
    const same = ledgerMark();
    let got;
    try { got = await syncClasses(typed, same); } catch (e) { stillSame(same); return res.status(400).json({ error: sayError(req, e) }); }
    setSetting('vk_server', typed.server); setSetting('vk_user', user); setSetting('vk_password', password);
    res.json({ ok: true, ...got });
  });
  app.post('/api/vipkid/sync', async (req, res) => {
    const same = ledgerMark();
    try { res.json({ ok: true, ...(await syncClasses(null, same)) }); } catch (e) { stillSame(same); setSetting('vk_last_error', e.message); res.status(400).json({ error: sayError(req, e) }); }
  });
  app.post('/api/vipkid/goal', (req, res) => {
    const { target, taughtBefore: before } = req.body || {};
    if (target !== undefined) {
      const t = Math.round(Number(target));
      if (!(t >= 1 && t <= 2000)) return res.status(400).json({ error: 'Enter a class goal from 1 to 2,000.' });
      setSetting('vk_goal', t);
    }
    if (before !== undefined) {
      const n = Math.round(Number(before));
      if (!(n >= 0 && n <= 2000)) return res.status(400).json({ error: 'Enter a number of classes, 0 or more.' });
      setSetting('vk_taught_before', JSON.stringify({ month: monthIn(Date.now(), VIPKID_TZ), count: n }));
    }
    res.json({ ok: true });
  });
  // A copy of the schedule page, pasted in. Read here, by plain code: it is sent nowhere.
  app.post('/api/vipkid/schedule', (req, res) => {
    const text = String(req.body?.text || '');
    if (text.length > 400000) return res.status(400).json({ error: 'That is too much text at once. Paste a month or less.' });
    const r = keepSchedule(text);
    // When nothing could be read, keep only the SHAPE of the first lines (every letter as "a", every
    // digit as "9") so the layout can be looked at later without a single name or figure in it.
    setSetting('vk_paste_shape', r.read ? '' : JSON.stringify(text.slice(0, 1500).replace(/[A-Za-z]/g, 'a').replace(/[0-9]/g, '9').replace(/\t/g, '<TAB>').split(/\r?\n/).slice(0, 40)));
    if (!r.read) return res.status(400).json({ error: "No classes were found in that text. Copy the classes from your schedule page, each starting with its date and time." });
    res.json({ ok: true, ...r });
  });
  app.post('/api/vipkid/no-show', (req, res) => {
    const start = String(req.body?.start || '');
    const row = db.prepare('SELECT trial FROM vk_marks WHERE start = ?').get(start);
    if (!row || !row.trial) return res.status(400).json({ error: 'Only a trial class can be marked as a no-show.' });
    db.prepare('UPDATE vk_marks SET no_show = ? WHERE start = ?').run(req.body?.on ? 1 : 0, start);
    res.json({ ok: true });
  });
  app.post('/api/vipkid/disconnect', (_req, res) => {
    for (const k of ['vk_server', 'vk_user', 'vk_password']) setSetting(k, '');
    res.json({ ok: true });
  });
  // Keep the class list fresh: every hour while connected.
  setInterval(async () => {
    if (getSetting('vk_user') === '' || Date.now() - Number(getSetting('vk_last_sync')) < 58 * 60000) return;
    const same = ledgerMark();
    try { await syncClasses(null, same); } catch (e) { if (same()) setSetting('vk_last_error', e.message); }
  }, 10 * 60000);
}
