/* End-to-end test: loads the unpacked extension in Chromium, fills test/form.html through the real
   popup, verifies values, exercises learning and essay insertion, and screenshots the UI.
   Run: node test/run.mjs   (AP_PORT=… picks the port; default 8765) */
import { createRequire } from 'node:module';
import { EXT, SEED_FILE } from './ext.mjs';
const { chromium } = await import('./pw.mjs');
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const root = path.resolve(new URL('..', import.meta.url).pathname);
const outDir = path.join(root, 'test', 'out'); fs.mkdirSync(outDir, { recursive: true });
const PORT = Number(process.env.AP_PORT) || 8765;   // AP_PORT=… so two suites can run at once

// static server for the test form
const mockSeen = []; let mockHang = false; let mockLeak = false;
const server = http.createServer((req, res) => {
  // mock Ollama (/api/tags, /api/chat) and Vercel AI Gateway (/v1/chat/completions)
  if (req.url === '/api/tags') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ models: [{ name: 'llama3.2:latest' }] })); return; }
  if (req.url.startsWith('/__hang')) { mockHang = /on=1/.test(req.url); res.writeHead(200); res.end('ok'); return; }
  if ((req.url === '/api/chat') && mockHang) { mockSeen.push({ url: req.url, hung: true }); return; }   // a model that never finishes loading
  if (req.url === '/api/chat' || req.url === '/v1/chat/completions') {
    let body = ''; req.on('data', c => body += c); req.on('end', () => {
      const j = JSON.parse(body || '{}'); mockSeen.push({ url: req.url, model: j.model, auth: req.headers.authorization || '', n: (j.messages || []).length, cover: /one-page cover letter/.test(body) });
      if (/QUESTION: Why do you want to work at Brainy Labs/.test(body) && !/MEMORY —/.test(body)) { mockSeen.push({ url: req.url, missingMemory: true }); }
      if (/QUESTION: (?:(?!\\n)[^"])*Brainy Labs/.test(body)) {       // a fresh essay for the memory test (long enough to be remembered)
        const essay = 'FRESH DRAFT FOR BRAINY LABS. I want to work at Brainy Labs because I build software end to end: at TechHive I developed C# and ASP.NET Core backend features that improved API performance by 20%, and in Cortex I built a RAG pipeline with FAISS retrieval and SSE streaming. Brainy Labs builds things, and I would like to build them with you.';
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(req.url === '/api/chat' ? { message: { role: 'assistant', content: essay }, done: true } : { choices: [{ message: { role: 'assistant', content: essay }, finish_reason: 'stop' }] })); return;
      }
      if (/one-page cover letter/.test(body)) {          // a tailored letter (resume facts only) for the cover-letter test
        // first draft leaks another company from memory ("HP IQ" — too short for the claims check); the revision drops it
        const revising = (j.messages || []).length >= 3 && /remove those references/.test(body);
        if (revising) mockSeen.push({ url: req.url, coverRevision: true, namesLeak: /HP IQ/.test(String(((j.messages || [])[2] || {}).content || '')) });
        const leak = !revising && mockLeak ? 'Like the HP IQ team, ' : '';
        const letter = 'Jordan Ellis-Marlowe\n617-555-0142 | jellismarlowe@harvard.example.edu | Cambridge, MA\n\nOctober 29, 2026\n\nDear Sony Hiring Team,\n\n' + leak + 'TAILORED FOR SONY TEST. I built Cortex, a RAG study assistant with FAISS retrieval and SSE streaming, and Fortis, a React and Flask tracker with JWT authentication. At TechHive I developed C# and ASP.NET Core backend features that improved API performance by 20%. As a Learning Lab Undergraduate Fellow I evaluated 100+ AI-powered assignments and identified 30+ failure modes.\n\nSincerely,\nJordan Ellis-Marlowe';
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(req.url === '/api/chat' ? { message: { role: 'assistant', content: letter }, done: true } : { choices: [{ message: { role: 'assistant', content: letter }, finish_reason: 'stop' }] })); return;
      }
      if (req.url === '/v1/chat/completions' && j.model === 'test/refuser') {   // a model that declines: the Ollama backup answers instead
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: "I'm sorry, but I can't help write this for you." }, finish_reason: 'stop' }] })); return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(req.url === '/api/chat' ? { message: { role: 'assistant', content: 'OK' }, done: true } : { choices: [{ message: { role: 'assistant', content: 'OK' }, finish_reason: 'stop' }] }));
    }); return;
  }
  const f = path.join(root, 'test', req.url === '/' ? 'form.html' : req.url.split('?')[0]);
  if (!fs.existsSync(f)) { res.writeHead(404); res.end('nope'); return; }
  res.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.json') ? 'application/json' : 'application/octet-stream' });
  // iframe_x.html points its cross-origin frame at 127.0.0.1:8765; follow the port this run uses
  const body = fs.readFileSync(f);
  res.end(f.endsWith('.html') && body.includes('127.0.0.1:8765/') ? body.toString('utf8').replaceAll('127.0.0.1:8765/', `127.0.0.1:${PORT}/`) : body);
});
await new Promise(r => server.listen(PORT, r));

const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'ap-profile-'));
const ctx = await chromium.launchPersistentContext(userData, {
  headless: true, channel: 'chromium',
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-first-run'],
  viewport: { width: 1200, height: 900 }
});

let sw = ctx.serviceWorkers()[0];
if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
const extId = new URL(sw.url()).host;
console.log('extension id', extId);
await new Promise(r => setTimeout(r, 800)); // let onInstalled seed run

const fails = [];
const check = (cond, msg, extra) => { if (cond) console.log('  ✓', msg); else { console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra) : ''); fails.push(msg); } };

// close the options page the install opened (if any), open the form
for (const p of ctx.pages()) if (p.url().includes('options.html')) await p.close();
const form = await ctx.newPage();
await form.goto(`http://localhost:${PORT}/`);
await form.bringToFront();
await new Promise(r => setTimeout(r, 500));

// open the popup as a page (its tab query falls back to the last web tab)
const popup = await ctx.newPage();
await popup.goto(`chrome-extension://${extId}/popup/popup.html`);
await popup.waitForSelector('#scanBtn');
await new Promise(r => setTimeout(r, 400));
console.log('popup host label:', await popup.textContent('#pageHost'));
await form.evaluate(() => { document.getElementById('first_name').value = 'JORDAN'; document.getElementById('phone').value = '555-000-0000'; document.getElementById('hear').value = 'Handshake'; });
// a question nothing in the profile answers, left for you (since 2.30.6 the form's "Which department…?" is answered from the
// posting, Quantitative Trader → Quantitative Trading)
await form.evaluate(() => { const dept = document.getElementById('dept'), l = document.createElement('label'), sel = document.createElement('select'); l.className = 'f'; l.htmlFor = 'puzzle'; l.textContent = 'Which of these puzzles do you find most interesting? *'; sel.id = 'puzzle'; sel.name = 'puzzle'; for (const t of ['Select...', 'Monty Hall', 'Two envelopes', 'Secretary problem']) { const o = document.createElement('option'); o.textContent = t; o.value = t === 'Select...' ? '' : t; sel.appendChild(o); } dept.after(l, sel); });
await popup.click('.mode-btn[data-mode="finance"]');
await popup.click('#scanBtn');
await popup.waitForFunction(() => /Filled \d+/.test(document.querySelector('#status').textContent), null, { timeout: 30000 });
console.log('status:', await popup.textContent('#status'));
await popup.screenshot({ path: path.join(outDir, 'popup-fill.png') });

const v = await form.evaluate(() => {
  const g = id => { const e = document.getElementById(id); if (!e) return null; if (e.type === 'checkbox' || e.type === 'radio') return e.checked; if (e.tagName === 'BUTTON') return e.dataset.value || e.textContent; if (e.type === 'file') return e.files.length ? e.files[0].name : ''; return e.value; };
  return {
    first: g('first_name'), last: g('last_name'), pref: g('preferred_name'), email: g('email'), country: g('country'), phone: g('phone'), title: g('title'), location: g('location'),
    resume: g('resume'), cover: g('cover'), linkedin: g('linkedin'), website: g('website'), school: g('school_combo'), degree: g('degree'), discipline: g('discipline'),
    eduStart: g('edu_start_year'), eduEnd: g('edu_end_year'), gpa: g('gpa'), transcript: g('transcript'), coursework: g('coursework'), gradYear: g('grad_year'), ft2028: g('ft2028'), offers: g('offers'), office: g('office'), hear: g('hear'),
    women: g('women'), sponsor: g('sponsor'), applied: g('applied'), lang: g('lang'), dept: g('dept'), puzzle: g('puzzle'),
    auth: document.querySelector('input[name=auth]:checked') && document.querySelector('input[name=auth]:checked').value, phoneType: g('phone_type'),
    why: g('why'), project: g('project'), pwd: g('pwd'), privacy: g('privacy'), alerts: g('alerts'), gender: g('gender'), race: g('race'), vet: g('vet'), dis: g('dis')
  };
});
console.log(JSON.stringify(v, null, 1));
check(v.last === 'Ellis-Marlowe', 'name filled');
check(v.pref === 'Jo', 'preferred name');
check(v.email === 'jellismarlowe@harvard.example.edu', 'email');
check(v.country === 'United States', 'country select');
check(v.phone === '617-555-0142', 'wrong pre-filled phone emptied and refilled');
check(v.title === 'Mr.', 'salutation select');
check(/Cambridge/.test(v.location), 'location (city)');
check(/Finance_Resume\.pdf$/.test(v.resume), 'resume file attached (finance mode)');
check(/Cover_Letter\.docx$/.test(v.cover), 'cover letter .docx generated and attached');
const cl = await form.evaluate(() => document.getElementById('cl').value);
check(/^Dear Virtu Financial Hiring Team/.test(cl) && /at Virtu Financial\./.test(cl) && /Jane Street/.test(cl), 'finance cover letter text filled with company from page');
check(/linkedin\.com\/in\/jordan-ellis-marlowe/.test(v.linkedin), 'linkedin');
check(v.school === 'Harvard University', 'react-select style school combobox');
check(v.degree === "Bachelor's Degree", 'degree select');
check(v.discipline === 'Economics', 'discipline follows finance mode');
check(v.eduStart === '2025' && v.eduEnd === '2029', 'education start/end years');
check(v.gpa === '3.7 - 3.89', 'GPA 3.86 mapped to the right bucket');
check(/Transcript\.pdf$/.test(v.transcript), 'transcript attached');
check(/^Principles of Economics/.test(v.coursework), 'finance coursework from transcript');
check(v.gradYear === '2029', 'expected graduation year');
check(v.ft2028 === 'No', 'ready for full-time in 2028 => No (graduates 2029)');
check(v.offers === 'No', 'outstanding offers => No');
check(v.office === 'New York', 'office preference');
check(v.hear === 'Handshake', 'your own pre-selected answer is not replaced by a default');
check(v.first === 'JORDAN', 'matching value (different case) left alone');
check(v.women === 'No', "women's program => No");
check(v.sponsor === 'Yes', 'sponsorship => Yes');
check(v.applied === 'No', 'previously applied => No');
check(v.lang === 'None', 'other languages => None');
check(v.dept === 'Quantitative Trading', 'department interest from the posting (Quantitative Trader → Quantitative Trading)');
check(v.puzzle === '', 'a question nothing answers is left for the user');
check(v.auth === '1', 'work authorization radio => Yes');
check(v.phoneType === 'Mobile', 'Workday-style button dropdown');
check(v.why === '' && v.project === '', 'essays not auto-filled');
check(v.pwd === '', 'password untouched');
check(v.privacy === true, 'privacy consent checked');
check(v.alerts === false, 'marketing checkbox left unchecked');
check(/wish to answer/.test(v.gender) && /wish to answer/.test(v.race) && /wish to answer/.test(v.vet) && /wish to answer/.test(v.dis), 'EEO questions declined');

// popup report: the puzzle question shows as needing the user, essays listed
const report = await popup.evaluate(() => Array.from(document.querySelectorAll('.group-title')).map(e => e.textContent));
console.log('groups:', report);
check(report.some(t => /Not recognized/.test(t)), 'unmatched group rendered');
check(report.some(t => /Essay questions/.test(t)), 'essay group rendered');

// answer the puzzle question through the popup and verify learning
await popup.evaluate(() => {
  const card = Array.from(document.querySelectorAll('.card.field')).find(c => /puzzles/i.test(c.querySelector('.label').textContent));
  const sel = card.querySelector('select'); sel.value = 'Two envelopes';
  card.querySelector('.small-btn').click();
});
await popup.waitForFunction(() => /Saved/.test(document.querySelector('#status').textContent), null, { timeout: 10000 });
const puzzle = await form.evaluate(() => document.getElementById('puzzle').value);
check(puzzle === 'Two envelopes', 'answered field filled from popup');
const learned = await popup.evaluate(() => new Promise(r => chrome.storage.local.get('learned', d => r(d.learned))));
check(Object.values(learned || {}).some(e => /puzzles/i.test(e.label) && e.optionText === 'Two envelopes'), 'answer learned into storage');

// learning from direct typing on the page
await form.fill('#why', '');
await form.focus('#lang'); await form.keyboard.press('Shift'); await form.selectOption('#lang', 'French');   // (you tab to the list, then choose: only fields you touch are learned)
await new Promise(r => setTimeout(r, 600));
const learned2 = await popup.evaluate(() => new Promise(r => chrome.storage.local.get('learned', d => r(d.learned))));
check(Object.values(learned2 || {}).some(e => /language/i.test(e.label) && e.optionText === 'French'), 'edit on the page learned (French)');

// essays tab: type a draft and insert it — after the page rebuilt the textarea (React re-render: same name, new node)
await form.evaluate(() => { const old = document.getElementById('why'); const nu = document.createElement('textarea'); nu.id = 'why'; nu.name = 'why'; nu.rows = 5; old.replaceWith(nu); window.__whyRebuilt = true; });
await popup.click('.tab[data-tab="essays"]');
await popup.evaluate(() => {
  const cards = Array.from(document.querySelectorAll('.card.essay'));
  const card = cards.find(c => /Why do you want/.test(c.querySelector('.q').textContent));
  const ta = card.querySelector('textarea'); ta.value = 'Because markets are the best puzzle I know.'; ta.dispatchEvent(new Event('input'));
  Array.from(card.querySelectorAll('button')).find(b => b.textContent === 'Insert into form').click();
});
await new Promise(r => setTimeout(r, 500));
const why = await form.evaluate(() => document.getElementById('why').value);
check(/markets are the best puzzle/.test(why), 'essay inserted into textarea — even though the page rebuilt that textarea after the scan');
await popup.screenshot({ path: path.join(outDir, 'popup-essays.png') });

// second scan should now fill the learned answer + keep existing values
await popup.click('.tab[data-tab="fill"]');
await form.evaluate(() => { document.getElementById('puzzle').value = ''; });
await popup.click('#rescanBtn');
await popup.waitForFunction(() => /Filled \d+/.test(document.querySelector('#status').textContent), null, { timeout: 30000 });
const puzzle2 = await form.evaluate(() => document.getElementById('puzzle').value);
check(puzzle2 === 'Two envelopes', 'learned answer reused on rescan');

// undo
await popup.click('#undoBtn');
await new Promise(r => setTimeout(r, 400));
const afterUndo = await form.evaluate(() => ({ first: document.getElementById('first_name').value, country: document.getElementById('country').value }));
check(afterUndo.first === 'JORDAN' && afterUndo.country === '', 'undo restored fields');
await form.screenshot({ path: path.join(outDir, 'form-after.png'), fullPage: true });

{ const L0 = await popup.evaluate(() => new Promise(r => chrome.storage.local.get('learned', d => r(Object.values(d.learned || {}).map(e => [e.label.slice(0, 30), e.value.slice(0, 30), e.corrects, e.blank]))))); console.log('learned-before-tech', JSON.stringify(L0)); }
// tech mode: discipline should follow
await popup.click('.mode-btn[data-mode="tech"]');
await popup.click('#rescanBtn');
await popup.waitForFunction(() => /Filled \d+/.test(document.querySelector('#status').textContent), null, { timeout: 30000 });
const tech = await form.evaluate(() => ({ discipline: document.getElementById('discipline').value, resume: document.getElementById('resume').files[0] && document.getElementById('resume').files[0].name, coursework: document.getElementById('coursework').value }));
check(tech.discipline === 'Computer Science', 'discipline follows tech mode');
check(/Jordan_EllisMarlowe_Resume\.pdf$/.test(tech.resume || ''), 'tech resume attached in tech mode');
check(/^Introduction to Computer Science/.test(tech.coursework), 'tech coursework in tech mode');
await popup.screenshot({ path: path.join(outDir, 'popup-tech.png') });

// seed upgrade path: simulate an older install (no transcript/GPA/coursework) and upgrade
const SEED_V = JSON.parse(fs.readFileSync(SEED_FILE, 'utf8')).version;   // the bundled profile's own version: an upgrade ends on it
const up = await popup.evaluate(() => new Promise(res => chrome.storage.local.get(['profiles'], d => {
  const pr = d.profiles; pr.common.gpa = ''; delete pr.common.transcriptFile; pr.common.coursework = 'OLD COMMON COURSEWORK'; delete pr.tech.coursework; delete pr.finance.coursework;
  chrome.storage.local.set({ profiles: pr, seedVersion: 1 }, () => chrome.runtime.sendMessage({ type: 'seed.upgrade' }, r => chrome.storage.local.get(['profiles', 'seedVersion'], d2 => res({ r, gpa: d2.profiles.common.gpa, hasT: !!(d2.profiles.common.transcriptFile && d2.profiles.common.transcriptFile.base64), techCw: (d2.profiles.tech.coursework || '').slice(0, 20), finCw: (d2.profiles.finance.coursework || '').slice(0, 20), commonCw: d2.profiles.common.coursework, v: d2.seedVersion }))));
})));
console.log('seed upgrade:', JSON.stringify(up));
check(up.gpa === '3.86' && up.hasT && /^Introduction/.test(up.techCw) && /^Principles/.test(up.finCw) && !up.commonCw && up.v === SEED_V, 'existing install upgraded non-destructively with transcript, GPA and per-mode coursework');
// …but a profile that is someone else's (read from their resume after "Clear all") never gets Jordan's details
const up2 = await popup.evaluate(() => new Promise(res => chrome.storage.local.get(['profiles', 'seedVersion'], d => {
  const keep = { profiles: d.profiles, seedVersion: d.seedVersion };
  const other = { common: { firstName: 'Maya', lastName: 'Okafor', email: 'maya.okafor@example.com', school: 'Northfield University' }, tech: { skills: ['Stata'] }, finance: {} };
  chrome.storage.local.set({ profiles: other, seedVersion: 1 }, () => chrome.runtime.sendMessage({ type: 'seed.upgrade' }, r => chrome.storage.local.get(['profiles', 'seedVersion'], d2 => {
    const c = d2.profiles.common; const out = { r, keys: Object.keys(c).sort(), sal: c.salutation || '', t: !!c.transcriptFile, start: c.startYear || '', nat: c.nationality || '', techCw: d2.profiles.tech.coursework || '', v: d2.seedVersion };
    chrome.storage.local.set(keep, () => res(out));
  }))); })));
console.log('seed upgrade (someone else):', JSON.stringify(up2));
check(JSON.stringify(up2.keys) === '["email","firstName","lastName","school"]' && !up2.t && !up2.sal && !up2.start && !up2.nat && !up2.techCw && up2.v === SEED_V, 'someone else\'s profile is never filled from Jordan\'s bundled profile (no transcript, "Mr.", start year or nationality of his)', up2);

// Workday-style hidden drop-zone uploads (a: input change works; b: only drop works)
for (const v of ['a', 'b']) {
  const wd = await ctx.newPage();
  await wd.goto(`http://localhost:${PORT}/workday_${v}.html`); await wd.bringToFront(); await new Promise(r => setTimeout(r, 300));
  const pp = await ctx.newPage(); await pp.goto(`chrome-extension://${extId}/popup/popup.html`); await pp.waitForSelector('#scanBtn'); await new Promise(r => setTimeout(r, 400));
  await pp.click('.mode-btn[data-mode="finance"]'); await pp.click('#scanBtn');
  await pp.waitForFunction(() => /Filled \d+/.test(document.querySelector('#status').textContent), null, { timeout: 30000 });
  const res = await wd.evaluate(() => ({ text: document.getElementById('uploaded').textContent, n: window.__uploads || 0 }));
  console.log('workday', v, JSON.stringify(res));
  check(/Finance_Resume\.pdf/.test(res.text) && res.n === 1, `workday-style drop zone (${v === 'a' ? 'input change' : 'drop-only'}) uploads the finance resume exactly once`);
  await pp.close(); await wd.close();
}

// AI providers: Vercel AI Gateway key (vck_…) and a local Ollama, plus Ollama as a backup when the API fails
{
  const sp = await ctx.newPage(); await sp.goto(`chrome-extension://${extId}/options/options.html`); await new Promise(r => setTimeout(r, 400));
  const run = async patch => sp.evaluate(p => new Promise(res => chrome.storage.local.get('settings', d => chrome.storage.local.set({ settings: { ...(d.settings || {}), ...p } }, () => chrome.runtime.sendMessage({ type: 'claude.test' }, r => res(r))))), patch);
  const loc = await run({ connection: 'local', ollamaUrl: `http://localhost:${PORT}`, ollamaModel: '' });
  const gw = await run({ connection: 'api', apiKey: 'vck_test_key', gatewayUrl: `http://localhost:${PORT}/v1/chat/completions`, gatewayModel: 'google/gemini-2.5-flash' });
  const fb = await run({ connection: 'api', apiKey: 'vck_test_key', gatewayUrl: `http://localhost:${PORT}/nope`, ollamaBackup: true });
  console.log('providers', JSON.stringify(loc), JSON.stringify(gw), JSON.stringify(fb), JSON.stringify(mockSeen));
  check(loc.ok && loc.result.reply === 'OK' && /ollama\/llama3\.2/.test(loc.result.model), 'local Ollama connection works (model auto-picked from /api/tags)');
  check(gw.ok && gw.result.reply === 'OK' && mockSeen.some(m => m.url === '/v1/chat/completions' && m.model === 'google/gemini-2.5-flash' && m.auth === 'Bearer vck_test_key'), 'Vercel AI Gateway key uses the OpenAI-compatible endpoint with the free-tier model');
  check(fb.ok && fb.result.reply === 'OK' && /ollama/.test(fb.result.model) && fb.result.fallback, 'when the API fails, Ollama backup answers');
  const dec = await run({ connection: 'api', apiKey: 'vck_test_key', gatewayUrl: `http://localhost:${PORT}/v1/chat/completions`, gatewayModel: 'test/refuser', ollamaBackup: true });
  const decOff = await run({ connection: 'api', apiKey: 'vck_test_key', gatewayUrl: `http://localhost:${PORT}/v1/chat/completions`, gatewayModel: 'test/refuser', ollamaBackup: false });
  console.log('declined', JSON.stringify(dec), JSON.stringify(decOff));
  check(dec.ok && dec.result.reply === 'OK' && /ollama/.test(dec.result.model) && /declined/i.test(JSON.stringify(dec.result)), 'when Claude declines, your local model (the Ollama backup) answers instead');
  check(!decOff.ok && /declined/i.test(decOff.error || '') && !/I'm sorry/.test(JSON.stringify(decOff)), '…and with the backup off, the refusal is never an answer: you are told to write it yourself');
  await sp.evaluate(() => new Promise(res => chrome.storage.local.get('settings', d => chrome.storage.local.set({ settings: { ...d.settings, connection: 'claudeai', apiKey: '', ollamaBackup: false, gatewayUrl: '' } }, res))));
  await sp.close();
}

// Memory (the Brain): essay questions you've already answered are filled from memory (no AI); new drafts are remembered;
// your edits replace the AI draft; the same question is never generated twice
{
  const sp = await ctx.newPage(); await sp.goto(`chrome-extension://${extId}/options/options.html`); await new Promise(r => setTimeout(r, 400));
  const why = 'I want to work at Brainy Labs because its postings describe exactly the kind of end-to-end software work I did at TechHive, where I developed C# and ASP.NET Core backend features that improved API performance by 20%. I also built Cortex, a RAG study assistant with FAISS retrieval and SSE streaming, and I would bring that range to your team this summer.';
  const excited = 'I am most excited to build systems other engineers rely on. At TechHive I developed backend features in C# and ASP.NET Core that improved API performance by 20%, and in Cortex I built a deterministic mock mode so the whole pipeline can be demoed end to end without an API key. Next I want to learn how a larger team ships reliable software quickly.';
  await sp.evaluate(({ why, excited }) => new Promise(res => chrome.runtime.sendMessage({ type: 'brain.remember', item: { type: 'essay', company: 'Brainy Labs', title: 'Software Engineering Intern', question: 'Why do you want to work at Brainy Labs?', text: why, mode: 'tech', source: 'you' } }, () =>
    chrome.runtime.sendMessage({ type: 'brain.remember', item: { type: 'essay', company: 'Sonos', title: 'Software Engineer Intern', question: 'What are you most excited to work on in your next internship? *', text: excited, mode: 'tech', source: 'you' } }, r => res(r)))), { why, excited });
  // (the local model writing the unknown question is test/autoessays.mjs: here, memory alone)
  await sp.evaluate(() => new Promise(res => chrome.storage.local.get('settings', d => chrome.storage.local.set({ settings: { ...d.settings, autoEssays: false } }, res))));
  const bp = await ctx.newPage(); await bp.goto(`http://localhost:${PORT}/brain.html`); await bp.bringToFront(); await new Promise(r => setTimeout(r, 300));
  const pp = await ctx.newPage(); await pp.goto(`chrome-extension://${extId}/popup/popup.html`); await pp.waitForSelector('#scanBtn'); await new Promise(r => setTimeout(r, 400));
  await pp.click('.mode-btn[data-mode="tech"]'); await pp.click('#scanBtn');
  await pp.waitForFunction(() => /Filled \d+/.test(document.querySelector('#status').textContent), null, { timeout: 60000 });
  const v = await bp.evaluate(() => ({ why: document.getElementById('b5').value, excited: document.getElementById('b6').value, other: document.getElementById('b7').value, fn: document.getElementById('b1').value }));
  check(v.why === why, 'essay already answered for this company is filled from memory (no AI)');
  check(v.excited === excited, 'company-free answer to the same question elsewhere is reused');
  check(v.other === '' && v.fn === 'Jordan', 'an unknown essay question stays empty; the rest fills');
  const rep = await pp.evaluate(() => Array.from(document.querySelectorAll('.card.field')).map(c => c.textContent).filter(t => /memory|Reused/.test(t)).length);
  check(rep >= 2, 'popup report marks the answers that came from memory', rep);
  // claude.essay: the known question is answered from memory without calling the model; "fresh" calls it and remembers the draft
  const seen0 = mockSeen.length;
  const e1 = await sp.evaluate(PORT => new Promise(res => chrome.storage.local.get('settings', d => chrome.storage.local.set({ settings: { ...(d.settings || {}), connection: 'local', ollamaUrl: `http://localhost:${PORT}` } }, () => chrome.runtime.sendMessage({ type: 'claude.essay', question: 'Why do you want to work at Brainy Labs?', context: { company: 'Brainy Labs', jobTitle: 'Software Engineering Intern', url: `http://localhost:${PORT}/brain.html` }, mode: 'tech', profile: {}, profileCompact: {}, samples: [] }, r => res(r))))), PORT);
  check(e1.ok && e1.result.reused === 'exact' && e1.result.text === why && mockSeen.length === seen0, 'claude.essay answers a known question from memory without an AI call', e1.result && [e1.result.reused, e1.result.model]);
  const e2 = await sp.evaluate(PORT => new Promise(res => chrome.runtime.sendMessage({ type: 'claude.essay', fresh: true, question: 'Why do you want to work at Brainy Labs?', context: { company: 'Brainy Labs', jobTitle: 'Software Engineering Intern', url: `http://localhost:${PORT}/brain.html` }, mode: 'tech', profile: {}, profileCompact: {}, samples: [] }, r => res(r))), PORT);
  check(e2.ok && /FRESH DRAFT FOR BRAINY LABS/.test(e2.result.text) && mockSeen.length === seen0 + 1 && !mockSeen.some(x => x.missingMemory), '"fresh" calls the model with the memory block in the prompt', mockSeen.slice(seen0));
  let br = await sp.evaluate(() => new Promise(res => chrome.storage.local.get('brain', d => res(d.brain))));
  const drafts = br.items.filter(x => x.company === 'Brainy Labs' && /why do you want/i.test(x.question));
  check(drafts.length === 2 && drafts.some(x => x.source === 'ai' && /FRESH DRAFT/.test(x.text)), 'the fresh AI draft is remembered next to your own answer', drafts.map(x => x.source));
  // you edit the essay on the page and move on → your version is what the memory keeps
  await bp.focus('#b7'); await bp.keyboard.press('Shift'); await bp.fill('#b7', 'When a teammate and I disagreed about the API design at TechHive, I built a small prototype of each approach, measured them, and we chose the faster one together. The prototype took an afternoon and saved us a week of argument, and it taught me to settle technical disagreements with evidence rather than opinions whenever that is possible.'); await bp.keyboard.press('Tab');   // you rewrite it yourself and move on
  await new Promise(r => setTimeout(r, 700));
  br = await sp.evaluate(() => new Promise(res => chrome.storage.local.get('brain', d => res(d.brain))));
  const yours = br.items.find(x => /disagreed with a teammate/i.test(x.question));
  check(yours && yours.source === 'you' && yours.company === 'Brainy Labs' && /prototype/.test(yours.text), 'a long answer you type yourself is remembered as yours', yours && [yours.source, yours.company]);
  check(Object.values(br.companies).some(c => c.name === 'Brainy Labs' && c.roles.includes('Software Engineering Intern')), 'the company is remembered with the role', Object.values(br.companies).map(c => [c.name, c.roles]));
  // Memory page renders and searches
  const mp = await ctx.newPage(); await mp.goto(`chrome-extension://${extId}/tracker/tracker.html#brain`); await mp.waitForSelector('#brainList .mem', { timeout: 10000 });
  const memText = await mp.evaluate(() => ({ n: document.querySelectorAll('#brainList .mem').length, stats: document.querySelector('#brainStats').textContent, first: document.querySelector('#brainList .mem').textContent }));
  check(memText.n >= 4 && /Memories/.test(memText.stats) && /Brainy Labs|Sonos/.test(memText.first), 'Memory page lists the memories with stats', memText.n);
  await mp.fill('#brainQ', 'prototype'); await new Promise(r => setTimeout(r, 400));
  check((await mp.evaluate(() => document.querySelectorAll('#brainList .mem').length)) === 1, 'Memory search narrows the list');
  await mp.fill('#brainQ', ''); await new Promise(r => setTimeout(r, 300));
  await mp.screenshot({ path: path.join(outDir, 'memory.png'), fullPage: true });
  await mp.close(); await bp.close(); await pp.close(); await sp.close();
  await ctx.pages()[0].evaluate(() => {}).catch(() => {});
}

// Autopilot: reads postings, skips ones you're not eligible for, opens at most 5 as tabs, fills them, drafts essays with
// the local model, marks them ready — and never submits
{
  const sp = await ctx.newPage(); await sp.goto(`chrome-extension://${extId}/options/options.html`); await new Promise(r => setTimeout(r, 400));
  const mk = (id, file, company) => ({ id, source: 'simplify', company, title: 'Software Engineering Intern', url: `http://localhost:${PORT}/${file}`, locations: ['New York, NY'], category: 'Software', sponsorship: 'Offers Sponsorship', terms: ['Summer 2028'], degrees: [], posted: Date.now() });
  const jobs = [{ ...mk('s:c', 'apcitizen.html', 'Citizen Corp'), posted: Date.now() + 60e3 }].concat([1, 2, 3, 4, 5, 6, 7, 8].map(n => mk('s:a' + n, `ap${n}.html`, 'Acme Co ' + n)));
  // you already applied to Acme Co 3 — logged from its page with a different title and a different link (the apply page)
  await sp.evaluate(PORT => new Promise(res => chrome.runtime.sendMessage({ type: 'tracker.import', text: `http://localhost:${PORT}/ap3.html?src=email — Acme Co 3 — Software Engineering Intern (Summer 2027)`, status: 'Applied' }, r => res(r))), PORT);
  const imp = await sp.evaluate(() => new Promise(res => chrome.runtime.sendMessage({ type: 'tracker.import', text: 'Acme Co 7 | Software Engineer Intern\nhttps://job-boards.greenhouse.io/hpiq/jobs/6114781004', status: 'Applied' }, r => res(r))));
  check(imp.ok && imp.result.added === 2, 'Import applied: company — role lines and bare links become Applied entries', imp);
  // many saves at once (several tabs, Autopilot, memory use) must all land: before the per-key locks 25 became 1 and 2
  const race = await sp.evaluate(async () => {
    const send = m => new Promise(res => chrome.runtime.sendMessage(m, r => res(r)));
    const t0 = ((await chrome.storage.local.get('tracker')).tracker || []).length, b0 = (((await chrome.storage.local.get('brain')).brain || {}).items || []).length;
    await Promise.all(Array.from({ length: 25 }, (_, i) => send({ type: 'tracker.save', item: { company: 'Concurrent Co ' + i, title: 'Software Engineer Intern', url: 'https://example.com/jobs/' + (5000 + i), status: 'Saved' } })).concat(
      Array.from({ length: 25 }, (_, i) => send({ type: 'brain.remember', item: { type: 'essay', company: 'Concurrent Co ' + i, title: 'SWE Intern', question: 'Why us? ' + i, text: 'Because I build things end to end and ship them — answer ' + i + ', long enough to be remembered.', mode: 'tech', source: 'you' } }))));
    const trk = (await chrome.storage.local.get('tracker')).tracker || [];
    const out = { tracker: trk.length - t0, brain: ((((await chrome.storage.local.get('brain')).brain || {}).items || []).length) - b0 };
    await chrome.storage.local.set({ tracker: trk.filter(i => !/^Concurrent Co /.test(i.company)) });   // tidy up for the tests below
    return out;
  });
  check(race.tracker === 25 && race.brain === 25, '25 tracker saves and 25 memory saves at the same time: all 50 are kept', race);
  // the text of LinkedIn's "Applied" list, pasted as is
  const li = 'Software Engineer Intern, Backend Infrastructure\nNorthwind Robotics\nBoston, MA (On-site)\nApplied 3d ago\nData Science Intern - Summer 2027\nGlobex Corporation\nNew York, NY (Hybrid)\nApplied 1w ago';
  const imp2 = await sp.evaluate(t => new Promise(res => chrome.runtime.sendMessage({ type: 'tracker.import', text: t, status: 'Applied' }, r => res(r))), li);
  const trk2 = await sw.evaluate(async () => ((await chrome.storage.local.get('tracker')).tracker || []).map(i => [i.company, i.title, i.status]));
  check(imp2.ok && imp2.result.added === 2 && trk2.some(x => x[0] === 'Northwind Robotics' && /Backend Infrastructure/.test(x[1]) && x[2] === 'Applied') && trk2.some(x => x[0] === 'Globex Corporation') && !trk2.some(x => /^(Boston|New York|Applied)/.test(x[0])), 'Import applied: a pasted LinkedIn "Applied" page becomes two clean entries (no location / status junk)', { imp2, junk: trk2.filter(x => /^(Boston|New York|Applied)/.test(x[0])) });
  const res = await sp.evaluate(([j, PORT]) => new Promise(res => chrome.storage.local.get('settings', d => chrome.storage.local.set({ jobsCache: { fetchedAt: Date.now(), items: j, newIds: [] }, autopilotQueue: [], settings: { ...(d.settings || {}), connection: 'local', ollamaUrl: `http://localhost:${PORT}`, autopilot: { enabled: true, maxOpen: 5, draftEssays: true, includeSignIn: true, allowUnclear: true, aiEligibility: true } } }, () => chrome.runtime.sendMessage({ type: 'autopilot.run' }, r => res(r))))), [jobs, PORT]);
  const q = await sp.evaluate(() => new Promise(res => chrome.storage.local.get('autopilotQueue', d => res(d.autopilotQueue))));
  const apTabs = ctx.pages().filter(p => /\/ap\d\.html/.test(p.url()));
  const vals = apTabs.length ? await apTabs[0].evaluate(() => ({ fn: document.getElementById('a1').value, em: document.getElementById('a3').value, essay: document.getElementById('a5').value })) : {};
  console.log('autopilot', JSON.stringify(res), JSON.stringify(q.map(x => [x.company, x.status, x.note])), JSON.stringify(vals));
  const cit = q.find(x => x.company === 'Citizen Corp');
  check(cit && cit.status === 'ineligible' && /citizen/i.test(cit.note), 'posting requiring U.S. citizenship skipped as not eligible (with the reason)');
  check(q.filter(x => x.status === 'ready').length === 5 && apTabs.length === 5, 'opened and filled exactly 5 eligible applications as tabs (max 5 open)');
  check(!q.some(x => x.company === 'Acme Co 3' || x.company === 'Acme Co 7') && !apTabs.some(p => /ap3\.html|ap7\.html/.test(p.url())), 'postings you already applied to (other link / other title / imported by name) are never opened again', q.map(x => x.company));
  check(vals.fn === 'Jordan' && /harvard/.test(vals.em || '') && vals.essay === 'OK', 'fields filled and essay drafted with the local model');
  const res2 = await sp.evaluate(() => new Promise(res => chrome.runtime.sendMessage({ type: 'autopilot.run' }, r => res(r))));
  check(res2.ok && res2.result.added === 0 && /5 applications are open/.test(res2.result.note || ''), 'with 5 open, the next run waits for you');
  await apTabs[0].close(); await new Promise(r => setTimeout(r, 800));
  const res3 = await sp.evaluate(() => new Promise(res => chrome.runtime.sendMessage({ type: 'autopilot.run' }, r => res(r))));
  check(res3.ok && res3.result.added === 1, 'closing one frees a slot and the next eligible posting is prepared');
  const tr = await sp.evaluate(() => new Promise(res => chrome.storage.local.get('tracker', d => res((d.tracker || []).find(t => t.company === 'Acme Co 2')))));
  check(tr && tr.status === 'Saved' && tr.source === 'autopilot', 'prepared application is in the tracker as Saved (not Applied — you submit it)');
  await sp.evaluate(() => new Promise(res => chrome.storage.local.get('settings', d => chrome.storage.local.set({ settings: { ...d.settings, connection: 'claudeai', autopilot: { enabled: false } }, autopilotQueue: [] }, res))));
  for (const p of ctx.pages().filter(p => /\/ap\d\.html/.test(p.url()))) await p.close();
  await sp.close();
}

// Learning from your edits: change what we filled / answer what we couldn't, press Next, then a new application reuses it
{
  const fillLearn = async () => {
    const pg = await ctx.newPage(); await pg.goto(`http://localhost:${PORT}/learn.html`); await pg.bringToFront(); await new Promise(r => setTimeout(r, 300));
    const pp = await ctx.newPage(); await pp.goto(`chrome-extension://${extId}/popup/popup.html`); await pp.waitForSelector('#scanBtn'); await new Promise(r => setTimeout(r, 400));
    await pp.click('.mode-btn[data-mode="tech"]'); await pp.click('#scanBtn');
    await pp.waitForFunction(() => /Filled \d+/.test(document.querySelector('#status').textContent), null, { timeout: 60000 });
    await pp.close(); return pg;
  };
  const p1 = await fillLearn();
  const first = await p1.evaluate(() => ({ rel: document.getElementById('rel').value, hear: document.getElementById('hear').value, web: document.getElementById('web').value }));
  await new Promise(r => setTimeout(r, 700));
  await p1.bringToFront();
  // (as you would: click each one, then choose or type)
  const touch = async id => { await p1.focus(id); await p1.keyboard.press('Shift'); };   // you tab into each one (a real key press)
  await touch('#rel'); await p1.selectOption('#rel', 'No'); await touch('#hear'); await p1.selectOption('#hear', 'Handshake');
  await touch('#web'); await p1.fill('#web', ''); await touch('#club'); await p1.fill('#club', 'Harvard African Students Association');
  await p1.click('#next'); await new Promise(r => setTimeout(r, 800));
  await p1.close();
  { const sp2 = await ctx.newPage(); await sp2.goto(`chrome-extension://${extId}/options/options.html`); const L = await sp2.evaluate(() => new Promise(r => chrome.storage.local.get('learned', d => r(Object.values(d.learned || {}).filter(e => /relocate|hear|website|club/i.test(e.label)).map(e => [e.label, e.value, e.optionText, e.corrects, e.blank, e.mode]))))); console.log('learned-after-p1', JSON.stringify(L)); await sp2.close(); }
  const p2 = await fillLearn();
  const second = await p2.evaluate(() => ({ rel: document.getElementById('rel').value, hear: document.getElementById('hear').value, web: document.getElementById('web').value, club: document.getElementById('club').value }));
  console.log('learning', JSON.stringify(first), JSON.stringify(second));
  check(first.rel === 'Yes' && first.web.length > 5, 'first application filled from the profile (relocate Yes, website)');
  check(second.rel === 'No', 'your correction of a rule answer (relocate Yes→No) is reused next time');
  check(second.hear === 'Handshake', 'your choice over the default answer (How did you hear → Handshake) is reused');
  check(second.web === '', 'a box you emptied stays empty next time');
  check(second.club === 'Harvard African Students Association', 'a question we could not answer, answered by you, is filled next time');
  await p2.close();
}

// Oleeo / tal.net: flat "Instance N" repeat blocks map to experiences 1 and 2 (not the current employer twice)
{
  const op = await ctx.newPage(); const badPat = []; op.on('console', m => { if (/not a valid regular expression/i.test(m.text())) badPat.push(m.text()); }); await op.goto(`http://localhost:${PORT}/oleeo.html`); await op.bringToFront(); await new Promise(r => setTimeout(r, 300));
  const pp = await ctx.newPage(); await pp.goto(`chrome-extension://${extId}/popup/popup.html`); await pp.waitForSelector('#scanBtn'); await new Promise(r => setTimeout(r, 400));
  await pp.click('.mode-btn[data-mode="finance"]'); await pp.click('#scanBtn');
  await pp.waitForFunction(() => /Filled \d+/.test(document.querySelector('#status').textContent), null, { timeout: 60000 });
  const r = await op.evaluate(() => ['e1', 't1', 'e2', 't2'].map(id => document.getElementById(id).value));
  const x = await op.evaluate(() => { const t = id => { const s = document.getElementById(id); return s.selectedIndex > 0 ? s.options[s.selectedIndex].text : ''; }; return { cur: t('cur1'), curW: document.getElementById('cur1').nextElementSibling.textContent, rl: document.getElementById('rl1').value, nat1: t('nat1'), nat2: t('nat2'), gs: t('gs'), ttl: t('ttl'), js: document.getElementById('js').value, lem: document.getElementById('lem').value, ms: (document.querySelector('input[name=ms]:checked') || {}).value || '' }; });
  console.log('oleeo', JSON.stringify(r), JSON.stringify(x));
  check(r[0] === 'The AI Lab' && r[2] && r[2] !== 'The AI Lab' && r[3] && r[3] !== r[1], 'tal.net "Instance 2" fields get the second experience');
  check(x.cur === 'Yes' && x.curW === 'Yes' && /not leaving/i.test(x.rl), 'select2 (hidden native select) filled and its widget updated; reason for leaving written for a current role');
  check(x.nat1 === 'Ghanaian' && x.nat2 === '' && x.gs === 'GPA out of 4' && x.ttl === 'Mr.', 'nationality (not "American"), no additional nationality, GPA scale out of 4, title Mr.');
  check(x.js === '' && x.lem === '', 'long prompt mentioning "Jane Street" left alone (no address); sign-in form left empty');
  check(x.ms === 'n', 'hidden radio with a separate <label for> answered (Masters: No)');
  const ph = await op.evaluate(() => document.getElementById('ph').value);
  check(/617/.test(ph) && !badPat.length, `phone with a pattern Chrome can't compile is filled without the "not a valid regular expression" error (${badPat.length})`);
  await pp.close(); await op.close();
}

// Workday "My Experience": 8 garbage parser blocks -> trimmed to the profile's experiences, each filled from its own entry; skills tags; education
{
  const wd = await ctx.newPage(); await wd.goto(`http://localhost:${PORT}/workday_exp.html`); await wd.bringToFront(); await new Promise(r => setTimeout(r, 300));
  const pp = await ctx.newPage(); await pp.goto(`chrome-extension://${extId}/popup/popup.html`); await pp.waitForSelector('#scanBtn'); await new Promise(r => setTimeout(r, 400));
  await pp.click('.mode-btn[data-mode="finance"]'); await pp.click('#scanBtn');
  await pp.waitForFunction(() => /Filled \d+/.test(document.querySelector('#status').textContent), null, { timeout: 90000 });
  const r = await wd.evaluate(() => ({
    groups: [...document.querySelectorAll('#groups .exp')].map(g => ({ h: g.querySelector('.hd').textContent, jt: g.querySelector('.jt').value, co: g.querySelector('.co').value, lo: g.querySelector('.lo').value, cur: g.querySelector('.cur').checked, dateModel: g.querySelector('.dw').model, sm: g.querySelector('.sm').value, sy: g.querySelector('.sy').value, em: g.querySelector('.em').value, ey: g.querySelector('.ey').value, rd: g.querySelector('.rd').value.slice(0, 30) })),
    school: (document.querySelector('[data-automation-id="formField-school"] [data-automation-id="selectedItem"]') || {}).textContent, fos: (document.querySelector('[data-automation-id="formField-fieldOfStudy"] [data-automation-id="selectedItem"]') || {}).textContent, src: (document.querySelector('[data-automation-id="formField-source"] [data-automation-id="selectedItem"]') || {}).textContent, deg: document.getElementById('deg').value, gpa: document.getElementById('gpa').value, fy: document.getElementById('fy').value, ly: document.getElementById('ly').value,
    pills: [...document.querySelectorAll('#pills [data-automation-id="selectedItem"]')].map(p => p.textContent)
  }));
  console.log(JSON.stringify(r, null, 1));
  const g = r.groups;
  check(g.length === 6, 'empty Work Experience section grown to the 6 finance-resume experiences');
  check(g[0] && g[0].jt === 'Go-to-Market Intern' && g[0].co === 'The AI Lab' && g[0].lo === 'Remote' && g[0].sm === '10' && g[0].sy === '2026' && g[0].dateModel === '10/2026' && g[0].cur === true && g[0].ey === '', 'block 1 = The AI Lab, current role, Oct 2026');
  check(g[2] && g[2].co === 'Jane Street' && g[2].em === '05' && g[2].ey === '2026', 'block 3 = Jane Street FOCUS, May 2026 – May 2026');
  check(g[5] && g[5].co === "Shepherd's Rod Foundation" && g[5].sy === '2023' && g[5].ey === '2024' && g[5].cur === false, 'block 6 = Shepherd\'s Rod, 2023–2024');
  check(g.every(x => x.rd.startsWith('• ')), 'role descriptions filled as bullets');
  check(r.src === 'LinkedIn', 'two-level How Did You Hear picker -> Job Board > LinkedIn');
  check(r.fos === 'Economics', 'Field of Study picker -> Economics (finance mode)');
  check(r.school === 'Harvard University' && /Bachelor of Arts/.test(r.deg) && r.gpa === '3.86' && r.fy === '2025' && r.ly === '2029', 'Workday education block filled');
  check(r.pills.length >= 6 && r.pills.includes('Microsoft Excel') && r.pills.includes('Microsoft Power Business Intelligence (PBI)') && !r.pills.includes('Tableau (Software)') && !r.pills.some(p => /SQL/.test(p)) && !r.pills.includes('Excel-DNA') && !r.pills.some(p => /mark-to-market/i.test(p)), `skills added as tags, minus the ones you took off at TD (${r.pills.length})`);
  // a site re-drawing the list with a pill missing is not you removing a skill: without a click or key press in the
  // skills list, Save and Continue learns nothing
  await wd.evaluate(() => { const x = [...document.querySelectorAll('#pills [data-automation-id="selectedItem"]')].find(p => p.textContent === 'Microsoft Excel'); x.style.display = 'none'; x.setAttribute('data-automation-id', 'gone'); });
  await wd.click('#saveNext'); await new Promise(r => setTimeout(r, 600));
  const lp0 = await pp.evaluate(() => new Promise(res => chrome.storage.local.get('profiles', d => res({ skip: d.profiles.finance.skillsSkip }))));
  check(!lp0.skip.includes('Excel'), 'a pill the site dropped (nobody touched the skills list) is not learned as a skill you removed', lp0.skip);
  await wd.evaluate(() => { const x = document.querySelector('#pills [data-automation-id="gone"]'); x.style.display = ''; x.setAttribute('data-automation-id', 'selectedItem'); });
  // learning: you remove a pill we added and add one yourself (a real click in the skills list), then Save and Continue
  await wd.click('#sk');
  await wd.evaluate(() => { const x = [...document.querySelectorAll('#pills [data-automation-id="selectedItem"]')].find(p => p.textContent === 'Microsoft Excel'); x.remove(); const p = document.createElement('span'); p.setAttribute('data-automation-id', 'selectedItem'); p.textContent = 'Bloomberg Terminal'; document.getElementById('pills').appendChild(p); });
  await wd.click('#saveNext'); await new Promise(r => setTimeout(r, 600));
  const lp = await pp.evaluate(() => new Promise(res => chrome.storage.local.get('profiles', d => res({ skip: d.profiles.finance.skillsSkip, skills: d.profiles.finance.skills }))));
  console.log('learned skills', JSON.stringify(lp.skip));
  check(lp.skip.includes('Excel') && lp.skip.includes('Tableau') && lp.skills.includes('Bloomberg Terminal'), 'removing a skill pill / adding your own is learned on Save and Continue');
  await pp.evaluate(() => new Promise(res => chrome.storage.local.get('profiles', d => { const f = d.profiles.finance; f.skillsSkip = f.skillsSkip.filter(x => x !== 'Excel'); f.skills = f.skills.filter(x => x !== 'Bloomberg Terminal'); chrome.storage.local.set({ profiles: d.profiles }, res); })));
  await pp.close(); await wd.close();
}

// On-page card (auto-detect like Simplify)
{
  const cardText = async pg => pg.evaluate(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot ? h.shadowRoot.textContent.replace(/\s+/g, ' ').trim() : ''; });
  const job = await ctx.newPage(); await job.goto(`http://localhost:${PORT}/`); await job.bringToFront();
  await job.waitForFunction(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot && /Autofill this page/.test(h.shadowRoot.textContent); }, null, { timeout: 15000 }).catch(() => {});
  const t1 = await cardText(job);
  console.log('card:', t1.slice(0, 160));
  check(/Autofill this page/.test(t1) && /Quantitative Trading|Virtu/.test(t1), 'card appears by itself on a job application with role/company');
  check(await job.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.wrap').dataset.mode) === 'finance', 'mode guessed from the job title (Quantitative Trading -> Finance)');
  await job.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go').click());
  await job.waitForFunction(() => /\d+ filled/.test(document.querySelector('[data-applypilot-ui]').shadowRoot.textContent), null, { timeout: 60000 });
  const filled = await job.evaluate(() => ({ email: document.getElementById('email').value, resume: (document.getElementById('resume').files[0] || {}).name, card: document.querySelector('[data-applypilot-ui]').shadowRoot.textContent.replace(/\s+/g, ' ') }));
  console.log('after card fill:', filled.card.slice(0, 200));
  check(filled.email === 'jellismarlowe@harvard.example.edu' && /Finance_Resume/.test(filled.resume || ''), 'one click on the card fills the page (finance resume attached)');
  check(/\d+ filled/.test(filled.card), 'card shows the fill summary');
  for (const [pagePath, name] of [['login.html', 'login page'], ['checkout.html', 'checkout page']]) {
    const pg = await ctx.newPage(); await pg.goto(`http://localhost:${PORT}/` + pagePath); await new Promise(r => setTimeout(r, 2500));
    check(!(await cardText(pg)), `no card on a ${name}`);
    await pg.close();
  }
  // a finance posting gets Finance mode automatically
  const wd = await ctx.newPage(); await wd.goto(`http://localhost:${PORT}/workday_a.html`);
  await wd.waitForFunction(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot && h.shadowRoot.querySelector('.wrap'); }, null, { timeout: 15000 }).catch(() => {});
  check(await wd.evaluate(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot.querySelector('.wrap').dataset.mode; }) === 'finance', 'Finance & Accounting posting opens in Finance mode');
  await wd.screenshot({ path: path.join(outDir, 'card-workday.png') });
  await job.close(); await wd.close();
}

// Greenhouse job-boards (react-select comboboxes that open only on mouseup, async School/Location, "Attach" file labels)
{
  // a blank School/Degree saved in the Tech profile must not hide the common ones
  const techBlank = await sw.evaluate(async () => { const { profiles } = await chrome.storage.local.get('profiles'); const before = { school: profiles.tech.school, degree: profiles.tech.degree }; profiles.tech.school = ''; profiles.tech.degree = ''; await chrome.storage.local.set({ profiles }); return before; });
  const gh = await ctx.newPage(); await gh.goto(`http://localhost:${PORT}/greenhouse.html`); await gh.bringToFront(); await new Promise(r => setTimeout(r, 300));
  const pp = await ctx.newPage(); await pp.goto(`chrome-extension://${extId}/popup/popup.html`); await pp.waitForSelector('#scanBtn'); await new Promise(r => setTimeout(r, 400));
  await pp.click('.mode-btn[data-mode="tech"]'); await pp.click('#scanBtn');
  await pp.waitForFunction(() => /Filled \d+/.test(document.querySelector('#status').textContent), null, { timeout: 120000 });
  console.log('greenhouse status:', await pp.textContent('#status'));
  const r = await gh.evaluate(() => ({ rs: window.__rs, phone: document.getElementById('phone').value, year: document.getElementById('end-year--0').value, syear: document.getElementById('start-year--0').value, li: document.getElementById('question_1').value, resume: (document.getElementById('resume').files[0] || {}).name, cl: (document.getElementById('cover_letter').files[0] || {}).name, first: document.getElementById('first_name').value }));
  console.log(JSON.stringify(r, null, 1));
  const s = r.rs || {};
  check(s.country === 'United States +1', 'Greenhouse Country combobox -> United States');
  check(s['candidate-location'] === 'Cambridge, Massachusetts, United States', 'async Location (City) -> Cambridge, Massachusetts');
  check(s['school--0'] === 'Harvard University' && s['degree--0'] === "Bachelor's Degree" && s['end-month--0'] === 'May' && r.year === '2029', 'education: school, degree, end month/year');
  check(s['discipline--0'] === 'Computer Science' || s['discipline--0'] === 'Economics', 'discipline picked');
  check(s['start-month--0'] === 'August' && r.syear === '2025', 'education start month/year = when you started at Harvard (Aug 2025), not your internship start');
  check(s.question_9 === "Bachelor's", '"What degree are you currently pursuing?" -> Bachelor\'s');
  check(s.question_10 === 'No', '"Have you applied to Sony before?" -> No (not in the tracker yet)', s.question_10);
  await sw.evaluate(async b => { const { profiles } = await chrome.storage.local.get('profiles'); Object.assign(profiles.tech, b); for (const k of Object.keys(b)) if (b[k] === undefined) delete profiles.tech[k]; await chrome.storage.local.set({ profiles }); }, techBlank);
  check(s.question_2 === 'Yes' && s.question_3 === 'Yes' && s.question_4 === 'No' && s.question_5 === 'No' && s.question_6 === 'Yes', 'yes/no questions (enrolled, grad window, ex-employee, relatives, certify)');
  check(/decline|don't wish/i.test(s['4024662004'] || '') && /decline/i.test(s['4024668004'] || ''), 'EEO comboboxes declined');
  check(/Tech_Resume|Resume/i.test(r.resume || '') && !!r.cl && r.cl !== r.resume, 'resume and cover letter attached to the right "Attach" inputs');
  check(r.first === 'Jordan' && /linkedin\.com/.test(r.li) && r.phone.replace(/\D/g, '').endsWith('6175550142'), 'text fields');
  await gh.click('#submitBtn'); await new Promise(r => setTimeout(r, 1500));
  const trk = await sw.evaluate(async () => (await chrome.storage.local.get('tracker')).tracker || []);
  const sony = trk.find(i => /Sony/.test(i.company));
  console.log('tracker after submit:', JSON.stringify(trk.map(i => [i.company, i.title, i.status, i.source])));
  check(sony && sony.status === 'Applied' && sony.source === 'auto' && /Software Development Engineer in Test/.test(sony.title), 'pressing Submit logs the application as Applied in the tracker');
  await gh.screenshot({ path: path.join(outDir, 'greenhouse.png'), fullPage: true });
  await pp.close(); await gh.close();
}

// iCIMS-style: the application form lives inside an iframe — the card sits on the top page, the fill reaches the frame
// (same origin, and cross-origin like careers.acme.com embedding acme.icims.com: localhost page, 127.0.0.1 frame)
for (const [fixture, how] of [['iframe.html', 'same-origin'], ['iframe_x.html', 'cross-origin']]) {
  const fr = await ctx.newPage(); await fr.goto(`http://localhost:${PORT}/` + fixture); await fr.bringToFront();
  const cardUp = await fr.waitForFunction(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot && h.shadowRoot.querySelector('.go'); }, null, { timeout: 15000 }).then(() => true).catch(() => false);
  check(cardUp, `form inside a ${how} iframe: the card appears on the top page with Autofill`);
  if (cardUp) {
    await fr.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go').click());
    await fr.waitForFunction(() => /\d+ filled/.test(document.querySelector('[data-applypilot-ui]').shadowRoot.textContent), null, { timeout: 90000 }).catch(() => {});
    const inner = fr.frames().find(f => /form\.html/.test(f.url()));
    const F = inner ? await inner.evaluate(() => ({ first: document.getElementById('first_name').value, email: document.getElementById('email').value })) : {};
    const card = await fr.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.textContent);
    console.log(`iframe fill (${how}):`, JSON.stringify(F), (card.match(/\d+ filled/) || [''])[0]);
    check(F.first === 'Jordan' && /harvard/.test(F.email || '') && /\d+ filled/.test(card) && !/\b0 filled/.test(card), `fields inside the ${how} iframe are filled and counted on the card`);
  }
  await fr.close();
}

// Web-component forms (SmartRecruiters oneclick-ui, SAP SuccessFactors ui5): inputs inside shadow roots, labels inside the
// shadow root / on the host attribute / in the light DOM next to the host; the page's model listens on the hosts only
{
  const wc = await ctx.newPage(); await wc.goto(`http://localhost:${PORT}/webcomp.html`); await wc.bringToFront();
  const cardUp = await wc.waitForFunction(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot && h.shadowRoot.querySelector('.go'); }, null, { timeout: 15000 }).then(() => true).catch(() => false);
  check(cardUp, 'web-component form (inputs in shadow roots): the card appears with Autofill');
  if (cardUp) {
    await wc.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go').click());
    await wc.waitForFunction(() => /\d+ filled|Could not fill/.test(document.querySelector('[data-applypilot-ui]').shadowRoot.textContent), null, { timeout: 90000 }).catch(() => {});
  }
  const W = await wc.evaluate(() => { const v = id => { const h = document.getElementById(id); const i = h.shadowRoot.querySelector('input,select'); return i.value; }; return { dom: { fn: v('fn'), ln: v('ln'), em: v('em'), ph: v('ph'), au: v('au'), li: v('li') }, model: window.__model }; });
  console.log('web components:', JSON.stringify(W));
  check(W.dom.fn === 'Jordan' && W.dom.ln === 'Ellis-Marlowe', 'labels inside the shadow root / from the host attribute are read (first and last name)', W.dom);
  check(/harvard/.test(W.dom.em) && W.dom.ph.replace(/\D/g, '').endsWith('6175550142'), 'a <label for> in the light DOM next to the component labels its shadow input (email, phone)', W.dom);
  check(W.dom.au === 'Yes' && /linkedin\.com/.test(W.dom.li), 'select inside a shadow root (work authorization) and LinkedIn', W.dom);
  check(W.model.firstName === 'Jordan' && /harvard/.test(W.model.email || '') && W.model.workAuth === 'Yes', 'the page\'s own model (listening on the hosts) received the values — events cross the shadow boundary like real typing', W.model);
  await wc.close();
}

// A page that never stops changing (live-chat clock every 250 ms, rotating banner every 400 ms): the card used to wait
// for a quiet moment that never came, so it never showed and the next step never filled itself
{
  const tk = await ctx.newPage(); const t0 = Date.now(); await tk.goto(`http://localhost:${PORT}/ticker.html`); await tk.bringToFront();
  const up = await tk.waitForFunction(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot && h.shadowRoot.querySelector('.go'); }, null, { timeout: 12000 }).then(() => true).catch(() => false);
  const upMs = Date.now() - t0;
  check(up && upMs < 8000, 'constantly-changing page: the card still appears (within a few seconds)', { up, upMs });
  if (up) {
    await tk.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go').click());
    const t1 = Date.now();
    await tk.waitForFunction(() => /\d+ filled|Could not fill/.test(document.querySelector('[data-applypilot-ui]').shadowRoot.textContent), null, { timeout: 60000 }).catch(() => {});
    const fillMs = Date.now() - t1;
    const S1 = await tk.evaluate(() => ({ first: first_name.value, email: email.value, resume: (resume.files[0] || {}).name }));
    check(S1.first === 'Jordan' && /harvard/.test(S1.email) && /\.pdf$/i.test(S1.resume || ''), 'constantly-changing page: step 1 fills (with the resume)', S1);
    check(fillMs < 15000, 'constantly-changing page: waits ignore the background churn (fill under 15 s, not every wait to its limit)', { fillMs });
    await tk.click('#next');
    const s2 = await tk.waitForFunction(() => document.getElementById('auth') && document.getElementById('auth').value && document.getElementById('school').value, null, { timeout: 20000 }).then(() => true).catch(() => false);
    const S2 = await tk.evaluate(() => ({ auth: (document.getElementById('auth') || {}).value, school: (document.getElementById('school') || {}).value, degree: (document.getElementById('degree') || {}).value }));
    check(s2 && S2.auth === 'Yes' && /harvard/i.test(S2.school) && /bachelor/i.test(S2.degree), 'constantly-changing page: the next step fills itself (continuous autofill)', S2);
  }
  await tk.close();
}

// Google Careers applications live on www.google.com, which is otherwise a "never show the card" site (no real network:
// the requests are answered by the test)
{
  const gform = fs.readFileSync(path.join(root, 'test', 'greenhouse.html'), 'utf8');
  await ctx.route('https://www.google.com/**', route => { const u = route.request().url(); if (/\/about\/careers\/|\/search\?/.test(u)) route.fulfill({ status: 200, contentType: 'text/html', body: gform }); else route.fulfill({ status: 404, body: '' }); });
  const cardOn = async url => { const pg = await ctx.newPage(); await pg.goto(url); await pg.bringToFront(); const up = await pg.waitForFunction(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot && h.shadowRoot.querySelector('.go'); }, null, { timeout: 7000 }).then(() => true).catch(() => false); await pg.close(); return up; };
  check(await cardOn('https://www.google.com/about/careers/applications/apply/12345/form'), 'Google Careers application (www.google.com/about/careers): the card appears');
  check(!(await cardOn('https://www.google.com/search?q=software+engineer+intern')), 'any other google.com page: still no card');
  await ctx.unroute('https://www.google.com/**');
}

// Google Forms application (docs.google.com/forms): questions labelled only by aria-labelledby, multiple choice made of
// div[role=radio] whose text is outside them, a dropdown that is a collapsed listbox with a popup layer
{
  const html = fs.readFileSync(path.join(root, 'test', 'gform.html'), 'utf8');
  await ctx.route('https://docs.google.com/**', route => /\/forms\//.test(route.request().url()) ? route.fulfill({ status: 200, contentType: 'text/html', body: html }) : route.fulfill({ status: 404, body: '' }));
  const gf = await ctx.newPage(); await gf.goto('https://docs.google.com/forms/d/e/1FAIpQLSfakeKestrel/viewform'); await gf.bringToFront();
  const up = await gf.waitForFunction(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot && h.shadowRoot.querySelector('.go'); }, null, { timeout: 10000 }).then(() => true).catch(() => false);
  check(up, 'Google Forms application: the card appears (other google.com pages are never watched)');
  if (up) {
    const head = await gf.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.wrap').innerText.replace(/\s+/g, ' '));
    check(/Kestrel Robotics/.test(head) && !/Google Docs|\bdocs\b/i.test(head), 'Google Forms: the employer comes from the form\'s own text ("interning at Kestrel Robotics"), not "Google Docs"', head.slice(0, 160));
    await gf.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go').click());
    await gf.waitForFunction(() => /\d+ filled|Could not fill/.test(document.querySelector('[data-applypilot-ui]').shadowRoot.textContent), null, { timeout: 60000 }).catch(() => {});
  }
  const A = await gf.evaluate(() => window.__answers());
  console.log('google form:', JSON.stringify(A));
  check(A['entry.1001'] === 'Jordan Ellis-Marlowe' && /harvard/.test(A['entry.1002'] || '') && /harvard/i.test(A['entry.1004'] || '') && /linkedin\.com/.test(A['entry.1010'] || ''), 'Google Forms: short answers labelled by aria-labelledby (name, email, university, LinkedIn)', A);
  check(A['entry.1006'] === '2029' && A['entry.1007'] === 'Yes' && A['entry.1008'] === 'Yes', 'Google Forms: multiple choice made of div[role=radio] (text only in aria-label): graduation year, work authorization, sponsorship', A);
  // (this exact question was answered "Handshake" by hand in the learning test above, so the learned answer wins)
  check(A['entry.1009'] === 'Handshake', 'Google Forms: dropdown built as a collapsed listbox (options in a popup layer) — your learned answer', A);
  check(!A['entry.1013'] && !(await gf.evaluate(() => !!window.__submitted)), 'Google Forms: the essay is left for you and nothing is submitted', A);
  await gf.close(); await ctx.unroute('https://docs.google.com/**');
}

// The REAL widget libraries job sites are built with (test/widgets.html, bundled from test/widgets-src/app.jsx):
// react-select 5 (Greenhouse/Lever), Radix Select / RadioGroup / Checkbox (shadcn), MUI 6 Autocomplete / TextField /
// Select, Headless UI 2 Listbox / Combobox — checked through each component's own React state, not just the DOM
{
  const wz = await ctx.newPage(); await wz.goto(`http://localhost:${PORT}/widgets.html`); await wz.bringToFront();
  const up = await wz.waitForFunction(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot && h.shadowRoot.querySelector('.go'); }, null, { timeout: 15000 }).then(() => true).catch(() => false);
  check(up, 'real-widget form: the card appears');
  if (up) {
    await wz.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go').click());
    await wz.waitForFunction(() => /\d+ filled|Could not fill/.test(document.querySelector('[data-applypilot-ui]').shadowRoot.textContent), null, { timeout: 90000 }).catch(() => {});
  }
  const W = await wz.evaluate(() => window.__model);
  const card = await wz.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.wrap').innerText.replace(/\s+/g, ' '));
  console.log('widgets:', JSON.stringify(W), '|', (card.match(/\d+ filled[^A-Z]*/) || [''])[0]);
  check(W.first_name === 'Jordan' && /harvard/.test(W.email || '') && /6175550142$/.test(String(W.phone || '').replace(/\D/g, '')), 'React controlled inputs: the component state has the values', W);
  check(W.school === 'Harvard University' && W.degree === "Bachelor's Degree" && W.sponsor === 'Yes', 'react-select (school, degree, sponsorship)', W);
  check(W.gradyear === '2029' && W.auth === 'Yes' && JSON.stringify(W.langs) === '["Python","Java"]' && W.sms === undefined, 'Radix Select (graduation year), RadioGroup (work authorization), Checkbox list (Python, Java) — SMS opt-in untouched', W);
  check(W.country === 'United States' && /linkedin\.com/.test(W.linkedin || '') && W.hear === 'LinkedIn', 'MUI Autocomplete (country), TextField (LinkedIn), Select (how did you hear — opens on mousedown)', W);
  check(W.gradmonth === 'May' && /computer science/i.test(W.major || ''), 'Headless UI Listbox (graduation month) and Combobox (major)', W);
  check(W.mobile === '+16175550142' && W.phone2 === '16175550142', 'phone pickers preset to the UK (react-phone-number-input, react-phone-input-2) end up with your US number, not +44 617…', { mobile: W.mobile, phone2: W.phone2 });
  const D = await wz.evaluate(() => ({ grad: document.getElementById('graddate').value, start: document.getElementById('startdate').value, calendarOpen: !!document.querySelector('.react-datepicker') }));
  check(W.graddate === '2029-05-01' && D.grad === '05/01/2029' && !D.calendarOpen, 'react-datepicker (MM/DD/YYYY): May 2029 typed as 05/01/2029, and its calendar is closed again (its day cells are never taken for a dropdown\'s options)', { model: W.graddate, D });
  check(W.startdate === '2028-06-01' && D.start === '06/01/2028', 'MUI X DatePicker: the date is in the box and in its state (it used to stay empty while the fill said filled)', { model: W.startdate, D });
  check(!/kept|replaced/.test(card), 'placeholders ("Select a year", "Choose a month", MUI\'s zero-width space) are read as empty — nothing "kept" or "replaced"', card.slice(0, 200));
  await wz.close();
}

// Phone boxes with a country-flag picker (the real intl-tel-input 29): when the picker is preset to another country (UK),
// a bare 617-555-0142 became +44 617 555 0142 — a different, still "valid" number. The number now goes in with +1.
{
  const ph = await ctx.newPage(); await ph.goto(`http://localhost:${PORT}/phone.html`); await ph.bringToFront();
  const up = await ph.waitForFunction(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot && h.shadowRoot.querySelector('.go'); }, null, { timeout: 15000 }).then(() => true).catch(() => false);
  check(up, 'intl-tel-input form: the card appears');
  if (up) {
    await ph.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go').click());
    await ph.waitForFunction(() => /\d+ filled|Could not fill/.test(document.querySelector('[data-applypilot-ui]').shadowRoot.textContent), null, { timeout: 60000 }).catch(() => {});
  }
  const P = await ph.evaluate(() => window.__phones());
  console.log('phones:', JSON.stringify(P));
  check(Object.values(P).every(x => x.number === '+16175550142' && x.valid && x.country === 'us'), 'intl-tel-input (US preset, UK preset, UK with separate dial code, strict mode): every number is +1 617-555-0142 and valid', P);
  await ph.close();
}

// Radix / shadcn-style controls: RadioGroup items and Checkboxes are EMPTY buttons (role=radio / role=checkbox) named by
// a <label for> beside them; checkbox state lives only in aria-checked. Also: an SMS opt-in phrased "I agree to receive
// text messages…" right after another question is left unticked (it used to take that question's "Yes").
{
  const rx = await ctx.newPage(); await rx.goto(`http://localhost:${PORT}/radix.html`); await rx.bringToFront();
  const up = await rx.waitForFunction(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot && h.shadowRoot.querySelector('.go'); }, null, { timeout: 15000 }).then(() => true).catch(() => false);
  check(up, 'Radix-style form: the card appears');
  if (up) {
    await rx.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go').click());
    await rx.waitForFunction(() => /\d+ filled|Could not fill/.test(document.querySelector('[data-applypilot-ui]').shadowRoot.textContent), null, { timeout: 60000 }).catch(() => {});
  }
  const R = await rx.evaluate(() => ({ ...window.__model, smsBox: document.getElementById('sms').getAttribute('aria-checked') }));
  console.log('radix:', JSON.stringify(R));
  check(R.auth === 'yes' && R.sponsor === 'yes' && R.onsite === 'Yes', 'empty button[role=radio] items named by <label for>: work authorization, sponsorship, on-site', R);
  check(JSON.stringify(R.langs) === '["Python","Java"]', 'button[role=checkbox] group "Which programming languages have you used?": the ones on your resume (Python, Java — not Rust, Go)', R.langs);
  check(R.smsBox === 'false' && !R.sms, '"I agree to receive text messages…" (an SMS opt-in after another question) is left unticked', R);
  await rx.close();
}

// Forms built with the other component libraries and platforms career sites use (test/libs/*.html are bundled from
// test/widgets-src/libs/; the rest are hand-written in each platform's real markup). Each check reads the page's own state —
// antd's form store, Vue's v-model, a web component's value, an editor's document — not just what the DOM shows.
async function autofillPage(url, read = 'window.__model') {
  const pg = await ctx.newPage(); await pg.goto(`http://localhost:${PORT}/` + url); await pg.bringToFront();
  const up = await pg.waitForFunction(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot && h.shadowRoot.querySelector('.go'); }, null, { timeout: 15000 }).then(() => true).catch(() => false);
  if (up) {
    await pg.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go').click());
    await pg.waitForFunction(() => /\d+ filled|Could not fill/.test(document.querySelector('[data-applypilot-ui]').shadowRoot.textContent), null, { timeout: 90000 }).catch(() => {});
    await new Promise(r => setTimeout(r, 600));
  }
  const card = up ? await pg.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.wrap').innerText.replace(/\s+/g, ' ')) : '';
  return { pg, up, card, data: (await pg.evaluate(read)) || {} };
}
const has = (list, want, not = []) => Array.isArray(list) && want.every(w => list.includes(w)) && !not.some(n => list.includes(n));
{
  const { pg, up, data: A } = await autofillPage('libs/antd.html');
  console.log('antd:', JSON.stringify(A));
  check(up && A.first_name === 'Jordan' && A.last_name === 'Ellis-Marlowe' && /harvard/.test(A.email || '') && A.gpa === 3.86, 'Ant Design: inputs and InputNumber (GPA 3.86) in antd\'s own form store', A);
  check(A.school === 'Harvard University' && A.degree === "Bachelor's Degree" && A.city === 'Cambridge, MA', 'Ant Design Select (searchable school, degree) and AutoComplete (city → the "Cambridge, MA" suggestion) — their real options sit next to a 0×0 screen-reader list', A);
  check(has(A.langs, ['Python', 'Java', 'C++'], ['Go', 'Rust']), 'Ant Design multiple Select: every language on your resume, and C# / C never taken for C++', A.langs);
  check(A.grad === '2029-05-01' && A.start === '2028-06-01', 'Ant Design DatePickers (a month picker and a date picker) take the date in their own format — "May 2029" used to be thrown away on blur', { grad: A.grad, start: A.start });
  check(A.auth === 'Yes' && A.sponsor === 'Yes' && A.relocate === true, 'Ant Design radio buttons, radios and checkbox', A);
  await pg.close();
}
{
  const { pg, up, data: A } = await autofillPage('libs/fluent.html');
  console.log('fluent:', JSON.stringify(A));
  check(up && A.name === 'Jordan Ellis-Marlowe' && /linkedin\.com/.test(A.linkedin || '') && A.hear === 'LinkedIn' && A.country === 'United States' && A.gradyear === '2029' && A.adult === 'Yes' && A.enrolled === 'Yes' && A.relocate === true, 'Fluent UI v9 (Microsoft): Input, Dropdown, Combobox, RadioGroup, Checkbox — through Fluent\'s own callbacks', A);
  await pg.close();
}
{
  const { pg, up, data: A } = await autofillPage('libs/mantine.html');
  console.log('mantine:', JSON.stringify(A));
  check(up && A.preferred === 'Jo' && A.gradyear === '2029' && A.edu === 'Some college' && A.location === 'Cambridge, MA' && A.sponsor === 'Yes' && A.gpa === 3.86 && A.start === '2028-06-01', 'Mantine: searchable Select (its search used to be wiped by our blur), Select, Autocomplete ("Cambridge, MA"), Radio, NumberInput, DateInput', A);
  check(has(A.tools, ['Python', 'SQL'], ['Kubernetes', 'Haskell']) && A.marketing !== true, 'Mantine MultiSelect "Which of these tools have you used?": the ones on your resume; the marketing-email box stays unticked', A);
  await pg.close();
}
{
  const { pg, up, data: A } = await autofillPage('libs/rac.html');
  console.log('react-aria:', JSON.stringify(A));
  check(up && A.gradmonth === 'May' && /computer science/i.test(A.major || '') && A.auth === 'Yes' && A.relocate === true && /jordan-ellis-marlowe/.test(A.website || ''), 'React Aria Components: Select, ComboBox, RadioGroup, Checkbox (its ▾ button and hidden <select> are not extra fields)', A);
  check(A.start === '2028-06-01', 'React Aria DatePicker: month / day / year typed into its three spinbuttons (the "mm dd yyyy" placeholders used to count as "kept")', A.start);
  await pg.close();
}
{
  const { pg, up, data: A } = await autofillPage('libs/element.html');
  console.log('element-plus:', JSON.stringify(A));
  check(up && A.first === 'Jordan' && A.school === 'Harvard University' && A.degree === "Bachelor's" && A.auth === 'Yes' && A.sponsor === 'Yes' && A.gpa === 3.86 && A.agree === true, 'Vue 3 + Element Plus: el-input, el-select (filterable and plain), el-radio / el-radio-button, el-input-number, el-checkbox — in Vue\'s v-model', A);
  check(has(A.tools, ['Python', 'SQL'], ['Terraform']) && has(A.langs, ['Python', 'Java'], ['Rust', 'Go']), 'Element Plus multiple el-select and el-checkbox-group: the ones on your resume', { tools: A.tools, langs: A.langs });
  check(A.grad === '2029-05' && A.start === '2028-06-01', 'Element Plus date pickers are typed dates — not dropdowns (a calendar day used to be clicked: 2026-11-01)', { grad: A.grad, start: A.start });
  await pg.close();
}
{
  const { pg, up, data: A } = await autofillPage('libs/vuetify.html');
  console.log('vuetify:', JSON.stringify(A));
  check(up && A.name === 'Jordan Ellis-Marlowe' && A.gradyear === '2029' && A.school === 'Harvard University' && has(A.tools, ['Python', 'SQL'], ['Looker']) && A.auth === 'Yes' && A.relocate === true, 'Vue 3 + Vuetify: v-text-field, v-select, v-autocomplete, multiple v-select, v-radio-group, v-checkbox (its v-field wrapper is not a second field)', A);
  await pg.close();
}
{
  const { pg, up, data: A } = await autofillPage('libs/shoelace.html');
  console.log('shoelace:', JSON.stringify(A));
  check(up && A.first === 'Jordan' && A.last === 'Ellis-Marlowe' && /harvard/.test(A.email || '') && A.degree === 'ba' && A.year === 'so', 'Shoelace web components (shadow DOM): sl-input, sl-select (Bachelor of Arts, Sophomore)', A);
  check(A.auth === 'yes' && A.sponsor === 'yes' && A.relocate === true, 'sl-radio-group questions read from their label attribute; sl-checkbox named by its slotted text', A);
  await pg.close();
}
{
  const { pg, up, data: A } = await autofillPage('libs/ui5.html');
  console.log('ui5:', JSON.stringify(A));
  check(up && A.first === 'Jordan' && A.phone === '617-555-0142' && A.country === 'United States' && A.degree === "Bachelor's Degree" && A.auth === 'Yes' && A.relocate === true, 'SAP UI5 Web Components: ui5-input, ui5-combobox, ui5-select (options with slotted text), ui5-radio-button, ui5-checkbox', A);
  check(A.grad === '05/01/2029', 'ui5-date-picker (MM/dd/yyyy) gets a date it accepts, not "May 2029"', A.grad);
  await pg.close();
}
{
  const { pg, up, data: A } = await autofillPage('libs/richtext.html');
  console.log('richtext:', JSON.stringify({ ...A, cover: (A.cover || '').slice(0, 60) }));
  check(up && /^Dear .*Lumen Robotics/.test(A.cover || '') && A.first_name === 'Jordan', 'cover letter typed into a Quill editor reaches Quill\'s own document', (A.cover || '').slice(0, 80));
  check(!A.info, 'a Trix editor (contenteditable="") is found and left alone when there is nothing to put in it', A.info);
  await pg.close();
}
{
  const { pg, up, card, data: A } = await autofillPage('jotform.html', 'window.__answers()');
  console.log('jotform:', JSON.stringify(A));
  check(up && /Fill my details|Fill again/.test(card) && A.first === 'Jordan' && A.last === 'Ellis-Marlowe' && /harvard/.test(A.email), 'Jotform (a club form → "Fill my details"): Name split into First / Last by the sub-labels under the boxes', { card: card.slice(0, 80), A });
  check(A.area === '617' && A.local === '555-0142', 'Jotform phone in two boxes: area code 617 + number 555-0142', A);
  check(A.street === '12 Example Street' && A.street2 === 'Room 204' && A.city === 'Cambridge' && A.state === 'Massachusetts' && A.zip === '02138', 'Jotform address (section-prefixed autocomplete tokens): street, line 2, city, state, zip', A);
  check(A.classYear === '2029' && /computer science/i.test(A.major) && A.grad === '05-01-2029' && !A.built && !A.subteams.length && !A.why, 'class year, concentration, MM-DD-YYYY date; the club\'s own questions are left to you', A);
  await pg.close();
}
{
  const { pg, up, card, data: A } = await autofillPage('msforms.html', 'window.__answers()');
  console.log('msforms:', JSON.stringify(A));
  check(up && /Fill my details|Fill again/.test(card) && A.name === 'Jordan Ellis-Marlowe' && /harvard/.test(A.email) && A.year === '2029' && /computer science/i.test(A.major), 'Microsoft Forms style: numbered question headings via aria-labelledby, a Fluent dropdown in a separate layer', A);
  check(A.grad === '5/1/2029' && !A.shirt && !A.diet, 'a "M/d/yyyy" date gets 5/1/2029; T-shirt size and dietary questions are left to you', A);
  await pg.close();
}
{
  const { pg, up, data: A } = await autofillPage('taleo.html', 'window.__answers()');
  console.log('taleo:', JSON.stringify(A));
  check(up && A.first === 'Jordan' && A.last === 'Ellis-Marlowe' && A.phone === '617-555-0142' && A.address === '12 Example Street' && A.country === 'United States' && A.state === 'Massachusetts' && A.zip === '02138', 'Taleo (table layout, JSF ids): personal information and the Country / State lists', A);
  check(A.school === 'Harvard University' && /economics/i.test(A.program) && /computer science/i.test(A.program) && A.level === "Bachelor's Degree" && A.gradMonth === 'May' && A.gradYear === '2029', 'Taleo education: "Program" is the major; Graduation Date as separate Month (May) and Year (2029) lists', A);
  check(A.auth === 'Yes' && A.sponsor === 'Yes' && A.employed === 'No' && !A.continued, 'Taleo prescreening radios whose question sits in a table row above them (they used to be named "et ef content ftf gp q1"); Save and Continue is left to you', A);
  await pg.close();
}
{
  // LinkedIn Easy Apply: Autofill the first step, press Next yourself — the next step fills itself; Review is never submitted
  const { pg, up, card, data: A } = await autofillPage('linkedin.html', 'window.__answers()');
  const short = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k.replace(/^.*,/, '').replace(/\)$/, ''), v]));
  const a1 = short(A);
  console.log('linkedin 1:', JSON.stringify(a1));
  check(up && a1.firstName === 'Jordan' && a1['phoneNumber-country'] === 'United States (+1)' && a1['phoneNumber-nationalNumber'] === '617-555-0142' && a1['multipleChoice-email'] === 'jellismarlowe@harvard.example.edu', 'LinkedIn Easy Apply step 1: phone country, phone, the email to use ("Select an option" is not an answer)', a1);
  check(/Northwind Capital/.test(card) && !/^\s*Prism.*\bLinkedIn\b/.test(card.slice(0, 120)), 'the employer is read from "Role | Northwind Capital | LinkedIn", not "LinkedIn"', card.slice(0, 120));
  await pg.click('#next');
  await pg.waitForFunction(() => { const a = window.__answers(); return a.auth && a.cityPicked; }, null, { timeout: 25000 }).catch(() => {});
  const a2 = short(await pg.evaluate(() => window.__answers()));
  console.log('linkedin 2:', JSON.stringify(a2));
  check(a2.step === 1 && /^\d+$/.test(a2['numeric-python'] || '') && a2.auth === 'Yes' && a2.sponsor === 'Yes' && a2['multipleChoice-english'] === 'Native or bilingual' && a2.cityPicked === 'Cambridge, Massachusetts, United States', 'LinkedIn step 2 (only questions, no name or email) fills itself after you press Next: years with Python, authorization, sponsorship, English, the City suggestion', a2);
  await pg.click('#next'); await new Promise(r => setTimeout(r, 2500));
  check(await pg.evaluate(() => window.__answers().step === 2 && !window.__submitted), 'LinkedIn Review: Submit application is left to you');
  await pg.close();
}
{
  const { pg, up, data: A } = await autofillPage('libs/angular.html');
  console.log('angular:', JSON.stringify(A));
  check(up && A.first === 'Jordan' && A.phone === '617-555-0142' && A.school === 'Harvard University' && A.degree === "Bachelor's Degree" && A.gradyear === '2029' && A.auth === 'Yes' && A.sponsor === 'Yes' && A.relocate === true, 'Angular Material: matInput, mat-autocomplete, mat-select, mat-radio-group, mat-checkbox — in Angular\'s reactive form', A);
  check(has(A.langs, ['Python', 'Java', 'C++'], ['Go', 'Rust']) && A.start === '2028-06-01', 'Angular Material multiple mat-select (every language on your resume) and mat-datepicker (MM/DD/YYYY)', { langs: A.langs, start: A.start });
  await pg.close();
}
{
  const { pg, up, data: A } = await autofillPage('libs/masks.html', 'window.__read()');
  console.log('masks:', JSON.stringify(A));
  check(up && A.mobile === '6175550142' && A.phone2 === '6175550142', 'masked phones: IMask "(000) 000-0000" and Cleave.js keep all ten digits', A);
  check(A.home === '6175550142' && A.homeComplete === true, 'Inputmask "+1 (999) 999-9999" (it replaces the box\'s own value property): typed key by key — it used to keep only "6"', A);
  check(A.grad === '05/2029' && A.start === '06/01/2028' && A.avail === '06/01/2028' && A.availComplete === true, 'masked dates: IMask MM/YYYY, Cleave MM/DD/YYYY, and an Inputmask date with no visible format (it used to get "20/27/0000")', A);
  await pg.close();
}
{
  const { pg, up, data: A } = await autofillPage('libs/uploads.html', 'window.__files()');
  console.log('uploads:', JSON.stringify(A));
  check(up && A.resume.length === 1 && /Resume\.pdf$/.test(A.resume[0]), 'FilePond (it replaces the file box with its own): your resume', A.resume);
  check(A.cover.length === 1 && /\.docx$/.test(A.cover[0]), 'Dropzone.js (its file box hides at the end of <body>): the cover letter goes to the "Cover Letter" zone', A.cover);
  check(A.transcript.length === 1 && /Transcript\.pdf$/.test(A.transcript[0]) && !A.sample.length, 'Uppy Dashboard: your transcript (not the resume — the FilePond file name above it used to make it look like a resume field); react-dropzone "Writing sample" left empty', A);
  await pg.close();
}
{
  const { pg, up, data: A } = await autofillPage('gform_types.html', 'window.__answers()');
  console.log('gform types:', JSON.stringify(A));
  check(up && A.name === 'Jordan Ellis-Marlowe' && A.grad === '2029-05-01' && A.sponsor === 'Yes' && A.gpa === '3.86', 'Google Forms: a Date question (<input type=date>), short answers and a yes/no', A);
  check(A.heard === '__other_option__' && A.other === 'LinkedIn', 'Google Forms "How did you hear?" without your answer among the choices: Other: LinkedIn', { heard: A.heard, other: A.other });
  check(!A.scale && !A.grid && !A.time, 'a linear scale, a checkbox grid and a time question are left to you', A);
  await pg.close();
}
{
  // a Typeform: one question on screen at a time — the card appears on the first, and after you press OK each next one fills itself
  await ctx.route('https://hackprinceton.typeform.com/**', r => r.fulfill({ status: 200, contentType: 'text/html', body: fs.readFileSync(path.join(root, 'test', 'typeform.html')) }));
  const pg = await ctx.newPage(); await pg.goto('https://hackprinceton.typeform.com/to/Hk26Reg'); await pg.bringToFront();
  const up = await pg.waitForFunction(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot && h.shadowRoot.querySelector('.go'); }, null, { timeout: 15000 }).then(() => true).catch(() => false);
  const card = up ? await pg.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.wrap').innerText.replace(/\s+/g, ' ')) : '';
  check(up && /Fill my details/.test(card), 'Typeform: the "Fill my details" card appears on a single first-name question', card.slice(0, 100));
  if (up) {
    await pg.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go').click());
    await pg.waitForFunction(() => /\d+ filled|Could not fill/.test(document.querySelector('[data-applypilot-ui]').shadowRoot.textContent), null, { timeout: 30000 }).catch(() => {});
  }
  const want = ['first', 'last', 'email', 'year'];
  for (let i = 1; i < want.length; i++) {
    await new Promise(r => setTimeout(r, 900));
    await pg.evaluate(() => window.__next());                                     // you press OK
    await pg.waitForFunction(k => window.__answers()[k], want[i], { timeout: 15000 }).catch(() => {});
  }
  const A = await pg.evaluate(() => window.__answers());
  console.log('typeform:', JSON.stringify(A));
  check(A.first === 'Jordan' && A.last === 'Ellis-Marlowe' && A.email === 'jellismarlowe@harvard.example.edu' && A.year === '2029' && !A.submitted, 'Typeform: each next question (last name, email, graduation year "C 2029") fills itself after you press OK; nothing submitted', A);
  await pg.close(); await ctx.unroute('https://hackprinceton.typeform.com/**');
}

// Any form, not just job applications (like Simplify's corner card): a club sign-up and a Google Form RSVP get the compact
// "Fill my details" card — only your basics are filled, the form's own questions are left to you, nothing is submitted.
// A newsletter box (name + email) and a sign-in form never bring the card up.
{
  const cardInfo = pg => pg.evaluate(() => { const h = document.querySelector('[data-applypilot-ui]'); const w = h && h.shadowRoot && h.shadowRoot.querySelector('.wrap'); return w ? { kind: w.dataset.kind || 'job', text: w.innerText.replace(/\s+/g, ' ') } : null; });
  const club = await ctx.newPage(); await club.goto(`http://localhost:${PORT}/club.html`); await club.bringToFront();
  await club.waitForFunction(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot && h.shadowRoot.querySelector('.go'); }, null, { timeout: 15000 }).catch(() => {});
  const c0 = await cardInfo(club);
  check(c0 && c0.kind === 'basic' && /Fill my details/.test(c0.text) && /Name/.test(c0.text) && /Email/.test(c0.text) && !/Tailor|Tech\s*Finance/.test(c0.text), 'club sign-up (not a job): compact "Fill my details" card listing what it can fill', c0);
  if (c0) {
    await club.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go').click());
    await club.waitForFunction(() => /\d+ filled|Could not fill/.test(document.querySelector('[data-applypilot-ui]').shadowRoot.textContent), null, { timeout: 60000 }).catch(() => {});
  }
  const C = await club.evaluate(() => ({ fn: fn.value, ln: ln.value, em: em.value, ph: ph.value, yr: yr.value, cc: cc.value, ts: ts.value, dr: dr.value, hw: hw.value, ex: ex.value, nl: nl.value, submitted: !!window.__submitted }));
  console.log('club:', JSON.stringify(C), '|', ((await cardInfo(club)) || {}).text);
  check(C.fn === 'Jordan' && C.ln === 'Ellis-Marlowe' && /harvard/.test(C.em) && /617/.test(C.ph) && C.yr === '2029' && /computer science/i.test(C.cc), 'club sign-up: your basics are filled (name, email, phone, class year, concentration)', C);
  check(!C.ts && !C.dr && !C.hw && !C.ex && !C.nl && !C.submitted, 'club sign-up: its own questions (T-shirt, diet, how did you hear, anything else) and the newsletter box are left alone; nothing submitted', C);
  await new Promise(r => setTimeout(r, 3000));                       // the card re-checks the page after a fill: it must stay the basic card
  const c1 = await cardInfo(club);
  check(c1 && c1.kind === 'basic' && /left for you/.test(c1.text || '') && !/Tailor|Save job/.test(c1.text || ''), 'club sign-up: the card says how many questions are left for you — and stays the basic card after the fill (it used to turn into the job card)', c1);
  await club.close();
  const nl = await ctx.newPage(); await nl.goto(`http://localhost:${PORT}/newsletter.html`); await new Promise(r => setTimeout(r, 3500));
  check(!(await cardInfo(nl)), 'a newsletter box (name + email) and a sign-in form: no card');
  await nl.close();
  const rsvp = fs.readFileSync(path.join(root, 'test', 'gform_event.html'), 'utf8');
  await ctx.route('https://docs.google.com/**', route => route.fulfill({ status: 200, contentType: 'text/html', body: rsvp }));
  const gr = await ctx.newPage(); await gr.goto('https://docs.google.com/forms/d/e/1FAIpQLSfakeRSVP/viewform'); await gr.bringToFront();
  await gr.waitForFunction(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot && h.shadowRoot.querySelector('.go'); }, null, { timeout: 10000 }).catch(() => {});
  const g0 = await cardInfo(gr);
  check(g0 && g0.kind === 'basic' && /Spring Hackathon RSVP/.test(g0.text), 'Google Form that is not an application (an RSVP): the "Fill my details" card', g0);
  if (g0) {
    await gr.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go').click());
    await gr.waitForFunction(() => /\d+ filled|Could not fill/.test(document.querySelector('[data-applypilot-ui]').shadowRoot.textContent), null, { timeout: 60000 }).catch(() => {});
  }
  const G = await gr.evaluate(() => window.__answers());
  console.log('rsvp:', JSON.stringify(G));
  check(G['entry.1001'] === 'Jordan Ellis-Marlowe' && /harvard/.test(G['entry.1002'] || '') && /harvard/i.test(G['entry.1004'] || '') && G['entry.1006'] === '2029', 'Google Form RSVP: name, email, university, graduation year filled', G);
  check(!G['entry.1007'] && !G['entry.1008'] && !G['entry.1009'] && !G['entry.1013'], 'Google Form RSVP: job questions (work authorization, sponsorship, how did you hear) and the open question are not answered on a non-application form', G);
  await gr.close(); await ctx.unroute('https://docs.google.com/**');
}

// Yes/No "pills" wrapped one by one (ul > li > button like Oracle's candidate experience, div.pill > button), and a
// career site's name in the title ("… | Northwind Bank Careers") read as the employer "Northwind Bank"
{
  const pl = await ctx.newPage(); await pl.goto(`http://localhost:${PORT}/pills.html`); await pl.bringToFront();
  const up = await pl.waitForFunction(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot && h.shadowRoot.querySelector('.go'); }, null, { timeout: 15000 }).then(() => true).catch(() => false);
  check(up, 'pill questions page: the card appears');
  if (up) {
    const head = await pl.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.wrap').innerText.replace(/\s+/g, ' '));
    check(/Northwind Bank/.test(head) && !/Northwind Bank Careers/.test(head), 'company from "… | Northwind Bank Careers" is "Northwind Bank"', head.slice(0, 160));
    await pl.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go').click());
    await pl.waitForFunction(() => /\d+ filled|Could not fill/.test(document.querySelector('[data-applypilot-ui]').shadowRoot.textContent), null, { timeout: 60000 }).catch(() => {});
  }
  const P = await pl.evaluate(() => window.__pills);
  check(P.auth === 'Yes' && P.spons === 'Yes', 'Yes/No pills wrapped in list items (ul > li > button): work authorization, sponsorship', P);
  check(P.prev === 'No', 'three pills wrapped in divs (Yes / No / Prefer not to say): previously employed → No', P);
  await pl.close();
}

// Greenhouse re-renders the resume widget after an upload: the rest of the form must still fill
{
  const g2 = await ctx.newPage(); await g2.goto(`http://localhost:${PORT}/greenhouse2.html`); await g2.bringToFront();
  await g2.waitForFunction(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot && h.shadowRoot.querySelector('.go'); }, null, { timeout: 15000 });
  await g2.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go').click());
  await g2.waitForFunction(() => /\d+ filled|Could not fill/.test(document.querySelector('[data-applypilot-ui]').shadowRoot.textContent), null, { timeout: 120000 });
  const R2 = await g2.evaluate(() => ({ first: document.getElementById('first_name').value, email: document.getElementById('email').value, rer: !!window.__rerendered, card: (document.querySelector('[data-applypilot-ui]').shadowRoot.textContent.match(/\d+ filled/) || [''])[0], parser: !!window.__parserSchool, late: !!window.__lateParser, school: window.__rs['school--0'], cleared: window.__cleared || [] }));
  console.log('greenhouse re-render:', JSON.stringify(R2));
  check(R2.rer && R2.first === 'Jordan' && /harvard/.test(R2.email) && R2.card !== '0 filled', 'resume widget re-rendered after upload: the rest of the form still fills (no "0 filled")');
  check(R2.parser && R2.school === 'Harvard University', 'School guessed wrong by the board\'s resume parser ("Aalto University") is replaced with Harvard University', R2);
  check(R2.late && R2.first === 'Jordan' && R2.school === 'Harvard University', 'a late parser pass (caps name, wrong school again) is undone after the fill', R2);
  // what the site's parser wrote is not your answer: nothing is learned from it (it once taught Prism "School: Aalto
  // University", tried first on every later application)
  await new Promise(r => setTimeout(r, 1500));
  const learnedG2 = await sw.evaluate(async () => Object.values((await chrome.storage.local.get('learned')).learned || {}).filter(e => /school|first name/i.test(e.label)).map(e => `${e.label}=${e.value}`));
  check(!learnedG2.some(l => /aalto|JORDAN/.test(l)), 'the parser\'s guesses (Aalto University, JORDAN) are never learned as your answers', learnedG2);
  await g2.close();
}

// After you submit: the confirmation page closes the tab by itself (with "Keep open")
{
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, autoCloseSec: 3 } }); });
  const c1 = await ctx.newPage(); await c1.goto(`http://localhost:${PORT}/form.html`); await c1.evaluate(() => sessionStorage.setItem('ap-filled', String(Date.now())));
  await c1.goto(`http://localhost:${PORT}/confirm.html`);
  const saw = await c1.waitForFunction(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot && /closing this tab/.test(h.shadowRoot.textContent); }, null, { timeout: 15000 }).then(() => true).catch(() => false);
  const closed = await new Promise(r => { const t = setTimeout(() => r(false), 9000); c1.on('close', () => { clearTimeout(t); r(true); }); });
  check(saw && closed, 'confirmation page after you submit: card says it will close, and the tab closes by itself');
  const c2 = await ctx.newPage(); await c2.goto(`http://localhost:${PORT}/form.html`); await c2.evaluate(() => sessionStorage.setItem('ap-filled', String(Date.now())));
  await c2.goto(`http://localhost:${PORT}/confirm.html?x=2`);
  await c2.waitForFunction(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot && h.shadowRoot.querySelector('[data-a="keepopen"]'); }, null, { timeout: 15000 });
  await c2.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('[data-a="keepopen"]').click());
  await new Promise(r => setTimeout(r, 5000));
  check(!c2.isClosed(), '"Keep open" on the card keeps the tab');
  await c2.close();
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, autoCloseSec: 8 } }); });
}

// Cover letter written for the posting (AI available) instead of the general template
{
  await sw.evaluate(async PORT => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, connection: 'local', ollamaUrl: `http://localhost:${PORT}`, ollamaModel: '', aiMapping: false }, resumeVersions: [] }); }, PORT);
  const n0 = mockSeen.filter(m => m.cover).length;
  // HP IQ is in memory (an earlier application); the model's first draft for Sony mentions it
  await sw.evaluate(async () => { const { brain } = await chrome.storage.local.get('brain'); const b = brain || { version: 1, items: [], companies: {}, stats: {} }; b.companies = b.companies || {}; b.companies.hpiq = { name: 'HP IQ', roles: ['Software Engineering Intern, AML Platform'], facts: [], about: '', urls: [], first: Date.now(), last: Date.now(), applied: 1 }; await chrome.storage.local.set({ brain: b }); });
  mockLeak = true;
  const gh2 = await ctx.newPage(); await gh2.goto(`http://localhost:${PORT}/greenhouse.html`); await gh2.bringToFront(); await new Promise(r => setTimeout(r, 300));
  const pp2 = await ctx.newPage(); await pp2.goto(`chrome-extension://${extId}/popup/popup.html`); await pp2.waitForSelector('#scanBtn'); await new Promise(r => setTimeout(r, 400));
  await pp2.click('.mode-btn[data-mode="tech"]'); await pp2.click('#scanBtn');
  await pp2.waitForFunction(() => /Filled \d+/.test(document.querySelector('#status').textContent), null, { timeout: 120000 });
  const cl = await gh2.evaluate(async () => { const f = document.getElementById('cover_letter').files[0]; return f ? { name: f.name, size: f.size } : null; });
  check((await gh2.evaluate(() => window.__rs.question_10)) === 'Yes', '"Have you applied to Sony before?" -> Yes once Sony is Applied in the tracker');
  const vers = await sw.evaluate(async () => ((await chrome.storage.local.get('resumeVersions')).resumeVersions || []).filter(v => v.type === 'cover').map(v => ({ company: v.company, len: (v.text || '').length, tailored: /TAILORED FOR SONY/.test(v.text || ''), warnings: v.warnings })));
  console.log('tailored cover:', JSON.stringify({ cl, vers, asked: mockSeen.filter(m => m.cover).length - n0 }));
  check(mockSeen.filter(m => m.cover).length > n0 && vers.some(v => v.tailored) && cl && cl.size > 0, 'cover letter written for this posting (AI) is the one attached, not the general template');
  const sonyText = await sw.evaluate(async () => (((await chrome.storage.local.get('resumeVersions')).resumeVersions || []).find(v => v.type === 'cover' && /TAILORED FOR SONY/.test(v.text || '')) || {}).text || '');
  check(mockSeen.some(m => m.coverRevision && m.namesLeak) && sonyText && !/HP IQ/.test(sonyText), 'a cover letter that mentions another company from memory (HP IQ) is revised before it is attached', { revision: mockSeen.filter(m => m.coverRevision), leaked: /HP IQ/.test(sonyText) });
  mockLeak = false;
  await pp2.close(); await gh2.close();

  // Ollama that hangs loading the model (what happened on the RTX 5060 + Radeon 880M laptop): the card's fill still
  // finishes, the general letter is attached with a note, and the next fill doesn't wait for Ollama again.
  await new Promise(r => http.get(`http://localhost:${PORT}/__hang?on=1`, x => { x.resume(); x.on('end', r); }));
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, ollamaTimeoutSec: 6 }, resumeVersions: [] }); });
  const gh3 = await ctx.newPage(); await gh3.goto(`http://localhost:${PORT}/greenhouse.html`); await gh3.bringToFront();
  await gh3.waitForFunction(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot && h.shadowRoot.querySelector('.go'); }, null, { timeout: 15000 });
  const t0 = Date.now();
  await gh3.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go').click());
  await gh3.waitForFunction(() => /\d+ filled/.test(document.querySelector('[data-applypilot-ui]').shadowRoot.textContent), null, { timeout: 120000 });
  const secs = (Date.now() - t0) / 1000;
  const card = await gh3.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.textContent);
  const cl3 = await gh3.evaluate(() => !!document.getElementById('cover_letter').files[0]);
  const first = await gh3.evaluate(() => document.getElementById('first_name').value);
  console.log('hung ollama:', JSON.stringify({ secs, cl3, first, note: (card.match(/General cover letter[^✎↻]*/) || [''])[0].slice(0, 160) }));
  check(first === 'Jordan' && cl3 && /General cover letter attached/.test(card) && secs < 60, 'Ollama stuck loading: form still fills, general cover letter attached with a note, no endless spinner');
  const t1 = Date.now();
  const stp = await ctx.newPage(); await stp.goto(`chrome-extension://${extId}/options/options.html`);
  const st = await stp.evaluate(() => new Promise(r => chrome.runtime.sendMessage({ type: 'ai.available' }, x => r(x)))); await stp.close();
  console.log('after failure, ai.available:', JSON.stringify(st), (Date.now() - t1) + 'ms');
  check(st && st.ok && st.result === false, 'after Ollama fails, automatic AI is skipped for a few minutes (no repeated waits)');
  await new Promise(r => http.get(`http://localhost:${PORT}/__hang?on=0`, x => { x.resume(); x.on('end', r); }));
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, connection: 'claudeai', ollamaUrl: '', aiMapping: true, ollamaTimeoutSec: 240 } }); });
  await gh3.close();
}

// Job posting (LinkedIn-style, no form): card with keyword match, save, tailor; dashboard; job alerts
{
  {
    // Workday posting (client-rendered, URL starts with a locale segment) → the card appears
    // the posting serves wdposting.html; "Apply Manually" navigates to /apply/… which serves the first form step
    await ctx.route('https://acme.wd5.myworkdayjobs.com/**', route => route.fulfill({ status: 200, contentType: 'text/html', body: fs.readFileSync(path.join(root, 'test', /\/apply\//.test(route.request().url()) ? 'form.html' : 'wdposting.html'), 'utf8') }));
    const wp = await ctx.newPage(); await wp.goto('https://acme.wd5.myworkdayjobs.com/en-US/Acme_Early_Careers/job/US---Foster-City/Sophomore-SWE-Intern_REF1'); await wp.bringToFront();
    const shown = await wp.waitForFunction(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot && /Sophomore/.test((h.shadowRoot.querySelector('.job') || {}).textContent || ''); }, null, { timeout: 15000 }).then(() => true).catch(() => false);
    check(shown, 'Workday job posting (rendered after load) shows the card with the job title');
    const startBtn = await wp.waitForFunction(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot && h.shadowRoot.querySelector('[data-a="start"]'); }, null, { timeout: 8000 }).then(() => true).catch(() => false);
    check(startBtn, 'posting with an Apply button but no form: the card offers "Apply & autofill"');
    if (startBtn) {
      await wp.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('[data-a="start"]').click());
      await wp.waitForURL(/\/apply\//, { timeout: 15000 }).catch(() => {});
      const filled = await wp.waitForFunction(() => (document.getElementById('first_name') || {}).value === 'Jordan', null, { timeout: 30000 }).then(() => true).catch(() => false);
      const W = await wp.evaluate(() => ({ url: location.pathname, first: (document.getElementById('first_name') || {}).value, email: (document.getElementById('email') || {}).value }));
      console.log('apply & autofill:', JSON.stringify(W));
      check(/\/apply\//.test(W.url) && filled && /harvard/.test(W.email || ''), '"Apply & autofill": pressed Apply → Apply Manually → the step that opened filled itself (continuous autofill)');
    }
    await wp.close(); await ctx.unroute('https://acme.wd5.myworkdayjobs.com/**');
  }
  {
    // SmartRecruiters: hidden IE-11 banner h1 before the real title; company slug "LinkedIn3"
    await ctx.route('https://jobs.smartrecruiters.com/**', route => route.fulfill({ status: 200, contentType: 'text/html', body: fs.readFileSync(path.join(root, 'test', 'smart.html'), 'utf8') }));
    const sr = await ctx.newPage(); await sr.goto('https://jobs.smartrecruiters.com/LinkedIn3/744000158394370'); await sr.bringToFront();
    await sr.waitForFunction(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot && /\w/.test((h.shadowRoot.querySelector('.job') || {}).textContent || ''); }, null, { timeout: 15000 }).catch(() => {});
    const job = await sr.evaluate(() => (document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.job') || {}).textContent || '');
    console.log('smartrecruiters card:', job);
    check(/First Play/.test(job) && !/Internet Explorer/.test(job) && /LinkedIn(?!3)/.test(job), 'SmartRecruiters: real job title (not the hidden IE banner) and company "LinkedIn" (not "LinkedIn3")');
    await sr.close(); await ctx.unroute('https://jobs.smartrecruiters.com/**');
  }
  const pg = await ctx.newPage(); await pg.goto(`http://localhost:${PORT}/posting.html`); await pg.bringToFront();
  const sr = () => pg.evaluate(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot ? h.shadowRoot : null; });
  await pg.waitForFunction(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot && h.shadowRoot.querySelector('.ring'); }, null, { timeout: 15000 }).catch(() => {});
  const info = await pg.evaluate(() => { const r = document.querySelector('[data-applypilot-ui]').shadowRoot; return { text: r.textContent.replace(/\s+/g, ' '), mode: r.querySelector('.wrap').dataset.mode, ring: (r.querySelector('.ring') || {}).textContent, go: !!r.querySelector('.go:not([data-a="start"])'), start: !!r.querySelector('.go[data-a="start"]') }; });
  console.log('posting card:', info.mode, info.ring, info.text.slice(info.text.indexOf('Prism'), info.text.indexOf('Prism') + 260));
  check(!!info.ring && /Keyword match/.test(info.text) && /Evercore/.test(info.text), 'job posting without a form shows the card with a keyword match score');
  check(info.mode === 'finance' && !info.go && info.start, 'IB posting picks the Finance resume; "Apply & autofill" instead of an Autofill button on a posting');
  await pg.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.match').click());
  const kw = await pg.evaluate(() => [...document.querySelector('[data-applypilot-ui]').shadowRoot.querySelectorAll('.chip.miss,.chip.hit')].map(c => c.className.includes('miss') ? '-' + c.textContent : '+' + c.textContent));
  console.log('keywords:', kw.join(' '));
  check(kw.includes('+Excel') && kw.some(k => /^[-+](DCF|LBO|Valuation)$/.test(k)), 'matched / missing keywords listed');
  await pg.screenshot({ path: path.join(outDir, 'card-posting.png') });
  await pg.evaluate(() => [...document.querySelector('[data-applypilot-ui]').shadowRoot.querySelectorAll('.sec')].find(b => /Save job/.test(b.textContent)).click());
  await new Promise(r => setTimeout(r, 800));
  const trk = await sw.evaluate(async () => (await chrome.storage.local.get('tracker')).tracker || []);
  const ev = trk.find(i => i.company === 'Evercore');
  check(ev && ev.status === 'Saved' && ev.title === 'Summer 2027 Investment Banking Analyst Intern' && ev.score != null && ev.mode === 'finance', 'Save job adds the posting to the tracker with its match score');
  check(/✓ Saved/.test(await pg.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.textContent)), 'card shows the job as saved');
  // tailor (claude.ai mode -> dashboard with prompt)
  const before = ctx.pages().length;
  await pg.evaluate(() => [...document.querySelector('[data-applypilot-ui]').shadowRoot.querySelectorAll('.sec')].find(b => /Tailor/.test(b.textContent)).click());
  await new Promise(r => setTimeout(r, 1500));
  const vers = await sw.evaluate(async () => (await chrome.storage.local.get('resumeVersions')).resumeVersions || []);
  const dash = ctx.pages().find(p => p.url().includes('tracker/tracker.html#resumes'));
  check(vers.length && vers[0].status === 'waiting' && /Evercore/.test(vers[0].prompt) && /never invent/i.test(vers[0].prompt) && vers[0].missing.length > 0, 'Tailor resume builds a truthful tailoring prompt with the missing keywords');
  check(!!dash, 'tailoring opens the dashboard at the new version');
  if (dash) {
    await dash.waitForSelector('.ver textarea');
    await dash.fill('.ver textarea', 'TAILORED RESUME\nJORDAN ELLIS-MARLOWE\nExperience ... DCF valuation ...\n\nCHANGES\n- Added DCF to Jane Street bullet\n\nNOT ADDED\n- LBO: no LBO work');
    await dash.click('.ver .save'); await dash.waitForSelector('.ver pre');
    const t = await dash.textContent('.ver pre');
    check(/JORDAN ELLIS-MARLOWE/.test(t) && !/CHANGES/.test(t), 'pasted Claude reply saved as a tailored version (resume / changes / not added split)');
    await dash.goto(`chrome-extension://${extId}/tracker/tracker.html#applications`); await dash.evaluate(() => localStorage.setItem('ap-view', 'table')); await dash.reload(); await dash.waitForSelector('#appTable tbody tr');
    const rows = await dash.$$eval('#appTable tbody tr', trs => trs.map(t => t.textContent.replace(/\s+/g, ' ')));
    console.log('dashboard rows:', rows);
    check(rows.length >= 2 && rows.some(r => /Evercore/.test(r)) && rows.some(r => /Sony/.test(r)), 'dashboard lists saved and applied jobs');
    await dash.selectOption('#appTable tbody tr:first-child select.status', 'Interviewing'); await new Promise(r => setTimeout(r, 500));
    const st = await sw.evaluate(async () => ((await chrome.storage.local.get('tracker')).tracker || [])[0].status);
    check(st === 'Interviewing', 'status can be changed from the dashboard');
    await dash.setViewportSize({ width: 1280, height: 800 }); await dash.screenshot({ path: path.join(outDir, 'dashboard.png') });
    // job alerts (board API mocked)
    let jobs = [{ id: 1, title: 'Software Engineering Intern, Summer 2028', location: { name: 'New York' }, absolute_url: 'https://job-boards.greenhouse.io/acme/jobs/1', updated_at: '2026-10-01' }, { id: 2, title: 'Senior Software Engineer', location: { name: 'NYC' }, absolute_url: 'https://job-boards.greenhouse.io/acme/jobs/2' }];
    await ctx.route('https://boards-api.greenhouse.io/**', route => { const u = route.request().url(); route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(/\/jobs/.test(u) ? { jobs } : { name: 'Acme Capital' }) }); });
    await dash.goto(`chrome-extension://${extId}/tracker/tracker.html#alerts`); await dash.waitForSelector('#watchUrl');
    await dash.fill('#watchUrl', 'https://job-boards.greenhouse.io/acme'); await dash.click('#addWatch');
    await dash.waitForFunction(() => document.querySelectorAll('#feedTable tbody tr').length > 0 || /could not/i.test(document.body.textContent), null, { timeout: 10000 }).catch(() => {});
    let feed = await sw.evaluate(async () => (await chrome.storage.local.get(['alertFeed', 'watches'])));
    console.log('alerts:', JSON.stringify(feed.watches), JSON.stringify((feed.alertFeed || []).map(j => j.title)));
    check(feed.watches && feed.watches[0] && feed.watches[0].name === 'Acme Capital' && (feed.alertFeed || []).length === 1 && /Intern/.test(feed.alertFeed[0].title), 'watching a Greenhouse board lists matching internships (senior roles filtered out)');
    jobs = jobs.concat({ id: 3, title: 'Quantitative Trading Internship 2028', location: { name: 'Chicago' }, absolute_url: 'https://job-boards.greenhouse.io/acme/jobs/3' });
    await dash.click('#checkNow'); await new Promise(r => setTimeout(r, 1500));
    feed = await sw.evaluate(async () => (await chrome.storage.local.get('alertFeed')).alertFeed || []);
    const badge = await sw.evaluate(() => chrome.action.getBadgeText({}));
    check(feed.length === 2 && feed[0].isNew && /Quantitative/.test(feed[0].title) && badge === '1', 'new opening detected on the next check (badge shows 1)');
    await dash.screenshot({ path: path.join(outDir, 'alerts.png') });
    await dash.close();
  }
  await pg.close();
}

// Simplify-style additions: job matches board, Kanban + drawer, AI cover letter used by autofill, outreach / interview tools
{
  const now = Math.floor(Date.now() / 1000);
  const listing = (id, company, title, extra = {}) => ({ source: 'Simplify', category: 'Software', company_name: company, id, title, active: true, terms: ['Summer 2028'], date_posted: now - 86400, date_updated: now, url: 'https://example.com/' + id, locations: ['New York, NY'], is_visible: true, sponsorship: 'Other', degrees: ["Bachelor's"], ...extra });
  const listings = [listing('a1', 'Acme', 'Software Engineer Intern'), listing('a2', 'NoVisa Corp', 'Software Engineering Intern', { sponsorship: 'Does Not Offer Sponsorship' }),
    listing('a3', 'GovTech', 'Software Intern', { sponsorship: 'U.S. Citizenship is Required' }), listing('a4', 'OldCo', 'SWE Intern', { terms: ['Summer 2026'] }),
    listing('a5', 'QuantCo', 'Quantitative Trading Intern', { category: 'Quant', sponsorship: 'Offers Sponsorship' }), listing('a6', 'PhDOnly', 'Research Intern', { degrees: ['PhD'] }),
    listing('a7', 'Closed', 'Closed Intern', { active: false })];
  const realCount = await sw.evaluate(async () => { try { const r = await fetch(globalThis.APJobs.SOURCES.simplify); return globalThis.APJobs.fromSimplify(await r.json()).length; } catch (e) { return 'offline: ' + e.message; } });
  console.log('live SimplifyJobs list (active roles):', realCount);
  await sw.evaluate(async l => { await chrome.storage.local.set({ jobsCache: { fetchedAt: Date.now(), items: globalThis.APJobs.fromSimplify(l), newIds: [] } }); }, listings);
  const dash = await ctx.newPage(); await dash.setViewportSize({ width: 1280, height: 900 });
  await dash.goto(`chrome-extension://${extId}/tracker/tracker.html#jobs`);
  await dash.waitForFunction(() => document.querySelectorAll('#jobsTable tbody tr').length > 0, null, { timeout: 15000 }).catch(() => {});
  const names = await dash.$$eval('#jobsTable tbody tr td.q', tds => tds.map(t => t.textContent));
  console.log('job matches:', names);
  check(names.includes('Acme') && names.includes('QuantCo') && !names.includes('NoVisa Corp') && !names.includes('GovTech') && !names.includes('OldCo') && !names.includes('PhDOnly') && !names.includes('Closed'), 'job matches: Summer 2027, bachelor-eligible, sponsorship dealbreakers applied');
  await dash.click('#fCats [data-c="Quant"]'); await new Promise(r => setTimeout(r, 500));
  const q = await dash.$$eval('#jobsTable tbody tr td.q', tds => tds.map(t => t.textContent));
  check(q.includes('QuantCo') && q.every(n => n === 'QuantCo' || n === 'Acme Capital'), 'category filter (Quant)');
  check(/Sponsors visas/.test(await dash.textContent('#jobsTable')), 'sponsorship badge shown');
  await dash.click('#jobsTable tbody tr .sv'); await new Promise(r => setTimeout(r, 500));
  let trk = await sw.evaluate(async () => (await chrome.storage.local.get('tracker')).tracker || []);
  check(trk.some(i => i.company === 'QuantCo' && i.status === 'Saved'), 'Save from job matches adds to tracker');
  await dash.click('#fCats [data-c="Quant"]');
  // the rest of the Job matches page, used the way Jo would: U.S.-only switch, sponsorship switch, search, Applied
  await sw.evaluate(async l => { const { jobsCache } = await chrome.storage.local.get('jobsCache'); jobsCache.items = jobsCache.items.concat(globalThis.APJobs.fromSimplify(l)); await chrome.storage.local.set({ jobsCache }); }, [
    listing('b1', 'Maple Systems', 'Software Engineer Intern', { locations: ['Toronto, ON, Canada'] }),
    listing('b2', 'RTX', 'Software Engineer Intern', { locations: ['Boston, MA'] }),
    listing('b3', 'Lagging Inc', 'Summer 2026 Software Engineering Internship'),
    listing('b4', 'Charles River Robotics', 'Machine Learning Intern', { locations: ['Boston, MA'], category: 'AI/ML/Data' })]);
  await dash.reload(); await dash.waitForFunction(() => document.querySelectorAll('#jobsTable tbody tr').length > 0, null, { timeout: 15000 });
  const vis = () => dash.$$eval('#jobsTable tbody tr td.q', tds => tds.map(t => t.textContent));
  const pause = ms => new Promise(r => setTimeout(r, ms));
  let v = await vis();
  check(v.includes('Charles River Robotics') && !v.includes('Maple Systems') && !v.includes('RTX') && !v.includes('Lagging Inc'), 'Job matches hides a Toronto posting, a defense employer (you need sponsorship) and a "Summer 2026" posting still on the list', v);
  await dash.click('#fUS'); await pause(600); v = await vis();
  check(v.includes('Maple Systems'), 'unticking "U.S. locations only" shows the Toronto posting', v);
  await dash.click('#fUS'); await pause(500);
  await dash.click('#fNoSponsor'); await pause(600); v = await vis();
  check(v.includes('RTX') && v.includes('NoVisa Corp'), 'unticking "Hide roles that don\'t sponsor" shows RTX and the no-sponsorship posting', v);
  await dash.click('#fNoSponsor'); await pause(500);
  await dash.fill('#fQ', 'boston'); await pause(900); v = await vis();
  check(v.includes('Charles River Robotics') && !v.includes('Acme'), 'search "boston" matches the location, not other cities', v);
  await dash.fill('#fQ', ''); await pause(900);
  await dash.evaluate(() => { const tr = Array.from(document.querySelectorAll('#jobsTable tbody tr')).find(r => /Charles River Robotics/.test(r.textContent)); tr.querySelector('.ap').click(); });
  await pause(700);
  const trkAp = await sw.evaluate(async () => ((await chrome.storage.local.get('tracker')).tracker || []).find(i => i.company === 'Charles River Robotics'));
  await dash.reload(); await dash.waitForFunction(() => document.querySelectorAll('#jobsTable tbody tr').length > 0, null, { timeout: 15000 }); v = await vis();
  check(trkAp && trkAp.status === 'Applied' && !v.includes('Charles River Robotics'), '"Applied" logs the job as Applied and it leaves Job matches', { status: trkAp && trkAp.status, stillListed: v.includes('Charles River Robotics') });
  const fNow = await sw.evaluate(async () => ((await chrome.storage.local.get('settings')).settings || {}).jobFilters || {});
  check(fNow.usOnly !== false && fNow.hideNoSponsor !== false && !fNow.q, 'filters are back to their defaults after the test', fNow);
  await dash.screenshot({ path: path.join(outDir, 'jobs.png') });
  // Kanban board + drawer
  await dash.goto(`chrome-extension://${extId}/tracker/tracker.html#applications`);
  await dash.evaluate(() => { localStorage.setItem('ap-view', 'board'); }); await dash.reload();
  await dash.waitForSelector('#board .kcard');
  const cols = await dash.$$eval('#board .col', cs => cs.map(c => c.dataset.st + ':' + c.querySelectorAll('.kcard').length));
  console.log('board:', cols.join(' '));
  check(cols.length === 6 && cols.some(c => /^Applied:[1-9]/.test(c)), 'Kanban board groups applications by stage');
  await dash.click('#board .kcard'); await dash.waitForSelector('#drawer:not([hidden]) #dStatus');
  await dash.fill('#cName', 'Jane Recruiter'); await dash.fill('#cInfo', 'Campus recruiting · jane@example.com'); await dash.click('#cAdd'); await new Promise(r => setTimeout(r, 400));
  trk = await sw.evaluate(async () => (await chrome.storage.local.get('tracker')).tracker || []);
  check(trk.some(i => (i.contacts || []).some(c => c.name === 'Jane Recruiter')), 'contacts saved on an application');
  check(/alumni at/.test(await dash.textContent('#drawer')) && /Timeline/.test(await dash.textContent('#drawer')), 'drawer shows referral search, timeline and tools');
  await dash.screenshot({ path: path.join(outDir, 'board-drawer.png') });
  await dash.close();
  // AI cover letter for Sony from the card -> paste reply -> autofill uploads that letter
  const gh = await ctx.newPage(); await gh.goto(`http://localhost:${PORT}/greenhouse.html`); await gh.bringToFront();
  await gh.waitForFunction(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot && h.shadowRoot.querySelector('[data-a="ai:cover"]'); }, null, { timeout: 15000 });
  await gh.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('[data-a="ai:cover"]').click());
  await new Promise(r => setTimeout(r, 1500));
  const docs = await sw.evaluate(async () => (await chrome.storage.local.get('resumeVersions')).resumeVersions || []);
  const cv = docs.find(d => d.type === 'cover');
  check(cv && cv.status === 'waiting' && /Sony Interactive Entertainment/.test(cv.prompt) && /GENERAL TEMPLATE/.test(cv.prompt), 'card → Cover letter builds a role-specific prompt from your template');
  const d2 = ctx.pages().find(p => p.url().includes('tracker.html#resumes/' + (cv && cv.id)));
  if (d2) { await d2.waitForSelector(`#v-${cv.id} textarea`); await d2.fill(`#v-${cv.id} textarea`, 'Jordan Ellis-Marlowe\nDear Hiring Team,\nPLAYSTATION-SPECIFIC LETTER BODY\nSincerely,\nJordan'); await d2.click(`#v-${cv.id} .save`); await new Promise(r => setTimeout(r, 600)); await d2.close(); }
  const pp = await ctx.newPage(); await pp.goto(`chrome-extension://${extId}/popup/popup.html`); await pp.waitForSelector('#scanBtn'); await new Promise(r => setTimeout(r, 300));
  await gh.bringToFront(); await pp.click('#scanBtn');
  await pp.waitForFunction(() => /Filled \d+/.test(document.querySelector('#status').textContent), null, { timeout: 120000 });
  const clText = await gh.evaluate(async () => { const f = document.getElementById('cover_letter').files[0]; return f ? await f.text() : ''; });
  check(/PLAYSTATION-SPECIFIC LETTER BODY/.test(clText), 'autofill uploads the tailored cover letter for this company instead of the general template');
  await gh.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('[data-a="ai:outreach"]').click()); await new Promise(r => setTimeout(r, 1200));
  await gh.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('[data-a="ai:interview"]').click()); await new Promise(r => setTimeout(r, 1200));
  const docs2 = await sw.evaluate(async () => (await chrome.storage.local.get('resumeVersions')).resumeVersions || []);
  check(docs2.some(d => d.type === 'outreach' && /LINKEDIN CONNECTION NOTE/.test(d.prompt)) && docs2.some(d => d.type === 'interview' && d.status === 'chat' && /mock interview/.test(d.prompt)), 'Outreach and Interview prep prompts created');
  for (const p of ctx.pages()) if (p.url().includes('tracker.html')) { await p.setViewportSize({ width: 1280, height: 900 }); await p.screenshot({ path: path.join(outDir, 'docs.png') }); await p.close(); }
  await pp.close(); await gh.close();
}

// Fill quality (Simplify parity): Lever location autocomplete + checkbox groups + "heard about", Ashby resume-first + Yes/No buttons + conditional question,
// continuous multi-step autofill, inline "Needs you" answers in the card, fields-to-autofill toggles
{
  const cardFill = async pg => { await pg.waitForFunction(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot && h.shadowRoot.querySelector('.go'); }, null, { timeout: 15000 }); await pg.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go').click()); await pg.waitForFunction(() => /\d+ filled/.test(document.querySelector('[data-applypilot-ui]').shadowRoot.textContent), null, { timeout: 90000 }); };
  const lv = await ctx.newPage(); await lv.goto(`http://localhost:${PORT}/lever.html`); await lv.bringToFront();
  await cardFill(lv);
  const L = await lv.evaluate(() => ({ twitter: (document.querySelector('[name="urls[Twitter]"]') || {}).value || '', city: document.querySelector('[name="cards[w][field0]"]').value, spons: document.querySelector('[name="cards[w][field1]"]').value, loc: document.getElementById('location').value, sel: document.getElementById('selectedLocation').value, langs: [...document.querySelectorAll('input[type=checkbox]')].filter(c => c.checked).map(c => c.value), hear: document.querySelector('select[name="cards[z][field0]"]').value, name: document.querySelector('[name=name]').value, card: document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.card').textContent.replace(/\s+/g, ' ') }));
  console.log('lever:', JSON.stringify({ ...L, card: L.card.slice(0, 400) }));
  check(L.loc === 'Cambridge, MA, USA' && /Cambridge, MA/.test(L.sel), 'Lever location autocomplete: abbreviated suggestion picked (Cambridge, MA, USA — not England)');
  check(!L.twitter, 'Lever "Twitter URL" left blank (no website pasted into it)');
  check(L.langs.length === 1 && L.langs[0] === 'English (ENG)', 'checkbox group: English ticked, other languages left alone');
  check(L.hear === 'LinkedIn', '"How did you hear about this internship" → LinkedIn');
  check(L.city === 'Denver, CO', '"what city will you be working from?" → the posting\'s office city (Denver, CO)', L.city);
  check(/not require sponsorship right now, but will/.test(L.spons), 'spelled-out sponsorship options: F-1 on CPT → "not right now, but will in the future"', L.spons);
  check(/Needs you/.test(L.card) && /pronounce/i.test(L.card), 'card lists unanswered questions inline (Simplify-style unique questions)');
  // answer from the card
  await lv.evaluate(() => { const r = document.querySelector('[data-applypilot-ui]').shadowRoot; const q = [...r.querySelectorAll('.pq')].find(x => /pronounce/i.test(x.textContent)); const inp = q.querySelector('input'); inp.value = 'LEN-ard uh-MOH-koh-dee-eh'; inp.dispatchEvent(new Event('input')); q.querySelector('button').click(); });
  await new Promise(r => setTimeout(r, 1200));
  const pron = await lv.evaluate(() => document.querySelector('[name="cards[y][field2]"]').value);
  const learned = await sw.evaluate(async () => Object.values((await chrome.storage.local.get('learned')).learned || {}).map(e => e.label + '=' + e.value));
  check(pron === 'LEN-ard uh-MOH-koh-dee-eh' && learned.some(l => /pronounce/i.test(l)), 'answering in the card fills the field and remembers it');
  await lv.screenshot({ path: path.join(outDir, 'card-lever.png') });
  await lv.close();

  const ab = await ctx.newPage(); await ab.goto(`http://localhost:${PORT}/ashby.html`); await ab.bringToFront();
  await cardFill(ab);
  const E = await ab.evaluate(() => ({ deg: document.getElementById('_systemfield_education_history-degree').value, maj: document.getElementById('_systemfield_education_history-major').value, still: document.getElementById('_systemfield_education_history-isCurrent').checked, endy: document.getElementById('endy').value }));
  console.log('ashby education:', JSON.stringify(E));
  check(E.deg === 'Bachelor of Arts' && /Computer Science|Economics/.test(E.maj), 'Ashby education: mislabeled Degree field (for="degree") read correctly; wrong "Yes" replaced');
  check(E.still && E.endy === '', '"Still Student" ticked; End-date year not forced to 2027 when 2029 is not offered');
  const A = await ab.evaluate(() => ({ parsed: !!window.__parsed, name: document.getElementById('_systemfield_name').value, li: document.getElementById('li').value, yn: [...document.querySelectorAll('.ashby-application-form-input-yesno')].map(g => (g.querySelector('._active_x1_2') || {}).textContent || ''), gy: (document.getElementById('gy') || {}).value }));
  console.log('ashby:', JSON.stringify(A));
  check(A.parsed && A.name === 'Jordan Ellis-Marlowe' && /linkedin\.com/.test(A.li), 'resume uploaded first; the site\'s parser output (CAPS name, cleared LinkedIn) corrected afterwards');
  check(A.yn[0] === 'Yes' && A.yn[1] === 'Yes', 'Ashby Yes/No button questions answered');
  check(A.gy === '2029', 'follow-up question that appears after answering gets filled in a second pass');
  await ab.close();
  const ab2 = await ctx.newPage(); await ab2.goto(`http://localhost:${PORT}/ashby2.html`); await ab2.bringToFront();
  await cardFill(ab2);
  const A2 = await ab2.evaluate(() => { const r = document.querySelector('[data-applypilot-ui]').shadowRoot; return { af: (document.getElementById('af').files[0] || {}).name || '', real: (document.getElementById('_systemfield_resume').files[0] || {}).name || '', lh: getComputedStyle(r.querySelector('.top')).lineHeight, name: document.getElementById('_systemfield_name').value }; });
  console.log('ashby2:', JSON.stringify(A2));
  check(/Resume/i.test(A2.real) && A2.af === '', 'Ashby: the resume goes to the form\'s own Resume field, and the "Autofill from resume" box (which only feeds the site\'s parser) is left alone', A2);
  check(A2.lh !== '0px', 'card layout survives page CSS (div { line-height: 0 })');
  await ab2.close();

  // continuous multi-step
  const st = await ctx.newPage(); await st.goto(`http://localhost:${PORT}/steps.html`); await st.bringToFront();
  await cardFill(st);
  check(await st.evaluate(() => document.getElementById('first').value === 'Jordan'), 'step 1 filled from the card');
  await st.click('#next');
  await st.waitForFunction(() => document.getElementById('school') && document.getElementById('school').value, null, { timeout: 20000 }).catch(() => {});
  const S2 = await st.evaluate(() => ({ school: document.getElementById('school').value, phone: document.getElementById('phone').value }));
  console.log('step 2 (no click):', JSON.stringify(S2));
  check(S2.school === 'Harvard University' && /617/.test(S2.phone), 'continuous autofill: the next step filled itself without clicking');
  await st.close();

  // fields-to-autofill toggle: LinkedIn off
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); settings.fieldsOff = ['linkedin']; await chrome.storage.local.set({ settings }); });
  const lv2 = await ctx.newPage(); await lv2.goto(`http://localhost:${PORT}/lever.html`); await lv2.bringToFront();
  await cardFill(lv2);
  check(await lv2.evaluate(() => document.querySelector('[name="urls[LinkedIn]"]').value === '' && document.querySelector('[name=email]').value !== ''), 'a field group switched off in settings is left for you');
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); settings.fieldsOff = []; await chrome.storage.local.set({ settings }); });
  await lv2.close();
}

// options page
const opts = await ctx.newPage();
await opts.goto(`chrome-extension://${extId}/options/options.html#profile`);
await opts.waitForSelector('#profileForm .card');
const firstName = await opts.evaluate(() => Array.from(document.querySelectorAll('#profileForm label')).find(l => l.textContent.startsWith('First name')).querySelector('input').value);
check(firstName === 'Jordan', 'options profile pre-populated from seed');
await opts.screenshot({ path: path.join(outDir, 'options-profile.png'), fullPage: false });
await opts.goto(`chrome-extension://${extId}/options/options.html#resumes`);
await opts.waitForSelector('.mode-card .file-box');
// upload the finance resume into the TECH slot to test extraction
const pdf = path.join(root, 'test', 'sample.pdf');
if (fs.existsSync(pdf)) {
  const input = await opts.$('.mode-card[data-mode="tech"] input[type=file]');
  await input.setInputFiles(pdf);
  await opts.waitForFunction(() => /Updated|unchanged|Could not|could not/.test(document.querySelector('.mode-card[data-mode="tech"] [data-role="diff"]').textContent + document.querySelector('.mode-card[data-mode="tech"] [data-role="status"]').textContent), null, { timeout: 20000 });
  const st = await opts.evaluate(() => document.querySelector('.mode-card[data-mode="tech"] [data-role="status"]').textContent + ' | ' + document.querySelector('.mode-card[data-mode="tech"] [data-role="diff"]').textContent.slice(0, 300));
  console.log('resume import:', st);
  check(/Read \d/.test(st), 'pdf.js extracted text from uploaded resume');
}
await opts.screenshot({ path: path.join(outDir, 'options-resumes.png'), fullPage: false });

// A new user gives Prism their resume — a Word file this time — on the Profile page: the empty profile is filled from it,
// and an application form is then filled with that person's details. A second, different resume never overwrites
// silently: the differences are listed and only the ticked ones replace. A scanned PDF says so. (Fictional people.)
{
  const saved = await sw.evaluate(async () => (await chrome.storage.local.get('profiles')).profiles);
  await opts.goto(`chrome-extension://${extId}/options/options.html#profile`); await opts.reload(); await opts.waitForSelector('#resumeImport #resumeImportFile', { state: 'attached' });
  // an empty profile (set after the page has loaded — opening Settings with no profile restores the bundled one)
  await sw.evaluate(async () => { await chrome.storage.local.set({ profiles: { common: {}, tech: {}, finance: {} } }); });
  await opts.waitForFunction(() => !document.querySelector('#profileForm input').value, null, { timeout: 5000 }).catch(() => {});
  const imp = async (file, attach = true) => {
    await opts.evaluate(a => { document.getElementById('resumeImportMode').value = 'tech'; document.getElementById('resumeImportAttach').checked = a; document.querySelector('#resumeImport [data-role="status"]').textContent = ''; }, attach);
    await (await opts.$('#resumeImportFile')).setInputFiles(path.join(root, 'test', 'resumes', file));
    await opts.waitForFunction(() => /Read \d|could not|Could not/.test(document.querySelector('#resumeImport [data-role="status"]').textContent), null, { timeout: 30000 });
    await new Promise(r => setTimeout(r, 700));
    return opts.evaluate(() => ({ status: document.querySelector('#resumeImport [data-role="status"]').textContent, diff: document.querySelector('#resumeImport [data-role="diff"]').innerText }));
  };
  const r1 = await imp('01_us_student.docx');
  const P1 = await sw.evaluate(async () => (await chrome.storage.local.get('profiles')).profiles);
  const c = P1.common, t = P1.tech;
  console.log('import:', r1.status, '|', r1.diff.slice(0, 200));
  check(/Read [\d,]+ characters from 01_us_student\.docx \(Word\)/.test(r1.status) && /Updated \d+ field/.test(r1.diff), 'Profile page: "Fill your profile from your resume" reads a Word file', r1);
  check(c.firstName === 'Maya' && c.lastName === 'Okafor' && c.email === 'maya.okafor@example.com' && c.phone === '(617) 555-0142' && c.city === 'Cambridge' && c.state === 'Massachusetts' && c.zip === '02138' && c.address1 === '14 Linden Street',
    'a fresh profile is filled from the resume: name, email, phone, address', { first: c.firstName, last: c.lastName, email: c.email, phone: c.phone, city: c.city, state: c.state, zip: c.zip, a1: c.address1 });
  check(c.school === 'Northfield University' && c.degree === 'Bachelor of Arts' && c.gpa === '3.82' && c.gradMonth === 'May' && c.gradYear === '2027' && t.major === 'Economics' && c.minor === 'Computer Science',
    '…education: school, degree, major, minor, GPA, graduation', { school: c.school, degree: c.degree, gpa: c.gpa, grad: c.gradMonth + ' ' + c.gradYear, major: t.major, minor: c.minor });
  check((t.experiences || []).length === 3 && t.experiences[0].company === 'Contoso Capital' && (t.skills || []).includes('Stata') && c.otherLanguages === 'French, Yoruba' && c.currentTitle === 'Research Assistant',
    '…experience, skills, languages and current role', { exp: (t.experiences || []).map(e => e.company), skills: t.skills, langs: c.otherLanguages, cur: c.currentTitle });
  check(t.resumeFile && t.resumeFile.name === '01_us_student.docx' && /wordprocessingml/.test(t.resumeFile.type) && /NORTHFIELD UNIVERSITY/.test(t.resumeText || ''), '…and the Word file is kept for "Resume/CV" uploads, with its text as the mode\'s resume text', { name: t.resumeFile && t.resumeFile.name, type: t.resumeFile && t.resumeFile.type });

  check(/Still empty — most applications ask: /.test(r1.diff) && /Authorized to work in the US\?/.test(r1.diff) && /Visa sponsorship/.test(r1.diff) && !/ask: [^\n]*\bEmail\b/.test(r1.diff) && /Undo this import/.test(r1.diff),
    'after an import: what applications ask that a resume can\'t say is listed (work authorization, sponsorship …), and the import can be undone', r1.diff.slice(-400));
  await opts.evaluate(() => Array.from(document.querySelectorAll('#resumeImport .missing a')).find(a => /sponsorship/i.test(a.textContent)).click());
  await new Promise(r => setTimeout(r, 400));
  const focused = await opts.evaluate(() => document.activeElement && document.activeElement.dataset.k);
  check(focused === 'needSponsorship', 'clicking a missing item takes you to that field', focused);
  // that person's details go into an application form
  const { pg, up, card } = await autofillPage('greenhouse.html', '0');
  const G = await pg.evaluate(() => ({ first: document.getElementById('first_name').value, last: document.getElementById('last_name').value, email: document.getElementById('email').value, phone: document.getElementById('phone').value, resume: (document.getElementById('resume').files[0] || {}).name || '' }));
  console.log('form from the imported resume:', JSON.stringify(G), card.slice(0, 120));
  check(up && G.first === 'Maya' && G.last === 'Okafor' && G.email === 'maya.okafor@example.com' && G.phone.replace(/\D/g, '').endsWith('6175550142') && G.resume === '01_us_student.docx', 'an application form is filled with the details read from the resume (and the resume itself is attached)', G);
  await pg.close();
  // her education history: a second education block gets her second school — never the university again
  {
    check(JSON.stringify((c.education || []).map(e => e.school)) === '["Northfield University","Westbrook High School"]' && c.phoneCountryCode === 'United States (+1)', 'the import keeps every school (education history) and the phone\'s country code', { edu: c.education, pcc: c.phoneCountryCode });
    const { pg: ep, data: E } = await autofillPage('education2.html', 'window.__read()');
    console.log('education blocks (imported profile):', JSON.stringify(E));
    check(E.e1school === 'Northfield University' && E.e1deg === "Bachelor's Degree" && E.e1to === '2027' && E.e2school === 'Westbrook High School' && E.e2deg === 'High School Diploma' && E.e2to === '2023' && !E.e2major,
      'Education 2 is filled from the second school in the education history (school, diploma, year)', E);
    check(E['school--0'] === 'Northfield University' && E['school--1'] === 'Westbrook High School' && E['degree--1'] === 'High School Diploma' && E['end-year--1'] === '2023', 'Greenhouse-style second entry (school--1 …) gets the second school too', E);
    await ep.close();
  }

  // a second, different resume: nothing is overwritten until it is ticked
  const before2 = await sw.evaluate(async () => (await chrome.storage.local.get('profiles')).profiles);
  const r2 = await imp('03_uk_cv.pdf', false);
  const P2 = await sw.evaluate(async () => (await chrome.storage.local.get('profiles')).profiles);
  console.log('second resume:', r2.diff.replace(/\s+/g, ' ').slice(0, 300));
  check(P2.common.firstName === 'Maya' && P2.common.email === 'maya.okafor@example.com' && /differ from your profile/.test(r2.diff) && /First name/.test(r2.diff) && P2.tech.resumeFile.name === '01_us_student.docx',
    'a second resume with different details overwrites nothing — the differences are listed to choose from (and "also attach" off keeps the old file)', { first: P2.common.firstName, file: P2.tech.resumeFile.name });
  check(/Skills \d+ new: /.test(r2.diff) && /add the \d+ new/.test(r2.diff), 'a list that differs (skills) offers to add just the new entries', r2.diff.slice(0, 600));
  await opts.evaluate(() => {
    const labs = Array.from(document.querySelectorAll('#resumeImport label.rv'));
    labs.find(l => /^First name/.test(l.textContent)).querySelector('input').click();
    labs.find(l => /^Skills/.test(l.textContent)).querySelector('input').click();          // its choice stays on "add the N new"
    Array.from(document.querySelectorAll('#resumeImport .review button')).find(b => /ticked/.test(b.textContent)).click();
  });
  await new Promise(r => setTimeout(r, 900));
  const P3 = await sw.evaluate(async () => (await chrome.storage.local.get('profiles')).profiles);
  const sk3 = P3.tech.skills || [];
  check(P3.common.firstName === 'Priya' && P3.common.lastName === 'Okafor', 'ticking one difference ("First name") replaces just that field', { first: P3.common.firstName, last: P3.common.lastName });
  check(sk3.includes('Stata') && sk3.includes('Kotlin') && sk3.length === new Set(sk3.map(x => x.toLowerCase())).size && sk3.length > (before2.tech.skills || []).length, '"add the N new" keeps your skills and adds the resume\'s new ones (no duplicates)', sk3);
  // one click puts everything that import changed back — the ticked values too
  await opts.evaluate(() => Array.from(document.querySelectorAll('#resumeImport button')).find(b => /Undo this import/.test(b.textContent)).click());
  await new Promise(r => setTimeout(r, 900));
  const P4 = await sw.evaluate(async () => (await chrome.storage.local.get('profiles')).profiles);
  const canon = x => JSON.stringify(x, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));
  const st4 = await opts.evaluate(() => document.querySelector('#resumeImport [data-role="status"]').textContent);
  check(canon(P4.common) === canon(before2.common) && canon(P4.tech) === canon(before2.tech) && /Undid the import/.test(st4), '"Undo this import" restores the profile exactly as it was before that resume (resume text, ticked fields and all)', { first: P4.common.firstName, skills: (P4.tech.skills || []).length, st4 });

  const r3 = await imp('10_scanned.pdf', false);
  check(/no text to read/.test(r3.status) && /could not be filled/.test(r3.status) && /Read it on claude\.ai/.test(r3.diff), 'a scanned PDF (no text layer) is reported, not guessed at — with a way to have Claude read it', r3);
  await opts.screenshot({ path: path.join(outDir, 'options-import.png'), fullPage: false });

  // a resume pasted as text fills an empty profile and becomes the resume text
  await opts.evaluate(() => document.activeElement && document.activeElement.blur && document.activeElement.blur());
  await sw.evaluate(async () => { await chrome.storage.local.set({ profiles: { common: {}, tech: {}, finance: {} } }); });
  await opts.waitForFunction(() => !document.querySelector('#profileForm [data-k="firstName"]').value, null, { timeout: 5000 }).catch(() => {});
  const PASTE = 'Sam Rivera\nsam.rivera@example.com | 555-123-4567 | Austin, Texas\nEDUCATION\nUniversity of Texas at Austin, B.S. Computer Science, Class of 2026, GPA 3.6\nAnticipated Graduation: 05/2026\nWORK\nTeaching Assistant, UT Austin, Fall 2024 – Spring 2025\n• Led weekly sections for 30 students';
  await opts.evaluate(t => { document.querySelector('#resumeImport details.paste').open = true; document.getElementById('resumeImportMode').value = 'tech'; document.getElementById('resumePasteText').value = t; document.getElementById('resumePasteBtn').click(); }, PASTE);
  await new Promise(r => setTimeout(r, 900));
  const P5 = await sw.evaluate(async () => (await chrome.storage.local.get('profiles')).profiles);
  const st5 = await opts.evaluate(() => document.querySelector('#resumeImport [data-role="status"]').textContent);
  check(P5.common.firstName === 'Sam' && P5.common.school === 'University of Texas at Austin' && P5.common.gradMonth === 'May' && P5.common.gradYear === '2026' && P5.common.phoneCountryCode === 'United States (+1)'
    && ((P5.tech.experiences || [])[0] || {}).start === 'Sep 2024' && /^Sam Rivera/.test(P5.tech.resumeText || '') && /pasted text/.test(st5), 'pasted resume text fills an empty profile (and is kept as the resume text)', { c: P5.common.firstName, s: P5.common.school, g: P5.common.gradYear, e: P5.tech.experiences, st5 });

  // big files: over 5 MB is read but flagged (many sites refuse it); over 10 MB is read and not kept for uploads
  const plain = fs.readFileSync(path.join(root, 'test', 'resumes', '23_ats_plain.txt'));
  const big = path.join(outDir, 'big_resume.txt'); fs.writeFileSync(big, Buffer.concat([plain, Buffer.alloc(6 * 1024 * 1024, 32)]));
  const huge = path.join(outDir, 'huge_resume.txt'); fs.writeFileSync(huge, Buffer.concat([plain, Buffer.alloc(11 * 1024 * 1024, 32)]));
  const impPath = async (file, attach = true) => {
    await opts.evaluate(a => { document.getElementById('resumeImportMode').value = 'tech'; document.getElementById('resumeImportAttach').checked = a; document.querySelector('#resumeImport [data-role="status"]').textContent = ''; }, attach);
    await (await opts.$('#resumeImportFile')).setInputFiles(file);
    await opts.waitForFunction(() => /Read \d|could not|Could not/.test(document.querySelector('#resumeImport [data-role="status"]').textContent), null, { timeout: 30000 });
    await new Promise(r => setTimeout(r, 700));
    return opts.evaluate(() => document.querySelector('#resumeImport [data-role="status"]').textContent);
  };
  const s6 = await impPath(big);
  const P6 = await sw.evaluate(async () => (await chrome.storage.local.get('profiles')).profiles);
  check(/At 6\.\d MB, some application sites will refuse it/.test(s6) && P6.tech.resumeFile && P6.tech.resumeFile.name === 'big_resume.txt', 'a 6 MB resume is kept but flagged (many sites take up to 5 MB)', s6);
  const s11 = await impPath(huge);
  const P7 = await sw.evaluate(async () => (await chrome.storage.local.get('profiles')).profiles);
  check(/too big to attach/.test(s11) && P7.tech.resumeFile && P7.tech.resumeFile.name === 'big_resume.txt', 'an 11 MB resume is read but not kept for uploads (the last good file stays)', s11);
  await sw.evaluate(async p => { await chrome.storage.local.set({ profiles: p }); }, saved);
}
// Jo's profile has no second school: Education 2 stays empty (it used to get Harvard again)
{
  await new Promise(r => setTimeout(r, 500));
  const { pg: ep, data: E } = await autofillPage('education2.html', 'window.__read()');
  console.log('education blocks (Jo):', JSON.stringify(E));
  check(E.e1school === 'Harvard University' && E.e1from === '2025' && E.e1to === '2029' && !E.e2school && !E.e2deg && !E.e2to && !E.e2from && E['school--0'] === 'Harvard University' && !E['school--1'] && !E['end-year--1'],
    'with no second school in the profile, Education 2 (and school--1) stay empty — the university is never entered twice', E);
  await ep.close();
  // Jo's US number next to a "Country Phone Code" list; then an international number (+44) read from a UK resume
  const { pg: pp1, data: PH1 } = await autofillPage('phone_cc.html', 'window.__read()');
  check(PH1.cc === 'US' && PH1.phone.replace(/\D/g, '') === '6175550142', 'country phone code list + phone box: United States (+1) and the number', PH1);
  await pp1.close();
  const { pg: pf1, data: F1 } = await autofillPage('formats.html', 'window.__read()');
  check(F1.p10 === '6175550142' && F1.mob === '617-555-0142' && F1.zip === '02138', 'strict boxes: a 10-character phone box gets 6175550142 (it used to be cut to "617-388-14"), a ###-###-#### pattern 617-555-0142', F1);
  await pf1.close();
  const savedP = await sw.evaluate(async () => (await chrome.storage.local.get('profiles')).profiles);
  await sw.evaluate(async () => { const { profiles } = await chrome.storage.local.get('profiles'); profiles.common = { ...profiles.common, phone: '+44 7700 900123', phoneCountryCode: 'United Kingdom (+44)', country: 'United Kingdom' }; await chrome.storage.local.set({ profiles }); });
  const { pg: pp2, data: PH2 } = await autofillPage('phone_cc.html', 'window.__read()');
  check(PH2.cc === 'GB' && PH2.phone === '7700 900123', 'a +44 number goes in as United Kingdom (+44) and 7700 900123 — the country code is not typed twice', PH2);
  await pp2.close();
  await sw.evaluate(async () => { const { profiles } = await chrome.storage.local.get('profiles'); profiles.common = { ...profiles.common, zip: 'SW1A 1AA' }; await chrome.storage.local.set({ profiles }); });
  const { pg: pf2, data: F2 } = await autofillPage('formats.html', 'window.__read()');
  check(F2.p10 === '7700900123' && F2.zip === 'SW1A1AA', 'strict boxes, international: a 10-character phone box gets the national number 7700900123, a 7-character postcode box SW1A1AA', F2);
  await pf2.close();
  await sw.evaluate(async p => { await chrome.storage.local.set({ profiles: p }); }, savedP);
}
await opts.goto(`chrome-extension://${extId}/options/options.html#standard`);
await opts.waitForSelector('#standardList table');
await opts.screenshot({ path: path.join(outDir, 'options-standard.png') });

// Settings page saves: standard-answer overrides persist (they were never written before), and editing on the page while
// other parts of ApplyPilot change the same keys keeps both sides
{
  await opts.goto(`chrome-extension://${extId}/options/options.html#standard`); await opts.reload(); await opts.waitForSelector('#standardList table');
  await opts.evaluate(() => { const row = document.querySelector('#standardList tbody tr'); const inp = row.querySelector('input[type=text]'); inp.value = 'Yes — any office'; inp.dispatchEvent(new Event('input', { bubbles: true })); row.querySelector('input[type=checkbox]').click(); });
  await new Promise(r => setTimeout(r, 900));
  await opts.reload(); await opts.waitForSelector('#standardList table');
  const ov = await opts.evaluate(async () => { const row = document.querySelector('#standardList tbody tr'); const { standardOverrides } = await chrome.storage.local.get('standardOverrides'); return { shown: row.querySelector('input[type=text]').value, on: row.querySelector('input[type=checkbox]').checked, stored: standardOverrides }; });
  check(ov.shown === 'Yes — any office' && ov.on === false && Object.values(ov.stored || {}).some(o => o.answer === 'Yes — any office' && o.enabled === false), 'Standard answers: an override and switching a default off are saved (and still there after a reload)', ov);
  await opts.evaluate(() => { const row = document.querySelector('#standardList tbody tr'); const inp = row.querySelector('input[type=text]'); inp.value = ''; inp.dispatchEvent(new Event('input', { bubbles: true })); row.querySelector('input[type=checkbox]').click(); });
  await new Promise(r => setTimeout(r, 900));

  await opts.goto(`chrome-extension://${extId}/options/options.html#claude`); await opts.reload(); await opts.waitForSelector('#overwrite');
  const wasOverwrite = await opts.evaluate(() => document.getElementById('overwrite').checked);
  // meanwhile, elsewhere: the card switches to Finance, an answer is learned on an application, a skill is learned
  await sw.evaluate(async () => { const d = await chrome.storage.local.get(['settings', 'learned', 'profiles']); d.settings.mode = 'finance'; d.settings.cardTop = 222; d.learned = { ...(d.learned || {}), 'learned while settings open': { label: 'Learned while settings open', normLabel: 'learned while settings open', value: 'Yes', kind: 'text', mode: 'tech', ts: Date.now(), count: 1 } }; d.profiles.tech.skillsSkip = ['Excel-DNA']; await chrome.storage.local.set({ settings: d.settings, learned: d.learned, profiles: d.profiles }); });
  await new Promise(r => setTimeout(r, 300));
  await opts.click('#overwrite');                                  // a settings edit on the page
  await opts.goto(`chrome-extension://${extId}/options/options.html#profile`);
  await opts.evaluate(() => { const inp = Array.from(document.querySelectorAll('#profileForm label')).find(l => l.textContent.startsWith('Preferred name')).querySelector('input'); inp.value = 'Jo'; inp.dispatchEvent(new Event('input', { bubbles: true })); inp.dispatchEvent(new Event('change', { bubbles: true })); });
  await new Promise(r => setTimeout(r, 900));
  const st = await sw.evaluate(async () => { const d = await chrome.storage.local.get(['settings', 'learned', 'profiles']); return { mode: d.settings.mode, cardTop: d.settings.cardTop, overwrite: d.settings.overwrite, learned: !!d.learned['learned while settings open'], skip: d.profiles.tech.skillsSkip, pref: d.profiles.common.preferredName }; });
  check(st.mode === 'finance' && st.cardTop === 222 && st.overwrite === !wasOverwrite && st.learned && JSON.stringify(st.skip) === '["Excel-DNA"]' && st.pref === 'Jo', 'editing on the Settings page keeps changes made elsewhere meanwhile (mode, card position, a learned answer, a learned skill)', st);
  await opts.click('#overwrite').catch(() => {});
  await sw.evaluate(async () => { const d = await chrome.storage.local.get(['settings', 'profiles']); d.settings.mode = 'tech'; d.settings.overwrite = false; delete d.profiles.tech.skillsSkip; await chrome.storage.local.set({ settings: d.settings, profiles: d.profiles }); });
}

// Backup & reset: "Export everything" really includes the tracker, memory and AI documents; importing merges and keeps the key
{
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, apiKey: 'sk-test-keep-me' } }); });
  const before = await sw.evaluate(async () => { const d = await chrome.storage.local.get(['tracker', 'brain', 'resumeVersions']); return { tracker: (d.tracker || []).length, brain: ((d.brain || {}).items || []).length, docs: (d.resumeVersions || []).length }; });
  await opts.goto(`chrome-extension://${extId}/options/options.html#data`); await opts.waitForSelector('#exportAll');
  const [dl] = await Promise.all([opts.waitForEvent('download', { timeout: 15000 }), opts.click('#exportAll')]);
  const file = path.join(outDir, 'backup-test.json'); await dl.saveAs(file);
  const j = JSON.parse(fs.readFileSync(file, 'utf8'));
  check(j.app === 'ApplyPilot' && j.tracker.length === before.tracker && j.brain && j.brain.items.length === before.brain && j.resumeVersions.length === before.docs && !JSON.stringify(j).includes('sk-test-keep-me'), `backup contains every application (${before.tracker}), memory (${before.brain}) and AI document (${before.docs}) — and never the API key`, { tracker: j.tracker && j.tracker.length, brain: j.brain && j.brain.items.length, docs: j.resumeVersions && j.resumeVersions.length, before });
  // a reinstall: tracker / memory / documents gone, one NEW application made after the backup, the API key still set
  await sw.evaluate(async () => { await chrome.storage.local.set({ tracker: [{ id: 'tnew', company: 'Newer Co', title: 'Software Engineer Intern', url: '', urls: [], nurl: '', key: 'newerco|x', status: 'Applied', savedAt: Date.now(), appliedAt: Date.now(), updatedAt: Date.now(), history: [] }], brain: { version: 1, items: [], companies: {}, stats: {} }, resumeVersions: [] }); });
  await opts.setInputFiles('#importFile', file);
  await opts.waitForFunction(() => /Imported|Import failed/.test(document.body.innerText), null, { timeout: 15000 }).catch(() => {});
  const after = await sw.evaluate(async () => { const d = await chrome.storage.local.get(['tracker', 'brain', 'resumeVersions', 'settings']); return { tracker: (d.tracker || []).length, newer: (d.tracker || []).some(i => i.id === 'tnew'), brain: ((d.brain || {}).items || []).length, docs: (d.resumeVersions || []).length, key: d.settings.apiKey }; });
  check(after.tracker === before.tracker + 1 && after.newer && after.brain === before.brain && after.docs === before.docs && after.key === 'sk-test-keep-me', 'importing the backup restores applications, memory and documents, keeps the newer application and the API key', { before, after });
  const junk = path.join(outDir, 'not-a-backup.json'); fs.writeFileSync(junk, JSON.stringify({ hello: 'world' }));
  await opts.setInputFiles('#importFile', junk);
  const msg = await opts.waitForFunction(() => /Import failed: this is not a Prism backup/.test(document.body.innerText), null, { timeout: 10000 }).then(() => true).catch(() => false);
  check(msg, 'a JSON file that is not a backup is refused with a clear message');
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, apiKey: '' } }); });
}

console.log(fails.length ? `\n${fails.length} FAILED:\n - ${fails.join('\n - ')}` : '\nALL CHECKS PASSED');
await ctx.close(); server.close();
process.exit(fails.length ? 1 : 0);
