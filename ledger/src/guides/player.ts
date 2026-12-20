// @ts-nocheck
import { t, lang } from '../i18n';
// "Electric" is also the electric-car choice in the setup, so the bill drawn here carries its own sentence in
// the other languages; English reads as before.
const electric = () => (lang() === 'en' ? 'Electric' : t('Electric bill'));
// The drawn how-to guides: a small phone with made-up figures, a finger that taps through a task, and one
// caption a step. The screens and steps are carried here as they were drawn; this file wraps them so a guide plays inside a shadow root, where its own styles
// (guides.css.ts) can neither reach the app nor be reached by it. Nothing here reads the household's data or
// sends anything: every figure is made up. WHEN A FEATURE A GUIDE SHOWS CHANGES, CHANGE ITS GUIDE.
//
//   mountGuide(root, id, { owls, scale, onStep }) -> { stop, back, next, toggle, paused }
//   root   a shadow root already holding the markup from guideMarkup()
//   owls   { reading, plain }: the app's own owl, as markup
//   scale  how much the phone is shrunk to fit, so the finger still lands where it should
export const GUIDE_LIST = [['receipt', t('Read a receipt')], ['bank', t('Connect your bank')], ['paydays', t('Tell Ledger when you’re paid')], ['split', t('Split a purchase')], ['plan', t('Plan next month')], ['bill', t('Change a bill')], ['arrange', t('Arrange your dashboard')], ['cfo', t('Ask your CFO')], ['account', t('Add an account by hand')], ['add', t('Add a purchase or deposit')], ['leave-out', t('Leave out, refund or income')], ['ai', t('Switch on AI')], ['head-start', t('Give your forecast a head start')], ['catch-up', t('Catch up from your bank')]];

export const guideMarkup = () => `<div class="stage"><div class="phone" id="phone"><div class="notch"></div><div id="screens"></div><div class="finger" id="finger"></div></div></div>`;

export function mountGuide(root, id, { owls = {}, scale = 1, onStep = () => {} } = {}) {
  const $ = (s, r = root) => r.querySelector(s);
  const phone = $('#phone'), screens = $('#screens'), finger = $('#finger');
  let S = scale;
  let G = null, idx = 0, token = 0, fast = false;
  const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  let paused = reduce;

  function wait(ms) {
    if (fast) return Promise.resolve();
    const my = token;
    return new Promise((res, rej) => {
      let left = ms, last = performance.now();
      const tick = (now) => {
        if (my !== token) return rej('stop');
        if (!paused) left -= now - last;
        last = now;
        left <= 0 ? res() : requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  }
  const el = (s) => typeof s === 'string' ? $(s, screens) : s;
  function at(s) {
    const r = el(s).getBoundingClientRect(), p = phone.getBoundingClientRect();
    return [(r.left - p.left + r.width / 2) / S, (r.top - p.top + r.height / 2) / S];
  }
  const h = {
    show(id) { screens.querySelectorAll('.screen').forEach(x => x.classList.toggle('on', x.dataset.id === id)); return wait(400); },
    on(s, c = 'on', v = true) { el(s).classList.toggle(c, v); },
    text(s, t) { el(s).innerHTML = t; },
    async point(s) { const [x, y] = at(s); finger.style.opacity = 1; finger.style.left = x + 'px'; finger.style.top = y + 'px'; await wait(750); },
    hide() { finger.style.opacity = 0; },
    async tap(s, after = 350) {
      await h.point(s);
      const e = el(s);
      finger.classList.add('down'); e.classList.add('press');
      finger.classList.remove('tap'); void finger.offsetWidth; finger.classList.add('tap');
      await wait(170);
      finger.classList.remove('down'); e.classList.remove('press');
      await wait(after);
    },
    async type(s, t, speed = 65) {
      const b = el(s); b.classList.add('focus');
      let v = '';
      for (const ch of t) { v += ch; b.innerHTML = v + `<span class="caret"></span>`; await wait(speed); }
      await wait(300);
      b.innerHTML = v; b.classList.remove('focus');
    },
    async count(s, to, ms = 900, pre = '$') {
      const e = el(s), steps = fast ? 1 : 24;
      for (let i = 1; i <= steps; i++) { e.textContent = pre + (to * i / steps).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); await wait(ms / steps); }
    },
    async drag(s, dy) {
      await h.point(s);
      const e = el(s).closest('.row') || el(s);
      finger.classList.add('down'); e.classList.add('lift'); await wait(250);
      const [x, y] = at(s);
      e.style.transition = fast ? 'none' : 'transform .8s cubic-bezier(.4,0,.2,1), box-shadow .3s';
      finger.style.top = (y + dy) + 'px';
      e.style.transform = `translateY(${dy}px) scale(1.02)`;
      await wait(900);
      finger.classList.remove('down');
    },
  };
  function owl(kind) { return owls[kind] || ''; }

  const ICON = {
    cart: '<svg viewBox="0 0 24 24"><path d="M5 7h14l-1.5 9h-11zM9 7V5h6v2"/></svg>',
    fork: '<svg viewBox="0 0 24 24"><path d="M7 3v8M5 3v5a2 2 0 004 0V3M7 11v10M16 3c-2 2-2 6 0 8v10"/></svg>',
    game: '<svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="12" rx="3"/><path d="M8 10v4M6 12h4"/></svg>',
    gas: '<svg viewBox="0 0 24 24"><path d="M5 20V5a1 1 0 011-1h7a1 1 0 011 1v15M4 20h11M14 9h2a2 2 0 012 2v5a1.5 1.5 0 003 0V8l-3-3"/></svg>',
    sofa: '<svg viewBox="0 0 24 24"><path d="M4 11V8a2 2 0 012-2h12a2 2 0 012 2v3M3 12a2 2 0 014 0v3h10v-3a2 2 0 014 0v5H3zM5 17v2M19 17v2"/></svg>',
    bank: '<svg viewBox="0 0 24 24"><path d="M3 9l9-5 9 5M5 10v7M10 10v7M14 10v7M19 10v7M3 20h18"/></svg>',
    card: '<svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="12" rx="2"/><path d="M3 10h18"/></svg>',
    bag: '<svg viewBox="0 0 24 24"><path d="M6 8h12l-1 12H7zM9 8a3 3 0 016 0"/></svg>',
    pay: '<svg viewBox="0 0 24 24"><path d="M4 7h16v10H4zM12 10v4M9 12h6"/></svg>',
  };
  const row = (ic, cls, name, sub, amt, extra = '') => `<div class="row" ${extra}><div class="ic ${cls}">${ICON[ic]}</div><div class="nm"><b>${name}</b><small>${sub}</small></div><div class="amt">${amt}</div></div>`;
  const txList = (top = '') => `<div class="top"><h1>${t('Transactions')}</h1><span class="month">${t('Nov 2026')}</span></div><div class="day">${t('Today')}</div><div class="list">${top}
   ${row('fork', 'food', 'Sweetgreen', t('Dining out'), '$36.95')}
   ${row('game', 'fun', 'Steam', t('Entertainment'), '$40.43')}
   ${row('gas', 'car', 'Chevron', t('Gas and car'), '$56.45')}
   ${row('cart', 'food', "Trader Joe's", t('Groceries'), '$54.23')}
   ${row('game', 'fun', t('Streaming'), t('Subscriptions'), '$15.99')}</div>`;
  const catSheet = (id, cats) => `<div class="dim" id="${id}-dim"></div><div class="sheet" id="${id}"><div class="grab"></div><div class="title">${t('Choose a category')}</div>${cats.map(c => `<div class="opt" data-c="${c}">${t(c)}</div>`).join('')}</div>`;
  const CATS = ['Groceries', 'Household', 'Dining out', 'Shopping', 'New category…'];

  const GUIDES = [
  {
    id: 'receipt',
    name: t('Read a receipt'),
    html: () => `
    <div class="screen" data-id="tx">${txList(`<div id="newslot"></div>`)}
     <div class="dim" id="dim"></div>
     <div class="fabmenu" id="fm"><div class="pill" id="pRead">${t('Read a receipt')}</div><div class="pill">${t('Add a purchase')}</div><div class="pill">${t('Add a deposit')}</div><div class="pill">${t('Record a transfer')}</div></div>
     <div class="fab" id="fab"><span>+</span></div>
     <div class="toast" id="toast">${t('Added. When your bank lists it, its entry takes this one over.')}</div>
     <div class="cam" id="cam"><div class="vf"></div><div class="camhint" id="camhint">${t('Hold the receipt in the frame')}</div>
      <div class="paper" id="paper"><h3>CORNER MARKET</h3><div class="r"><span>${t('Bananas')}</span><span>1.89</span></div><div class="r"><span>${t('Milk 1 gal')}</span><span>4.29</span></div><div class="r"><span>${t('Bread')}</span><span>3.99</span></div><div class="r"><span>${t('Chicken')}</span><span>12.48</span></div><div class="r"><span>${t('Dish soap')}</span><span>9.99</span></div><div class="r"><span>${t('Eggs')}</span><span>6.49</span></div><div class="r"><span>${t('Tax')}</span><span>3.05</span></div><div class="r t"><span>TOTAL</span><span>42.18</span></div><div style="text-align:center;margin-top:5px;color:#888">11/29/2026</div></div>
      <div class="outline" id="outline"></div><div class="shutter"></div></div>
    </div>
    <div class="screen" data-id="reading"><div class="top"><h1>${t('Add from a receipt')}</h1></div>
     <div class="owlbox"><div id="owlhere">${owl('reading')}</div><div id="owltext">${t('Your CFO is reading your receipt…')}</div></div></div>
    <div class="screen" data-id="review"><div class="top"><h1>${t('Add from a receipt')}</h1></div>
     <div class="card"><p class="sentence" id="sent">${t('<b>Receipt read!</b> You made a purchase at <b>Corner Market</b> for 6 items of {category} for <b>$42.18</b> on Nov 29, using your <b>Joint checking</b>. Nothing is added yet: change anything below, then add it.', { category: '<b id="sentcat">' + t('Groceries') + '</b>' })}</p></div>
     <div class="card" id="rvcard">
      <div class="field" style="margin:0"><label>${t('Shop')}</label><div class="box" id="shop">Corner Market</div></div>
      <div style="display:flex;gap:8px"><div class="field" style="margin:10px 0 0;flex:1"><label>${t('Amount')}</label><div class="box">$42.18</div></div><div class="field" style="margin:10px 0 0;flex:1"><label>${t('Date')}</label><div class="box">${t('Nov 29')}</div></div></div>
      <div class="field" style="margin:10px 0 0"><label>${t('Category')}</label><span class="chip" id="catchip">🛒 ${t('Groceries')}</span></div>
     </div>
     <div class="btn blue wide" id="add">${t('Add 1 purchase')}</div>
     ${catSheet('cats', CATS)}
    </div>`,
    steps: [
      { cap: t('Tap +'), sub: t("It's on every page"), go: async () => { await h.show('tx'); await h.tap('#fab'); h.on('#fab', 'open'); h.on('#dim'); h.on('#fm'); await wait(500); } },
      { cap: t('Choose Read a receipt'), sub: t('With AI on. The camera opens'), go: async () => { await h.tap('#pRead'); h.on('#pRead', 'hit'); await wait(200); h.on('#cam'); h.on('#fm', 'on', false); h.on('#dim', 'on', false); h.on('#fab', 'open', false); h.hide(); await wait(500); } },
      { cap: t('Hold it in the frame'), sub: t('In the iPhone app, Ledger finds it and takes the picture itself'), go: async () => { await wait(500); el('#paper').style.transform = 'rotate(0)'; await wait(600); h.on('#outline'); el('#outline').style.opacity = 1; h.text('#camhint', t('Hold still…')); await wait(1100); el('#cam').style.background = '#fff'; await wait(120); el('#cam').style.background = '#0a0a0a'; h.text('#camhint', t('Got it')); await wait(500); } },
      { cap: t('Your CFO reads it'), sub: t('Shop, date, total, and every item'), go: async () => { await h.show('reading'); await wait(3600); el('#owlhere svg').classList.add('done'); h.text('#owltext', t('Done')); await wait(1300); } },
      { cap: t('Check what it read'), sub: t('One sentence says what it found'), go: async () => { await h.show('review'); await h.point('#sent'); await wait(1200); } },
      { cap: t('Change anything that is off'), sub: t('Tap a field or the category'), go: async () => {
        await h.tap('#catchip'); h.on('#cats-dim'); h.on('#cats'); await wait(600);
        await h.tap('#cats [data-c="Household"]'); el('#cats [data-c="Household"]').classList.add('hit'); await wait(250);
        h.on('#cats', 'on', false); h.on('#cats-dim', 'on', false);
        h.text('#catchip', '🧽 ' + t('Household')); h.text('#sentcat', t('Household')); h.on('#catchip', 'hit'); await wait(900); h.on('#catchip', 'hit', false);
        await h.tap('#shop'); await h.type('#shop', 'Corner Market #12', 55); await wait(400); } },
      { cap: t('Add it'), sub: t('It counts right away and waits for the bank'), go: async () => {
        await h.tap('#add'); h.hide(); await h.show('tx');
        h.text('#newslot', row('cart', 'home', 'Corner Market #12', t('{category} waiting for the bank', { category: t('Household') + '<span class="wait"></span>' }), '$42.18', 'id="nr"'));
        el('#nr').classList.add('newrow', 'ring'); h.on('#toast'); await wait(2600); h.on('#toast', 'on', false); } },
    ],
  },
  {
    id: 'bank',
    name: t('Connect your bank'),
    html: () => `
    <div class="screen" data-id="set"><div class="top"><h1>${t('Settings')}</h1></div>
     <div class="field" style="margin:4px 16px 8px"><div class="box" style="color:var(--sub)">🔍 ${t('Search settings')}</div></div>
     <div class="day">${t('BANKS AND ACCOUNTS')}</div>
     <div class="card" style="padding:4px 8px">
      <div class="row" id="sfrow" style="border-bottom:1px solid var(--line);background:none"><div class="ic money" style="border-radius:50%;background:#2f7de1;color:#fff;font-weight:700">S</div><div class="nm"><b>SimpleFIN Sync</b><small>${t('For your banks. Paste your setup token here')}</small></div><div class="more">›</div></div>
      <div class="row" style="background:none;border-bottom:1px solid var(--line)"><div class="nm"><b>${t('Synced accounts')}</b><small>${t('None yet')}</small></div><div class="more">›</div></div>
      <div class="row" style="background:none;border:0"><div class="nm"><b>${t('Import a file')}</b><small>${t('A CSV from your bank')}</small></div><div class="more">›</div></div>
     </div></div>
    <div class="screen" data-id="sf"><div class="back">‹ ${t('Settings')}</div><div class="top" style="padding-top:8px"><h1>SimpleFIN Sync</h1></div>
     <p class="hint" style="font-size:14px;color:#c9cad0">${t('SimpleFIN reads your banks for Ledger for $1.50 a month, paid to them. Your bank passwords never reach Ledger.')}</p>
     <div class="btn quiet wide" id="check">${t('See if your bank is supported ↗')}</div>
     <div class="btn quiet wide" id="open">${t('Open SimpleFIN ↗')}</div>
     <div class="field"><label>${t('SimpleFIN setup token')}</label><div class="box" id="tok"></div></div>
     <div class="btn blue wide" id="connect">${t('Connect')}</div>
     <p class="hint" id="status" style="margin-top:12px;font-size:14px"></p>
     <div class="toast" id="toast">${t('Copied')}</div>
     <div class="ext" id="ext"><div class="bar1"><span>🔒 bridge.simplefin.org</span><b id="done">${t('Done')}</b></div>
      <div class="pg" id="pg1"><div style="border:2px dashed #bbb;border-radius:12px;padding:26px 16px;text-align:center;color:#666"><b style="color:#333">${t('SimpleFIN’s own site')}</b><br>${t('Sign in there, add your banks, then create a setup token.')}</div><div class="btn" id="mk">${t('Create setup token')}</div></div>
      <div class="pg" id="pg2" style="display:none"><h4>${t('Your setup token')}</h4>${t('Paste this into the app that asked for it. It works once.')}<div class="tok">aHR0cHM6Ly9iZXRhLWJyaWRnZS5zaW1wbGVmaW4ub3JnL3NpbXBsZWZpbi9jbGFpbS9…</div><div class="btn" id="copy">${t('Copy')}</div></div></div>
    </div>
    <div class="screen" data-id="acc"><div class="top"><h1>${t('Accounts')}</h1></div><div class="day">${t('CHECKING AND SAVINGS')}</div><div class="list" id="acclist"></div></div>`,
    steps: [
      { cap: t('Open Settings'), sub: t('SimpleFIN Sync is the first row'), go: async () => { await h.show('set'); await h.tap('#sfrow'); await h.show('sf'); } },
      { cap: t('Check your bank first'), sub: t('Search for it before you pay anything'), go: async () => { await h.point('#check'); await wait(1400); } },
      { cap: t('Open SimpleFIN'), sub: t('About $1.50 a month, paid to SimpleFIN. Sign in to your banks there'), go: async () => { await h.tap('#open'); h.hide(); h.on('#ext'); await wait(1300); await h.tap('#mk'); el('#pg1').style.display = 'none'; el('#pg2').style.display = ''; await wait(700); } },
      { cap: t('Copy the setup token'), sub: t('It only works once'), go: async () => { await h.tap('#copy'); h.on('#toast'); await wait(800); await h.tap('#done'); h.on('#ext', 'on', false); h.on('#toast', 'on', false); await wait(500); } },
      { cap: t('Paste it into Ledger'), sub: t('In the setup token box'), go: async () => { await h.tap('#tok'); await h.type('#tok', 'aHR0cHM6Ly9iZXRhLWJyaWRnZS5zaW1wbG…', 22); } },
      { cap: t('Tap Connect'), sub: t('Ledger finds your accounts'), go: async () => { await h.tap('#connect'); h.text('#connect', t('Connecting…')); await wait(1300); h.text('#connect', t('Connected')); el('#connect').style.background = 'var(--good)'; h.text('#status', '✓ ' + t('Connected. 4 accounts found.')); el('#status').style.color = 'var(--good)'; await wait(1200); } },
      { cap: t('Your accounts arrive'), sub: t('Up to a day behind your bank, and they update by themselves'), go: async () => {
        h.hide(); await h.show('acc');
        const a = [['bank', 'money', t('Joint checking'), 'First Community Bank', '$4,812.40'], ['bank', 'money', t('Savings'), 'First Community Bank', '$9,240.00'], ['card', 'fun', 'Rewards Visa', t('Owes'), '$1,284.17'], ['card', 'car', t('Store card'), t('Owes'), '$212.50']];
        for (const x of a) { el('#acclist').insertAdjacentHTML('beforeend', row(...x).replace('class="row"', 'class="row newrow"')); await wait(350); }
        await wait(1500); } },
    ],
  },
  {
    id: 'paydays',
    name: t('Tell Ledger when you’re paid'),
    html: () => `
    <div class="screen" data-id="set"><div class="top"><h1>${t('Settings')}</h1></div><div class="day">${t('INCOME')}</div>
     <div class="card" style="padding:4px 8px"><div class="row" id="pdrow" style="background:none;border-bottom:1px solid var(--line)"><div class="ic money">${ICON.pay}</div><div class="nm"><b>${t('Paydays')}</b><small>${t('None yet')}</small></div><div class="more">›</div></div>
     <div class="row" style="background:none;border:0"><div class="nm"><b>${t('Side gig')}</b><small>${t('Off')}</small></div><div class="more">›</div></div></div></div>
    <div class="screen" data-id="form"><div class="back">‹ ${t('Settings')}</div><div class="top" style="padding-top:8px"><h1>${t('Add a payday')}</h1></div>
     <div class="field"><label>${t('What kind of income is it?')}</label><div class="seg" id="kind"><span class="on" id="kJob">${t('A job')}</span><span>${t('Benefits')}</span><span>${t('Pension')}</span><span>${t('Other')}</span></div></div>
     <div class="field"><label>${t('Name')}</label><div class="box" id="nm"></div></div>
     <div class="field"><label>${t('A word from its bank deposit')}</label><div class="box" id="word"></div></div>
     <div class="field"><label>${t('How often')}</label><div class="box" id="often" style="color:var(--sub)">${t('Choose…')}</div></div>
     <div class="field"><label>${t('Amount')}</label><div class="seg" id="amt"><span class="on" id="aSame">${t('Same as the last deposit')}</span><span id="aAvg">${t('An average')}</span></div></div>
     <div class="btn blue wide" id="save">${t('Save')}</div>
     <div class="dim" id="odim"></div><div class="sheet" id="osheet"><div class="grab"></div><div class="title">${t('How often?')}</div><div class="opt">${t('Every week')}</div><div class="opt">${t('Every two weeks')}</div><div class="opt" id="twice">${t('Twice a month: the 15th and last day')}</div><div class="opt">${t('Once a month')}</div></div></div>
    <div class="screen" data-id="dash"><div class="top"><h1>${t('Dashboard')}</h1><span class="month">${t('Nov 2026')}</span></div>
     <div class="card" id="fc"><h2>${t('Ledger forecast')}</h2><div style="color:var(--sub);font-size:13px">${t('Left before payday · {day}', { day: t('Dec 15') })}</div><div class="big" id="big">$0.00</div>
      <div style="font-size:13px;margin-top:6px"><span style="color:var(--good)">●</span> ${t('Your upcoming bills are covered through Dec 15.')}</div>
      <svg viewBox="0 0 280 70" style="width:100%;margin-top:10px"><path id="ln" d="M0 12H60Q64 12 64 16V28H140Q144 28 144 32V44H230Q234 44 234 40V8H280" fill="none" stroke="#4a93ea" stroke-width="2" stroke-dasharray="500" stroke-dashoffset="500" style="transition:stroke-dashoffset 1.6s"/></svg>
      <div style="display:flex;justify-content:space-between;font-size:11px;color:var(--sub)"><span>${t('Today')}</span><span>${t('Payday Dec 15')}</span></div></div>
     <div class="card"><div class="row" style="background:none;border:0;padding:4px 0">${`<div class="ic money">` + ICON.pay + '</div>'}<div class="nm"><b>${t('Acme paycheck')}</b><small>${t('Dec 15 · same as the last deposit')}</small></div><div class="amt" style="color:var(--good)">+$2,148.30</div></div></div></div>`,
    steps: [
      { cap: t('Open Settings, then Paydays'), sub: t('Under Income'), go: async () => { await h.show('set'); await h.tap('#pdrow'); await h.show('form'); } },
      { cap: t('Choose what kind it is'), sub: t('Only a job asks for pay stubs later'), go: async () => { await h.tap('#kJob'); await wait(500); } },
      { cap: t('Name it, and a word from the deposit'), sub: t('Ledger uses the word to spot it in your bank'), go: async () => { await h.tap('#nm'); await h.type('#nm', t('Acme paycheck')); await h.tap('#word'); await h.type('#word', 'ACME PAYROLL'); } },
      { cap: t('Say how often'), sub: t('Weekly, every two weeks, twice a month or monthly'), go: async () => { await h.tap('#often'); h.on('#odim'); h.on('#osheet'); await wait(500); await h.tap('#twice'); h.on('#twice', 'hit'); await wait(250); h.on('#osheet', 'on', false); h.on('#odim', 'on', false); h.text('#often', t('Twice a month: the 15th and last day')); el('#often').style.color = 'var(--ink)'; await wait(500); } },
      { cap: t('Choose the amount'), sub: t('The last deposit, an average, or one you type'), go: async () => { await h.tap('#aSame'); await wait(500); } },
      { cap: t('Save'), sub: t('Your Ledger forecast counts it straight away'), go: async () => { await h.tap('#save'); h.hide(); await h.show('dash'); el('#ln').style.strokeDashoffset = 0; await h.count('#big', 2532.18, 1100); await wait(1800); } },
    ],
  },
  {
    id: 'split',
    name: t('Split a purchase'),
    html: () => `
    <div class="screen" data-id="tx"><div class="top"><h1>${t('Transactions')}</h1><span class="month">${t('Nov 2026')}</span></div><div class="day">${t('Yesterday')}</div><div class="list">
     <div class="row" id="tg"><div class="ic fun">${ICON.bag}</div><div class="nm"><b>Target</b><small id="tgsub">${t('Shopping')}</small></div><div class="amt" id="tgamt">$86.40</div><div class="more" id="tgmore">⋯</div></div>
     <div id="partslot"></div>
     ${row('fork', 'food', 'Sweetgreen', t('Dining out'), '$36.95')}${row('gas', 'car', 'Chevron', t('Gas and car'), '$56.45')}${row('cart', 'food', "Trader Joe's", t('Groceries'), '$54.23')}</div>
     <div class="dim" id="d1"></div><div class="sheet" id="s1"><div class="grab"></div><div class="title">Target · $86.40</div><div class="opt">${t('Edit')}</div><div class="opt" id="split">${t('Split')}</div><div class="opt">${t('Leave out')}</div><div class="opt">${t('Add a receipt')}</div><hr><div class="opt red">${t('Remove')}</div></div></div>
    <div class="screen" data-id="split"><div class="back">‹ ${t('Transactions')}</div><div class="top" style="padding-top:8px"><h1>${t('Split Target')}</h1></div>
     <p class="hint" style="font-size:14px">$86.40 ${t('in all. Give part of it another category.')}</p>
     <div class="card"><div style="display:flex;gap:8px;align-items:end"><div style="flex:1"><label style="font-size:12px;color:var(--sub)">${t('Part')}</label><div class="box" id="part"></div></div><span class="chip" id="pcat" style="margin-bottom:8px">${t('Choose…')}</span></div>
      <div style="margin-top:12px"><label style="font-size:12px;color:var(--sub)">${t('The rest stays on Shopping · worked out for you')}</label><div class="box ro" id="rest">$86.40</div></div></div>
     <div class="btn blue wide" id="ssave">${t('Save split')}</div>
     ${catSheet('cats', ['Groceries', 'Household', 'Kids', 'Shopping', 'New category…'])}</div>`,
    steps: [
      { cap: t('Find the purchase, tap ⋯'), sub: t('Every row keeps its choices there'), go: async () => { await h.show('tx'); await h.tap('#tgmore'); h.on('#d1'); h.on('#s1'); await wait(500); } },
      { cap: t('Choose Split'), sub: '', go: async () => { await h.tap('#split'); h.on('#split', 'hit'); await wait(200); h.on('#s1', 'on', false); h.on('#d1', 'on', false); await h.show('split'); } },
      { cap: t('Type the part that’s different'), sub: t('The rest is worked out for you'), go: async () => { await h.tap('#part'); const b = el('#part'); b.classList.add('focus'); for (const v of ['$3', '$30', '$30.', '$30.0', '$30.00']) { b.innerHTML = v + `<span class="caret"></span>`; h.text('#rest', '$' + (86.4 - parseFloat(v.slice(1) || 0)).toFixed(2)); await wait(160); } b.textContent = '$30.00'; b.classList.remove('focus'); await wait(400); } },
      { cap: t('Give it its category'), sub: t('Or make a new one from the same list'), go: async () => { await h.tap('#pcat'); h.on('#cats-dim'); h.on('#cats'); await wait(500); await h.tap('#cats [data-c="Kids"]'); el('#cats [data-c="Kids"]').classList.add('hit'); await wait(250); h.on('#cats', 'on', false); h.on('#cats-dim', 'on', false); h.text('#pcat', '🧸 ' + t('Kids')); await wait(500); } },
      { cap: t('Save'), sub: t('Two rows that still add up to what the bank charged'), go: async () => { await h.tap('#ssave'); h.hide(); await h.show('tx'); h.text('#tgamt', '$56.40'); h.text('#tgsub', t('Shopping · split')); h.text('#partslot', `<div class="row newrow ring" style="padding-left:30px"><div class="ic home" style="width:28px;height:28px">🧸</div><div class="nm"><b>Target</b><small>${t('Kids · part of a split')}</small></div><div class="amt">$30.00</div></div>`); await wait(2500); } },
    ],
  },
  {
    id: 'plan',
    name: t('Plan next month'),
    html: () => `
    <div class="screen" data-id="b"><div class="top"><h1 id="bt">${t('Budgets')}</h1><span class="month" id="bm">${t('Nov 2026')}</span></div>
     <div class="btn quiet wide" id="plan" style="margin-top:2px">${t("Plan December's budget")}</div>
     <p class="hint" id="pnote" style="display:none;font-size:13px;margin-top:10px;color:var(--warn)">${t('Planning December. November stays as it is; these start when December begins.')}</p>
     <div class="card">${[['cart', 'food', 'Groceries', 550, 412, 'g'], ['fork', 'food', 'Dining out', 200, 214, 'd'], ['gas', 'car', 'Gas and car', 250, 180, 'c'], ['game', 'fun', 'Entertainment', 120, 64, 'e']].map(([i, c, n, b, s, id]) => `<div style="padding:9px 0;border-bottom:1px solid var(--line)"><div style="display:flex;align-items:center;gap:10px"><div class="ic ${c}">${ICON[i]}</div><div class="nm"><b>${t(n)}</b><small id="${id}s">${t('{amount} of', { amount: `$${s}` })}</small></div><div class="box" id="${id}b" style="min-height:0;padding:6px 10px;width:84px;text-align:right">$${b}</div></div><div class="bar"><i id="${id}i" style="width:${Math.min(100, s / b * 100)}%;${s > b ? 'background:var(--warn)' : ''}"></i></div></div>`).join('')}</div>
     <div class="btn quiet wide" id="backnov" style="display:none">${t('Back to November')}</div>
     <div class="toast" id="toast">${t('Saved for December')}</div></div>`,
    steps: [
      { cap: t('On Budgets, tap Plan next month'), sub: t('Any time before the month ends'), go: async () => { await h.show('b'); await h.tap('#plan'); h.text('#bt', t('Budgets')); h.text('#bm', t('Dec 2026')); el('#plan').style.display = 'none'; el('#pnote').style.display = ''; el('#backnov').style.display = ''; ['g', 'd', 'c', 'e'].forEach(k => { h.text('#' + k + 's', t('planned')); el('#' + k + 'i').style.width = '0%'; }); await wait(800); } },
      { cap: t('Change what you want'), sub: t('This month stays as it is'), go: async () => { await h.tap('#gb'); await h.type('#gb', '$650'); await h.tap('#db'); await h.type('#db', '$150'); h.on('#toast'); await wait(1000); h.on('#toast', 'on', false); } },
      { cap: t('It starts when that month begins'), sub: t('And carries on until you change it'), go: async () => { await h.point('#pnote'); await wait(1300); await h.tap('#backnov'); h.hide(); h.text('#bm', t('Nov 2026')); await wait(1200); } },
    ],
  },
  {
    id: 'bill',
    name: t('Change a bill'),
    html: () => `
    <div class="screen" data-id="r"><div class="top"><h1>${t('Recurring')}</h1><span class="month">${t('Dec 2026')}</span></div><div class="day">${t('Next charges')}</div><div class="list">
     ${row('sofa', 'home', t('Rent'), t('Housing'), '$1,650.00')}
     <div class="row" id="el"><div class="ic home">⚡</div><div class="nm"><b>${electric()}</b><small id="elsub">${t('Bills and utilities')}</small></div><div class="amt"><span id="elamt">$95.00</span><small id="eldate" style="display:block;color:var(--sub);font-weight:400">${t('Dec 18')}</small></div><div class="more" id="elmore">⋯</div></div>
     ${row('game', 'fun', t('Streaming'), t('Subscriptions'), '$15.99')}${row('card', 'money', t('Car insurance'), t('Insurance'), '$118.00')}</div>
     <div class="dim" id="d1"></div><div class="sheet" id="s1"><div class="grab"></div><div class="title">${electric()} · $95.00</div><div class="opt" id="chg">${t('Change amount or date')}</div><div class="opt">${t('Pay it at firstelectric.coop')}</div><div class="opt">${t('Rename')}</div><div class="opt">${t('Not a bill')}</div></div>
     <div class="dim" id="d2"></div><div class="sheet" id="s2"><div class="grab"></div><div class="title" style="font-size:17px">${t('Change Electric')}</div>
      <p class="hint" style="font-size:13px;margin:2px 0 10px">${t('Usually about $95.00 on the 18th')}</p>
      <div class="seg" id="seg"><span class="on" id="once">${t('Just this time')}</span><span id="always">${t('From now on')}</span></div>
      <label style="font-size:12px;color:var(--sub);display:block;margin-top:12px">${t('Amount')}</label><div class="box" id="amt">$95.00</div>
      <small style="font-size:11px;color:var(--sub)">${t("Ledger's estimate from past bills")}</small>
      <label style="font-size:12px;color:var(--sub);display:block;margin-top:10px">${t('Date')}</label><div class="box" id="dt">${t('Dec 18, 2026')}</div>
      <div class="btn blue wide" id="bsave" style="margin-top:14px">${t('Save')}</div></div></div>`,
    steps: [
      { cap: t('On Recurring, tap ⋯ beside the bill'), sub: t('Or tap the bill on the Calendar view'), go: async () => { await h.show('r'); await h.tap('#elmore'); h.on('#d1'); h.on('#s1'); await wait(500); } },
      { cap: t('Choose Change amount or date'), sub: '', go: async () => { await h.tap('#chg'); h.on('#chg', 'hit'); await wait(200); h.on('#s1', 'on', false); h.on('#d1', 'on', false); h.on('#d2'); h.on('#s2'); await wait(600); } },
      { cap: t('Just this time, or from now on'), sub: t('For a bill that runs late once, keep Just this time'), go: async () => { await h.point('#seg'); await wait(900); } },
      { cap: t('Fix the amount and the date'), sub: t('Bills that vary start on Ledger’s estimate'), go: async () => { await h.tap('#amt'); await h.type('#amt', '$112.40'); await h.tap('#dt'); await h.type('#dt', t('Dec 20, 2026')); await wait(400); } },
      { cap: t('Save'), sub: t('The forecast and the calendar follow it'), go: async () => { await h.tap('#bsave'); h.hide(); h.on('#s2', 'on', false); h.on('#d2', 'on', false); h.text('#elamt', '$112.40'); h.text('#eldate', t('Dec 20')); h.text('#elsub', '📅 ' + t('Moved from Dec 18 · changed amount')); h.on('#el', 'ring'); await wait(2500); } },
    ],
  },
  {
    id: 'arrange',
    name: t('Arrange your dashboard'),
    html: () => `
    <div class="screen" data-id="d"><div class="top"><h1>${t('Dashboard')}</h1><span class="month">${t('Nov 2026')}</span></div><div id="blocks">
     <div class="card" data-b="f"><h2>${t('Ledger forecast')}</h2><div class="big" style="font-size:26px">$2,532.18</div></div>
     <div class="card" data-b="n"><h2>${t('Needs a look')}</h2><small style="color:var(--warn)">▲ ${t('Dining out is $14 over')}</small></div>
     <div class="card" data-b="p"><h2>${t('Spending pace')}</h2><small style="color:var(--sub)">${t('On pace for the month')}</small></div>
     <div class="card" data-b="r"><h2>${t('Recent')}</h2><small style="color:var(--sub)">Sweetgreen · Steam · Chevron</small></div></div>
     <div style="text-align:center;padding:10px"><span class="chip" id="cust">${t('Customize this page')}</span></div></div>
    <div class="screen" data-id="c"><div class="top"><h1>${t('Customize')}</h1><span class="chip" id="cdone" style="background:var(--acc);border-color:var(--acc)">${t('Done')}</span></div><p class="hint">${t("Drag the dots to change the order. Uncheck what you don't need.")}</p>
     <div class="card" style="padding:4px 10px" id="clist">
      ${[['f', 'Ledger forecast'], ['n', 'Needs a look'], ['p', 'Spending pace'], ['r', 'Recent']].map(([k, n]) => `<div class="row" data-k="${k}" style="background:var(--card)"><div class="grip" id="g${k}">⠿</div><div class="chk on" id="c${k}"></div><div class="nm"><b>${t(n)}</b></div></div>`).join('')}</div></div>`,
    steps: [
      { cap: t('Tap Customize this page'), sub: t('At the foot of the dashboard'), go: async () => { await h.show('d'); await h.tap('#cust'); await h.show('c'); } },
      { cap: t('Drag a block by its dots'), sub: t('Here Recent moves up under the forecast'), go: async () => {
        const rows = [...el('#clist').children], H = (rows[1].getBoundingClientRect().top - rows[0].getBoundingClientRect().top) / S;
        const sideTr = fast ? 'none' : 'transform .4s';
        rows[1].style.transition = rows[2].style.transition = sideTr;
        const p = h.drag('#gr', -2 * H); await wait(400); rows[1].style.transform = rows[2].style.transform = `translateY(${H}px)`; await p;
        rows.forEach(r => { r.style.transition = 'none'; r.style.transform = ''; r.classList.remove('lift'); });
        el('#clist').insertBefore(rows[3], rows[1]); await wait(400); } },
      { cap: t('Uncheck what you don’t need'), sub: t('It goes from this device only'), go: async () => { await h.tap('#cp'); h.on('#cp', 'on', false); await wait(500); } },
      { cap: t('Tap Done'), sub: t('Your dashboard, your order'), go: async () => { await h.tap('#cdone'); h.hide(); const b = el('#blocks'); b.insertBefore($('[data-b=r]', b), $('[data-b=n]', b)); $('[data-b=p]', b).style.display = 'none'; await h.show('d'); $('[data-b=r]', b).classList.add('newrow', 'ring'); await wait(2200); } },
    ],
  },
  {
    id: 'cfo',
    name: t('Ask your CFO'),
    html: () => `
    <div class="screen" data-id="d"><div class="top"><h1>${t('Dashboard')}</h1><span class="month">${t('Nov 2026')}</span></div>
     <div class="card"><h2>${t('Ledger forecast')}</h2><div style="color:var(--sub);font-size:13px">${t('Left before payday · {day}', { day: t('Dec 4') })}</div><div class="big">$2,532.18</div></div>
     <div class="card"><h2>${t('Recent')}</h2><small style="color:var(--sub)">Sweetgreen · Steam · Chevron</small></div>
     <div class="dim" id="dim"></div>
     <div class="dial" id="dial"><div class="seal" id="seal"><span>${t('Ask your')}<b>CFO</b></span></div>
      ${['🏠', '🧾', '📊', '🔁', '💳', '🏦', '📈', '⚙️'].map((e, i) => { const a = (i / 8) * 2 * Math.PI - Math.PI / 2, r = 104; return `<div class="p" style="left:${140 + r * Math.cos(a) - 28}px;top:${140 + r * Math.sin(a) - 26}px"><i>${e}</i></div>`; }).join('')}</div>
     <div class="menupill" id="mp">☰ ${t('Menu')}</div><div class="fab"><span>+</span></div>
     <div class="cfopanel" id="cp"><div class="top"><h1>${t('Your CFO')}</h1><span class="chip">${t('Close')}</span></div>
      <div id="intro" class="owlbox" style="padding-top:20px">${owl('plain')}<b style="color:var(--ink);font-size:16px">${t('Ask about your money, or about Ledger')}</b><span>${t('Answers come from your own figures.')}</span></div>
      <div id="thread"></div>
      <div class="ask"><div class="box" id="q" style="white-space:normal;line-height:1.3"></div><div class="btn blue" id="send">↑</div></div></div></div>`,
    steps: [
      { cap: t('Tap Menu'), sub: t('On a computer, the seal under the side menu'), go: async () => { await h.show('d'); await h.tap('#mp'); h.on('#dim'); h.on('#dial'); await wait(600); } },
      { cap: t('Tap the CFO seal'), sub: t('It opens over the page you’re on'), go: async () => { await h.tap('#seal'); h.on('#dial', 'on', false); h.on('#dim', 'on', false); h.on('#cp'); h.hide(); await wait(900); } },
      { cap: t('Ask in your own words'), sub: t('About your money, or how to do something in Ledger'), go: async () => { await h.tap('#q'); await h.type('#q', t('Where did my money go this month?'), 45); await h.tap('#send'); h.hide(); h.text('#intro', ''); el('#intro').style.display = 'none'; h.text('#q', ''); h.text('#thread', `<div class="bubble me">${t('Where did my money go this month?')}</div><div class="owlbox" id="think" style="padding:14px 0;flex-direction:row;justify-content:flex-start;margin-left:16px">${owl('plain').replace('cfo-owl', 'cfo-owl thinking').replace(/width="\d+(\.\d+)?" height="\d+(\.\d+)?"/, 'width="46" height="51"')}<span>${t('Looking at this month…')}</span></div>`); await wait(2200); } },
      { cap: t('It answers from your figures'), sub: t('And says how it worked it out'), go: async () => { el('#think').remove(); el('#thread').insertAdjacentHTML('beforeend', `<div class="bubble cfo newrow">${t('You’ve spent <b>$2,418</b> so far. The biggest parts: Groceries $612, Housing $900, Dining out $214 (that one is $14 over its budget). Everything else is under.')}</div>`); await wait(3500); } },
    ],
  },

  {
    id: 'account',
    name: t('Add an account by hand'),
    html: () => `
    <div class="screen" data-id="a"><div class="top"><h1>${t('Accounts')}</h1></div>
     <div class="card" id="addcard"><div class="btn quiet" id="addacc" style="display:flex">${t('Add an account by hand')}</div><p class="hint" style="padding:8px 0 0">${t("For an account your bank connection can't reach, or if you don't use one.")}</p>
      <div id="aform" style="display:none">
       <div class="field" style="margin:8px 0 0"><label>${t('What kind?')}</label><div class="seg"><span class="on" id="kChk">${t('Checking')}</span><span>${t('Savings')}</span><span>${t('Card')}</span><span>${t('Home or car')}</span></div></div>
       <div class="field" style="margin:10px 0 0"><label>${t('Name')}</label><div class="box" id="an"></div></div>
       <div class="field" style="margin:10px 0 0"><label>${t("What's in it today")}</label><div class="box" id="ab"></div></div>
       <div class="btn blue" id="asave" style="display:flex;margin-top:12px">${t('Add it')}</div></div></div>
     <div class="day">${t('CHECKING AND SAVINGS')}</div><div class="list" id="al">${row('bank', 'money', t('Savings'), t('Kept by you'), '$3,100.00')}</div>
     <div class="toast" id="toast">${t('From now on, what you add on this account moves its balance.')}</div></div>`,
    steps: [
      { cap: t('On Accounts, tap Add an account by hand'), sub: t('It’s at the top of the list'), go: async () => { await h.show('a'); await h.tap('#addacc'); el('#addacc').style.display = 'none'; el('#aform').style.display = ''; await wait(400); } },
      { cap: t('Choose what kind'), sub: t('Checking, savings, a card, or a home or car'), go: async () => { await h.tap('#kChk'); await wait(300); } },
      { cap: t('Name it and type what’s in it'), sub: t('Today’s balance is the starting point'), go: async () => { await h.tap('#an'); await h.type('#an', t('Credit union checking')); await h.tap('#ab'); await h.type('#ab', '$1,250.00'); } },
      { cap: t('Add it'), sub: t('Purchases you add move its balance from then on'), go: async () => { await h.tap('#asave'); h.hide(); el('#aform').style.display = 'none'; el('#addacc').style.display = ''; el('#al').insertAdjacentHTML('afterbegin', row('bank', 'money', t('Credit union checking'), t('Kept by you'), '$1,250.00', 'id="na"')); el('#na').classList.add('newrow', 'ring'); h.on('#toast'); await wait(2600); h.on('#toast', 'on', false); } },
    ],
  },
  {
    id: 'add',
    name: t('Add a purchase or deposit'),
    html: () => `
    <div class="screen" data-id="tx">${txList(`<div id="newslot"></div>`)}
     <div class="dim" id="dim"></div>
     <div class="fabmenu" id="fm"><div class="pill">${t('Read a receipt')}</div><div class="pill" id="pAdd">${t('Add a purchase')}</div><div class="pill" id="pDep">${t('Add a deposit')}</div><div class="pill">${t('Record a transfer')}</div></div>
     <div class="fab" id="fab"><span>+</span></div>
     <div class="sheet" id="form" style="padding-bottom:24px"><div class="grab"></div>
      <div class="seg" style="margin:0 2px 6px"><span class="on" id="dOut">${t('Money out')}</span><span id="dIn">${t('Money in')}</span></div>
      <div class="field" style="margin:8px 2px 0"><label id="lName">${t('Where')}</label><div class="box" id="fn"></div></div>
      <div style="display:flex;gap:8px;margin:0 2px"><div class="field" style="margin:10px 0 0;flex:1"><label>${t('Amount')}</label><div class="box" id="fa"></div></div><div class="field" style="margin:10px 0 0;flex:1"><label>${t('Date')}</label><div class="box">${t('Today')}</div></div></div>
      <div class="field" style="margin:10px 2px 0"><label>${t('Category')}</label><span class="chip" id="fc">🍴 ${t('Dining out')}</span></div>
      <p class="hint" id="fhint" style="padding:8px 2px 0;display:none">${t('A plain deposit counts as neither income nor spending. Choose Income for pay.')}</p>
      <div class="btn blue" id="fsave" style="display:flex;margin-top:12px">${t('Add transaction')}</div></div></div>`,
    steps: [
      { cap: t('Tap +, then Add a purchase'), sub: t('For cash, or anything the bank hasn’t shown yet'), go: async () => { await h.show('tx'); await h.tap('#fab'); h.on('#fab', 'open'); h.on('#dim'); h.on('#fm'); await wait(400); await h.tap('#pAdd'); h.on('#fm', 'on', false); h.on('#fab', 'open', false); h.on('#form'); await wait(500); } },
      { cap: t('Where, how much, and its category'), sub: t('Money out is chosen to start'), go: async () => { await h.tap('#fn'); await h.type('#fn', t('Food truck')); await h.tap('#fa'); await h.type('#fa', '$14.50'); await wait(300); } },
      { cap: t('Add it'), sub: t('It counts now; the bank’s entry takes it over later'), go: async () => { await h.tap('#fsave'); h.hide(); h.on('#form', 'on', false); h.on('#dim', 'on', false); h.text('#newslot', row('fork', 'food', t('Food truck'), t('Dining out') + '<span class="wait"></span>', '$14.50', 'id="n1"')); el('#n1').classList.add('newrow', 'ring'); await wait(1600); el('#n1').classList.remove('ring'); } },
      { cap: t('Money in works the same way'), sub: t('Choose Add a deposit, or switch to Money in'), go: async () => { await h.tap('#fab'); h.on('#fab', 'open'); h.on('#dim'); h.on('#fm'); await wait(400); await h.tap('#pDep'); h.on('#fm', 'on', false); h.on('#fab', 'open', false); el('#dIn').classList.add('on'); el('#dOut').classList.remove('on'); h.text('#lName', t('From')); h.text('#fn', ''); h.text('#fa', ''); h.text('#fc', '📥 ' + t('Other deposits')); el('#fhint').style.display = ''; h.text('#fsave', t('Add deposit')); h.on('#form'); await wait(500); await h.tap('#fn'); await h.type('#fn', t('Birthday money')); await h.tap('#fa'); await h.type('#fa', '$50.00'); } },
      { cap: t('A gift isn’t pay'), sub: t('It’s kept out of your income unless you say so'), go: async () => { await h.point('#fhint'); await wait(900); await h.tap('#fsave'); h.hide(); h.on('#form', 'on', false); h.on('#dim', 'on', false); el('#newslot').insertAdjacentHTML('afterbegin', row('pay', 'money', t('Birthday money'), t('Other deposits · not counted as income'), `<span style="color:var(--good)">+$50.00</span>`, 'id="n2"')); el('#n2').classList.add('newrow', 'ring'); await wait(2400); } },
    ],
  },
  {
    id: 'leave-out',
    name: t('Leave out, refund or income'),
    html: () => `
    <div class="screen" data-id="tx"><div class="top"><h1>${t('Transactions')}</h1><span class="month">${t('Nov 2026')}</span></div><div class="day">${t('This week')}</div><div class="list">
     <div class="row" id="r1"><div class="ic fun">${ICON.game}</div><div class="nm"><b>Steam</b><small id="r1s">${t('Entertainment')}</small></div><div class="amt" id="r1a">$40.43</div><div class="more" id="m1">⋯</div></div>
     <div class="row"><div class="ic fun">${ICON.game}</div><div class="nm"><b>Steam</b><small>${t('Entertainment')}</small></div><div class="amt">$40.43</div><div class="more">⋯</div></div>
     <div class="row" id="r2"><div class="ic fun">${ICON.bag}</div><div class="nm"><b>Target</b><small id="r2s">${t('Other deposits · not counted as income')}</small></div><div class="amt" style="color:var(--good)">+$24.99</div><div class="more" id="m2">⋯</div></div>
     <div class="row" id="r3"><div class="ic money">${ICON.pay}</div><div class="nm"><b>${t('Mobile deposit')}</b><small id="r3s">${t('Other deposits · not counted as income')}</small></div><div class="amt" style="color:var(--good)">+$300.00</div><div class="more" id="m3">⋯</div></div></div>
     <div class="dim" id="dim"></div><div class="sheet" id="sh"><div class="grab"></div><div class="title" id="sht"></div><div id="sho"></div></div>
     <div class="toast" id="toast"></div></div>`,
    steps: [
      { cap: t('A charge posted twice? Tap its ⋯'), sub: '', go: async () => { await h.show('tx'); await h.tap('#m1'); h.text('#sht', 'Steam · $40.43'); h.text('#sho', `<div class="opt">${t('Edit')}</div><div class="opt">${t('Split')}</div><div class="opt" id="o1">${t('Leave out')}<br><small style="color:var(--sub);font-size:12px">${t('Out of your totals: for a charge posted twice')}</small></div><hr><div class="opt red">${t('Remove')}</div>`); h.on('#dim'); h.on('#sh'); await wait(500); } },
      { cap: t('Choose Leave out'), sub: t('Nothing is deleted, so the bank can’t bring it back'), go: async () => { await h.tap('#o1'); h.on('#o1', 'hit'); await wait(200); h.on('#sh', 'on', false); h.on('#dim', 'on', false); h.text('#r1s', `${t('Entertainment')} · <span style="color:var(--warn)">${t('left out')}</span>`); el('#r1a').style.textDecoration = 'line-through'; el('#r1a').style.color = 'var(--sub)'; el('#r1').classList.add('ring'); await wait(1500); el('#r1').classList.remove('ring'); } },
      { cap: t('Money back from a shop? It’s a refund'), sub: t('It comes off the spending it refunds'), go: async () => { await h.tap('#m2'); h.text('#sht', 'Target · +$24.99'); h.text('#sho', `<div class="opt">${t('Edit')}</div><div class="opt">${t('It’s income')}<br><small style="color:var(--sub);font-size:12px">${t('Not counted as income now')}</small></div><div class="opt" id="o2">${t('It’s a refund')}<br><small style="color:var(--sub);font-size:12px">${t('Comes off the spending it refunds')}</small></div><div class="opt">${t('Leave out')}</div>`); h.on('#dim'); h.on('#sh'); await wait(500); await h.tap('#o2'); h.on('#o2', 'hit'); await wait(200); h.on('#sh', 'on', false); h.on('#dim', 'on', false); h.text('#r2s', t('Shopping · refund')); el('#r2').classList.add('ring'); await wait(1500); el('#r2').classList.remove('ring'); } },
      { cap: t('Real pay? Tap It’s income'), sub: t('Unknown deposits aren’t counted as income until you say'), go: async () => { await h.tap('#m3'); h.text('#sht', t('Mobile deposit') + ' · +$300.00'); h.text('#sho', `<div class="opt">${t('Edit')}</div><div class="opt" id="o3">${t('It’s income')}<br><small style="color:var(--sub);font-size:12px">${t('Not counted as income now')}</small></div><div class="opt">${t('It’s a refund')}<br><small style="color:var(--sub);font-size:12px">${t('Comes off the spending it refunds')}</small></div><div class="opt">${t('Leave out')}</div>`); h.on('#dim'); h.on('#sh'); await wait(500); await h.tap('#o3'); h.on('#o3', 'hit'); await wait(200); h.on('#sh', 'on', false); h.on('#dim', 'on', false); h.hide(); h.text('#r3s', t('Income')); el('#r3').classList.add('ring'); await wait(2200); } },
    ],
  },
  {
    id: 'ai',
    name: t('Switch on AI'),
    html: () => `
    <div class="screen" data-id="s"><div class="top"><h1>${t('Settings')}</h1></div><div class="day">AI</div>
     <div class="card" style="padding:4px 8px"><div class="row" id="airow" style="background:none;border:0"><div class="nm"><b>${t('AI and logos')}</b><small>${t('Claude writes the recap, reads screenshots and finds logos')}</small></div><div class="more">›</div></div></div></div>
    <div class="screen" data-id="k"><div class="back">‹ ${t('Settings')}</div><div class="top" style="padding-top:8px"><h1>${t('Get a key')}</h1></div>
     <p class="hint" style="font-size:14px;color:#c9cad0">${t('You pay Anthropic directly for what you use, usually well under a dollar a month for a household.')}</p>
     <div class="card" style="font-size:14px;line-height:1.55">
      <div>${t('1. Make an account at Anthropic')} <span class="chip" id="open">${t("Open Anthropic's site ↗")}</span></div>
      <div style="margin-top:8px">${t('2. Add a card and add credit. $5 lasts a long time.')}</div>
      <div style="margin-top:8px">${t('3. Create a key named Ledger and copy it.')}</div>
      <div style="margin-top:8px">${t('4. Paste it below.')}</div></div>
     <div class="field"><label>${t('Anthropic key')}</label><div class="box" id="key"></div></div>
     <div class="btn blue wide" id="ksave">${t('Save')}</div><p class="hint" id="kst" style="margin-top:10px;font-size:14px"></p>
     <div class="card" id="sent" style="margin-top:6px;font-size:13px;color:var(--sub);display:none"><b style="color:var(--ink);font-size:14px">${t('What is sent')}</b><br>${t('Only what a feature needs, when you use it. Names are always hidden from the AI, and every request is listed under "What has been sent".')}</div></div>`,
    steps: [
      { cap: t('Settings, AI and logos'), sub: t('Under the AI group'), go: async () => { await h.show('s'); await h.tap('#airow'); await h.show('k'); } },
      { cap: t('Get a key from Anthropic'), sub: t('Four steps, about five minutes, once'), go: async () => { await h.point('#open'); await wait(1500); } },
      { cap: t('Paste it and save'), sub: t('Ledger checks it with Anthropic first'), go: async () => { await h.tap('#key'); await h.type('#key', 'sk-ant-••••••••••••', 40); await h.tap('#ksave'); h.text('#ksave', t('Checking…')); await wait(1100); h.text('#ksave', 'Saved'); el('#ksave').style.background = 'var(--good)'; h.text('#kst', `<span style="color:var(--good)">✓ ${t('The recap, receipts and your CFO are on.')}</span>`); await wait(900); } },
      { cap: t('You always know what’s sent'), sub: t('Names are hidden, and every request is listed'), go: async () => { h.hide(); el('#sent').style.display = ''; el('#sent').classList.add('newrow', 'ring'); await wait(2800); } },
    ],
  },
  {
    id: 'head-start',
    name: t('Give your forecast a head start'),
    html: () => `
    <div class="screen" data-id="set"><div class="top"><h1>${t('Settings')}</h1></div>
     <div class="day">${t('BANKS AND ACCOUNTS')}</div>
     <div class="card" style="padding:4px 8px">
      <div class="row" style="border-bottom:1px solid var(--line);background:none"><div class="ic money" style="border-radius:50%;background:#2f7de1;color:#fff;font-weight:700">S</div><div class="nm"><b>SimpleFIN Sync</b><small>${t('Reaches back about three months')}</small></div><div class="more">›</div></div>
      <div class="row" style="background:none;border-bottom:1px solid var(--line)"><div class="nm"><b>${t('Synced accounts')}</b><small>${t('2 accounts')}</small></div><div class="more">›</div></div>
      <div class="row" id="imrow" style="background:none;border:0"><div class="nm"><b>${t('Import a file')}</b><small>${t('Past activity from your bank')}</small></div><div class="more">›</div></div>
     </div></div>
    <div class="screen" data-id="im"><div class="back">‹ ${t('Settings')}</div><div class="top" style="padding-top:8px"><h1>${t('Import a file')}</h1></div>
     <p class="hint" style="font-size:14px">${t('Bring in past activity, so Ledger has more to learn your bills from.')}</p>
     <div class="field" style="margin:0 16px 8px"><label>${t('CSV file')}</label><div class="box" id="csv" style="color:var(--sub)">📄 ${t('Choose a file from your bank')}</div></div>
     <p class="hint" style="font-size:14px">${t('No CSV to be had? {link} (needs AI switched on).', { link: '<b id="pdf" style="text-decoration:underline">' + t('Read a PDF or photo of a statement') + '</b>' })}</p>
     <div id="fcard" class="card" style="display:none">
      <div style="display:flex;gap:10px;align-items:center"><div class="ic money">📄</div><div class="nm"><b>checking-2025-2026.csv</b><small>${t('612 transactions, Dec 2025 to Nov 2026')}</small></div></div>
      <div class="field" style="margin:10px 0 0"><label>${t('Import into')}</label><div class="box" id="acct" style="color:var(--sub)">${t('A new account')}</div></div>
      <div class="btn blue" id="addem" style="display:flex;margin-top:12px">${t('Import 612 transactions')}</div>
      <p class="hint" id="done" style="padding:10px 0 0;font-size:14px"></p></div>
     <div class="sheet" id="pick"><div class="grab"></div><div class="title">${t('Choose a file')}</div><div class="opt">📁 ${t('Recents')}</div><div class="opt" id="file">📄 checking-2025-2026.csv</div></div></div>
    <div class="screen" data-id="r"><div class="top"><h1>${t('Recurring')}</h1><span class="month">${t('Dec 2026')}</span></div><div class="day">${t('Bills Ledger found')}</div><div class="list" id="bills"></div>
     <p class="hint" id="note" style="display:none;font-size:13px;padding:8px 16px">${t('Found in a year of payments. The forecast now counts them.')}</p></div>`,
    steps: [
      { cap: t('Settings, Import a file'), sub: t('Under Banks and accounts'), go: async () => { await h.show('set'); await h.tap('#imrow'); await h.show('im'); } },
      { cap: t('Two ways in'), sub: t('A file from your bank’s website, or your statement PDFs'), go: async () => { await h.point('#csv'); await wait(700); await h.point('#pdf'); await wait(900); } },
      { cap: t('Choose a year of past activity'), sub: t('Download it from your bank’s website first'), go: async () => { await h.tap('#csv'); h.on('#pick'); await wait(500); await h.tap('#file'); h.on('#file', 'hit'); await wait(200); h.on('#pick', 'on', false); el('#fcard').style.display = ''; el('#fcard').classList.add('newrow'); await wait(500); } },
      { cap: t('Pick its account, then import'), sub: t('Anything Ledger already has is skipped'), go: async () => { await h.tap('#acct'); el('#acct').style.color = ''; h.text('#acct', t('Joint checking')); await wait(300); await h.tap('#addem'); h.text('#addem', t('Imported')); el('#addem').style.background = 'var(--good)'; h.text('#done', `<span style="color:var(--good)">✓ ${t('547 transactions imported, 65 already there and skipped.')}</span>`); await wait(1400); } },
      { cap: t('Ledger finds your regular bills'), sub: t('The forecast uses up to 13 months of them'), go: async () => {
        h.hide(); await h.show('r');
        const b = [['sofa', 'home', t('Water'), t('Every month · about the 12th'), '$48.20'], ['sofa', 'home', electric(), t('Every month · about the 18th'), '$95.00'], ['pay', 'money', t('Internet'), t('Every month · the 3rd'), '$65.00']];
        for (const x of b) { el('#bills').insertAdjacentHTML('beforeend', row(...x).replace('class="row"', 'class="row newrow"')); await wait(400); }
        el('#note').style.display = ''; await wait(2200); } },
    ],
  },
  {
    id: 'catch-up',
    name: t('Catch up from your bank'),
    html: () => `
    <div class="screen" data-id="c"><div class="cfopanel on" style="transition:none"><div class="top"><h1>${t('Your CFO')}</h1><span class="chip">${t('Close')}</span></div>
     <div id="intro" class="owlbox" style="padding-top:20px">${owl('plain')}<b style="color:var(--ink);font-size:16px">${t('Ask about your money, or about Ledger')}</b><span class="chip" id="ex" style="margin-top:6px">📎 ${t('Catch Ledger up with my bank')}</span></div>
     <div id="fcard" class="card" style="display:none">
      <div style="display:flex;gap:10px;align-items:center"><div class="ic money">📄</div><div class="nm"><b>checking-export.csv</b><small>${t('14 transactions, Nov 18 to Nov 30')}</small></div></div>
      <p class="sentence" style="margin-top:10px">${t('checking-export.csv has 14 transactions from Nov 18 to Nov 30. Anything Ledger already has is skipped, and pending rows are added as waiting for the bank.')}</p>
      <div class="field" style="margin:10px 0 0"><label>${t('Which account?')}</label><div class="box">${t('Joint checking')}</div></div>
      <div class="btn blue" id="addem" style="display:flex;margin-top:12px">${t('Add them to Joint checking')}</div>
      <p class="hint" id="done" style="padding:10px 0 0;font-size:14px"></p></div>
     <div class="ask"><div class="box" style="color:var(--sub)">${t('Ask a question…')}</div><div class="btn quiet" id="clip" style="padding:11px 13px">📎</div><div class="btn blue">↑</div></div>
     <div class="sheet" id="pick"><div class="grab"></div><div class="title">${t('Choose a file or a screenshot')}</div><div class="opt">📷 ${t('Photo library')}</div><div class="opt" id="file">📄 checking-export.csv</div></div></div></div>`,
    steps: [
      { cap: t('Open your CFO, tap the paperclip'), sub: t('Hand it your bank’s export file or a screenshot'), go: async () => { await h.show('c'); await h.point('#ex'); await wait(600); await h.tap('#clip'); h.on('#pick'); await wait(500); } },
      { cap: t('Choose the file'), sub: t('A file costs nothing; a screenshot is read by AI'), go: async () => { await h.tap('#file'); h.on('#file', 'hit'); await wait(200); h.on('#pick', 'on', false); el('#intro').style.display = 'none'; el('#fcard').style.display = ''; el('#fcard').classList.add('newrow'); await wait(600); } },
      { cap: t('Ledger skips what it already has'), sub: t('Pending rows wait for the bank'), go: async () => { await h.point('#fcard .sentence'); await wait(1300); } },
      { cap: t('Tap Add them'), sub: t('When the bank’s own entries arrive, they take these over'), go: async () => { await h.tap('#addem'); h.hide(); h.text('#addem', t('Added')); el('#addem').style.background = 'var(--good)'; h.text('#done', `<span style="color:var(--good)">✓ ${t('3 transactions added to Joint checking, 11 already there and skipped.')}</span>`); await wait(2600); } },
    ],
  },
  ];


  G = GUIDES.find((g) => g.id === id) || GUIDES[0];
  const tell = () => onStep({ index: idx, count: G.steps.length, cap: G.steps[idx].cap, sub: G.steps[idx].sub, paused });
  async function jump(to) {
    const my = ++token;
    screens.innerHTML = G.html(); finger.style.opacity = 0;
    phone.classList.add('fast'); fast = true;
    try { for (let i = 0; i < to; i++) await G.steps[i].go(); } catch { }
    fast = false; void phone.offsetWidth; phone.classList.remove('fast');
    if (my !== token) return;
    run(to, my);
  }
  async function run(from, my) {
    try {
      for (idx = from; idx < G.steps.length; idx++) {
        tell(); await G.steps[idx].go(); await wait(900);
        if (paused) { await new Promise((r) => { const t = () => (!paused || my !== token) ? r() : requestAnimationFrame(t); t(); }); if (my !== token) return; }
      }
      await wait(1800); jump(0);
    } catch { }
  }
  jump(0);
  return {
    stop() { token++; },
    back() { jump(Math.max(0, idx - 1)); },
    next() { jump(Math.min(G.steps.length - 1, idx + 1)); },
    go(i) { jump(Math.max(0, Math.min(G.steps.length - 1, i))); },
    toggle() { paused = !paused; tell(); return paused; },
    setScale(s) { S = s; },
    get name() { return G.name; },
  };
}
