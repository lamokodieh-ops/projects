/* The card while Claude works for its page, and the drawer that agrees with it (wave 2).
   - A claude.ai job (session 'claudeaiJobs', written by the round trip) whose answer goes back to this tab shows on the
     card: "Press Send in claude.ai…", "Claude is writing 2 essays…", "2 answers ready — Review". Review opens the drawer
     on Essays and the row goes. A job for another tab or another page never shows; an error's text is shown as text.
   - After a reload the card asks for the jobs itself (panel.ai). Minimized, the pill says it.
   - Automatic essays through Claude Code: "Claude is writing essay 1 of 2…".
   - The drawer: its URL carries the card's Tech / Finance choice (mode=…), the drawer's own switch moves the card's
     (embed.mode), and its page gets at least 340 px at 1280x800, 1024x576 and 390x844.
   Jobs are written straight into session storage (no claude.ai here); nothing is sent or submitted.
   Run: node test/cardai.mjs   (AP_PORT=… picks the port; default 8871) */
import { createRequire } from 'node:module';
import { EXT } from './ext.mjs';
const { chromium } = await import('./pw.mjs');
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
const PORT = Number(process.env.AP_PORT) || 8871;
const root = path.resolve(new URL('..', import.meta.url).pathname);
const server = http.createServer((req, res) => {
  const f = path.join(root, 'test', req.url === '/' ? 'form.html' : decodeURIComponent(req.url.split('?')[0]));
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('nope'); return; }
  res.writeHead(200, { 'content-type': 'text/html' }); res.end(fs.readFileSync(f));
});
await new Promise(r => server.listen(PORT, r));
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'ap-cardai-'));
const ctx = await chromium.launchPersistentContext(userData, { headless: true, channel: 'chromium', args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-first-run', '--proxy-server=127.0.0.1:9'], viewport: { width: 1280, height: 800 } });
const fails = [];
const check = (cond, msg, extra) => { if (cond) console.log('  ✓', msg); else { console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 600) : ''); fails.push(msg); } };
const pause = ms => new Promise(r => setTimeout(r, ms));
try {
  let sw = ctx.serviceWorkers()[0]; if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
  await pause(900);
  for (const p of ctx.pages()) if (p.url().includes('options.html')) await p.close();
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, aiMapping: false, connection: 'claudeai', apiKey: '', mode: 'tech', autoEssays: false } }); });
  const sr = 'document.querySelector("[data-applypilot-ui]").shadowRoot';
  const row = pg => pg.evaluate(new Function(`const r = ${sr}; const a = r.querySelector('.ai'); const l = r.querySelector('a[data-a="details"]'); return { text: Array.from(r.querySelectorAll('.ai')).map(x => x.innerText.replace(/\\s+/g, ' ').trim()).join(' | '), cls: a ? a.className : '', html: a ? a.innerHTML : '', hot: !!(l && l.classList.contains('hot')), btn: a && a.querySelector('button') ? a.querySelector('button').dataset.a : '' };`));
  const tabOf = async pg => sw.evaluate(async u => ((await chrome.tabs.query({})).find(t => (t.url || '') === u) || {}).id, pg.url());
  const setJobs = jobs => sw.evaluate(async jobs => { await chrome.storage.session.set({ claudeaiJobs: jobs }); }, jobs);
  const job = (id, o) => ({ jobId: id, kind: 'essay', status: 'waiting-send', tabId: 4242, count: 1, createdAt: Date.now(), updatedAt: Date.now(), ...o });
  const until = async (pg, fn, ms = 5000) => { const t0 = Date.now(); let v; while (Date.now() - t0 < ms) { v = await fn(); if (v) return v; await pause(150); } return v; };

  const pg = await ctx.newPage(); await pg.goto(`http://localhost:${PORT}/form.html`); await pg.bringToFront();
  await pg.waitForFunction(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot && h.shadowRoot.querySelector('.go'); }, null, { timeout: 15000 });
  const url = pg.url(), tabId = await tabOf(pg);

  console.log('— a claude.ai job for this page');
  await setJobs({ j1: job('j1', { kind: 'batch', key: `batch:${url}`, returnTabId: tabId, count: 2 }) });
  let r = await until(pg, async () => { const x = await row(pg); return /Press Send in claude\.ai/.test(x.text) && x; });
  check(r && /Press Send in claude\.ai — Prism brings the answer back/.test(r.text), 'waiting for Send: "Press Send in claude.ai — Prism brings the answer back"', await row(pg));
  check(r && r.btn === 'aigo', '…with a link back to the claude.ai tab', r);
  await setJobs({ j1: job('j1', { kind: 'batch', key: `batch:${url}`, returnTabId: tabId, count: 2, status: 'writing', updatedAt: Date.now() + 1 }) });
  r = await until(pg, async () => { const x = await row(pg); return /writing/.test(x.text) && x; });
  check(r && /Claude is writing 2 essays…/.test(r.text), 'after Send: "Claude is writing 2 essays…"', await row(pg));
  await setJobs({ j1: job('j1', { kind: 'batch', key: `batch:${url}`, returnTabId: tabId, count: 2, status: 'done', updatedAt: Date.now() + 2 }) });
  r = await until(pg, async () => { const x = await row(pg); return /ready/.test(x.text) && x; });
  check(r && /2 answers ready/.test(r.text) && r.btn === 'aireview' && r.hot, 'answers back: "2 answers ready — Review", and Review & essays is marked', await row(pg));
  // (the card clears its live region and fills it 60 ms later, so the same words are read again: wait for them)
  const liveText = () => pg.evaluate(new Function(`return ${sr}.querySelector('[role="status"]').textContent`));
  const live = (await until(pg, async () => { const t = await liveText(); return /ready/.test(t) && t; }, 3000)) || await liveText();
  check(/2 answers ready\. Open Review & essays\./.test(live), 'a screen reader hears it', live);

  console.log('— Review opens the drawer on Essays, in the card\'s mode');
  await pg.locator('.ai button[data-a="aireview"]').click();
  let src = await until(pg, () => pg.evaluate(new Function(`const d = ${sr}.querySelector('.apdw'); return d && !d.hidden ? d.querySelector('iframe').getAttribute('src') : ''`)));
  // the card picks the resume for this page by itself (a finance firm's form gets Finance), so compare with the card
  const cardMode = await pg.evaluate(new Function(`const b = ${sr}.querySelector('.seg button[aria-pressed="true"]'); return b ? b.dataset.m : ''`));
  check(cardMode && new RegExp('popup\\.html\\?embed=1&tab=essays&mode=' + cardMode + '&n=[0-9a-f]{24}&t=\\d+').test(src || ''), 'the drawer opens on Essays and its address carries the card\'s mode (plus a one-time code)', { cardMode, src });
  r = await row(pg);
  check(!r.text && !r.hot, 'the "ready" row goes once the review is open', r);

  console.log('— a page that copies the open drawer\'s address');
  {
    await pause(1500);                                                 // (the card's own frame has checked in)
    await pg.evaluate(u => { const f = document.createElement('iframe'); f.id = 'copycat'; f.src = u; f.style.cssText = 'width:300px;height:200px'; document.body.appendChild(f); }, src);
    let cf = null;
    for (let i = 0; i < 30 && !cf; i++) { for (const f of pg.frames()) { const el = await f.frameElement().catch(() => null); if (el && await el.getAttribute('id') === 'copycat') cf = f; } if (!cf) await pause(150); }
    await pause(1200);
    const seen = cf ? await cf.evaluate(() => ({ text: document.body.innerText.slice(0, 100), tabs: document.querySelectorAll('.tab').length })).catch(e => ({ err: String(e).slice(0, 100) })) : { none: true };
    check(seen.none || seen.err || /Open this from the Prism card/.test(seen.text), 'a copy made by the page, with the same address, shows nothing of yours', seen);
    await pg.evaluate(() => document.getElementById('copycat').remove());
  }

  console.log('— the two Tech / Finance switches agree');
  let fr = null; for (let i = 0; i < 40 && !fr; i++) { fr = pg.frames().find(f => /popup\/popup\.html\?embed=1/.test(f.url())); if (!fr) await pause(150); }
  check(!!fr, 'the review frame is up', null);
  if (fr) {
    await fr.evaluate(() => new Promise(res => chrome.runtime.sendMessage({ type: 'embed.mode', mode: 'finance' }, () => res())));
    const m = await until(pg, () => pg.evaluate(new Function(`const b = ${sr}.querySelector('.seg button[aria-pressed="true"]'); return b && b.dataset.m === 'finance' && b.dataset.m`)));
    check(m === 'finance', 'Finance pressed in the drawer: the card switches to Finance too', m);
    const heard = fr.evaluate(() => new Promise(res => { const t = setTimeout(() => res(null), 3000); chrome.runtime.onMessage.addListener(function l(msg) { if (msg && msg.target === 'embed') { clearTimeout(t); chrome.runtime.onMessage.removeListener(l); res(msg); } }); }));
    await pause(100);
    await pg.locator('.seg button[data-m="tech"]').click();
    const msg = await heard;
    check(msg && msg.op === 'mode' && msg.mode === 'tech' && msg.tabId === tabId, 'Tech pressed on the card: the drawer is told {target:"embed", op:"mode", mode:"tech", tabId}', msg);
    // only the review frame inside a tab is heard: the popup's page opened on its own is not
    const solo = await ctx.newPage(); await solo.goto(`chrome-extension://${new URL(sw.url()).host}/popup/popup.html`);
    const forged = await solo.evaluate(() => new Promise(res => chrome.runtime.sendMessage({ type: 'embed.mode', mode: 'finance' }, r => res(r))));
    await solo.close(); await pause(300);
    const still = await pg.evaluate(new Function(`const b = ${sr}.querySelector('.seg button[aria-pressed="true"]'); return b && b.dataset.m`));
    check(forged && forged.result === false && still === 'tech', 'embed.mode from anything but the review frame is refused', { forged, still });
  }

  console.log('— drawer height');
  for (const [W, H] of [[1280, 800], [1024, 576], [390, 844], [1920, 1080]]) {
    await pg.setViewportSize({ width: W, height: H }); await pause(350);
    const b = await pg.evaluate(new Function(`const d = ${sr}.querySelector('.apdw'); const f = d.querySelector('iframe').getBoundingClientRect(), o = d.getBoundingClientRect(); return { top: Math.round(o.top), bottom: Math.round(o.bottom), left: Math.round(o.left), right: Math.round(o.right), frame: Math.round(f.height), vw: innerWidth, vh: innerHeight }`));
    check(b.frame >= 340 && b.bottom <= b.vh - 8 && b.top >= 8 && b.left >= 8 && b.right <= b.vw - 8, `${W}x${H}: the review page gets at least 340 px and stays inside the window`, b);
  }
  await pg.setViewportSize({ width: 1280, height: 800 });
  await pg.locator('.apdw .dwx').click(); await pause(300);

  console.log('— other tabs, other pages, errors');
  await setJobs({
    a: job('a', { key: `essay:${url}#why`, returnTabId: tabId + 1000, status: 'writing' }),
    b: job('b', { key: `essay:http://localhost:${PORT}/other.html#why`, returnTabId: tabId, status: 'writing' })
  });
  await pause(900);
  r = await row(pg);
  check(!r.text, 'a job for another tab, or for another page in this tab, is not shown here', r);
  await setJobs({ e: job('e', { key: `essay:${url}#why`, returnTabId: tabId, status: 'error', error: 'You have reached your limit <img src=x onerror="window.__pwned=1">' }) });
  r = await until(pg, async () => { const x = await row(pg); return /limit/.test(x.text) && x; });
  check(r && /claude\.ai: You have reached your limit/.test(r.text) && !/<img/.test(r.html.replace(/&lt;img/g, '')) && !(await pg.evaluate(() => window.__pwned)), 'an error from claude.ai is shown as plain text, with Review for Paste answer', r);
  await setJobs({ u: job('u', { key: `cover:${url}`, kind: 'cover', returnTabId: tabId, status: 'unreadable' }) });
  r = await until(pg, async () => { const x = await row(pg); return /read the reply/.test(x.text) && x; });
  check(r && /Paste answer in Review/.test(r.text), 'a reply Prism could not read: copy it, then Paste answer in Review', r);

  console.log('— after a reload, and minimized');
  await setJobs({ d: job('d', { key: `essay:${url}#why`, returnTabId: tabId, status: 'done' }) });
  await pg.reload(); await pg.waitForFunction(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot && h.shadowRoot.querySelector('.go'); }, null, { timeout: 15000 });
  r = await until(pg, async () => { const x = await row(pg); return /ready/.test(x.text) && x; });
  check(r && /^Answer ready/.test(r.text), 'the card asks for the jobs when it starts: "Answer ready — Review"', await row(pg));
  await pg.locator('[data-applypilot-ui] .ib[data-a="min"]').first().click(); await pause(400);   // (real clicks: the card ignores a page script's)
  const pill = await pg.evaluate(new Function(`const p = ${sr}.querySelector('.pill'); return p ? { label: p.getAttribute('aria-label'), dot: !!p.querySelector('.aid') } : null`));
  check(pill && pill.dot && /answer ready/.test(pill.label), 'minimized, the pill shows a dot and says "answer ready"', pill);
  await pg.locator('[data-applypilot-ui] .pill').first().click(); await pause(300);

  console.log('— automatic essays through Claude Code');
  await setJobs({});
  await sw.evaluate(async id => chrome.tabs.sendMessage(id, { target: 'panel', op: 'essays', phase: 'writing', i: 1, total: 2, via: 'claudecode' }, { frameId: 0 }), tabId);
  r = await until(pg, async () => { const x = await row(pg); return /essay 1 of 2/.test(x.text) && x; });
  check(r && /Claude is writing essay 1 of 2…/.test(r.text), '"Claude is writing essay 1 of 2…"', await row(pg));
  await sw.evaluate(async id => chrome.tabs.sendMessage(id, { target: 'panel', op: 'essays', phase: 'writing', i: 2, total: 2 }, { frameId: 0 }), tabId);
  r = await until(pg, async () => { const x = await row(pg); return /essay 2 of 2/.test(x.text) && x; });
  check(r && /Writing essay 2 of 2 with your local model…/.test(r.text), 'without "via", the local model\'s wording stays', await row(pg));
  console.log('— typing in a field the card covers');
  {
    await pg.setViewportSize({ width: 390, height: 844 }); await pause(400);
    const id = await pg.evaluate(new Function(`const c = ${sr}.querySelector('.card').getBoundingClientRect();
      for (const el of document.querySelectorAll('input[type=text], input:not([type]), input[type=email], textarea')) { el.scrollIntoView({ block: 'center' }); const r = el.getBoundingClientRect(); if (r.width && r.right > c.left + 10 && r.left < c.right - 10 && r.bottom > c.top + 10 && r.top < c.bottom - 10) { el.id = el.id || 'under-card'; return el.id; } }
      return ''`));
    check(!!id, 'form.html at 390 px has a box under the card', id);
    if (id) {
      await pg.focus('#' + id); await pg.keyboard.press('Tab'); await pg.focus('#' + id); await pause(200);
      const before = await pg.evaluate(new Function(`return ${sr}.querySelector('.wrap').className`));
      await pg.keyboard.type('ab'); await pause(300);
      const typing = await pg.evaluate(new Function(`const w = ${sr}.querySelector('.wrap'); return { cls: w.className, op: getComputedStyle(w).opacity, pe: getComputedStyle(w).pointerEvents }`));
      check(!/dodge/.test(before) && /dodge/.test(typing.cls) && +typing.op < 0.5 && typing.pe === 'none', 'focus alone changes nothing; typing there makes the card step back (faint, clicks pass through)', { before, typing });
      await pg.evaluate(i => document.getElementById(i).blur(), id); await pause(300);
      const after = await pg.evaluate(new Function(`return ${sr}.querySelector('.wrap').className`));
      check(!/dodge/.test(after), 'leaving the field brings the card back', after);
    }
    await pg.setViewportSize({ width: 1280, height: 800 });
  }
  await pg.close();
} finally {
  await ctx.close(); server.close();
  fs.rmSync(userData, { recursive: true, force: true });
}
console.log(fails.length ? `\n${fails.length} FAILED` : '\nALL CARD-AI CHECKS PASSED');
process.exit(fails.length ? 1 : 0);
