/* Claude Code on this computer as a connection (no API key): Settings → Claude connection offers it next to claude.ai,
   saves it, and its Test names exactly what is wrong (helper missing or set up for another copy of Prism, Claude Code
   not installed, not signed in, usage limit reached) or says it is ready. Essays, cover letters and resume reading go
   through Prism's helper (a Chrome native-messaging host) and come back where they belong; errors are plain sentences;
   usage is counted as "your Claude plan", never as API cost; automatic essays use it only when you allow it.
   A stub helper (a node script written by this test) is registered in the test profile's NativeMessagingHosts folder,
   which Chromium on Linux reads from the user-data directory. It answers like the real one and logs what it got.
   The extension is loaded from a copy with an EMPTY bundled profile (a fictional one is set below), and with
   nativeMessaging moved from optional to required permissions: a headless browser cannot click Chrome's "Allow".
   Run: node test/claudecode.mjs   (AP_PORT=… picks the port; default 8871; a dead Ollama address uses AP_PORT+1) */
import { createRequire } from 'node:module';
const { chromium } = await import('./pw.mjs');
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
const PORT = Number(process.env.AP_PORT) || 8871;
const root = path.resolve(new URL('..', import.meta.url).pathname);

const fails = [];
const check = (cond, msg, extra) => { if (cond) console.log('  ✓', msg); else { console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 700) : ''); fails.push(msg); } };
const pause = ms => new Promise(r => setTimeout(r, ms));

// ---- the extension copy: everything but tests and docs, an empty bundled profile, nativeMessaging granted up front
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ap-cc-'));
const ext = path.join(tmp, 'ext'), hostDir = path.join(tmp, 'host'), userData = path.join(tmp, 'profile');
const SKIP = new Set(['test', 'docs', 'tools', '.git', 'node_modules']);
fs.cpSync(root, ext, { recursive: true, filter: src => { const rel = path.relative(root, src); return !rel || !(SKIP.has(rel.split(path.sep)[0]) || rel === path.join('data', 'seed.json')); } });
fs.writeFileSync(path.join(ext, 'data', 'seed.json'), JSON.stringify({ version: 1, profiles: { common: {}, tech: {}, finance: {} }, samples: [] }));
const man = JSON.parse(fs.readFileSync(path.join(ext, 'manifest.json'), 'utf8'));
check((man.optional_permissions || []).includes('nativeMessaging') && !(man.permissions || []).includes('nativeMessaging'), 'the manifest asks for nativeMessaging only as an optional permission (no new install warning)', { permissions: man.permissions, optional: man.optional_permissions });
man.permissions = [...(man.permissions || []), 'nativeMessaging']; man.optional_permissions = (man.optional_permissions || []).filter(p => p !== 'nativeMessaging');
fs.writeFileSync(path.join(ext, 'manifest.json'), JSON.stringify(man, null, 2));

// ---- the stub helper: speaks native messaging (4-byte length + JSON), answers from scenario.json, logs to log.jsonl
fs.mkdirSync(hostDir, { recursive: true });
const hostPath = path.join(hostDir, 'stub-host.js');
fs.writeFileSync(hostPath, `#!${process.execPath}
const fs = require('fs'), path = require('path');
const dir = ${JSON.stringify(hostDir)};
const scen = () => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'scenario.json'), 'utf8')); } catch (e) { return {}; } };
const log = o => fs.appendFileSync(path.join(dir, 'log.jsonl'), JSON.stringify({ ...o, at: Date.now() }) + '\\n');
const send = o => { const b = Buffer.from(JSON.stringify(o), 'utf8'); const h = Buffer.alloc(4); h.writeUInt32LE(b.length, 0); process.stdout.write(Buffer.concat([h, b])); };
let buf = Buffer.alloc(0);
process.stdin.on('data', d => { buf = Buffer.concat([buf, d]); while (buf.length >= 4) { const n = buf.readUInt32LE(0); if (buf.length < 4 + n) break; const m = JSON.parse(buf.slice(4, 4 + n).toString('utf8')); buf = buf.slice(4 + n); handle(m); } });
process.stdin.on('end', () => process.exit(0));
function handle(m) {
  const s = scen(), p = String(m.prompt || ''), sys = String(m.system || '');
  log({ type: m.type, id: m.id, model: m.model, timeoutSec: m.timeoutSec, origin: process.argv[2] || '', question: (p.match(/QUESTION: ([^\\n]+)/) || [])[1] || '', resumeText: /RESUME TEXT:/.test(p), revise: /<your_earlier_answer>/.test(p), promptLen: p.length, sysLen: sys.length, voice: /BACKGROUND INSTRUCTIONS: HOW \\w+ WRITES/.test(sys), more: /MORE THAT GIVES AI WRITING AWAY/.test(sys), samples: (p.match(/^--- Sample \\d+/gm) || []).length, listing: /LISTING-MARKER/.test(p), keys: Object.keys(m).sort().join(',') });
  if (m.type === 'ping') {
    if (s.ping === 'crash') process.exit(3);
    if (s.ping === 'not-installed') return send({ ok: true, host: 'stub-1', claude: { found: false, path: '', version: '' }, signedIn: null });
    if (s.ping === 'not-signed-in') return send({ ok: true, host: 'stub-1', claude: { found: true, path: '/opt/claude', version: '9.1.0' }, signedIn: false });
    return send({ ok: true, host: 'stub-1', claude: { found: true, path: '/opt/claude', version: '9.1.0' }, signedIn: s.signedIn === undefined ? null : s.signedIn });
  }
  if (m.type !== 'run') return send({ ok: false, id: m.id, error: 'failed', message: 'unknown message' });
  const reply = () => {
    if (s.run === 'limit') return send({ ok: false, id: m.id, error: 'limit', message: 'Claude usage limit reached. Your limit will reset at 5pm (America/New_York).' });
    if (s.run === 'not-signed-in') return send({ ok: false, id: m.id, error: 'not-signed-in', message: 'Invalid API key. Please run /login' });
    if (s.run === 'no-opus' && m.model === 'opus') return send({ ok: false, id: m.id, error: 'failed', message: 'API Error: 404 model: claude-opus-5-5 not found' });
    if (s.run === 'failed') return send({ ok: false, id: m.id, error: 'failed', message: 'The process exited with code 1' });
    const text = /Reply with the single word OK/.test(p) ? 'OK' : (s.texts && s.texts[(p.match(/QUESTION: ([^\\n]+)/) || [])[1]]) || s.text || 'An answer.';
    send({ ok: true, id: m.id, text, model: m.model === 'opus' ? 'claude-opus-5-5' : m.model === 'haiku' ? 'claude-haiku-5-5' : 'claude-sonnet-5-5', usage: { input_tokens: 1200, output_tokens: 150 }, ms: 1500 });
  };
  if (s.delayMs) setTimeout(reply, s.delayMs); else reply();
}
`);
fs.chmodSync(hostPath, 0o755);
const scenario = o => fs.writeFileSync(path.join(hostDir, 'scenario.json'), JSON.stringify(o));
const hostLog = () => { try { return fs.readFileSync(path.join(hostDir, 'log.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)); } catch (e) { return []; } };
// Prism starts at most 12 Claude Code runs a minute (so a page cannot use up your plan), and the stub answers at once:
// a section that needs n runs first waits, if it must, until the stub's own log has room for them
const roomFor = async n => { for (;;) { const now = Date.now(), recent = hostLog().filter(x => x.type === 'run' && now - x.at < 62000).sort((a, b) => a.at - b.at); if (recent.length + n <= 12) return; await new Promise(r => setTimeout(r, Math.max(300, 62000 - (now - recent[0].at)))); } };
const register = origin => { const d = path.join(userData, 'NativeMessagingHosts'); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'com.prism.claude.json'), JSON.stringify({ name: 'com.prism.claude', description: 'Prism test helper', path: hostPath, type: 'stdio', allowed_origins: [origin] })); };
const unregister = () => fs.rmSync(path.join(userData, 'NativeMessagingHosts', 'com.prism.claude.json'), { force: true });

// ---- the job page
const server = http.createServer((req, res) => {
  const f = path.join(root, 'test', decodeURIComponent(req.url.split('?')[0]).replace(/^\/$/, '/form.html'));
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('nope'); return; }
  res.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html' : 'application/octet-stream' }); res.end(fs.readFileSync(f));
});
await new Promise(r => server.listen(PORT, r));

const WHY = 'I want to work at Virtu because the work is exact. I like testing an idea until it holds up, and I learn the most when I check my own results against real data. I would bring that habit to the trading desk.';
const PROJECT = 'Last spring I built a small study planner for my classmates. It reads a course schedule and suggests when to review each topic, and I kept improving it from what my classmates told me after every exam.';
const PROFILE = {
  common: { firstName: 'Jane', lastName: 'Doe', email: 'jane.doe@example.com', phone: '555-0100', school: 'Example University', degree: 'Bachelor of Arts', gradYear: '2028', city: 'Springfield', state: 'Illinois', country: 'United States' },
  tech: { major: 'Computer Science', resumeText: 'Jane Doe. Example University, Computer Science. Built a study planner for classmates that suggests when to review each topic, improved after every exam from their feedback. Tests ideas against real data. Python, data analysis.' + ' Coursework in algorithms and statistics.'.repeat(3) },
  finance: { major: 'Economics', resumeText: 'Jane Doe. Example University, Economics. Built a study planner for classmates that suggests when to review each topic, improved after every exam from their feedback. Tests ideas against real data. Python, data analysis.' + ' Coursework in statistics and markets.'.repeat(3) }
};

let ctx;
try {
  ctx = await chromium.launchPersistentContext(userData, { headless: true, channel: 'chromium', args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--no-first-run'], viewport: { width: 1280, height: 900 } });
  let sw = ctx.serviceWorkers()[0]; if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
  await pause(900);
  for (const p of ctx.pages()) if (p.url().includes('options.html')) await p.close();
  const extId = new URL(sw.url()).host, origin = `chrome-extension://${extId}/`;
  await sw.evaluate(async P => { await chrome.storage.local.set({ profiles: P, samples: [], brain: { v: 1, items: [], companies: {} } }); }, PROFILE);
  const setSettings = patch => sw.evaluate(p => new Promise(res => chrome.storage.local.get('settings', d => chrome.storage.local.set({ settings: { ...(d.settings || {}), ...p } }, res))), patch);
  await setSettings({ aiMapping: false, tailorCover: false, ollamaUrl: `http://localhost:${PORT + 1}`, ollamaBackup: false, ollamaAuto: true, memoryReuse: false });
  const msg = (page, m) => page.evaluate(x => new Promise(res => chrome.runtime.sendMessage(x, r => res(r || { ok: false, error: String(chrome.runtime.lastError && chrome.runtime.lastError.message) }))), m);

  console.log('— Settings → Claude connection');
  const opt = await ctx.newPage();
  await opt.goto(`chrome-extension://${extId}/options/options.html#claude`);
  await opt.waitForSelector('input[name="connection"][value="claudecode"]', { state: 'attached', timeout: 10000 });
  await pause(500);
  const radios = await opt.evaluate(() => Array.from(document.querySelectorAll('input[name="connection"]')).map(r => ({ v: r.value, on: r.checked, label: r.closest('label').querySelector('b').textContent })));
  check(radios.find(r => r.v === 'claudeai' && r.on) && radios.some(r => r.v === 'claudecode' && r.label === 'Claude Code on this computer (no API key)'), 'the choice "Claude Code on this computer (no API key)" is there, and claude.ai stays the default', radios);
  check(await opt.evaluate(() => document.getElementById('ccCard').hidden && /press Send and Prism brings the answer back; with Claude Code it all happens by itself and uses your plan/.test(document.getElementById('routesHint').textContent)), 'its setup steps stay hidden until it is picked; one line says how the two no-key routes differ');
  await opt.click('input[name="connection"][value="claudecode"]');
  await pause(900);
  const saved = await sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings.connection);
  const card = await opt.evaluate(() => ({ shown: !document.getElementById('ccCard').hidden, steps: Array.from(document.querySelectorAll('#ccSteps .si-text b')).map(b => b.textContent), id: document.getElementById('ccExtId').textContent, link: (document.querySelector('#ccSteps a') || {}).href, auto: !document.getElementById('autoEssaysCCRow').hidden && !document.getElementById('autoEssaysClaudeCode').checked }));
  check(saved === 'claudecode', 'picking it saves connection = "claudecode"', saved);
  check(card.shown && JSON.stringify(card.steps) === JSON.stringify(['Install Claude Code', 'Sign in once', 'Install Prism’s helper', 'Test it']) && card.id === extId && /^https:\/\/code\.claude\.com\/docs\/en\/setup/.test(card.link || ''), 'the four setup steps show, with the official install page and this copy\'s extension id', card);
  check(card.auto, 'the choice to let Claude Code write automatic essays shows, and is off by default', card);

  const runTest = async () => { await opt.evaluate(() => { document.getElementById('ccResult').textContent = ''; }); await opt.click('#ccTest'); await opt.waitForFunction(() => { const t = document.getElementById('ccResult').textContent; return t && !/^Testing/.test(t); }, null, { timeout: 30000 }).catch(() => {}); return opt.evaluate(() => ({ text: document.getElementById('ccResult').textContent, done: Array.from(document.querySelectorAll('#ccSteps .setup-item.done')).map(li => li.dataset.step), todo: (document.querySelector('#ccSteps .setup-item.todo') || { dataset: {} }).dataset.step || '' })); };
  // 1. no helper registered at all
  unregister(); scenario({});
  let t = await runTest();
  check(/helper is not installed on this computer/.test(t.text) && t.todo === 'helper', 'Test with no helper: "Prism’s helper is not installed on this computer", step 3 to do', t);
  // 2. a helper set up for another extension id
  register('chrome-extension://abcdefghijklmnopabcdefghijklmnop/');
  t = await runTest();
  check(/set up for another copy of Prism/.test(t.text) && t.todo === 'helper', 'Test with a helper made for another copy of Prism: says so', t);
  register(origin);
  // 3. the helper crashes
  scenario({ ping: 'crash' });
  t = await runTest();
  check(/stopped without answering/.test(t.text), 'Test with a helper that crashes: "stopped without answering"', t);
  // 4. Claude Code not installed
  scenario({ ping: 'not-installed' });
  t = await runTest();
  check(/Claude Code is not installed on this computer/.test(t.text) && t.todo === 'installed' && t.done.includes('helper'), 'Test without Claude Code: "Claude Code is not installed", step 1 to do, the helper ticked', t);
  // 5. not signed in (from the ping, and from a run)
  scenario({ ping: 'not-signed-in' });
  t = await runTest();
  check(/Claude Code is not signed in\. Open a terminal, type claude/.test(t.text) && t.todo === 'signed-in', 'Test when not signed in: says to type claude in a terminal and sign in once', t);
  scenario({ run: 'not-signed-in' });
  t = await runTest();
  check(/Claude Code is not signed in/.test(t.text), '…also when only the tiny request finds it out', t);
  // 6. usage limit reached
  scenario({ run: 'limit' });
  t = await runTest();
  check(/usage limit is reached/.test(t.text) && /reset at 5pm/.test(t.text), 'Test at the plan\'s usage limit: says the limit is reached, with the reset time', t);
  // 7. ready
  scenario({ signedIn: true });
  t = await runTest();
  check(/^Ready\. Claude Code 9\.1\.0 answered in/.test(t.text) && t.done.length === 4, 'Test when all is well: "Ready", all four steps ticked', t);
  let lg = hostLog();
  const tiny = lg.filter(x => x.type === 'run').pop() || {};
  check(tiny.model === 'haiku' && tiny.timeoutSec === 90 && tiny.origin === origin && tiny.keys === 'id,model,prompt,system,timeoutSec,type', 'the tiny request: model haiku, 90 s, only the protocol\'s fields; Chrome told the helper which extension called', tiny);
  await pause(600);
  const usage = await opt.evaluate(() => ({ line: document.getElementById('aiUsage').textContent, models: document.getElementById('aiUsageModels').textContent, last: document.getElementById('aiLast').textContent }));
  check(/no API cost/.test(usage.line) && /claude-code\/claude-haiku-5-5: \d+ · your Claude plan/.test(usage.models) && /uses your Claude plan, not API billing/.test(usage.last), 'usage counts it as your Claude plan, with no API cost', usage);
  // the helper's installer, made for this copy
  const hasSetup = fs.existsSync(path.join(ext, 'bridge', 'prism-claude-setup.cmd'));
  if (hasSetup) {
    const dl = opt.waitForEvent('download', { timeout: 10000 }).catch(() => null);
    await opt.click('#ccDownload');
    const d = await dl; const file = d ? await d.path() : null; const body = file ? fs.readFileSync(file, 'utf8') : '';
    check(d && d.suggestedFilename() === 'Prism-Claude-Setup.cmd' && body.includes(extId) && !/\{\{PRISM_EXTENSION_ID\}\}/.test(body), 'Download the helper: Prism-Claude-Setup.cmd with this copy\'s extension id filled in', { name: d && d.suggestedFilename(), len: body.length });
  } else {
    await opt.click('#ccDownload'); await pause(800);
    const note = await opt.evaluate(() => document.getElementById('ccDlResult').textContent);
    check(/^Could not prepare the helper/.test(note), 'Download the helper without bridge/prism-claude-setup.cmd in this copy: a plain note (cli\'s bridge/ is not merged here)', note);
  }

  console.log('— an essay through Claude Code');
  scenario({ signedIn: true, texts: { 'Why do you want to work at Virtu?': WHY, 'Tell us about a project you are proud of (max 1500 characters)': PROJECT } });
  const form = await ctx.newPage(); await form.goto(`http://localhost:${PORT}/form.html`); await form.bringToFront(); await pause(400);
  const pp = await ctx.newPage(); await pp.goto(`chrome-extension://${extId}/popup/popup.html`); await pp.waitForSelector('#scanBtn');
  await pause(400);
  await pp.click('#scanBtn');
  await pp.waitForFunction(() => /Filled \d+/.test(document.querySelector('#status').textContent), null, { timeout: 60000 }).catch(() => {});
  await pp.click('.tab[data-tab="essays"]'); await pause(400);
  const btn = await pp.evaluate(() => { const c = Array.from(document.querySelectorAll('#essayList .essay')).find(x => /Why do you want to work at Virtu/.test(x.innerText)); return c ? Array.from(c.querySelectorAll('button')).map(b => b.textContent.trim()) : null; });
  const n0 = hostLog().length;
  if (btn && btn.includes('Draft with Claude Code')) {
    await pp.evaluate(() => { const c = Array.from(document.querySelectorAll('#essayList .essay')).find(x => /Why do you want to work at Virtu/.test(x.innerText)); Array.from(c.querySelectorAll('button')).find(b => b.textContent.trim() === 'Draft with Claude Code').click(); });
    await pp.waitForFunction(w => Array.from(document.querySelectorAll('#essayList .essay textarea')).some(t => t.value === w), WHY, { timeout: 30000 }).catch(() => {});
    const box = await pp.evaluate(w => Array.from(document.querySelectorAll('#essayList .essay textarea')).some(t => t.value === w), WHY);
    const vals = box ? null : await pp.evaluate(() => Array.from(document.querySelectorAll('#essayList .essay')).map(c => ({ q: c.innerText.slice(0, 60), v: (c.querySelector('textarea') || {}).value, meta: Array.from(c.querySelectorAll('.meta')).map(m => m.textContent).join(' | ') })));
    check(box, 'the popup\'s "Draft with Claude Code" puts Claude Code\'s answer in that question\'s draft box', { btn, vals });
  } else {
    console.log('  - the popup has no "Draft with Claude Code" button in this copy (webui\'s popup.js not merged); asking through the popup page instead', btn);
    const r = await msg(pp, { type: 'claude.essay', question: 'Why do you want to work at Virtu?', label: 'Why do you want to work at Virtu?', context: { company: 'Virtu Financial', jobTitle: 'Quantitative Trader Internship 2027' }, profile: { ...PROFILE.common, ...PROFILE.finance }, mode: 'finance', samples: [] });
    check(r.ok && r.result.text === WHY && /^claude-code\//.test(r.result.model), 'an essay asked from the popup comes back from Claude Code, as written', r);
  }
  const run = hostLog().slice(n0).find(x => x.type === 'run' && /Why do you want to work at Virtu/.test(x.question)) || {};
  check(run.model === 'opus' && run.timeoutSec === 180 && run.sysLen > 200, 'it went to Claude Code with the essay model (opus), a 180 s limit and the essay instructions as the system text', run);
  check(run.voice && run.more, 'it carries the guide to how you write and the research list of what gives AI writing away', { voice: run.voice, more: run.more, sysLen: run.sysLen });

  console.log('— your writing samples and the job board\'s posting');
  // the service worker's fetch, wrapped: a Lever listing is answered here; every request is noted (never the real site)
  await sw.evaluate(() => {
    const real = self.fetch.bind(self); self.__realFetch = self.fetch; self.__asked = [];
    self.fetch = (u, o) => {
      const url = String((u && u.url) || u); self.__asked.push({ url, credentials: o && o.credentials });
      if (/^https:\/\/api\.lever\.co\/v0\/postings\/examplelabs\//.test(url)) return Promise.resolve(new Response(JSON.stringify({ text: 'Software Engineer Intern', descriptionPlain: 'LISTING-MARKER ' + 'Example Labs builds scheduling software for clinics. '.repeat(12), lists: [{ text: 'What you will do', content: 'Ship features in TypeScript.' }], additionalPlain: '' }), { status: 200, headers: { 'content-type': 'application/json' } }));
      return real(u, o);
    };
  });
  await roomFor(5);
  const SAMPLES = [
    { title: 'Cover letter: example internship', kind: 'application', text: 'Dear Hiring Team,\n\n' + 'I built a small tool for my lab and kept it running for a year. '.repeat(30) },
    { title: 'History essay', text: 'The archive was thin, so I read every page twice. '.repeat(160) },
    { title: 'Response paper', text: 'Tambiah reads ritual as a kind of performance. '.repeat(120) },
    { title: 'Lab report', text: 'We measured the decay twice and kept both runs. '.repeat(90) }
  ];
  const LEVER = 'https://jobs.lever.co/examplelabs/0f6a4c1e-1111-4222-8333-944455556666/apply';
  scenario({ signedIn: true, text: 'I would like to build scheduling tools for clinics at Example Labs, because my study planner taught me how much a schedule matters to the people who use it.' });
  const ask = q => msg(pp, { type: 'claude.essay', fresh: true, question: q, label: q, context: { company: 'Example Labs', jobTitle: 'Software Engineer Intern', url: LEVER, description: '' }, profile: { ...PROFILE.common, ...PROFILE.tech }, mode: 'tech', samples: SAMPLES });
  const n4 = hostLog().length;
  let er4 = await ask('Why Example Labs?');
  const ev = hostLog().slice(n4).find(x => x.type === 'run' && x.question === 'Why Example Labs?') || {};
  check(er4.ok && ev.samples === 4, 'every one of your writing samples is in the prompt (4 of 4, with Claude Code\'s larger budget)', ev);
  check(ev.listing, 'an /apply page with no job description: the posting comes from the job board\'s public listing', ev);
  er4 = await ask('What would you build first?');
  const asked = await sw.evaluate(() => self.__asked);
  const lever = asked.filter(a => /api\.lever\.co/.test(a.url));
  check(er4.ok && lever.length === 1 && lever[0].credentials === 'omit', 'the listing is read once for both essays of the page, without cookies', asked);
  const n5 = asked.length;
  er4 = await msg(pp, { type: 'claude.essay', fresh: true, question: 'Why us?', label: 'Why us?', context: { company: 'Example Labs', jobTitle: 'Intern', url: `http://localhost:${PORT}/form.html?essay=1`, description: '' }, profile: { ...PROFILE.common, ...PROFILE.tech }, mode: 'tech', samples: [] });
  const after = (await sw.evaluate(() => self.__asked)).slice(n5);
  check(er4.ok && !after.some(a => /essay=1/.test(a.url)), 'a site with no public listing: Prism does not fetch the page itself for an essay', after);
  await sw.evaluate(() => { self.fetch = self.__realFetch; delete self.__realFetch; delete self.__asked; });   // (fetch is the global object's own property: put the original back, never delete it)

  console.log('— plain errors, the Opus fallback, resume reading, a cover letter');
  scenario({ signedIn: true, run: 'limit' });
  let r = await msg(pp, { type: 'claude.essay', fresh: true, question: 'Why do you want to work at Virtu?', label: 'Why do you want to work at Virtu?', context: { company: 'Virtu Financial' }, profile: { ...PROFILE.common, ...PROFILE.finance }, mode: 'finance', samples: [] });
  check(!r.ok && /^Your Claude plan’s usage limit is reached\./.test(r.error) && !/[{}]|Error:|undefined/.test(r.error), 'at the usage limit the essay fails with one plain sentence (no codes, no JSON)', r);
  scenario({ signedIn: true, run: 'no-opus', text: WHY });
  const n1 = hostLog().length;
  r = await msg(pp, { type: 'claude.essay', fresh: true, question: 'Why do you want to work at Virtu?', label: 'Why do you want to work at Virtu?', context: { company: 'Virtu Financial' }, profile: { ...PROFILE.common, ...PROFILE.finance }, mode: 'finance', samples: [] });
  const tries = hostLog().slice(n1).filter(x => x.type === 'run').map(x => x.model);
  check(r.ok && r.result.model === 'claude-code/claude-sonnet-5-5' && /used sonnet instead/.test(r.result.modelNote || '') && tries.join() === 'opus,sonnet', 'a plan without Opus in Claude Code: Sonnet answers, and the reply says so', { r, tries });
  const RESUME_JSON = JSON.stringify({ resumeText: 'Jane Doe, Example University', profile: { firstName: 'Jane', lastName: 'Doe', email: 'jane.doe@example.com', skills: ['Python'] } });
  scenario({ signedIn: true, text: RESUME_JSON });
  const n2 = hostLog().length;
  r = await msg(opt, { type: 'claude.extractResume', text: PROFILE.tech.resumeText, file: { name: 'r.pdf', type: 'application/pdf', base64: 'JVBERi0xLjQK' } });
  const rr = hostLog().slice(n2).find(x => x.type === 'run') || {};
  check(r.ok && r.result.profile && r.result.profile.firstName === 'Jane' && rr.resumeText && rr.model === 'sonnet' && rr.timeoutSec === 240, 'resume to profile JSON works through Claude Code (the resume\'s text, not the PDF; resume model sonnet, 240 s)', { r, rr });
  check(!rr.voice && !rr.more, 'resume reading carries no writing guide (a request that must return data)', rr);
  r = await msg(opt, { type: 'claude.extractResume', file: { name: 'scan.pdf', type: 'application/pdf', base64: 'JVBERi0xLjQK' } });
  check(!r.ok && /cannot read a scan or a picture/.test(r.error), 'a scan with no text: a plain note that Claude Code gets text only, pointing to claude.ai', r);
  const LETTER = 'Dear Hiring Team,\n\nI am applying for the Quantitative Trader Internship at Virtu Financial. I study Computer Science at Example University. I like testing an idea until it holds up, and I learn the most when I check my own results against real data. Last spring I built a small study planner for my classmates that suggests when to review each topic, and I kept improving it from their feedback after every exam.\n\nI would bring that habit of careful checking to your team.\n\nSincerely,\nJane Doe';
  scenario({ signedIn: true, text: LETTER });
  r = await msg(opt, { type: 'ai.run', tool: 'cover', mode: 'tech', job: { company: 'Virtu Financial', jobTitle: 'Quantitative Trader Internship', url: `http://localhost:${PORT}/form.html`, description: 'Virtu is seeking interns to work on live trading problems with Python and data.' } });
  check(r.ok && r.result.api === true && r.result.version.status === 'ready' && /^claude-code\//.test(r.result.version.model || '') && /Example University/.test(r.result.version.text || ''), 'a cover letter for a job (dashboard / card "Letter") is written by Claude Code', r.ok ? { api: r.result.api, status: r.result.version.status, model: r.result.version.model } : r);
  const st = await sw.evaluate(async () => { const { aiUsage, aiStatus } = await chrome.storage.local.get(['aiUsage', 'aiStatus']); const mo = Object.values(aiUsage.months)[0]; return { cost: mo.cost, rows: Object.entries(mo.models).map(([id, x]) => [id, x.provider, x.cost]), note: aiStatus.note }; });
  check(st.cost === 0 && st.rows.length && st.rows.every(([id, p, c]) => /^claude-code\//.test(id) && p === 'claudecode' && c === 0), 'every Claude Code request is recorded with provider "claudecode" and no cost', st);

  console.log('— automatic essays');
  const fillOnCard = async (file = 'form.html') => {
    const pg = await ctx.newPage(); await pg.goto(`http://localhost:${PORT}/${file}?x=${Date.now()}`); await pg.bringToFront();
    await pg.waitForFunction(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot && h.shadowRoot.querySelector('.go'); }, null, { timeout: 15000 });
    await pg.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go').click());
    await pg.waitForFunction(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go.busy, .go[disabled]'), null, { timeout: 5000 }).catch(() => {});
    await pg.waitForFunction(() => { const g = document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go'); return g && !g.disabled && !g.classList.contains('busy'); }, null, { timeout: 90000 }).catch(() => {});
    return pg;
  };
  const why = pg => pg.evaluate(() => (document.getElementById('why') || {}).value || '');
  scenario({ signedIn: true, texts: { 'Why do you want to work at Virtu?': WHY, 'Tell us about a project you are proud of (max 1500 characters)': PROJECT } });
  let n3 = hostLog().length;
  let pg = await fillOnCard(); await pause(4000);
  check((await why(pg)) === '' && !hostLog().slice(n3).some(x => x.type === 'run'), 'off (the default): a fill does not send the essay questions to Claude Code (and with no local model, nothing writes them)', { why: await why(pg) });
  await pg.close();
  await opt.bringToFront(); await opt.click('#autoEssaysClaudeCode'); await pause(700);
  const ccOn = async () => (await sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings.autoEssaysClaudeCode)) === true;
  for (let i = 0; i < 20 && !(await ccOn()); i++) await pause(250);   // (with two suites running, the save can take longer than 700 ms)
  check(await ccOn(), 'ticking "Let Claude Code write them" saves it');
  await roomFor(5);
  n3 = hostLog().length;
  pg = await fillOnCard();
  const okAuto = await (async () => { const t0 = Date.now(); while (Date.now() - t0 < 30000) { if ((await why(pg)) === WHY) return true; await pause(300); } return false; })();
  const rep = await sw.evaluate(async u => { const tab = (await chrome.tabs.query({})).find(x => (x.url || '').startsWith(u)); const d = (await chrome.storage.session.get('tab:' + tab.id))['tab:' + tab.id] || {}; return ((d.report || {}).fields || []).filter(f => /Why do you want/.test(f.label || '')).map(f => ({ status: f.status, model: f.model, note: f.note, confirm: !!f.confirm })); }, pg.url());
  check(okAuto && rep[0] && rep[0].status === 'filled' && /^claude-code\//.test(rep[0].model) && rep[0].confirm && /^Written by Claude Code\. Read it before you submit\./.test(rep[0].note), 'on: after a fill, Claude Code writes the empty essay question into its box, marked "check" in the review', { okAuto, rep });
  check(hostLog().slice(n3).filter(x => x.type === 'run' && x.question).length >= 1, '…through the helper', hostLog().slice(n3).map(x => x.question));
  await pg.close();

  console.log('— which essays Claude Code writes, and in what order');
  // test/essayorder.html: eight boxes as Palantir's form has them, three required, four optional questions, one optional
  // catch-all ("Provide any further context on preference.")
  scenario({ signedIn: true, text: PROJECT });
  await roomFor(8);
  const n6 = hostLog().length;
  const eo = await fillOnCard('essayorder.html');
  const EO = /Example Labs didn't exist|hardest technical challenge you've faced in a project|two engineering roles|Insert other preferred location|one thing that is not on your resume|worked with a team to meet a deadline|outside class|further context on preference/;   // (the form page's automatic essays may still be finishing)
  const written = () => hostLog().slice(n6).filter(x => x.type === 'run' && x.question && !x.revise && EO.test(x.question)).map(x => x.question);
  for (let t0 = Date.now(); Date.now() - t0 < 45000 && written().length < 6; ) await pause(400);
  await pause(1500);
  const qs = written();
  const boxes = await eo.evaluate(() => Object.fromEntries(Array.from(document.querySelectorAll('textarea')).map(t => [t.id, t.value.length])));
  check(qs.length === 6, 'Claude Code writes six of the seven questions (the local model would write four)', qs);
  check(qs.slice(0, 3).every(q => /\(Approx\. 200 words\)$|which of them interests you more/i.test(q)) && /didn't exist/.test(qs[0]) && /hardest/.test(qs[1]) && /two engineering roles/.test(qs[2]), 'the three required questions first, in page order (the role question used to be left out as the fifth box)', qs);
  check(!qs.some(q => /further context on preference\.?$/.test(q)) && boxes.ctx === 0, 'the optional catch-all "Provide any further context" is left to you', { qs, ctx: boxes.ctx });
  check(boxes.other > 0 && boxes.hard > 0 && boxes.roles > 0 && boxes.where > 0 && boxes.proud > 0 && boxes.team > 0 && boxes.outside === 0, 'then the optional questions in page order; the seventh waits for you', boxes);
  await eo.close();
} catch (e) {
  console.log('  ✗ the suite crashed:', e && e.stack ? e.stack.split('\n').slice(0, 4).join(' | ') : e);
  fails.push('crash');
} finally {
  if (ctx) await ctx.close().catch(() => {});
  server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(fails.length ? `\n${fails.length} FAILED` : '\nALL PASSED');
process.exit(fails.length ? 1 : 0);
