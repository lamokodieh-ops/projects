/* Every long question at once (no API key): the popup's Essays tab writes all of a page's essay questions in ONE
   claude.ai chat, splits Claude's whole reply into the right boxes, and inserts them all — you still read them and
   submit yourself. Also: the card's "Review & essays" opens the popup on the Essays tab when only essays are left.
   Run: node test/essays.mjs   (AP_PORT=… picks the port; default 8835) */
import { createRequire } from 'node:module';
import { EXT } from './ext.mjs';
const { chromium } = await import('./pw.mjs');
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
const PORT = Number(process.env.AP_PORT) || 8835;

const root = path.resolve(new URL('..', import.meta.url).pathname);
const server = http.createServer((req, res) => {
  const f = path.join(root, 'test', decodeURIComponent(req.url.split('?')[0]).replace(/^\/$/, '/form.html'));
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('nope'); return; }
  res.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : f.endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream' });
  res.end(fs.readFileSync(f));
});
await new Promise(r => server.listen(PORT, r));

const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'ap-essays-'));
const ctx = await chromium.launchPersistentContext(userData, {
  headless: true, channel: 'chromium',
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-first-run'],
  viewport: { width: 1200, height: 900 }
});
await ctx.route('https://claude.ai/**', r => r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>claude.ai stub</title><p>stub' }));
let sw = ctx.serviceWorkers()[0];
if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
await new Promise(r => setTimeout(r, 900));
for (const p of ctx.pages()) if (p.url().includes('options.html')) await p.close();
const extId = new URL(sw.url()).host;
await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, aiMapping: false, connection: 'claudeai', apiKey: '' } }); });

const fails = [];
const check = (cond, msg, extra) => { if (cond) console.log('  ✓', msg); else { console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 600) : ''); fails.push(msg); } };

const form = await ctx.newPage();
await form.goto(`http://localhost:${PORT}/form.html`); await form.bringToFront();
await new Promise(r => setTimeout(r, 500));
let pp = await ctx.newPage();
await pp.goto(`chrome-extension://${extId}/popup/popup.html`); await pp.waitForSelector('#scanBtn'); await new Promise(r => setTimeout(r, 400));
// the clipboard of a headless popup: what Prism copies is kept, what you "copied" from claude.ai is handed back
await pp.evaluate(() => { window.__clip = ''; window.__clipIn = ''; navigator.clipboard.writeText = async t => { window.__clip = String(t); }; navigator.clipboard.readText = async () => window.__clipIn; });
await pp.click('#scanBtn');
await pp.waitForFunction(() => /Filled \d+/.test(document.querySelector('#status').textContent), null, { timeout: 60000 });
await pp.click('.tab[data-tab="essays"]');
const batch = await pp.evaluate(() => { const c = document.querySelector('#essayList .essay.batch'); return c ? { text: c.innerText.replace(/\s+/g, ' '), buttons: Array.from(c.querySelectorAll('button')).map(b => b.textContent.trim()) } : null; });
check(batch && /2 long questions on this page/.test(batch.text) && JSON.stringify(batch.buttons) === JSON.stringify(['Write all 2 in claude.ai', 'Paste all answers', 'Insert all']), 'two empty essay questions: the Essays tab offers to write both in one claude.ai chat', batch);

// one claude.ai chat with both questions
const opened = ctx.waitForEvent('page', { predicate: p => p.url().startsWith('https://claude.ai/new'), timeout: 10000 }).catch(() => null);
await pp.evaluate(() => Array.from(document.querySelectorAll('#essayList .essay.batch button')).find(b => /claude\.ai/.test(b.textContent)).click());
const chat = await opened;
await new Promise(r => setTimeout(r, 400));
const prompt = await pp.evaluate(() => window.__clip);
const q = chat ? new URL(chat.url()).searchParams.get('q') : null;
check(!!chat, 'a claude.ai chat opened', chat && chat.url().slice(0, 80));
check(/QUESTION 1: Why do you want to work at Virtu\?/.test(prompt) && /QUESTION 2: Tell us about a project you are proud of \(max 1500 characters\)/.test(prompt) && /=== ANSWER 1 ===, === ANSWER 2 ===/.test(prompt), 'the prompt (also on the clipboard) has both questions and asks for "=== ANSWER n ===" lines', prompt.slice(-700));
check(q === null ? !/Opened claude\.ai with all/.test(await pp.textContent('#status')) : q === prompt, 'claude.ai gets the whole prompt — in its message box, or (too long for a link) on your clipboard to paste', { q: q && q.length, prompt: prompt.length });
check(/Virtu/.test(prompt) && /WRITING SAMPLES|CANDIDATE PROFILE/.test(prompt) && prompt.split('CANDIDATE PROFILE').length === 2, 'your profile and samples are in it once');
if (chat) await chat.close();

// Claude's whole reply, copied with its copy button: the answers land in their own boxes (the second one first, to
// prove they are matched by number, not by order)
const A1 = 'Virtu\'s market-making business is where I want to learn how liquidity is priced. As a trading club analyst I built a spread model, and I want to see how a firm that quotes thousands of instruments does it at scale.';
const A2 = 'I built a Python tool that reconciles a student fund\'s trades against the broker statement every night. It cut the treasurer\'s weekly check from three hours to ten minutes, and it caught two booking errors in its first month.';
await pp.evaluate(t => { window.__clipIn = t; }, `Here are your answers.\n\n**=== ANSWER 2 ===**\n${A2}\n\n=== ANSWER 1 ===\n${A1}\n`);
await pp.evaluate(() => Array.from(document.querySelectorAll('#essayList .essay.batch button')).find(b => b.textContent.trim() === 'Paste all answers').click());
await new Promise(r => setTimeout(r, 500));
const drafts = await pp.evaluate(() => Array.from(document.querySelectorAll('#essayList .essay:not(.batch)')).map(c => ({ q: (c.querySelector('.q') || {}).textContent || '', a: (c.querySelector('textarea') || {}).value || '' })));
const d1 = drafts.find(d => /Why do you want to work at Virtu/.test(d.q)), d2 = drafts.find(d => /project you are proud of/.test(d.q));
check(d1 && d2 && d1.a === A1 && d2.a === A2, 'each answer is in its own question\'s box', drafts);
check(/Pasted 2 answers/.test(await pp.textContent('#status')), 'the status says both were pasted', await pp.textContent('#status'));
check(await form.evaluate(() => document.getElementById('why').value === '' && document.getElementById('project').value === ''), 'nothing is on the page yet: you read them first');

// numbering survives a change in between: re-open the popup (it remembers the prompt you sent) and paste again —
// answer 2 still goes to question 2, not to whichever question is now first
await pp.close(); await form.bringToFront(); await new Promise(r => setTimeout(r, 300));
pp = await ctx.newPage(); await pp.goto(`chrome-extension://${extId}/popup/popup.html`); await pp.waitForSelector('#scanBtn', { state: 'attached' }); await new Promise(r => setTimeout(r, 600));
await pp.evaluate(t => { window.__clip = ''; window.__clipIn = t; navigator.clipboard.writeText = async x => { window.__clip = String(x); }; navigator.clipboard.readText = async () => window.__clipIn; }, `=== ANSWER 2 ===\n${A2} (v2)\n=== ANSWER 1 ===\n${A1} (v2)`);
await pp.click('.tab[data-tab="essays"]');
await pp.evaluate(() => Array.from(document.querySelectorAll('#essayList .essay.batch button')).find(b => b.textContent.trim() === 'Paste all answers').click());
await new Promise(r => setTimeout(r, 500));
const drafts2 = await pp.evaluate(() => Array.from(document.querySelectorAll('#essayList .essay:not(.batch)')).map(c => ({ q: (c.querySelector('.q') || {}).textContent || '', a: (c.querySelector('textarea') || {}).value || '' })));
const e1 = drafts2.find(d => /Why do you want to work at Virtu/.test(d.q)), e2 = drafts2.find(d => /project you are proud of/.test(d.q));
check(e1 && e2 && e1.a === A1 + ' (v2)' && e2.a === A2 + ' (v2)', 'after the popup is closed and opened again, the answers still go by the prompt\'s numbering', drafts2);

// a reply without the marker lines is not guessed
await pp.evaluate(() => { window.__clipIn = 'Some text without any markers.'; });
await pp.evaluate(() => Array.from(document.querySelectorAll('#essayList .essay.batch button')).find(b => b.textContent.trim() === 'Paste all answers').click());
await pp.waitForFunction(() => /No "=== ANSWER 1 ===" lines/.test((document.querySelector('#status') || {}).textContent || ''), null, { timeout: 5000 }).catch(() => {});   // (the status is written after the clipboard read: on a busy machine, later than 300 ms)
check(/No "=== ANSWER 1 ===" lines/.test(await pp.textContent('#status')), 'a reply without the marker lines changes nothing and says what to copy', await pp.textContent('#status'));

// Insert all
await pp.evaluate(() => Array.from(document.querySelectorAll('#essayList .essay.batch button')).find(b => b.textContent.trim() === 'Insert all').click());
await pp.waitForFunction(() => /Inserted 2 answers/.test(document.querySelector('#status').textContent), null, { timeout: 10000 }).catch(() => {});
const onPage = await form.evaluate(() => ({ why: document.getElementById('why').value, project: document.getElementById('project').value }));
check(onPage.why === A1 + ' (v2)' && onPage.project === A2 + ' (v2)', '"Insert all" puts both answers (the latest you pasted) into their boxes on the page', onPage);
check(/Inserted 2 answers/.test(await pp.textContent('#status')), 'the status says so (and to read them before submitting)', await pp.textContent('#status'));
check(await pp.evaluate(() => !document.querySelector('#essayList .essay.batch')), 'once answered, the all-at-once card goes away');
await new Promise(r => setTimeout(r, 600));
const brain = await sw.evaluate(async () => { const { brain } = await chrome.storage.local.get('brain'); return ((brain && brain.items) || []).filter(b => b.type === 'essay').map(b => b.question); });
check(brain.some(q => /Why do you want to work at Virtu/.test(q)) && brain.some(q => /project you are proud of/.test(q)), 'both answers are remembered for next time (Brain)', brain);
await pp.close();

// the card's "Review & essays" with only essays left → the popup starts on its Essays tab
await sw.evaluate(async () => { await chrome.storage.session.set({ popupTab: { tab: 'essays', at: Date.now() } }); });
const pp2 = await ctx.newPage(); await pp2.goto(`chrome-extension://${extId}/popup/popup.html`); await pp2.waitForSelector('#scanBtn', { state: 'attached' }); await new Promise(r => setTimeout(r, 700));
check(await pp2.evaluate(() => document.querySelector('.tab[data-tab="essays"]').classList.contains('active') && document.getElementById('panel-essays').classList.contains('active')), 'opened from the card for essays, the popup starts on the Essays tab');
await pp2.close();
const pp3 = await ctx.newPage(); await pp3.goto(`chrome-extension://${extId}/popup/popup.html`); await pp3.waitForSelector('#scanBtn'); await new Promise(r => setTimeout(r, 700));
check(await pp3.evaluate(() => document.querySelector('.tab[data-tab="fill"]').classList.contains('active')), '…and only that once: the next time it opens on Fill as usual');
await pp3.close();

await ctx.close(); server.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nALL ESSAY CHECKS PASSED');
process.exit(fails.length ? 1 : 0);
