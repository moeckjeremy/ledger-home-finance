// A bank of sports teams for the team look (2026-11-28: a bank of sports teams to pull
// from, drawing on those sources). Settings, Appearance, "Team Theme" (src/team.ts).
//
// Where it comes from: ESPN's public team lists, one per league (college football and basketball, NFL, NBA,
// MLB, NHL, WNBA, MLS): each team's name, its two colors and the address of its logo. Ledger's server
// downloads those lists about once a week and keeps them in a temporary file; a search is then answered
// from that copy, here, so what a person types goes nowhere. The lists are undocumented and ESPN could
// change or close them; when they can't be loaded, the name is looked up at TheSportsDB (a public sports
// database with a free lookup, one team per search) instead. A logo can always be uploaded.
//
// What leaves the copy: nothing about the household and, with the lists loaded, not even the team typed.
// The browser shows the matching logos straight from ESPN's (or TheSportsDB's) picture site, and the server
// fetches the one chosen from there. The app ships with no team's logo or colors: these marks belong to
// their teams, and Ledger only fetches the one a person picks, for their own screen.
import { ledgerMark, stillSame, replacedAnswer } from './db.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Anthropic from '@anthropic-ai/sdk';
import { apiKey, model, readableError } from './recap.js';
import { noteUsage, aiSource, limitMessage, claude } from './ai.js';
import { guardedGet, webAddress } from './safefetch.js';
import { sayError } from './i18n.js';

const CLIENT = 'Ledger-home-finance/1 (self-hosted personal finance app; team look)';
const LEAGUES = [
  ['football/nfl', 'NFL'], ['basketball/nba', 'NBA'], ['baseball/mlb', 'MLB'], ['hockey/nhl', 'NHL'],
  ['football/college-football', 'College'], ['basketball/mens-college-basketball', 'College'],
  ['basketball/wnba', 'WNBA'], ['soccer/usa.1', 'MLS'],
];
// LEDGER_TEAM_URL stands in for both services in tests and is ignored in a container.
const TEST = (!fs.existsSync('/.dockerenv') && process.env.LEDGER_TEAM_URL) || '';
const ESPN = TEST || 'https://site.api.espn.com';
const TSDB = TEST || 'https://www.thesportsdb.com';
const PICTURE_HOSTS = TEST ? [new URL(TEST).host] : ['a.espncdn.com', 'r2.thesportsdb.com', 'www.thesportsdb.com'];
// (The file's name changes when what is kept for each team changes, so an older copy is not read as the new shape.)
const FILE = path.join(os.tmpdir(), 'ledger-team-bank-2.json');
const WEEK = 7 * 24 * 3600 * 1000;
const hex = (v) => (/^[0-9a-f]{6}$/i.test(v || '') ? `#${String(v).toLowerCase()}` : '');
const plain = (v) => String(v || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const okPicture = (src) => { try { const u = new URL(src); return u.protocol === (TEST ? 'http:' : 'https:') && PICTURE_HOSTS.includes(u.host) && !u.username; } catch { return false; } };

let bank = null, loading = null;
async function download() {
  const teams = new Map();
  for (const [league, label] of LEAGUES) {
    try {
      const res = await fetch(`${ESPN}/apis/site/v2/sports/${league}/teams?limit=1000`, { headers: { 'User-Agent': CLIENT }, signal: AbortSignal.timeout(20000) });
      if (!res.ok) continue;
      const d = await res.json();
      for (const { team: t } of d?.sports?.[0]?.leagues?.[0]?.teams || []) {
        const pick = (want) => (t.logos || []).find((l) => (l.rel || []).length === 2 && l.rel.includes('full') && l.rel.includes(want))?.href || '';
        const logo = pick('default');
        if (!t?.displayName || !okPicture(logo) || teams.has(logo)) continue;   // a college is listed once, not once per sport
        const dark = pick('dark');
        // Many colleges have a second mark (a mascot beside a monogram, say), drawn for dark pages and for light ones.
        const second = pick('secondary_logo_on_black_color'), secondLight = pick('secondary_logo_on_white_color');
        teams.set(logo, { name: String(t.displayName).slice(0, 80), nick: String(t.name || '').slice(0, 40), place: String(t.location || '').slice(0, 60), abbr: String(t.abbreviation || '').slice(0, 8), league: label, color: hex(t.color), alt: hex(t.alternateColor), logo, dark: okPicture(dark) ? dark : '', second: okPicture(second) ? second : okPicture(secondLight) ? secondLight : '', secondLight: okPicture(second) && okPicture(secondLight) ? secondLight : '' });
      }
    } catch { /* that league is left out this time */ }
    await new Promise((r) => setTimeout(r, 400));
  }
  return [...teams.values()];
}
async function theBank() {
  if (bank && bank.at > Date.now() - WEEK) return bank.teams;
  if (!bank) { try { const kept = JSON.parse(fs.readFileSync(FILE, 'utf8')); if (Array.isArray(kept.teams) && kept.teams.length > 100) bank = kept; } catch { /* none kept yet */ } }
  if (bank && bank.at > Date.now() - WEEK) return bank.teams;
  loading ||= download().then((teams) => {
    // A poor download (ESPN changed something) never replaces a good list.
    if (teams.length > 100) { bank = { at: Date.now(), teams }; try { fs.writeFileSync(FILE, JSON.stringify(bank)); } catch { /* kept in memory only */ } }
    else if (bank) bank.at = Date.now() - WEEK + 3600 * 1000;   // try again in an hour, and use the old list meanwhile
  }).finally(() => { loading = null; });
  await loading;
  return bank?.teams || [];
}

function search(teams, q) {
  const words = plain(q).split(' ').filter(Boolean);
  const scored = [];
  for (const t of teams) {
    const name = plain(t.name), nick = plain(t.nick), place = plain(t.place), all = `${name} ${t.abbr.toLowerCase()}`;
    if (!words.every((w) => all.includes(w))) continue;
    const whole = words.join(' ');
    const score = name === whole ? 0 : nick === whole || place === whole ? 1 : name.startsWith(whole) ? 2 : t.abbr.toLowerCase() === whole ? 2 : words.every((w) => all.split(' ').includes(w)) ? 3 : 4;
    scored.push([score, t]);
  }
  return scored.sort((a, b) => a[0] - b[0] || LEAGUES.findIndex((l) => l[1] === a[1].league) - LEAGUES.findIndex((l) => l[1] === b[1].league) || a[1].name.localeCompare(b[1].name)).slice(0, 12).map(([, t]) => t);
}

// The other source, for when the lists can't be loaded or hold no such team: one team per search.
async function elsewhere(q) {
  const res = await fetch(`${TSDB}/api/v1/json/123/searchteams.php?t=${encodeURIComponent(q)}`, { headers: { 'User-Agent': CLIENT }, signal: AbortSignal.timeout(12000) });
  if (!res.ok) return [];
  const d = await res.json();
  return (d?.teams || []).filter((t) => okPicture(t.strBadge)).slice(0, 3)
    .map((t) => ({ name: String(t.strTeam || '').slice(0, 80), league: String(t.strLeague || '').slice(0, 40), color: /^#[0-9a-f]{6}$/i.test(t.strColour1 || '') ? t.strColour1.toLowerCase() : '', alt: /^#[0-9a-f]{6}$/i.test(t.strColour2 || '') ? t.strColour2.toLowerCase() : '', logo: t.strBadge, dark: '', second: '', secondLight: '' }));
}

export function installTeam(app) {
  app.get('/api/team/search', async (req, res) => {
    const q = String(req.query.q || '').trim().slice(0, 80);
    if (plain(q).length < 2) return res.status(400).json({ error: 'Type a team, such as its city, school or nickname.' });
    try {
      const teams = await theBank();
      let found = search(teams, q).map(({ name, league, color, alt, logo, dark, second, secondLight }) => ({ name, league, color, alt, logo, dark, second: second || '', secondLight: secondLight || '' }));
      let from = 'list';
      if (!found.length) { try { found = await elsewhere(q); from = 'lookup'; } catch { /* nothing more to try */ } }
      res.json({ teams: found, from, listed: teams.length });
    } catch { res.status(502).json({ error: "The list of teams couldn't be loaded just now. Try again in a minute, or upload a logo instead." }); }
  });

  // A team's own website (2026-11-28: for a school the list doesn't have, its website's
  // color scheme for a better match). The page is fetched once, here, under the rules in server/safefetch.js,
  // and read for three things: a name, the logo the site itself uses, and its colors. Colors are the ones
  // the page's own source names most often once grays, white and black are set aside, with any it calls
  // "primary" or "secondary" put first: on a school's site those are the school's. Nothing is kept here.
  app.get('/api/team/site', async (req, res) => {
    const url = webAddress(req.query.url);
    if (!url) return res.status(400).json({ error: "Enter the team's or school's website, such as school.org." });
    let page;
    try { page = await guardedGet(url, { most: 4_000_000, accept: 'text/html,*/*' }); } catch (e) {
      // Many sites answer only at "www." and refuse the bare name: try that once before giving up.
      // It goes through the same guarded fetch, so the same address rules apply.
      const again = !/^www\./i.test(url.hostname) ? webAddress(`${url.protocol}//www.${url.host}${url.pathname}${url.search}`) : null;
      if (!again) return res.status(502).json({ error: sayError(req, e) });
      try { page = await guardedGet(again, { most: 4_000_000, accept: 'text/html,*/*' }); } catch { return res.status(502).json({ error: sayError(req, e) }); }
    }
    // Some sites answer the bare name with a placeholder ("Coming Soon", a parked page) and keep the real
    // site at "www.": when the page looks like one, the www address is tried, and used if it has more to it.
    if (!/^www\./i.test(url.hostname) && (page.body.length < 6000 || /<title[^>]*>[^<]*(coming soon|under construction|parked|default page|welcome to nginx)/i.test(page.body.toString('utf8')))) {
      const www = webAddress(`${url.protocol}//www.${url.host}${url.pathname}${url.search}`);
      if (www) { try { const other = await guardedGet(www, { most: 4_000_000, accept: 'text/html,*/*' }); if (other.body.length > page.body.length) page = other; } catch { /* the first page stands */ } }
    }
    const html = page.body.toString('utf8');
    const attr = (tag, name) => new RegExp(`${name}\\s*=\\s*["']([^"']+)["']`, 'i').exec(tag)?.[1] || '';
    const metas = html.match(/<meta\b[^>]*>/gi) || [];
    const meta = (key) => { const t = metas.find((m) => new RegExp(`(?:name|property)\\s*=\\s*["']${key}["']`, 'i').test(m)); return t ? attr(t, 'content') : ''; };
    const text = (v) => String(v || '').replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

    // The name: the site's own name for itself, else the page's title without "Home" and the like.
    const title = text(/<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1]);
    const parts = title.split(/\s+[|\u2013\u2014-]\s+/).map((p) => p.trim()).filter((p) => p && !/^(home|welcome|index|official (web)?site)$/i.test(p));
    const name = (text(meta('og:site_name')) || parts.sort((a, b) => b.length - a.length)[0] || url.hostname.replace(/^www\./, '')).slice(0, 60);

    // Colors.
    const count = new Map();
    const note = (hex, by = 1) => { const h = hex.toLowerCase(); count.set(h, (count.get(h) || 0) + by); };
    for (const m of html.matchAll(/#([0-9a-fA-F]{6})\b/g)) note(`#${m[1]}`);
    for (const m of html.matchAll(/rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/g)) note(`#${[m[1], m[2], m[3]].map((v) => Math.min(255, Number(v)).toString(16).padStart(2, '0')).join('')}`);
    for (const m of html.matchAll(/(?:primary|secondary|brand|school|theme)[\w-]*(?:colou?r)?["']?\s*[:=]\s*(?:\{[^{}]{0,80}?)?["']?#([0-9a-fA-F]{6})\b/gi)) note(`#${m[1]}`, 12);
    const theme = /^#[0-9a-f]{6}$/i.test(meta('theme-color')) ? meta('theme-color').toLowerCase() : '';
    if (theme) note(theme, 25);
    const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
    const spread = (h) => { const [r, g, b] = rgb(h); return Math.max(r, g, b) - Math.min(r, g, b); };
    const light = (h) => { const [r, g, b] = rgb(h); return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255; };
    const apart = (a, b) => rgb(a).reduce((t, v, i) => t + Math.abs(v - rgb(b)[i]), 0);
    const real = [...count.entries()].filter(([h]) => spread(h) >= 28 && light(h) > 0.04 && light(h) < 0.93).sort((a, b) => b[1] - a[1]);
    const first = real[0]?.[0] || '';
    const second = first ? real.find(([h, n]) => apart(h, first) > 110 && n >= Math.max(3, real[0][1] * 0.08))?.[0] || '' : '';

    // Logos: the one the site puts forward for itself, pictures it marks as its logo, and its icons.
    const seen = new Set(), wanted = [];
    const add = (href) => { try { const u = new URL(text(href), url); if (['http:', 'https:'].includes(u.protocol) && !seen.has(u.href) && wanted.length < 5) { seen.add(u.href); wanted.push(u); } } catch { /* not an address */ } };
    for (const tag of html.match(/<img\b[^>]*>/gi) || []) if (/logo|mascot|brand/i.test(tag) && !/^data:/i.test(attr(tag, 'src'))) add(attr(tag, 'src'));
    if (meta('og:image')) add(meta('og:image'));
    for (const tag of html.match(/<link\b[^>]*>/gi) || []) if (/rel\s*=\s*["'][^"']*(apple-touch-icon|icon)[^"']*["']/i.test(tag)) add(attr(tag, 'href'));
    const logos = (await Promise.all(wanted.map(async (u) => {
      try {
        const pic = await guardedGet(u, { most: 3_000_000, accept: 'image/*' });
        const type = pic.type === 'image/jpg' ? 'image/jpeg' : pic.type;
        return /^image\/(png|jpeg|webp|gif|svg\+xml)$/.test(type) && pic.body.length > 200 ? { type, data: pic.body.toString('base64') } : null;
      } catch { return null; }
    }))).filter(Boolean);
    res.json({ name, site: url.hostname.replace(/^www\./, ''), color: first, alt: second, logos });
  });

  // "Read it from the logo": for an uploaded logo, whose file name says nothing. Only when the person presses
  // the button, and only where the AI features are on: the logo is sent to Claude, which answers with the
  // team or school name written on it, or says it found none. The picture isn't kept.
  app.post('/api/team/read-name', async (req, res) => {
    if (!apiKey()) return res.status(400).json({ error: limitMessage() || 'Reading the name needs the AI features switched on in Settings.' });
    const m = /^data:(image\/png);base64,([A-Za-z0-9+/=]+)$/.exec(String(req.body?.image || ''));
    if (!m || m[2].length > 2_000_000) return res.status(400).json({ error: "That logo can't be read. Type the name instead." });
    const source = aiSource();
    const same = ledgerMark();
    let response;
    try {
      response = await claude(same, { apiKey: apiKey(), timeout: 60_000, maxRetries: 1 }).messages.create({
        model: model('team'), max_tokens: 60,
        system: 'You are shown a sports team or school logo. Reply with only the team or school name written in it, in ordinary capitalization (for example "Southside Soccer"). If it shows a single letter or no words, reply with the one word NONE. No other words.',
        messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: m[1], data: m[2] } }, { type: 'text', text: 'What name is written in this logo?' }] }],
      });
    } catch (e) { if (replacedAnswer(res, e)) return; return res.status(502).json({ error: sayError(req, readableError(e)) }); }
    stillSame(same);   // recorded only in the Ledger it was asked for (server/db.js, ledgerMark)
    noteUsage('team', response, source, "a team logo you uploaded, to read the name on it");
    const said = String(response.content.find((b) => b.type === 'text')?.text || '').trim().replace(/^["']|["'.]$/g, '').slice(0, 60);
    res.json({ name: /^none$/i.test(said) || said.length < 2 ? '' : said });
  });

  // The chosen logo, fetched from the picture site it is kept on and from nowhere else.
  app.get('/api/team/logo', async (req, res) => {
    const src = String(req.query.src || '');
    if (!okPicture(src)) return res.status(400).json({ error: 'Choose a team first.' });
    try {
      const pic = await fetch(src, { headers: { 'User-Agent': CLIENT }, signal: AbortSignal.timeout(12000), redirect: 'error' });
      const type = (pic.headers.get('content-type') || '').split(';')[0];
      if (!pic.ok || !/^image\/(png|jpeg|webp|gif)$/.test(type)) return res.status(404).json({ error: 'That logo could not be fetched. Try another, or upload one instead.' });
      const bytes = Buffer.from(await pic.arrayBuffer());
      if (bytes.length > 3 * 1024 * 1024) return res.status(404).json({ error: 'That picture is too large. Upload a smaller logo instead.' });
      // With raw=1 the picture itself is sent, for the previews in the list of teams found: the Ledger
      // server fetches it, so the picture site never sees the person's own device.
      if (req.query.raw) { res.setHeader('Content-Type', type); res.setHeader('Cache-Control', 'private, max-age=86400'); return res.end(bytes); }
      res.json({ type, data: bytes.toString('base64') });
    } catch { res.status(502).json({ error: "That logo couldn't be fetched just now. Try again in a minute, or upload one instead." }); }
  });
}
