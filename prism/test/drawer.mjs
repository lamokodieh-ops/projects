/* Review & essays, inside the card.
   The card's "Review & essays" used to open the toolbar's dropdown; the card itself could not show what was filled,
   draft or edit an essay, or list learned answers. It now opens the same popup in a frame beside the card.
   Checked here on test/form.html: the frame has every tab of the dropdown, lists the fields and the essay questions of
   the page it sits in, inserts an edited essay into the page, survives the card redrawing itself, closes, cannot be
   opened by a page script, and shows nothing to a page that frames the popup on its own.
   Run: node test/drawer.mjs   (AP_PORT=… picks the port; default 8851) */
import { createRequire } from 'node:module';
import { EXT } from './ext.mjs';
const { chromium } = await import('./pw.mjs');
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
const PORT = Number(process.env.AP_PORT) || 8851;
const root = path.resolve(new URL('..', import.meta.url).pathname);
const server = http.createServer((req, res) => {
  const f = path.join(root, 'test', req.url === '/' ? 'form.html' : decodeURIComponent(req.url.split('?')[0]));
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('nope'); return; }
  res.writeHead(200, { 'content-type': 'text/html' }); res.end(fs.readFileSync(f));
});
await new Promise(r => server.listen(PORT, r));
const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'ap-dw-')), { headless: true, channel: 'chromium', args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-first-run'], viewport: { width: 1280, height: 860 } });
let sw = ctx.serviceWorkers()[0]; if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
const extId = new URL(sw.url()).host; await new Promise(r => setTimeout(r, 900));
for (const p of ctx.pages()) if (p.url().includes('options.html')) await p.close();
await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ learned: {}, settings: { ...settings, aiMapping: false, connection: 'claudeai', apiKey: '', mode: 'finance' } }); });

const fails = [];
const check = (cond, msg, extra) => { if (cond) console.log('  ✓', msg); else { console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 700) : ''); fails.push(msg); } };
const pause = ms => new Promise(r => setTimeout(r, ms));
const card = pg => pg.evaluate(() => { const r = document.querySelector('[data-applypilot-ui]').shadowRoot, d = r.querySelector('.apdw'); return { link: !!r.querySelector('[data-a="details"]'), drawer: !!d && !d.hidden, src: d ? d.querySelector('iframe').getAttribute('src') || '' : '', box: d && !d.hidden ? (b => ({ w: Math.round(b.width), h: Math.round(b.height), left: Math.round(b.left) }))(d.getBoundingClientRect()) : null, cardLeft: Math.round(r.querySelector('.wrap').getBoundingClientRect().left) }; });
const embed = pg => pg.frames().find(f => /popup\/popup\.html\?embed=1/.test(f.url()));

const pg = await ctx.newPage(); await pg.goto(`http://localhost:${PORT}/`); await pg.bringToFront();
await pg.waitForFunction(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot && h.shadowRoot.querySelector('.go'); }, null, { timeout: 15000 });

console.log('— before a fill');
let c = await card(pg);
check(c.link && !c.drawer, 'the card has "Review & essays" from the start (it used to appear only after a fill)', c);
await pg.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('[data-a="details"]').click());
await pause(700);
check(!(await card(pg)).drawer, 'a page script\'s click does not open it', await card(pg));

console.log('— after a fill');
await pg.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go').click());
await pg.waitForFunction(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go.busy, .go[disabled]'), null, { timeout: 5000 }).catch(() => {});
await pg.waitForFunction(() => { const g = document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go'); return g && !g.disabled && !g.classList.contains('busy'); }, null, { timeout: 150000 }).catch(() => {});
await pause(600);
await pg.locator('a[data-a="details"]').click();
await pg.waitForFunction(() => { const d = document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.apdw'); return d && !d.hidden; }, null, { timeout: 5000 }).catch(() => {});
let fr = null; for (let i = 0; i < 40 && !fr; i++) { fr = embed(pg); if (!fr) await pause(150); }
check(!!fr, 'your own click opens the review beside the card: the popup\'s page, in a frame', (await card(pg)));
if (fr) {
  await fr.waitForSelector('.tab[data-tab="essays"]', { timeout: 10000 }).catch(() => {});
  c = await card(pg);
  for (let i = 0; i < 14 && !(c.drawer && c.box && c.box.left + c.box.w <= c.cardLeft); i++) { await pause(150); c = await card(pg); }   // (with two suites running, it can still be sliding in)
  check(c.drawer && c.box && c.box.w >= 360 && c.box.h >= 300 && c.box.left + c.box.w <= c.cardLeft, '…it sits to the left of the card, at the popup\'s width', c);
  const tabs = await fr.evaluate(() => Array.from(document.querySelectorAll('.tab')).map(t => t.dataset.tab));
  check(JSON.stringify(tabs) === JSON.stringify(['fill', 'essays', 'learned']), 'it has every tab of the toolbar dropdown: Fill, Essays, Learned', tabs);
  await fr.waitForFunction(() => document.querySelectorAll('#panel-fill .field, #fields .field, .field').length > 5, null, { timeout: 15000 }).catch(() => {});
  const info = await fr.evaluate(() => ({ fields: document.querySelectorAll('.field').length, page: (document.querySelector('#pageHost, .host, #host') || {}).textContent || document.body.innerText.slice(0, 200), embedClass: document.documentElement.classList.contains('embed'), w: innerWidth }));
  check(info.fields > 5 && info.embedClass, 'the Fill tab lists what Prism did on THIS page, field by field', info);
  await fr.click('.tab[data-tab="essays"]'); await pause(400);
  const essays = await fr.evaluate(() => Array.from(document.querySelectorAll('.essay')).map(e => ({ q: (e.querySelector('.q, .label, b, strong') || e).textContent.trim().slice(0, 70), hasBox: !!e.querySelector('textarea'), guide: !!e.querySelector('.guid') })));
  const mine = essays.filter(e => /Why do you want to work at Virtu|project you are proud of/.test(e.q));
  check(mine.length === 2 && mine.every(e => e.hasBox && e.guide), 'the Essays tab lists the page\'s two essay questions, each with its draft box and its guidance box', essays);
  // write a draft, insert it into the page from inside the card
  const text = 'I want this role because the work is specific. I tested more than 100 assignments last year, and I would bring that habit here.';
  await fr.evaluate(() => { window.__mark = 'kept'; });
  const why = fr.locator('.essay', { hasText: 'Why do you want to work at Virtu' });
  await why.locator('textarea').fill(text);
  await why.locator('button', { hasText: /^Insert into form$/ }).click();
  await pause(1200);
  const onPage = await pg.evaluate(t => Array.from(document.querySelectorAll('textarea')).some(x => x.value === t), text);
  check(onPage, '"Insert into form" in the card puts the edited draft into the page\'s box', await fr.evaluate(() => document.querySelector('#status') && document.querySelector('#status').textContent));
  // the card redraws (mode switch) — the frame is not rebuilt
  await pg.evaluate(() => { const r = document.querySelector('[data-applypilot-ui]').shadowRoot; const b = r.querySelector('[data-a="kw"]') || r.querySelector('.match'); if (b) b.click(); });
  await pause(700);
  const fr2 = embed(pg);
  check(!!fr2 && await fr2.evaluate(() => window.__mark === 'kept' && Array.from(document.querySelectorAll('.essay textarea')).some(t => t.value.length > 20)).catch(() => false), 'the card redrawing itself does not rebuild the frame: the draft you are typing stays', (await card(pg)));
  await fr2.click('.tab[data-tab="learned"]'); await pause(300);
  check(await fr2.evaluate(() => { const p = document.querySelector('#panel-learned'); return !!p && !p.hidden; }), 'the Learned tab opens', null);
  await pg.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.apdw .dwx').click());
  await pause(500);
  c = await card(pg);
  check(!c.drawer && !embed(pg), 'the × closes it', c);
  // the "2 essays" count goes straight to the Essays tab; Escape inside the review closes it
  await pg.locator('button[data-a="essays"]').click();
  let fe = null; for (let i = 0; i < 40 && !fe; i++) { fe = embed(pg); if (!fe) await pause(150); }
  check(!!fe && /tab=essays/.test(fe.url()), 'the "essays" count opens the review on its Essays tab', fe && fe.url());
  if (fe) {
    await fe.waitForSelector('.tab[data-tab="essays"][aria-selected="true"], .tab.active[data-tab="essays"]', { timeout: 8000 }).catch(() => {});
    check(await fe.evaluate(() => { const t = document.querySelector('.tab[data-tab="essays"]'); return !!t && (t.classList.contains('active') || t.getAttribute('aria-selected') === 'true'); }), '…and that tab is the one showing', null);
    await fe.locator('.tab[data-tab="essays"]').focus(); await fe.page().keyboard.press('Escape'); await pause(700);
    c = await card(pg);
    check(!c.drawer, 'Escape pressed inside the review closes it', c);
  }
}

console.log('— a page that frames the popup itself');
{
  await pg.evaluate(id => { const f = document.createElement('iframe'); f.id = 'hostile'; f.src = `chrome-extension://${id}/popup/popup.html?embed=1`; f.style.cssText = 'width:400px;height:300px'; document.body.appendChild(f); }, extId);
  let hf = null; for (let i = 0; i < 30 && !hf; i++) { hf = embed(pg); if (!hf) await pause(150); }
  await pause(900);
  const seen = hf ? await hf.evaluate(() => ({ text: document.body.innerText.slice(0, 120), tabs: document.querySelectorAll('.tab').length, fields: document.querySelectorAll('.field').length, essays: document.querySelectorAll('.essay').length })).catch(e => ({ err: String(e).slice(0, 120) })) : { none: true };
  check(seen.none || seen.err || (/Open this from the Prism card/.test(seen.text) && !seen.fields && !seen.essays), 'with the card\'s review closed, the framed popup shows nothing of yours', seen);
}
await pg.close();

await ctx.close(); server.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nALL DRAWER CHECKS PASSED');
process.exit(fails.length ? 1 : 0);
