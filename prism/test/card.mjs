/* The on-page card (panel.js) and the toolbar popup, after the 2.24 UI pass:
   - test/gaps.html: the required fields a fill leaves empty are counted on the card, outlined on the page and reached
     with Next / Alt+Shift+N (focused, in page order, then round again); each leaves the list as soon as it has an
     answer — typed, picked, clicked or chosen in a searchable dropdown — and then "Required fields look complete".
     Optional and hidden fields are never flagged. Esc tucks the card into its edge tab (badge = still empty), Enter
     brings it back. Undo (from the keyboard) clears the outlines. The fill shows a progress bar; dark mode's spinner
     is drawn in the button's text colour.
   - form.html: three result tiles fit (no "35 fil…"), "Needs you · N" matches the "N need you" tile, one "*" per
     required question, no internal placeholder token.
   - posting.html: the keyword match opens from the keyboard and keeps the focus.
   - club.html: the compact card still says "left for you" and shows no job tools.
   - the popup: the status line wraps, "need you" scrolls to those fields, each tab opens at its top.
   Fictional applicant, no AI, nothing is submitted. Screenshots: test/out/card-*.png.
   Run: node test/card.mjs   (AP_PORT=… picks the port; default 8827) */
import { createRequire } from 'node:module';
import { EXT } from './ext.mjs';
const { chromium } = await import('./pw.mjs');
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const PORT = Number(process.env.AP_PORT) || 8827;
const root = path.resolve(new URL('..', import.meta.url).pathname);
const outDir = path.join(root, 'test', 'out'); fs.mkdirSync(outDir, { recursive: true });
const server = http.createServer((req, res) => {
  const f = path.join(root, 'test', decodeURIComponent(req.url.split('?')[0]));
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('nope'); return; }
  res.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : f.endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream' });
  res.end(fs.readFileSync(f));
});
await new Promise(r => server.listen(PORT, r));
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'ap-card-'));
const ctx = await chromium.launchPersistentContext(userData, {
  headless: true, channel: 'chromium', deviceScaleFactor: 2, viewport: { width: 1280, height: 860 },
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-first-run']
});
let sw = ctx.serviceWorkers()[0];
if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
const extId = new URL(sw.url()).host;
await new Promise(r => setTimeout(r, 1200));
for (const p of ctx.pages()) if (p.url().includes('options.html')) await p.close();
// a fictional applicant with a resume PDF; no AI, so nothing leaves the machine
const pdf = fs.readFileSync(path.join(root, 'test', 'sample.pdf')).toString('base64');
await sw.evaluate(async pdf => {
  for (let i = 0; i < 40; i++) { const { profiles } = await chrome.storage.local.get('profiles'); if (profiles && profiles.common && profiles.common.firstName) break; await new Promise(r => setTimeout(r, 250)); }
  const { profiles, settings } = await chrome.storage.local.get(['profiles', 'settings']);
  Object.assign(profiles.common, { firstName: 'Jordan', lastName: 'Rivera', preferredName: 'Jordan', middleName: '', email: 'jordan.rivera@example.edu', phone: '617-555-0142', linkedin: 'https://www.linkedin.com/in/jordan-rivera-example', github: '', website: '' });
  for (const m of ['tech', 'finance']) if (profiles[m]) profiles[m].resumeFile = { name: 'Jordan_Rivera_Resume.pdf', type: 'application/pdf', base64: pdf };
  await chrome.storage.local.set({ profiles, settings: { ...settings, aiMapping: false, connection: 'claudeai', apiKey: '', continuousFill: false } });
}, pdf);

const fails = [];
const check = (cond, msg, extra) => { if (cond) console.log('  ✓', msg); else { console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra) : ''); fails.push(msg); } };
const pause = ms => new Promise(r => setTimeout(r, ms));
const open = async (file, scheme = 'light') => { const pg = await ctx.newPage(); await pg.emulateMedia({ colorScheme: scheme }); await pg.goto(`http://localhost:${PORT}/${file}`); await pg.bringToFront(); return pg; };
const waitCard = pg => pg.waitForFunction(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot && h.shadowRoot.querySelector('.go'); }, null, { timeout: 15000 }).then(() => true).catch(() => false);
const cardText = pg => pg.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.wrap').innerText.replace(/\s+/g, ' '));
const waitFilled = pg => pg.waitForFunction(() => /\d+ filled|Could not fill/.test(document.querySelector('[data-applypilot-ui]').shadowRoot.textContent), null, { timeout: 120000 });
const clickGo = pg => pg.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go').click());
const gapRow = pg => pg.evaluate(() => { const g = document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.gaps'); return g ? { ok: g.classList.contains('ok'), n: +((g.querySelector('b') || {}).textContent || 0), text: g.innerText.replace(/\s+/g, ' ') } : null; });
const rings = pg => pg.evaluate(() => [...document.querySelector('[data-applypilot-ui]').shadowRoot.querySelectorAll('.rings .rg')].map(n => ({ cur: n.classList.contains('cur'), shown: n.style.display !== 'none' })));
const active = pg => pg.evaluate(() => { const a = document.activeElement; return a && a !== document.body ? (a.id || a.name || a.tagName) : ''; });
const shot = async (pg, name, sel = '.card, .pill', pad = 18) => {
  const b = await pg.evaluate(sel => { const n = document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector(sel); const r = n.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }, sel);
  const vp = pg.viewportSize(), x = Math.max(0, b.x - pad), y = Math.max(0, b.y - pad);
  await pg.screenshot({ path: path.join(outDir, `card-${name}.png`), clip: { x, y, width: Math.min(vp.width - x, b.w + 2 * pad), height: Math.min(vp.height - y, b.h + 2 * pad) } });
};

// ---------------------------------------------------------------- 1. what a fill leaves for you (test/gaps.html)
console.log('required fields still empty (gaps.html)');
{
  const pg = await open('gaps.html');
  check(await waitCard(pg), 'the card appears on the application');
  await pause(600);
  check((await rings(pg)).length === 0 && !(await gapRow(pg)), 'before a fill nothing on the page is outlined');
  await shot(pg, 'gaps-1-before');
  await clickGo(pg);
  const busy = await pg.waitForFunction(() => { const r = document.querySelector('[data-applypilot-ui]').shadowRoot; return !!(r.querySelector('.go[disabled]') && r.querySelector('.prog .bar')); }, null, { timeout: 5000 }).then(() => true).catch(() => false);
  check(busy, 'while it fills: the button is busy and a progress bar shows');
  await waitFilled(pg); await pause(1600);
  // what should be listed, read straight from the page (whatever the fill engine managed to answer)
  const expect = await pg.evaluate(() => {
    const empty = { office: !document.getElementById('office').value, shift: !document.querySelector('input[name=shift]:checked'), bug: !document.getElementById('bug').value.trim(), team: !document.querySelector('.team__single-value') };
    return Object.keys(empty).filter(k => empty[k]);
  });
  const row = await gapRow(pg);
  check(expect.length >= 3 && row && !row.ok && row.n === expect.length && /required fields? still empty/.test(row.text), `the card counts the required fields still empty: ${expect.join(', ')}`, row);
  check((await rings(pg)).length === expect.length, 'each one gets an outline on the page — not the optional "Nickname" box, not the hidden "Visa reference"');
  await pg.screenshot({ path: path.join(outDir, 'card-gaps-2-filled-page.png') });
  // Next, then Alt+Shift+N from the page: each one in page order, focused (a radio group: its first button), then round again
  const order = [];
  await pg.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('[data-a="next"]').click()); await pause(900);
  order.push(await active(pg));
  const geo = await pg.evaluate(() => { const c = document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.rings .rg.cur'); const b = document.getElementById(document.activeElement.id || 'office').getBoundingClientRect(); const r = c && c.getBoundingClientRect(); return r ? { around: r.left <= b.left && r.top <= b.top && r.right >= b.right - 1 && r.bottom >= b.bottom - 1 && r.width < b.width + 24, mid: Math.abs((b.top + b.bottom) / 2 - innerHeight / 2) < innerHeight * 0.3 } : null; });
  check(geo && geo.around && geo.mid, 'Next brings the field to the middle of the screen and draws a solid outline around it', geo);
  await pg.screenshot({ path: path.join(outDir, 'card-gaps-3-next-page.png') });
  for (let i = 0; i < expect.length; i++) { await pg.keyboard.press('Alt+Shift+N'); await pause(800); order.push(await active(pg)); }
  check(JSON.stringify(order.slice(0, expect.length)) === JSON.stringify(expect), 'Next / Alt+Shift+N: each empty required field in page order, with the focus in it', order);
  check(order[expect.length] === expect[0], 'after the last one it starts again from the first', order);
  // Esc (focus in the card) tucks it into its edge tab, which carries the count; Enter brings it back
  await pg.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('[data-a="next"]').focus());
  await pg.keyboard.press('Escape'); await pause(350);
  const pill = await pg.evaluate(() => { const r = document.querySelector('[data-applypilot-ui]').shadowRoot; const p = r.querySelector('.pill'); return p ? { badge: +((p.querySelector('.bdg') || {}).textContent || 0), focused: r.activeElement === p, label: p.getAttribute('aria-label') } : null; });
  check(pill && pill.badge === expect.length && pill.focused && /still empty/.test(pill.label), 'Esc: the card becomes its edge tab, focused, showing how many are still empty', pill);
  check((await rings(pg)).length === expect.length, 'the outlines stay while the card is tucked away');
  await shot(pg, 'gaps-4-tab', '.pill', 26);
  await pg.keyboard.press('Enter'); await pause(450);
  const back = await pg.evaluate(() => { const r = document.querySelector('[data-applypilot-ui]').shadowRoot; return { card: !!r.querySelector('.card'), focus: r.activeElement ? r.activeElement.className : '' }; });
  check(back.card && /\b(go|ib)\b/.test(back.focus), 'Enter on the tab brings the card back with the focus in it', back);
  // each one leaves the list as soon as it has an answer: picked in the card's own "Needs you" list, or clicked, typed,
  // chosen in a searchable dropdown on the page
  const answer = {
    office: () => pg.evaluate(() => { const q = [...document.querySelector('[data-applypilot-ui]').shadowRoot.querySelectorAll('.pq')].find(x => /office/i.test(x.textContent)); const s = q.querySelector('select'); s.value = 'Tromsø lab'; s.dispatchEvent(new Event('change')); q.querySelector('button').click(); }),
    shift: () => pg.check('input[name=shift][value=late]'),
    bug: () => pg.fill('#bug', 'A rounding error in a pricing script — found by testing the edge cases first.'),
    team: () => pg.evaluate(() => window.__pickTeam('Payments'))
  };
  let left = expect.length;
  for (const k of expect) {
    await answer[k](); left--;
    const r = await pg.waitForFunction(n => { const g = document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.gaps'); if (!g) return null; const v = g.classList.contains('ok') ? 0 : +((g.querySelector('b') || {}).textContent || -1); return v === n ? { v, text: g.innerText } : null; }, left, { timeout: 4000 }).then(h => h.jsonValue()).catch(() => null);
    check(!!r, `answering "${k}"${k === 'office' ? ' in the card' : ' on the page'} takes it off the list (${left} left)`, r);
  }
  check(await pg.evaluate(() => document.getElementById('office').value === 'Tromsø lab'), 'the card\'s Fill put the answer into the page');
  const done = await gapRow(pg);
  check(done && done.ok && /Required fields look complete/.test(done.text), 'all answered: "Required fields look complete. Check your answers, then submit yourself."', done);
  check((await rings(pg)).length === 0, 'and no outline is left on the page');
  const NY = await pg.evaluate(() => { const r = document.querySelector('[data-applypilot-ui]').shadowRoot; return { qs: [...r.querySelectorAll('.pq .pl')].map(l => l.textContent), need: r.querySelector('.st.warn') ? +r.querySelector('.st.warn .ap-sr').textContent : 0 }; });
  check(!NY.qs.some(t => /office|shift|team/i.test(t)), 'questions answered on the page leave "Needs you" as well, and its count goes down', NY);
  await shot(pg, 'gaps-5-done');
  // Undo from the keyboard (the footer links are in the Tab order now)
  const links = await pg.evaluate(() => [...document.querySelector('[data-applypilot-ui]').shadowRoot.querySelectorAll('.links a')].map(a => a.tabIndex === 0 && a.getAttribute('role') === 'button'));
  check(links.length >= 3 && links.every(Boolean), 'footer links (Undo, Tracker, Settings…) can be reached with Tab', links);
  await pg.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('a[data-a="undo"]').focus());
  await pg.keyboard.press('Enter');
  const undone = await pg.waitForFunction(() => /Undone/.test(document.querySelector('[data-applypilot-ui]').shadowRoot.textContent), null, { timeout: 20000 }).then(() => true).catch(() => false);
  check(undone && !(await gapRow(pg)) && (await rings(pg)).length === 0, 'Undo (Enter on the link): the form goes back and the outlines are gone');
  check(!(await pg.evaluate(() => !!window.__submitted)), 'nothing was submitted');
  await pg.close();
}

// ---------------------------------------------------------------- 2. dark mode: the busy spinner, the card after a fill
console.log('dark mode');
{
  const pg = await open('gaps.html', 'dark');
  await waitCard(pg); await pause(500);
  await clickGo(pg);
  const sp = await pg.waitForFunction(() => { const r = document.querySelector('[data-applypilot-ui]').shadowRoot; const s = r.querySelector('.go .spin'); return s ? { spin: getComputedStyle(s).borderTopColor, text: getComputedStyle(r.querySelector('.go')).color } : null; }, null, { timeout: 5000 }).then(h => h.jsonValue()).catch(() => null);
  check(sp && sp.spin === sp.text, "the busy spinner is drawn in the button's text colour (white on dark mode's light button was invisible)", sp);
  await waitFilled(pg); await pause(1500);
  await shot(pg, 'gaps-dark');
  await pg.close();
}

// ---------------------------------------------------------------- 3. results on a long application (form.html)
console.log('results (form.html)');
{
  const pg = await open('form.html');
  check(await waitCard(pg), 'the card appears');
  await clickGo(pg); await waitFilled(pg); await pause(1400);
  const F = await pg.evaluate(() => {
    const r = document.querySelector('[data-applypilot-ui]').shadowRoot, need = r.querySelector('.st.warn'), h4 = r.querySelector('.pend h4');
    return {
      tiles: [...r.querySelectorAll('.st')].map(s => s.innerText.replace(/\s+/g, ' ')),
      cut: [...r.querySelectorAll('.st .sl')].filter(s => s.scrollWidth > s.clientWidth + 1).map(s => s.textContent),
      need: need ? +need.querySelector('.ap-sr').textContent : 0, header: h4 ? h4.textContent : '',
      labels: [...r.querySelectorAll('.pq .pl')].map(l => l.innerText.replace(/\s+/g, ' ')),
      ph: [...r.querySelectorAll('.pq input')].map(i => i.placeholder)
    };
  });
  check(F.tiles.length === 3 && !F.cut.length, 'three result tiles fit — none is cut off (it showed "35 fil…")', F.tiles);
  check(F.need > 0 && F.header === `Needs you · ${F.need}`, '"Needs you · N" matches the "N need you" tile', { need: F.need, header: F.header });
  check(F.labels.length > 0 && F.labels.every(l => !/\*\s*\*/.test(l)), 'one "*" per required question (it showed "* *")', F.labels);
  check(F.ph.every(p => !/__[A-Z_]+__/.test(p)), 'no internal token in an answer box (it showed "e.g. __COVER_LETTER_TEXT__")', F.ph);
  await shot(pg, 'form-filled');
  await pg.close();
}

// ---------------------------------------------------------------- 4. a posting: the keyword match from the keyboard
console.log('job posting (posting.html)');
{
  const pg = await open('posting.html');
  const up = await pg.waitForFunction(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot && h.shadowRoot.querySelector('.match'); }, null, { timeout: 15000 }).then(() => true).catch(() => false);
  check(up, 'the posting card shows the keyword match');
  if (up) {
    const M = await pg.evaluate(() => { const m = document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.match'); return { role: m.getAttribute('role'), tab: m.tabIndex, exp: m.getAttribute('aria-expanded') }; });
    check(M.role === 'button' && M.tab === 0 && M.exp === 'false', 'the keyword match is a keyboard control', M);
    await pg.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.match').focus());
    await pg.keyboard.press('Enter'); await pause(350);
    const K = await pg.evaluate(() => { const r = document.querySelector('[data-applypilot-ui]').shadowRoot; return { chips: r.querySelectorAll('.chip.miss,.chip.hit').length, exp: r.querySelector('.match').getAttribute('aria-expanded'), focused: !!(r.activeElement && r.activeElement.classList.contains('match')) }; });
    check(K.chips > 0 && K.exp === 'true' && K.focused, 'Enter opens the keywords, and the focus stays on the control after the card redraws', K);
    await shot(pg, 'posting-keywords');
  }
  await pg.close();
}

// ---------------------------------------------------------------- 5. a club sign-up: the compact card
console.log('compact card (club.html)');
{
  const pg = await open('club.html');
  check(await waitCard(pg), 'the "Fill my details" card appears');
  await clickGo(pg); await waitFilled(pg); await pause(900);
  const t = await cardText(pg);
  check(/left for you/.test(t) && !/Tailor|Save job/.test(t), 'after the fill it says what is left for you and shows no job tools', t.slice(0, 160));
  await shot(pg, 'club-filled');
  await pg.close();
}

// ---------------------------------------------------------------- 6. the toolbar popup
console.log('popup');
{
  const target = await open('form.html');
  await waitCard(target);
  const pp = await ctx.newPage(); await pp.setViewportSize({ width: 400, height: 600 });
  await pp.goto(`chrome-extension://${extId}/popup/popup.html`); await pp.waitForSelector('#scanBtn'); await pause(500);
  await pp.click('#scanBtn');
  await pp.waitForFunction(() => /Filled \d+/.test(document.querySelector('#status').textContent), null, { timeout: 60000 });
  await pause(500);
  const P = await pp.evaluate(() => { const s = document.querySelector('#status'), t = s.querySelector('.st-text'); return { title: s.title, lines: t ? Math.round(t.getBoundingClientRect().height / parseFloat(getComputedStyle(t).lineHeight)) : 0, chip: !!document.querySelector('#summary button.chip.warn') }; });
  check(/^Filled \d+/.test(P.title) && P.lines >= 1 && P.lines <= 2, 'the status line wraps (up to two lines) and keeps the whole text as its tooltip', P);
  await pp.screenshot({ path: path.join(outDir, 'card-popup-filled.png') });
  check(P.chip, '"need you" in the summary is a button');
  if (P.chip) { await pp.evaluate(() => document.querySelector('#summary button.chip.warn').click()); await pause(900); }
  const sc = await pp.evaluate(() => document.querySelector('main').scrollTop);
  check(sc > 0, '…that scrolls to the fields that need you', sc);
  await pp.click('.tab[data-tab="essays"]'); await pause(350);
  const T = await pp.evaluate(() => ({ top: document.querySelector('main').scrollTop, sel: document.querySelector('.tab[data-tab="essays"]').getAttribute('aria-selected') }));
  check(T.top === 0 && T.sel === 'true', 'a tab opens at its top (it kept the last tab\'s scroll) and says it is selected', T);
  await pp.emulateMedia({ colorScheme: 'dark' }); await pp.click('.tab[data-tab="fill"]'); await pause(400);
  await pp.screenshot({ path: path.join(outDir, 'card-popup-dark.png') });
  await pp.close(); await target.close();
}

await ctx.close(); server.close();
fs.rmSync(userData, { recursive: true, force: true });
console.log(fails.length ? `\n${fails.length} FAILED` : '\nALL CARD CHECKS PASSED');
process.exit(fails.length ? 1 : 0);
