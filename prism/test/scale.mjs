/* Scale test (internal, no real network): the extension's Autopilot runs against the REAL SimplifyJobs list (thousands
   of Summer 2027 postings) with every job board routed to local fixtures, so selection, de-duplication, eligibility
   reading and tab filling are exercised end to end at scale without touching a real site.
   Run: PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS=1 node test/scale.mjs [path/to/listings.json]
   (AP_PORT=… moves the https fixture server, plain http goes on AP_PORT+1; default 8443 and 8780) */
import { createRequire } from 'node:module';
import { EXT } from './ext.mjs';
const { chromium } = await import('./pw.mjs');
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';

const root = path.resolve(new URL('..', import.meta.url).pathname);
const listingsPath = process.argv[2] || path.join(root, 'test', 'out', 'listings.json');
if (!fs.existsSync(listingsPath)) { console.error('listings.json missing — download https://raw.githubusercontent.com/SimplifyJobs/Summer2027-Internships/dev/.github/scripts/listings.json to ' + listingsPath); process.exit(2); }
const listings = JSON.parse(fs.readFileSync(listingsPath, 'utf8'));
const form = fs.readFileSync(path.join(root, 'test', 'greenhouse.html'), 'utf8');
// a posting text per job id: deterministic mix of eligible / ineligible / silent postings
const texts = {
  cit: 'About the role. You will build systems. Qualifications: Must be a U.S. citizen due to government contracts. Pursuing a BS in Computer Science.',
  nospon: 'About the role. Qualifications: Currently pursuing a Bachelor\'s degree. We are unable to sponsor or take over sponsorship of an employment visa at this time.',
  senior: 'About the role. Qualifications: Pursuing a Bachelor\'s degree with an expected graduation date between December 2027 and June 2028. Strong CS fundamentals.',
  soph: 'About the role. Qualifications: Currently pursuing a Bachelor\'s degree in Computer Science, graduating in 2028 or 2029. Rising juniors are encouraged to apply. Strong CS fundamentals.',
  silent: 'About the role. You will write code with a great team. Qualifications: Pursuing a degree in Computer Science or related field. Experience with Python or Java.',
  phd: 'About the role. Qualifications: Currently enrolled in a PhD program in Computer Science or related field. Publications a plus.'
};
const KINDS = Object.keys(texts);
const kindFor = s => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return KINDS[h % KINDS.length]; };
const served = { api: 0, page: 0 };

// Every host in the world → this machine. Chromium is started with --host-resolver-rules (all names → 127.0.0.1),
// --testing-fixed-https-port / --testing-fixed-http-port (all traffic → our ports) and --ignore-certificate-errors, so
// the worker's posting fetches AND the tabs Autopilot opens are served by the fixture server below — no real site is touched.
import https from 'node:https';
import { execSync } from 'node:child_process';
const certDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ap-cert-'));
execSync(`openssl req -x509 -newkey rsa:2048 -nodes -keyout ${certDir}/key.pem -out ${certDir}/cert.pem -days 2 -subj "/CN=applypilot-test" 2>/dev/null`);
function handler(req, res) {
  const host = String(req.headers.host || '').replace(/:\d+$/, ''); const u = `https://${host}${req.url}`; const k = kindFor(u.replace(/[?#].*$/, '')); const text = texts[k];
  const isApi = (/boards-api\.greenhouse\.io$/.test(host) && /\/v1\/boards\/[^/]+\/jobs\/\d+/.test(req.url)) || /^api\.lever\.co$/.test(host) || /^api\.ashbyhq\.com$/.test(host) || /\/wday\/cxs\//.test(req.url);
  let body, ct = 'text/html';
  if (/boards-api\.greenhouse\.io$/.test(host) && /\/v1\/boards\/[^/]+\/jobs\/\d+/.test(req.url)) { served.api++; ct = 'application/json'; body = JSON.stringify({ title: 'Software Engineer Intern', location: { name: 'New York, NY' }, content: `<p>${text}</p>` }); }
  else if (/^api\.lever\.co$/.test(host)) { served.api++; ct = 'application/json'; body = JSON.stringify({ text: 'Software Engineer Intern', descriptionPlain: text, lists: [], additionalPlain: '' }); }
  else if (/^api\.ashbyhq\.com$/.test(host)) { served.api++; ct = 'application/json'; const id = (req.url.match(/\/([0-9a-f-]{20,})/) || [])[1]; body = JSON.stringify({ jobs: [{ id: id || 'x', title: 'Software Engineer Intern', descriptionPlain: text, jobUrl: u }] }); }
  else if (/\/wday\/cxs\//.test(req.url)) { served.api++; ct = 'application/json'; body = JSON.stringify({ jobPostingInfo: { title: 'Software Engineer Intern', location: 'Austin, TX', jobDescription: `<p>${text}</p>` } }); }
  else if (/raw\.githubusercontent\.com$/.test(host)) { ct = 'application/json'; body = '[]'; }
  else { served.page++; body = `<!doctype html><html><head><meta charset="utf-8"><title>Software Engineer Intern - ${host}</title></head><body><h1>Software Engineer Intern</h1><div class="job-description">${text}</div><h2>Apply for this job</h2><form><label for="first_name">First Name</label><input id="first_name" name="first_name"><label for="last_name">Last Name</label><input id="last_name" name="last_name"><label for="email">Email</label><input id="email" type="email" name="email"><label for="phone">Phone</label><input id="phone" type="tel" name="phone"><label for="q1">Why do you want to work here?</label><textarea id="q1" name="question_1"></textarea><button type="button">Submit application</button></form></body></html>`; }
  void isApi;
  const send = () => { res.writeHead(200, { 'content-type': ct, 'access-control-allow-origin': '*' }); res.end(body); };
  if (slowApi && isApi) setTimeout(send, slowApi); else send();      // a slow posting API: keeps a run busy reading postings
}
let slowApi = 0;
const HTTPS_PORT = Number(process.env.AP_PORT) || 8443;   // AP_PORT=… so two suites can run at once
const HTTP_PORT = process.env.AP_PORT ? HTTPS_PORT + 1 : 8780;
const httpsServer = https.createServer({ key: fs.readFileSync(`${certDir}/key.pem`), cert: fs.readFileSync(`${certDir}/cert.pem`) }, handler);
const httpServer = http.createServer(handler);
await new Promise(r => httpsServer.listen(HTTPS_PORT, r)); await new Promise(r => httpServer.listen(HTTP_PORT, r));

const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'ap-scale-'));
const ctx = await chromium.launchPersistentContext(userData, { headless: true, channel: 'chromium', ignoreHTTPSErrors: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-first-run', '--no-proxy-server', '--host-resolver-rules=MAP * 127.0.0.1', `--testing-fixed-https-port=${HTTPS_PORT}`, `--testing-fixed-http-port=${HTTP_PORT}`, '--ignore-certificate-errors'], viewport: { width: 1200, height: 900 } });
let sw = ctx.serviceWorkers()[0]; if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
const extId = new URL(sw.url()).host;
const swErrors = []; sw.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') swErrors.push(m.text().slice(0, 200)); });
await new Promise(r => setTimeout(r, 1500));
for (const p of ctx.pages()) if (p.url().includes('options.html')) await p.close();

const sp = await ctx.newPage(); await sp.goto(`chrome-extension://${extId}/options/options.html`); await new Promise(r => setTimeout(r, 500));
// what Jo already applied to (by page title / apply link, as the tracker would hold them)
const applied = [
  { company: 'Two Sigma', title: 'Software Engineering Intern (Summer 2027)', url: '', status: 'Applied' },
  { company: 'HP IQ', title: 'Software Engineering Intern, AML Platform (Summer 2027)', url: 'https://job-boards.greenhouse.io/hpiq/jobs/6114781004', status: 'Applied' },
  { company: 'Amazon', title: 'Software Development Engineer Intern', url: '', status: 'Applied' }
];
const t0 = Date.now();
// normalise the list the way the worker does (lib/jobs.js) and store it as the cache
const normalised = await (async () => { const vm = await import('node:vm'); const code = fs.readFileSync(path.join(root, 'lib', 'jobs.js'), 'utf8'); const g = { globalThis: null }; const sandbox = { console }; sandbox.globalThis = sandbox; vm.createContext(sandbox); vm.runInContext(code, sandbox); return sandbox.APJobs.fromSimplify(listings); })();
console.log(`listings: ${listings.length} rows → ${normalised.length} active postings`);
await sp.evaluate(({ items, applied }) => new Promise(res => chrome.storage.local.get(['settings'], d => {
  const now = Date.now();
  const tracker = applied.map((a, i) => ({ id: 't' + i, company: a.company, title: a.title, url: a.url, urls: a.url ? [a.url] : [], nurl: '', key: `${a.company.toLowerCase().replace(/[^a-z0-9]+/g, '')}|${a.title.toLowerCase().replace(/[^a-z0-9]+/g, '')}`, status: a.status, mode: 'tech', score: null, notes: '', source: 'import', savedAt: now, appliedAt: now, updatedAt: now, history: [] }));
  chrome.storage.local.set({ jobsCache: { fetchedAt: now, items, newIds: [] }, autopilotQueue: [], tracker, settings: { ...(d.settings || {}), connection: 'claudeai', apiKey: '', ollamaAuto: false, jobFilters: { terms: ['Summer 2027'], hideTracked: true }, autopilot: { enabled: true, maxOpen: 5, draftEssays: false, includeSignIn: true, allowUnclear: true, aiEligibility: false, usOnly: true, onePerCompany: true } } }, () => res());
})), { items: normalised, applied });
const run = await sp.evaluate(() => new Promise(res => chrome.runtime.sendMessage({ type: 'autopilot.run' }, r => res(r))));
const secs = Math.round((Date.now() - t0) / 1000);
const q = await sp.evaluate(() => new Promise(res => chrome.storage.local.get('autopilotQueue', d => res(d.autopilotQueue || []))));
console.log('run', JSON.stringify(run), secs + 's', 'served', JSON.stringify(served));
const fails = [];
const check = (c, m, x) => { if (c) console.log('  ✓', m); else { console.log('  ✗', m, x !== undefined ? JSON.stringify(x) : ''); fails.push(m); } };
const ready = q.filter(x => x.status === 'ready'), inel = q.filter(x => x.status === 'ineligible');
console.log('\nREADY:'); for (const x of ready) console.log('  ', x.company, '—', x.title, '|', x.eligibility && x.eligibility.verdict, '|', (x.eligibility && (x.eligibility.notes[0] || '')).slice(0, 80), '|', x.filled, 'filled');
console.log('INELIGIBLE (first 12):'); for (const x of inel.slice(0, 12)) console.log('  ', x.company, '—', x.title, '|', (x.note || '').slice(0, 90));
console.log('OTHER:', JSON.stringify(q.filter(x => !['ready', 'ineligible'].includes(x.status)).map(x => [x.company, x.status, x.note])));
check(run.ok && run.result.added === 5 && ready.length === 5, 'opened and prepared exactly 5 applications', run.result);
check(run.result.checked <= 40, 'read at most 40 postings in one run', run.result.checked);
const pids = ready.map(x => x.url); check(new Set(pids).size === pids.length, 'no posting opened twice');
check(new Set(ready.map(x => x.company.toLowerCase())).size === ready.length, 'one role per company');
check(!q.some(x => /two sigma|hp iq|amazon/i.test(x.company)), 'companies already applied to were skipped entirely', q.filter(x => /two sigma|hp iq|amazon/i.test(x.company)).map(x => x.company));
check(inel.every(x => /citizen|sponsor|graduat|PhD|graduate students/i.test(x.note || '')), 'every skip has a reason quoting the posting', inel.filter(x => !/citizen|sponsor|graduat|PhD|graduate students/i.test(x.note || '')).map(x => x.note));
check(ready.every(x => x.eligibility && ['eligible', 'unclear'].includes(x.eligibility.verdict)), 'prepared postings are eligible or unclear-but-open');
check(ready.every(x => x.filled >= 3), 'each prepared tab was actually filled', ready.map(x => x.filled));
check(!swErrors.some(e => /TypeError|ReferenceError|Uncaught/.test(e)), 'no exceptions in the worker', swErrors.filter(e => /TypeError|ReferenceError|Uncaught/.test(e)).slice(0, 5));
check(secs < 240, `run finished in ${secs}s`);
// a second run with the 5 still open adds nothing; closing one frees a slot
const run2 = await sp.evaluate(() => new Promise(res => chrome.runtime.sendMessage({ type: 'autopilot.run' }, r => res(r))));
check(run2.ok && run2.result.added === 0, 'with 5 open, the next run waits', run2.result);
const tabs = ctx.pages().filter(p => /^https?:\/\//.test(p.url()) && !/chrome-extension/.test(p.url()));
if (tabs[0]) { await tabs[0].close(); await new Promise(r => setTimeout(r, 900)); }
const run3 = await sp.evaluate(() => new Promise(res => chrome.runtime.sendMessage({ type: 'autopilot.run' }, r => res(r))));
check(run3.ok && run3.result.added === 1, 'closing one frees a slot and the next eligible posting is prepared', run3.result);
const q3 = await sp.evaluate(() => new Promise(res => chrome.storage.local.get('autopilotQueue', d => res(d.autopilotQueue || []))));
check(new Set(q3.filter(x => x.status === 'ready').map(x => x.company.toLowerCase())).size === q3.filter(x => x.status === 'ready').length, 'still one role per company after refill');
// a tab you close WHILE a run is busy reading postings stays closed (the run used to save its old copy of the queue,
// turning it back into "ready")
await sp.evaluate(() => new Promise(res => chrome.storage.local.get('settings', d => chrome.storage.local.set({ settings: { ...d.settings, autopilot: { ...d.settings.autopilot, maxOpen: 6 } } }, res))));
slowApi = 2500;
const runP = sp.evaluate(() => new Promise(res => chrome.runtime.sendMessage({ type: 'autopilot.run' }, r => res(r))));
await new Promise(r => setTimeout(r, 1200));
const victimTab = ctx.pages().filter(p => /^https?:\/\//.test(p.url()) && !/chrome-extension/.test(p.url()))[0];
const victimUrl = victimTab ? victimTab.url() : '';
if (victimTab) await victimTab.close();
const run4 = await runP; slowApi = 0;
const q4 = await sp.evaluate(() => new Promise(res => chrome.storage.local.get('autopilotQueue', d => res(d.autopilotQueue || []))));
const victim = q4.find(x => victimUrl && (x.applyUrl === victimUrl || x.url === victimUrl || victimUrl.startsWith(x.applyUrl || '~')));
console.log('race run:', JSON.stringify(run4 && run4.result), 'victim:', victim && [victim.company, victim.status, victim.note]);
check(!!victim && victim.status === 'closed', 'a tab closed while a run is reading postings stays closed (not flipped back to ready)', victim && { status: victim.status, note: victim.note });
console.log('\nworker console (errors/warnings):', swErrors.slice(0, 8));
await ctx.close(); httpsServer.close(); httpServer.close(); fs.rmSync(userData, { recursive: true, force: true }); fs.rmSync(certDir, { recursive: true, force: true });
if (fails.length) { console.log(`\n${fails.length} FAILED:`); fails.forEach(f => console.log(' -', f)); process.exit(1); } else console.log('\nALL SCALE CHECKS PASSED');
