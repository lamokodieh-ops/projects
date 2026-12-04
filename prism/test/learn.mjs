/* Prism only learns from YOU. A field's own events prove nothing — a script's click() on a radio fires a trusted change
   event, a phone mask rewrites the number, a resume parser overwrites a box — so an answer is saved only when you
   clicked or typed in that field yourself. Answers saved by older versions (which could be Prism's own, or the
   site's) no longer replace Prism's own answer until you confirm them in Settings → Learned answers.
   Run: node test/learn.mjs   (AP_PORT=… picks the port; default 8839) */
import { createRequire } from 'node:module';
import { EXT } from './ext.mjs';
const { chromium } = await import('./pw.mjs');
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
const PORT = Number(process.env.AP_PORT) || 8839;

const root = path.resolve(new URL('..', import.meta.url).pathname);
const server = http.createServer((req, res) => {
  const f = path.join(root, 'test', decodeURIComponent(req.url.split('?')[0]));
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('nope'); return; }
  res.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : 'application/octet-stream' });
  res.end(fs.readFileSync(f));
});
await new Promise(r => server.listen(PORT, r));

const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'ap-learn-'));
const ctx = await chromium.launchPersistentContext(userData, {
  headless: true, channel: 'chromium',
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-first-run'],
  viewport: { width: 1200, height: 900 }
});
let sw = ctx.serviceWorkers()[0];
if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
await new Promise(r => setTimeout(r, 900));
for (const p of ctx.pages()) if (p.url().includes('options.html')) await p.close();
const extId = new URL(sw.url()).host;
await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, aiMapping: false, connection: 'claudeai', apiKey: '', mode: 'tech' } }); });

const fails = [];
const check = (cond, msg, extra) => { if (cond) console.log('  ✓', msg); else { console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 700) : ''); fails.push(msg); } };
const pause = ms => new Promise(r => setTimeout(r, ms));
const learnedNow = () => sw.evaluate(async () => Object.entries((await chrome.storage.local.get('learned')).learned || {}).map(([k, e]) => ({ k, label: e.label, v: e.blank ? '(blank)' : (e.optionText || e.value), by: e.by || '', corrects: e.corrects || '' })));
async function open() {
  const pg = await ctx.newPage(); await pg.goto(`http://localhost:${PORT}/learn2.html`); await pg.bringToFront();
  await pg.waitForFunction(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot && h.shadowRoot.querySelector('.go'); }, null, { timeout: 15000 });
  return pg;
}
async function fill(pg) {
  await pg.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go').click());
  await pg.waitForFunction(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go.busy, .go[disabled]'), null, { timeout: 5000 }).catch(() => {});
  await pg.waitForFunction(() => { const g = document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go'); return g && !g.disabled && !g.classList.contains('busy'); }, null, { timeout: 90000 }).catch(() => {});
  await pause(700);
  return pg.evaluate(() => window.__read());
}

// ---------------------------------------------------------------- 1) what Prism and the website do is not you
console.log('— a fill, a phone mask, a script\'s click() and a late "resume parser": nothing is learned');
{
  const pg = await open();
  const v = await fill(pg);
  console.log('   filled:', JSON.stringify(v));
  check(v.fn === 'Jordan' && v.rel === 'Yes' && v.hear === 'LinkedIn' && v.auth === '1' && v.school === 'Harvard University' && /\d/.test(v.ph), 'the form is filled (name, phone, school, relocate, source, work authorization)', v);
  check(await pg.evaluate(() => !!window.__masked), 'the page\'s phone mask rewrote the number and fired its own change event');
  await pg.evaluate(() => window.__siteActs()); await pause(1300);
  const after = await pg.evaluate(() => window.__read());
  check(after.school === 'Aalto University' && after.web === '' && after.shift === 'Night' && after.hear === 'Company website', 'the site then rewrote School, emptied Website, ticked a radio through click() and changed a list', after);
  await pg.click('#next'); await pause(900);                      // you move on (a real click) without having touched a field
  const L = await learnedNow();
  check(L.length === 0, 'nothing was learned: not Prism\'s own Yes / No answers, not the masked phone, not "Aalto University", not the emptied Website', L);

  // -------------------------------------------------------------- 2) what you do is
  console.log('— you answer three questions yourself (keyboard, typing, a click on a styled radio row)');
  await pg.focus('#rel'); await pg.keyboard.type('No'); await pause(200);                       // a list, by keyboard
  await pg.focus('#club'); await pg.keyboard.type('Harvard African Students Association'); await pg.keyboard.press('Tab'); await pause(200);
  await pg.click('.opt[data-v="Late"] span:last-child'); await pause(300);                    // a row with a hidden radio and no <label>
  const mine = await pg.evaluate(() => window.__read());
  check(mine.rel === 'No' && mine.shift === 'Late' && /African/.test(mine.club), 'your three answers are on the page', mine);
  await pg.click('#next'); await pause(900);
  const L2 = await learnedNow();
  const has = (re, v) => L2.some(e => re.test(e.label) && e.v === v && e.by === 'you');
  check(has(/relocate/i, 'No') && has(/campus club/i, 'Harvard African Students Association') && has(/shift/i, 'Late'), 'all three are learned, marked as yours', L2);
  check(!L2.some(e => /school|phone|website|authorized|hear/i.test(e.label)), '…and still nothing for the fields only Prism or the site wrote to', L2.map(e => e.label));
  check(L2.find(e => /relocate/i.test(e.label)).corrects === 'relocate', 'the relocate answer is recorded as your correction of Prism\'s "Yes"', L2.find(e => /relocate/i.test(e.label)));
  await pg.close();
  const pg2 = await open(); const v2 = await fill(pg2);
  check(v2.rel === 'No' && /African/.test(v2.club) && v2.shift === 'Late', 'the next application gets your answers (relocate No, your club, the Late shift)', v2);
  await pg2.close();
}

// ---------------------------------------------------------------- 3) answers saved by an older version
console.log('— answers saved before 2.26 (they may be Prism\'s own, or the site\'s)');
const seedLegacy = extra => sw.evaluate(async extra => {
  const U = globalThis.APUtil, now = Date.now();
  const mk = (label, o) => ({ id: U.uid('l'), label, normLabel: U.normalizeLabel(label), question: '', kind: 'text', value: '', optionText: '', blank: false, corrects: '', wasValue: '', options: [], ats: '', url: 'https://jobs.example.com/apply/1', host: 'jobs.example.com', mode: 'tech', ts: now - 30 * 864e5, count: 1, ...o });
  const list = [
    mk('Are you willing to relocate?', { kind: 'select', value: 'No', optionText: 'No', options: ['Select', 'Yes', 'No'], corrects: 'relocate', wasValue: 'Yes', ...(extra || {}) }),   // differs from Prism's own answer
    mk('Website', { blank: true, corrects: 'website', wasValue: 'https://example.com' }),                                 // "you left this blank" — or the site emptied it
    mk('Which campus club are you most involved in?', { value: 'Chess Club' }),                                            // Prism has no answer of its own
    mk('How did you hear about this opportunity?', { kind: 'select', value: 'LinkedIn', optionText: 'LinkedIn', options: ['Select', 'LinkedIn', 'Handshake', 'Company website'] }),   // the same as Prism's own
    mk('Are you legally authorized to work in the United States?', { kind: 'radio', value: '1', optionText: 'Yes', options: ['Yes', 'No'] })
  ];
  await chrome.storage.local.set({ learned: Object.fromEntries(list.map(e => [`tech:${e.normLabel}`, e])) });
}, extra || null);
{
  await seedLegacy();
  const pg = await open(); const v = await fill(pg);
  check(v.rel === 'Yes', 'an older saved answer that differs from Prism\'s own ("relocate: No") is not used: Prism answers Yes', v.rel);
  check(/\./.test(v.web), 'an older "left blank" entry no longer keeps Website empty', v.web);
  check(v.club === 'Chess Club', 'an older saved answer to a question Prism can\'t answer is still used (campus club)', v.club);
  check(v.hear === 'LinkedIn' && v.auth === '1', 'the rest is filled as usual', v);
  // the popup says so on that field
  const pp = await ctx.newPage(); await pp.goto(`chrome-extension://${extId}/popup/popup.html`); await pp.waitForSelector('#scanBtn'); await pause(400);
  await pp.click('#scanBtn'); await pp.waitForFunction(() => /Filled \d+|filled|Nothing/.test(document.querySelector('#status').textContent), null, { timeout: 60000 }).catch(() => {});
  await pause(500);
  const tags = await pp.evaluate(() => Array.from(document.querySelectorAll('#fieldList .card.field, .card.field')).map(c => ({ label: (c.querySelector('.label') || {}).textContent || '', tip: (Array.from(c.querySelectorAll('.tag')).find(t => /older answer/.test(t.textContent)) || {}).title || '' })).filter(x => x.tip));
  check(tags.length === 1 && /relocate/i.test(tags[0].label) && /“No”/.test(tags[0].tip) && /Learned answers/.test(tags[0].tip), 'Review marks that one field "older answer not used" and says what the saved answer was', tags);
  await pp.close(); await pg.close();

  await seedLegacy({ by: 'you' });
  const pg2 = await open(); const v2 = await fill(pg2);
  check(v2.rel === 'No', 'once that answer is marked as yours it is used again (relocate: No)', v2.rel);
  await pg2.close();
}

// ---------------------------------------------------------------- 4) Settings → Learned answers
console.log('— Settings → Learned answers shows which older answers are no longer used');
{
  await seedLegacy();
  const op = await ctx.newPage(); await op.goto(`chrome-extension://${extId}/options/options.html#learned`); await pause(900);
  const box = await op.evaluate(() => { const b = document.querySelector('#learnedList .learned-review'); return b ? b.innerText.replace(/\s+/g, ' ') : ''; });
  check(/2 saved answers differ from what Prism answers by itself/.test(box) && /2 saved answers only repeat what Prism answers by itself/.test(box), 'a note counts the older answers that differ (2) and those that only repeat Prism\'s own (2)', box);
  const rows = await op.evaluate(() => Array.from(document.querySelectorAll('#learnedList tbody tr')).map(tr => ({ q: tr.querySelector('.q').textContent, a: tr.querySelector('input').value, note: (tr.querySelector('.unused-note span') || {}).textContent || '' })));
  const rel = rows.find(r => /relocate/i.test(r.q));
  check(rows.length === 5 && rel && /Not used — Prism answers “Yes” by itself/.test(rel.note) && /relocate|Website/i.test(rows[0].q) && /relocate|Website/i.test(rows[1].q), 'the two unused answers come first, each saying what Prism answers instead', rows);
  check(!rows.find(r => /campus club/i.test(r.q)).note, 'the campus-club answer (no answer of Prism\'s own) is in use as before');
  await op.evaluate(() => { const tr = Array.from(document.querySelectorAll('#learnedList tbody tr')).find(tr => /relocate/i.test(tr.querySelector('.q').textContent)); tr.querySelector('.unused-note button').click(); });
  await pause(700);
  let L = await learnedNow();
  check(L.find(e => /relocate/i.test(e.label)).by === 'you', '"Use mine" marks the answer as yours', L);
  check(await op.evaluate(() => !Array.from(document.querySelectorAll('#learnedList tbody tr')).find(tr => /relocate/i.test(tr.querySelector('.q').textContent)).querySelector('.unused-note')), '…and its "Not used" note is gone');
  await op.click('#pruneLearned'); await pause(700);
  L = await learnedNow();
  check(L.length === 3 && !L.some(e => /hear|authorized/i.test(e.label)), '"Remove these 2" drops the answers that only repeat Prism\'s own; the others stay', L.map(e => e.label));
  // typing your own answer into a row makes it yours
  await op.evaluate(() => { const tr = Array.from(document.querySelectorAll('#learnedList tbody tr')).find(tr => /campus club/i.test(tr.querySelector('.q').textContent)); const i = tr.querySelector('input'); i.value = 'Debate Society'; i.dispatchEvent(new Event('input', { bubbles: true })); });
  await pause(700);
  L = await learnedNow();
  check(L.find(e => /campus club/i.test(e.label)).v === 'Debate Society' && L.find(e => /campus club/i.test(e.label)).by === 'you', 'an answer you edit in Settings is saved as yours', L);
  await op.close();
}

await ctx.close(); server.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nALL LEARNING CHECKS PASSED');
process.exit(fails.length ? 1 : 0);
