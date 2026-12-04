/* Essay answers written and filled in automatically by the local model (Ollama).
   After a fill from the card, the essay questions that are still empty are written by your local model — never by the
   API — and put into their boxes, each marked "check". A draft with something to fix stays out of the page and waits in
   Review & essays; a box you started typing in is left alone; a question is tried once per page; switched off, or with
   no Ollama running, nothing happens.
   A mock Ollama (this script) answers /api/tags and /api/chat.
   Run: node test/autoessays.mjs   (AP_PORT=… picks the port; default 8853) */
import { createRequire } from 'node:module';
import { EXT } from './ext.mjs';
const { chromium } = await import('./pw.mjs');
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
const PORT = Number(process.env.AP_PORT) || 8853;
const root = path.resolve(new URL('..', import.meta.url).pathname);
const WHY = 'I want to work at Virtu because the work is exact. I tested more than 100 assignments last year and logged every failure I found. Mostly I learned not to trust a result just because it looks right. I would bring that habit to a trading desk.';
const chats = []; let delay = 0;
const PLACEHOLDER = 'Last winter I built Cortex, a study assistant. It turns course materials into practice quizzes [add one concrete example].';
let projectAnswer = PLACEHOLDER;
const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  if (url.pathname === '/api/tags') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ models: [{ name: 'qwen3:8b' }] })); return; }
  if (url.pathname === '/api/chat') {
    let body = ''; req.on('data', d => { body += d; }); req.on('end', () => {
      const b = JSON.parse(body || '{}'); const user = (b.messages || []).filter(m => m.role === 'user').map(m => m.content).join('\n');
      const q = (user.match(/QUESTION: ([^\n]+)/) || [])[1] || '';
      chats.push({ q, body: b });
      const content = /project you are proud of/i.test(q) ? projectAnswer : WHY;
      setTimeout(() => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ message: { role: 'assistant', content }, done: true, prompt_eval_count: 900, eval_count: 80 })); }, delay);
    });
    return;
  }
  const f = path.join(root, 'test', url.pathname === '/' ? 'form.html' : decodeURIComponent(url.pathname));
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('nope'); return; }
  res.writeHead(200, { 'content-type': 'text/html' }); res.end(fs.readFileSync(f));
});
await new Promise(r => server.listen(PORT, r));
const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'ap-ae-')), { headless: true, channel: 'chromium', args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-first-run'], viewport: { width: 1280, height: 860 } });
let sw = ctx.serviceWorkers()[0]; if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
await new Promise(r => setTimeout(r, 900));
for (const p of ctx.pages()) if (p.url().includes('options.html')) await p.close();
const setSettings = patch => sw.evaluate(p => new Promise(res => chrome.storage.local.get('settings', d => chrome.storage.local.set({ settings: { ...(d.settings || {}), ...p } }, res))), patch);
const forget = () => sw.evaluate(() => chrome.storage.local.remove(['brain']));
await setSettings({ aiMapping: false, connection: 'claudeai', apiKey: '', mode: 'finance', tailorCover: false, ollamaUrl: `http://localhost:${PORT}`, ollamaModel: '', ollamaAuto: true, autoEssays: true });

const fails = [];
const check = (cond, msg, extra) => { if (cond) console.log('  ✓', msg); else { console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 800) : ''); fails.push(msg); } };
const pause = ms => new Promise(r => setTimeout(r, ms));
const open = async () => { const pg = await ctx.newPage(); await pg.goto(`http://localhost:${PORT}/`); await pg.bringToFront(); await pg.waitForFunction(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot && h.shadowRoot.querySelector('.go'); }, null, { timeout: 15000 }); return pg; };
const fill = async pg => {
  await pg.locator('[data-applypilot-ui] .go').first().click();
  await pg.waitForFunction(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go.busy, .go[disabled]'), null, { timeout: 5000 }).catch(() => {});
  await pg.waitForFunction(() => { const g = document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go'); return g && !g.disabled && !g.classList.contains('busy'); }, null, { timeout: 150000 }).catch(() => {});
};
const boxes = pg => pg.evaluate(() => { const by = re => { const l = Array.from(document.querySelectorAll('label')).find(x => re.test(x.textContent)); const t = l && (document.getElementById(l.htmlFor) || l.parentElement.querySelector('textarea')); return t ? t.value : null; }; return { why: by(/Why do you want to work/i), project: by(/project you are proud of/i) }; });
const cardText = pg => pg.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.card').innerText.replace(/\s+/g, ' '));
const settled = async (pg, test, ms = 20000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await test()) return true; await pause(250); } return false; };
const report = async pg => { const tabId = await sw.evaluate(async u => ((await chrome.tabs.query({})).find(t => (t.url || '').startsWith(u)) || {}).id, pg.url()); return sw.evaluate(async id => { const k = 'tab:' + id; const d = (await chrome.storage.session.get(k))[k] || {}; return { rows: ((d.report || {}).fields || []).filter(f => /Why do you want|project you are proud/i.test(f.label || '')).map(f => ({ label: f.label.slice(0, 30), status: f.status, source: f.source || '', confirm: !!f.confirm, model: f.model || '', note: f.note || '' })), essays: Object.values(d.essays || {}).map(e => ({ draft: (e.draft || '').slice(0, 40), warn: e.warn || '', auto: !!e.auto })) }; }, tabId); };

console.log('— a fill, with a local model running');
{
  const pg = await open(); const n0 = chats.length;
  await fill(pg);
  const done = await settled(pg, async () => /written by your local model/.test(await cardText(pg)));
  const b = await boxes(pg), txt = await cardText(pg), rep = await report(pg);
  check(done && b.why === WHY, 'the essay question is answered by the local model and the answer is in its box', { why: b.why, txt: txt.slice(-260) });
  check(/1 essay written by your local model\. Read it before you submit\./.test(txt), 'the card says so, and to read it before you submit', txt.slice(-300));
  const why = rep.rows.find(r => /Why do you want/.test(r.label)) || {};
  check(why.status === 'filled' && why.source === 'ai' && why.confirm && /^ollama\//.test(why.model) && /Read it before you submit/.test(why.note), 'in the review it is a filled field marked "check", written by the local model', rep.rows);
  check(b.project === '' && /1 draft needs a look in Review & essays/.test(txt), 'a draft with a placeholder left in it is NOT put on the page: it waits in Review & essays', { project: b.project, txt: txt.slice(-200) });
  check(rep.essays.some(e => /Last winter I built Cortex/.test(e.draft) && /placeholder/i.test(e.warn)) && rep.essays.some(e => e.draft.startsWith('I want to work at Virtu') && e.auto), '…where both drafts are, the second with its reason', rep.essays);
  const mine = chats.slice(n0);
  const sys = c => ((c.body.messages.find(m => m.role === 'system') || {}).content || '');
  check(mine.length >= 2 && mine.every(c => /BACKGROUND INSTRUCTIONS: HOW \w+ WRITES/.test(sys(c)) && /MACHINE HABITS/.test(sys(c)) && c.body.options.temperature === 0.65), 'each request carries the background instructions (how you write, the machine habits to avoid)', mine.map(c => [c.q.slice(0, 30), c.body.options.temperature]));
  // "Optional guidance" for an answer: a new one is written even though memory has an answer — and the guidance comes last
  {
    const extId = new URL(sw.url()).host; const ext = await ctx.newPage(); await ext.goto(`chrome-extension://${extId}/popup/popup.html`); await pg.bringToFront();
    const msg = m => ext.evaluate(x => new Promise(res => chrome.runtime.sendMessage(x, r => res(r))), m);
    const tabId = await sw.evaluate(async u => ((await chrome.tabs.query({})).find(t => (t.url || '').startsWith(u)) || {}).id, pg.url());
    const context = await sw.evaluate(async id => ((await chrome.storage.session.get('tab:' + id))['tab:' + id] || {}).context, tabId);
    const args = { type: 'claude.essay', question: 'Why do you want to work at Virtu? *', label: 'Why do you want to work at Virtu? *', context, mode: 'finance', profile: {}, profileCompact: {}, samples: [] };
    let n = chats.length;
    // the automatic essay was a draft nobody read: it is not kept in memory, so asking again writes a new one (2.30)
    const a0 = await msg(args);
    check(a0 && a0.ok && !a0.result.reused && chats.length > n, 'an automatic essay nobody approved is not answered from memory: a new draft is written', a0 && (a0.result ? { reused: a0.result.reused, model: a0.result.model } : a0.error));
    // you put that draft into the form (the popup's Insert): now it is yours, and the same question is answered from memory
    await msg({ type: 'brain.remember', item: { type: 'essay', company: context && context.company, title: context && context.jobTitle, question: args.question, text: a0.result.text, mode: 'finance', source: 'ai', approved: true } });
    n = chats.length;
    const a = await msg(args);
    check(a && a.ok && a.result.reused && chats.length === n, 'once inserted, the same question is answered from memory (no request)', a && (a.result || a.error));
    n = chats.length;
    const b2 = await msg({ ...args, guidance: 'focus on Fortis, 60 words' });
    const sent = chats[n] ? chats[n].body.messages.filter(m => m.role === 'user').pop().content : '';
    check(b2 && b2.ok && !b2.result.reused && chats.length > n, 'with guidance typed, a new answer is written (it used to come back from memory, guidance ignored)', b2 && (b2.result ? { reused: b2.result.reused, model: b2.result.model } : b2.error));
    check(/OWN INSTRUCTIONS FOR THIS ANSWER \(they come first[^)]*\):\nfocus on Fortis, 60 words\n\nWrite the answer now, following his instructions above\.\n\nWrite it the way the background instructions describe/.test(sent) && /LENGTH TARGET: about 60 words \(his instruction for this answer\)/.test(sent), '…with your guidance last in the request, its length replacing the default, and the reminder to follow it', sent.slice(-420));
    await ext.close();
  }
  // again: the question that was tried is not asked again; the filled one is kept
  const n1 = chats.length;
  await fill(pg); await pause(2500);
  check(chats.length === n1 && (await boxes(pg)).why === WHY, 'Fill again: nothing is written twice, and the answer stays', { asked: chats.length - n1 });
  await pg.close();
}

console.log('— an answer with made-up details');
{
  await forget();
  projectAnswer = 'At Goldman Sachs I led a team of 12 analysts and built Quantly, a trading tool that won the Putnam prize. It taught me to move fast.';
  const pg = await open(); const n0 = chats.length;
  await fill(pg);
  await settled(pg, async () => /written by your local model/.test(await cardText(pg)), 30000);
  const rep = await report(pg), b = await boxes(pg);
  const repair = chats.slice(n0).map(c => c.body.messages.filter(m => m.role === 'user').pop().content).find(t => /These details are not in his profile, resume or earlier writing/.test(t)) || '';
  check(/Goldman/.test(repair) && /Quantly/.test(repair) && /do not invent names, numbers or results/.test(repair), 'names that are nowhere in your profile, resume or writing are sent back for the one revision', repair.slice(0, 260));
  check(b.project === '', '…still there afterwards: the answer is NOT put on the page', b);
  check(rep.essays.some(e => /Goldman/.test(e.draft) && /not in your profile or resume: .*Goldman.*Quantly/.test(e.warn)), '…it waits in Review & essays, saying which details to check', rep.essays);
  check(b.why === WHY, 'the other answer, with nothing made up, is put on the page', b.why);
  projectAnswer = PLACEHOLDER; await pg.close();
}

console.log('— a box you started typing in while the model was writing');
{
  await forget(); delay = 2500;
  const pg = await open(); const n0 = chats.length;
  await fill(pg);
  await settled(pg, async () => /Writing essay 1 of 2 with your local model/.test(await cardText(pg)), 8000);
  const saw = /Writing essay \d of 2 with your local model/.test(await cardText(pg));
  await pg.evaluate(() => { const l = Array.from(document.querySelectorAll('label')).find(x => /Why do you want to work/i.test(x.textContent)); const t = document.getElementById(l.htmlFor) || l.parentElement.querySelector('textarea'); t.focus(); t.value = 'My own words.'; t.dispatchEvent(new Event('input', { bubbles: true })); });
  await settled(pg, async () => chats.length - n0 >= 3 && !/Writing essay/.test(await cardText(pg)), 30000);
  await pause(600);
  check(saw, 'while it writes, the card says "Writing essay 1 of 2 with your local model…"', await cardText(pg));
  check((await boxes(pg)).why === 'My own words.', 'your own words are not replaced', await boxes(pg));
  delay = 0; await pg.close();
}

console.log('— from the toolbar popup, with the connection on claude.ai');
{
  await forget();
  const pg = await open(); const n0 = chats.length;
  const extId = new URL(sw.url()).host; const pop = await ctx.newPage(); await pop.goto(`chrome-extension://${extId}/popup/popup.html`); await pop.waitForSelector('#scanBtn');
  await pg.bringToFront(); await pause(300);
  await pop.evaluate(() => document.getElementById('scanBtn').click());
  await pop.waitForFunction(() => /Filled \d+/.test(document.querySelector('#status').textContent), null, { timeout: 60000 }).catch(() => {});
  const ok = await settled(pg, async () => (await boxes(pg)).why === WHY, 30000);
  check(ok && chats.length > n0, '"Scan & fill" in the popup also has the local model write the essays into their boxes', { why: (await boxes(pg)).why, asked: chats.length - n0 });
  await pause(800);
  await pop.evaluate(() => document.querySelector('.tab[data-tab="essays"]').click()); await pause(400);
  const ui = await pop.evaluate(() => ({ drafts: Array.from(document.querySelectorAll('.essay textarea')).map(t => t.value.slice(0, 30)).filter(Boolean), buttons: Array.from(document.querySelectorAll('.essay button')).map(b => b.textContent.trim()), tag: Array.from(document.querySelectorAll('.tag')).map(t => t.textContent) }));
  check(ui.drafts.some(d => d.startsWith('I want to work at Virtu')) && ui.drafts.some(d => d.startsWith('Last winter I built')), 'the popup shows both drafts as they arrive — no reopening needed', ui.drafts);
  check(ui.buttons.includes('Draft with Ollama'), 'with the claude.ai connection and Ollama running, each essay card offers "Draft with Ollama" (only claude.ai was offered)', ui.buttons.slice(0, 8));
  await pop.evaluate(() => document.querySelector('.tab[data-tab="fill"]').click()); await pause(300);
  check(await pop.evaluate(() => Array.from(document.querySelectorAll('.tag')).some(t => t.textContent === 'local model · check')), 'the Fill tab marks the essay "local model · check"', null);
  await pop.close(); await pg.close();
}

console.log('— the local model fails');
{
  // it takes longer than its time limit (a model that cannot load): the card says the essays could not be written and
  // why, and Prism stops after that first one (each could wait minutes). Before 2.36.6 the row just disappeared.
  await forget(); delay = 4000; await setSettings({ ollamaTimeoutSec: 2 });
  const pg = await open(); const n0 = chats.length;
  await fill(pg);
  const said = await settled(pg, async () => /could not write the essays/.test(await cardText(pg)), 30000);
  const txt = await cardText(pg);
  check(said && /took longer than 2 s/.test(txt) && /Draft them in Review & essays/.test(txt), 'a local model that runs out of time: the card says the essays could not be written, and why', txt.slice(-320));
  check(chats.length - n0 === 1 && (await boxes(pg)).why === '', '…after one try (the other essay is not asked for), and the boxes stay yours', { asked: chats.length - n0 });
  delay = 0; await setSettings({ ollamaTimeoutSec: 240 }); await pg.close();
}

console.log('— switched off, or no local model');
{
  await forget(); await setSettings({ autoEssays: false });
  let pg = await open(); let n0 = chats.length;
  await fill(pg); await pause(3000);
  check(chats.length === n0 && (await boxes(pg)).why === '', 'switched off in Settings: the essays stay yours', { asked: chats.length - n0, b: await boxes(pg) });
  await pg.close();
  await setSettings({ autoEssays: true, ollamaUrl: 'http://localhost:9' });
  pg = await open(); n0 = chats.length;
  await fill(pg); await pause(3000);
  const txt = await cardText(pg);
  check(chats.length === n0 && (await boxes(pg)).why === '' && !/local model/.test(txt) && /filled/.test(txt), 'no Ollama running: the fill is as before and nothing is said about it', txt.slice(-200));
  await pg.close();
}

await ctx.close(); server.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nALL AUTOMATIC ESSAY CHECKS PASSED');
process.exit(fails.length ? 1 : 0);
