/* Cover letters & job search (2.16): the employer's name on real ATS address patterns (routed fixtures), correcting it on
   the card, letters written for one job deleted after 24 hours (base letter kept), the popup's cover-letter viewer,
   Workday career sites as job alerts and the investment-bank starter pack in Job matches.
   Run: node test/letters.mjs */
import { createRequire } from 'node:module';
import { EXT } from './ext.mjs';
const { chromium } = await import('./pw.mjs');
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const root = path.resolve(new URL('..', import.meta.url).pathname);
const outDir = path.join(root, 'test', 'out'); fs.mkdirSync(outDir, { recursive: true });
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'ap-letters-'));
const ctx = await chromium.launchPersistentContext(userData, {
  headless: true, channel: 'chromium',
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-first-run'],
  viewport: { width: 1200, height: 900 }, acceptDownloads: true
});
let sw = ctx.serviceWorkers()[0];
if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
const extId = new URL(sw.url()).host;
await new Promise(r => setTimeout(r, 1200));
for (const p of ctx.pages()) if (p.url().includes('options.html')) await p.close();

const fails = [];
const check = (cond, msg, extra) => { if (cond) console.log('  ✓', msg); else { console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra) : ''); fails.push(msg); } };
const pause = ms => new Promise(r => setTimeout(r, ms));
// a crash (a page or the browser gone on a busy machine) is reported on stdout too, with where it happened, and the
// browser still closes: a run once ended with no log at all
process.on('uncaughtException', async e => { console.log(`\n  ✗ CRASHED: ${String((e && e.stack) || e).split('\n').slice(0, 4).map(l => l.trim()).join(' | ')}`); await ctx.close().catch(() => {}); process.exit(2); });

// ------------------------------------------------------------------ fixtures served on real ATS addresses
const GIF = 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';
const filler = 'You will work on real problems with a small team, write and ship code or analysis that is used every day, and learn from people who care about mentoring. We value curiosity, rigor and clear writing. The program runs ten weeks in the summer and ends with a final presentation to senior leaders. ';
function html({ title, h1 = '', desc = '', ld = null, og = '', logo = '', extra = '' }) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title>${og ? `<meta property="og:site_name" content="${og}">` : ''}${ld ? `<script type="application/ld+json">${JSON.stringify(ld)}</script>` : ''}</head>
<body>${logo ? `<header><img alt="${logo}" src="${GIF}" width="140" height="32"></header>` : ''}<main><h1>${h1}</h1><div class="job-description">${desc}<p>${filler}</p></div>${extra}<button>Apply</button></main></body></html>`;
}
const IBJD = '<h3>Responsibilities</h3><ul><li>Build financial models (DCF, LBO, comparable companies) in Excel</li><li>Prepare pitch books and valuation analysis for mergers and acquisitions</li><li>Research industries, companies and capital markets transactions</li></ul><h3>Qualifications</h3><ul><li>Pursuing a bachelor\'s degree in finance, economics, accounting or a related field</li><li>Strong Excel, PowerPoint and analytical skills; attention to detail</li><li>Interest in investment banking, corporate finance and valuation</li></ul>';
// Workday as CrowdStrike's career site has it: the cookie notice in an h1 above everything, the title in the posting header
const WD_COOKIE = (main, title, ld) => `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title>${ld ? `<script type="application/ld+json">${JSON.stringify(ld)}</script>` : ''}</head><body><div><h1>The Contoso Cyber Careers portal uses cookies to optimize the portal functionality and provide you with a better experience. To learn more or to change your cookie preferences, please visit the Workday privacy policy.</h1></div><main>${main}</main></body></html>`;
const posting = (org, title) => ({ '@context': 'https://schema.org', '@type': 'JobPosting', title, hiringOrganization: { '@type': 'Organization', name: org }, jobLocation: { '@type': 'Place', address: { addressLocality: 'New York', addressRegion: 'NY' } } });
const longDate = t => new Date(t).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
const IN5 = Date.now() + 5 * 864e5, IN2 = Date.now() + 2 * 864e5;
const PAGES = {
  'https://job-boards.greenhouse.io/stripe/jobs/7000001': html({ title: 'Job Application for Software Engineering Intern at Stripe', h1: 'Software Engineering Intern', desc: '<p>Stripe builds economic infrastructure for the internet.</p>', extra: '<form><label for="cover_letter">Cover Letter</label><input type="file" id="cover_letter"></form>' }),
  'https://job-boards.greenhouse.io/wehrtyou/jobs/7000002': html({ title: 'Job Application for Software Engineering Intern at Hudson River Trading', h1: 'Software Engineering Intern', desc: '<p>We are a quantitative trading firm.</p>' }),
  'https://jobs.lever.co/palantir/0a1b2c3d-1111-2222-3333-444455556666': html({ title: 'Palantir Technologies - Forward Deployed Software Engineer, Intern', h1: 'Forward Deployed Software Engineer, Intern' }),
  'https://jobs.ashbyhq.com/openai/0a1b2c3d-1111-2222-3333-444455556667': html({ title: 'Research Engineer Intern', h1: 'Research Engineer Intern', desc: '<p>OpenAI is an AI research and deployment company. At OpenAI, we believe artificial intelligence can help solve the world’s hardest problems.</p>' }),
  'https://ghr.wd1.myworkdayjobs.com/en-US/Lateral-US/job/New-York/Investment-Banking-Summer-Analyst_R100': html({ title: 'Investment Banking Summer Analyst', h1: 'Investment Banking Summer Analyst', desc: IBJD, ld: posting('Bank of America Corporation', 'Investment Banking Summer Analyst') }),
  'https://ghr.wd1.myworkdayjobs.com/en-US/Lateral-US/job/New-York/Investment-Banking-Summer-Analyst_R100/apply/applyManually': html({ title: 'Apply', h1: 'My Information', extra: '<form><label for="fn">First Name</label><input id="fn"><label for="ln">Last Name</label><input id="ln"><label for="em">Email</label><input id="em"></form>' }),
  'https://nvidia.wd5.myworkdayjobs.com/en-US/NVIDIAExternalCareerSite/job/US-CA-Santa-Clara/Software-Intern_JR1': html({ title: 'Software Engineering Intern', h1: 'Software Engineering Intern', desc: '<p>NVIDIA pioneered accelerated computing. Our interns at NVIDIA work on GPUs, CUDA and AI systems used by NVIDIA customers worldwide.</p>' }),
  'https://careers.northwindbank.com/job/123': html({ title: 'Summer Analyst – Investment Banking', h1: 'Summer Analyst – Investment Banking', og: 'Northwind Bank Careers', ld: posting('Northwind Bank, N.A.', 'Summer Analyst') }),
  'https://careers.contoso-capital.com/apply/55': html({ title: 'Apply', h1: 'Summer Analyst Program', logo: 'Contoso Capital logo' }),
  'https://apply.example-ats.net/job/123': html({ title: 'Summer Analyst Program', h1: 'Summer Analyst Program', desc: '<h2>About Fabrikam Partners</h2><p>Fabrikam Partners is a leading independent investment bank advising on mergers, restructurings and capital raises.</p><p>Fabrikam Partners is an equal opportunity employer.</p>' }),
  'https://job-boards.greenhouse.io/deadlineco/jobs/7000009': html({ title: 'Job Application for Investment Banking Summer Analyst at Deadline Capital', h1: 'Investment Banking Summer Analyst', desc: IBJD + `<p><b>Application deadline:</b> ${longDate(IN5)} at 11:59 PM ET. Applications are reviewed on a rolling basis.</p>` }),
  'https://jobs.example-careers.com/apply/1': html({ title: 'Job Application for Software Development Engineer in Test Intern - Undergraduate at US Internships Public Careers Site', h1: 'Software Development Engineer in Test Intern', desc: '<p>Role Summary: Join the engineering teams at Sony Interactive Entertainment (SIE) and gain hands-on experience with Python and Jenkins.</p>' }),
  'https://higher.gs.com/roles/123456': html({ title: '2027 | Americas | Investment Banking | Summer Analyst', h1: 'Investment Banking Summer Analyst', ld: posting('Goldman Sachs & Co. LLC', 'Summer Analyst') }),
  'https://bigbank.wd1.myworkdayjobs.com/en-US/External/job/New-York/Summer-Analyst_R1': html({ title: 'Summer Analyst', h1: 'Summer Analyst', desc: '<p>Join our banking team for ten weeks this summer.</p>' + IBJD }),
  'https://contosocyber.wd5.myworkdayjobs.com/en-US/contosocybercareers/job/UK-Reading/Launch-Intern_R30570': WD_COOKIE('<h2 data-automation-id="jobPostingHeader">Talent Acquisition Launch Intern</h2><div data-automation-id="jobPostingDescription"><p>As a global leader in cybersecurity, Contoso Cyber protects the people and systems that run modern organizations.</p><p>' + filler + '</p></div><button>Apply</button>', 'Talent Acquisition Launch Intern', posting('Contoso Cyber UK Limited', 'Talent Acquisition Launch Intern')),
  'https://contosocyber.wd5.myworkdayjobs.com/en-US/contosocybercareers/job/UK-Reading/Launch-Intern_R30570/apply/applyManually': WD_COOKIE('<h2>My Information</h2><form><label for="fn">First Name</label><input id="fn"><label for="ln">Last Name</label><input id="ln"><label for="em">Email</label><input id="em"></form>', 'Workday'),
  'https://aircanada.wd3.myworkdayjobs.com/en-US/External/job/Montreal/Software-Intern_R2': html({ title: 'Software Intern', h1: 'Software Intern', desc: '<p>Fly with us.</p>', ld: posting('Air Canada', 'Software Intern') }),
  'https://bigbank.wd1.myworkdayjobs.com/en-US/External/job/Boston/Markets-Summer-Analyst_R2': html({ title: 'Markets Summer Analyst', h1: 'Markets Summer Analyst', desc: '<p>Join our markets team for ten weeks this summer.</p>' + IBJD })
};
for (const host of ['contosocyber.wd5.myworkdayjobs.com', 'aircanada.wd3.myworkdayjobs.com', 'jobs.example-careers.com', 'job-boards.greenhouse.io', 'jobs.lever.co', 'jobs.ashbyhq.com', 'ghr.wd1.myworkdayjobs.com', 'nvidia.wd5.myworkdayjobs.com', 'careers.northwindbank.com', 'careers.contoso-capital.com', 'apply.example-ats.net', 'higher.gs.com', 'bigbank.wd1.myworkdayjobs.com']) {
  await ctx.route(`https://${host}/**`, route => {
    const u = route.request().url().split('#')[0].split('?')[0];
    if (/\/wday\/cxs\//.test(u)) return route.fallback();
    const body = PAGES[u];
    route.fulfill({ status: body ? 200 : 404, contentType: 'text/html', body: body || '<!doctype html><title>Not found</title><h1>Not found</h1>' });
  });
}
const companyIn = async (pg) => {
  for (let i = 0; i < 40; i++) {
    const c = await sw.evaluate(async u => { const t = (await chrome.tabs.query({})).find(x => x.url === u); if (!t) return null; try { const [r] = await chrome.scripting.executeScript({ target: { tabId: t.id }, func: () => (window.__applyPilot ? window.__applyPilot.getContext().company : null) }); return r ? r.result : null; } catch (e) { return null; } }, pg.url());
    if (c != null) return c;
    await pause(150);
  }
  return null;
};

// ------------------------------------------------------------------ 1. the employer's name
console.log('employer name:');
const want = [
  ['https://job-boards.greenhouse.io/stripe/jobs/7000001', 'Stripe', 'Greenhouse "… at Stripe"'],
  ['https://job-boards.greenhouse.io/wehrtyou/jobs/7000002', 'Hudson River Trading', 'Greenhouse board whose slug is not the name (wehrtyou)'],
  ['https://jobs.lever.co/palantir/0a1b2c3d-1111-2222-3333-444455556666', 'Palantir Technologies', 'Lever "Palantir Technologies - <role>"'],
  ['https://jobs.ashbyhq.com/openai/0a1b2c3d-1111-2222-3333-444455556667', 'OpenAI', 'Ashby slug written the way the posting writes it (openai → OpenAI)'],
  ['https://ghr.wd1.myworkdayjobs.com/en-US/Lateral-US/job/New-York/Investment-Banking-Summer-Analyst_R100', 'Bank of America', 'Workday posting: JSON-LD hiringOrganization ("Bank of America Corporation"), not the tenant "ghr"'],
  ['https://nvidia.wd5.myworkdayjobs.com/en-US/NVIDIAExternalCareerSite/job/US-CA-Santa-Clara/Software-Intern_JR1', 'NVIDIA', 'Workday tenant written as the page writes it (nvidia → NVIDIA)'],
  ['https://careers.northwindbank.com/job/123', 'Northwind Bank', 'career site: "Northwind Bank, N.A." / "Northwind Bank Careers" → Northwind Bank'],
  ['https://careers.contoso-capital.com/apply/55', 'Contoso Capital', 'header logo alt "Contoso Capital logo" (title just "Apply")'],
  ['https://apply.example-ats.net/job/123', 'Fabrikam Partners', 'posting text: "About Fabrikam Partners", "… is an equal opportunity employer"'],
  ['https://higher.gs.com/roles/123456', 'Goldman Sachs', '"Goldman Sachs & Co. LLC" → Goldman Sachs'],
  ['https://contosocyber.wd5.myworkdayjobs.com/en-US/contosocybercareers/job/UK-Reading/Launch-Intern_R30570', 'Contoso Cyber', 'Workday legal entity "Contoso Cyber UK Limited" on contosocyber.wd5.myworkdayjobs.com → the brand, Contoso Cyber (the card said "CrowdStrike UK")'],
  ['https://aircanada.wd3.myworkdayjobs.com/en-US/External/job/Montreal/Software-Intern_R2', 'Air Canada', '"Air Canada" stays Air Canada (a name, not a brand and a place)'],
  ['https://jobs.example-careers.com/apply/1', 'Sony Interactive Entertainment', 'a board named "US Internships Public Careers Site": the employer from "Join the engineering teams at Sony Interactive Entertainment"']
];
const pg = await ctx.newPage();
for (const [url, name, what] of want) {
  await pg.goto(url); const got = await companyIn(pg);
  check(got === name, `${what}: ${got}`, { url, got, want: name });
}
// the job title on a Workday page whose cookie notice is an h1: the posting header, and on the application step (no
// posting header) the posting's title seen in this tab, never "The Contoso Cyber Careers portal uses cookies…"
{
  const titleIn = async () => { for (let i = 0; i < 40; i++) { const t = await sw.evaluate(async u => { const tb = (await chrome.tabs.query({})).find(x => x.url === u); if (!tb) return null; try { const [r] = await chrome.scripting.executeScript({ target: { tabId: tb.id }, func: () => (window.__applyPilot ? window.__applyPilot.getContext().jobTitle : null) }); return r ? r.result : null; } catch (e) { return null; } }, pg.url()); if (t != null) return t; await pause(150); } return null; };
  await pg.goto('https://contosocyber.wd5.myworkdayjobs.com/en-US/contosocybercareers/job/UK-Reading/Launch-Intern_R30570');
  check(await titleIn() === 'Talent Acquisition Launch Intern', 'Workday posting with a cookie notice in an h1: the title is the posting header');
  await pg.goto('https://contosocyber.wd5.myworkdayjobs.com/en-US/contosocybercareers/job/UK-Reading/Launch-Intern_R30570/apply/applyManually');
  const t2 = await titleIn();
  check(t2 === 'Talent Acquisition Launch Intern', 'its application step ("My Information", cookie notice in an h1): still the posting\'s title, never the cookie notice', t2);
  check(await companyIn(pg) === 'Contoso Cyber', '…and still the brand, Contoso Cyber');
}
// a later step of the same application (no posting data on it) keeps the name seen on the posting
await pg.goto('https://ghr.wd1.myworkdayjobs.com/en-US/Lateral-US/job/New-York/Investment-Banking-Summer-Analyst_R100');
await companyIn(pg);
await pg.goto('https://ghr.wd1.myworkdayjobs.com/en-US/Lateral-US/job/New-York/Investment-Banking-Summer-Analyst_R100/apply/applyManually');
check(await companyIn(pg) === 'Bank of America', 'Workday application step ("Apply", no posting data): still "Bank of America" (remembered in this tab), never "Ghr"');
const cleaned = await sw.evaluate(async u => { const t = (await chrome.tabs.query({})).find(x => x.url === u); const [r] = await chrome.scripting.executeScript({ target: { tabId: t.id }, func: () => ['Stripe, Inc.', 'NVIDIA Corporation', 'The Walt Disney Company', 'The Aerospace Corporation', 'Careers at Northwind Bank', 'Morgan Stanley & Co. LLC', 'JPMorgan Chase & Co.', 'Procter & Gamble Co.', 'Bain & Company', 'Jane Street Capital, LLC'].map(x => window.__applyPilot.cleanCompany(x)) }); return r.result; }, pg.url());
check(JSON.stringify(cleaned) === JSON.stringify(['Stripe', 'NVIDIA', 'The Walt Disney Company', 'The Aerospace Corporation', 'Northwind Bank', 'Morgan Stanley', 'JPMorgan Chase', 'Procter & Gamble', 'Bain & Company', 'Jane Street Capital']), 'names cleaned for a letter (Inc., Corporation, & Co. LLC dropped; "The Walt Disney Company" kept)', cleaned);

// a name you correct on the card is used here and on this company's other postings, also after a reload
await pg.goto('https://bigbank.wd1.myworkdayjobs.com/en-US/External/job/New-York/Summer-Analyst_R1'); await pg.bringToFront();
const before = await companyIn(pg);
const cardUp = await pg.waitForFunction(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot && h.shadowRoot.querySelector('.co'); }, null, { timeout: 15000 }).then(() => true).catch(() => false);
check(cardUp, 'the card shows the company as a button you can correct', before);
if (cardUp) {
  await pause(600); await pg.screenshot({ path: path.join(outDir, 'card-company.png'), clip: { x: 760, y: 0, width: 440, height: 420 } });
  await pg.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.co').click());
  await pg.waitForFunction(() => !!document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.coin'), null, { timeout: 5000 });
  await pause(300); await pg.screenshot({ path: path.join(outDir, 'card-company-edit.png'), clip: { x: 760, y: 0, width: 440, height: 420 } });
  await pg.evaluate(() => { const i = document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.coin'); i.value = 'Big Bank Capital Markets, LLC'; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
  await pg.waitForFunction(() => /Big Bank Capital Markets/.test((document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.co') || {}).textContent || ''), null, { timeout: 5000 }).catch(() => {});
  const after = await companyIn(pg);
  await pg.reload(); const reloaded = await companyIn(pg);
  await pg.goto('https://bigbank.wd1.myworkdayjobs.com/en-US/External/job/Boston/Markets-Summer-Analyst_R2'); const other = await companyIn(pg);
  const stored = await sw.evaluate(async () => (await chrome.storage.local.get('companyNames')).companyNames || {});
  console.log('company fix:', JSON.stringify({ before, after, reloaded, other, stored }));
  check(after === 'Big Bank Capital Markets' && reloaded === after && other === after, 'corrected name ("Big Bank Capital Markets, LLC" → "Big Bank Capital Markets") is used after a reload and on the same company\'s other postings');
}

// ------------------------------------------------------------------ 2. letters written for one job: 24 hours, base letter kept
console.log('cover letters kept 24 hours:');
const opts = await ctx.newPage(); await opts.goto(`chrome-extension://${extId}/options/options.html`);
const send = msg => opts.evaluate(m => new Promise(r => chrome.runtime.sendMessage(m, x => r(x))), msg);
const H = 3600e3, now = Date.now();
const letter = (id, company, ageH, extra = {}) => ({ id, type: 'cover', mode: 'tech', company, title: 'Software Engineering Intern', url: `https://example.com/${id}`, status: 'ready', text: `Dear ${company} Hiring Team,\n\nLetter ${id}. ` + 'I build software end to end. '.repeat(20), createdAt: now - ageH * H, key: company.toLowerCase().replace(/[^a-z0-9]+/g, '') + '|softwareengineeringintern', ...extra });
const baseLetter = await sw.evaluate(async () => { const { profiles } = await chrome.storage.local.get('profiles'); return JSON.stringify({ t: (profiles.tech || {}).coverLetter || '', f: (profiles.finance || {}).coverLetter || '', c: (profiles.common || {}).coverLetter || '' }); });
await sw.evaluate(async ({ docs, now, H }) => {
  const { brain } = await chrome.storage.local.get('brain');
  const b = brain && brain.version ? brain : { version: 1, items: [], companies: {}, stats: {} };
  b.items = [{ id: 'bm-old', type: 'cover', company: 'Oldco', ck: 'oldco', text: 'An old letter for Oldco that was written two days ago and should be gone now.', source: 'ai', ts: now - 49 * H, created: now - 49 * H },
    { id: 'bm-legacy', type: 'cover', company: 'Legacy', ck: 'legacy', text: 'A letter from before 2.16 (no created field), last touched 30 hours ago, should go too.', source: 'you', ts: now - 30 * H },
    { id: 'bm-new', type: 'cover', company: 'Newco', ck: 'newco', text: 'A letter for Newco written an hour ago — it stays for the rest of the day.', source: 'ai', ts: now - 1 * H, created: now - 1 * H },
    { id: 'bm-essay', type: 'essay', company: 'Oldco', ck: 'oldco', question: 'Why Oldco?', text: 'An essay written long ago: essays are not cover letters and are kept.', source: 'you', ts: now - 90 * 24 * H, created: now - 90 * 24 * H }].concat(b.items || []);
  await chrome.storage.local.set({ resumeVersions: docs, brain: b });
}, { docs: [letter('v-old', 'Oldco', 30), letter('v-new', 'Newco', 2), { id: 'v-res', type: 'resume', mode: 'tech', company: 'Oldco', title: 'SWE Intern', status: 'ready', resume: 'TAILORED', createdAt: now - 72 * H }], now, H });
const pr = await send({ type: 'docs.pruneCovers' });
const st = await sw.evaluate(async () => { const { resumeVersions = [], brain = {}, profiles } = await chrome.storage.local.get(['resumeVersions', 'brain', 'profiles']); return { docs: resumeVersions.map(v => v.id), mem: (brain.items || []).map(i => i.id).filter(x => /^bm-/.test(x)), base: JSON.stringify({ t: (profiles.tech || {}).coverLetter || '', f: (profiles.finance || {}).coverLetter || '', c: (profiles.common || {}).coverLetter || '' }) }; });
console.log('prune:', JSON.stringify({ pr, st: { docs: st.docs, mem: st.mem } }));
check(st.docs.includes('v-new') && !st.docs.includes('v-old') && st.docs.includes('v-res'), 'a cover letter written 30 h ago is deleted; one written 2 h ago and a tailored resume stay', st.docs);
check(st.mem.includes('bm-new') && st.mem.includes('bm-essay') && !st.mem.includes('bm-old') && !st.mem.includes('bm-legacy'), 'memory: letters older than 24 h (also ones saved before this version) are deleted; a recent letter and old essays stay', st.mem);
check(st.base === baseLetter, 'your base cover letter (Settings) is untouched');
const alarm = await sw.evaluate(() => new Promise(r => chrome.alarms.get('ap-covers', a => r(a ? a.periodInMinutes : null))));
check(alarm && alarm <= 60, 'clean-up runs by itself (alarm every ' + alarm + ' min, and when the browser starts)');
const filler2 = await send({ type: 'docs.coverFor', company: 'Oldco', title: 'Software Engineering Intern', url: 'https://example.com/v-old' });
check(filler2 && filler2.ok && !filler2.result, 'an expired letter is never attached to an application');

// ------------------------------------------------------------------ 3. the popup shows the letter written for this job
console.log('popup cover letter:');
const job = await ctx.newPage(); await job.goto('https://job-boards.greenhouse.io/stripe/jobs/7000001'); await job.bringToFront(); await companyIn(job);
const jc = await sw.evaluate(async u => { const t = (await chrome.tabs.query({})).find(x => x.url === u); const [r] = await chrome.scripting.executeScript({ target: { tabId: t.id }, func: () => window.__applyPilot.getContext() }); return r.result; }, job.url());
await sw.evaluate(async ({ v }) => { const { resumeVersions = [] } = await chrome.storage.local.get('resumeVersions'); await chrome.storage.local.set({ resumeVersions: [v].concat(resumeVersions) }); },
  { v: { ...letter('v-stripe', 'Stripe', 0.5), title: jc.jobTitle, url: job.url(), key: 'stripe|' + String(jc.jobTitle).toLowerCase().replace(/[^a-z0-9]+/g, ''), text: 'Jordan Ellis-Marlowe\nCambridge, MA\n\nDear Stripe Hiring Team,\n\nI am excited about the Software Engineering Intern role at Stripe. ' + 'I build software end to end. '.repeat(15) } });
const pp = await ctx.newPage(); await pp.goto(`chrome-extension://${extId}/popup/popup.html`);
const shown = await pp.waitForFunction(() => { const b = document.querySelector('#coverBox'); return b && !b.hidden && /Stripe/.test(document.querySelector('#coverFor').textContent); }, null, { timeout: 10000 }).then(() => true).catch(() => false);
const P1 = await pp.evaluate(() => ({ title: document.querySelector('#coverTitle').textContent, meta: document.querySelector('#coverMeta').textContent, open: !document.querySelector('#coverText').hidden, text: document.querySelector('#coverText').textContent.slice(0, 60), others: document.querySelector('#coverOthers').textContent }));
console.log('popup:', JSON.stringify(P1));
check(shown && /for this job/.test(P1.title) && P1.open && /Dear Stripe Hiring Team/.test(P1.text), 'popup: "Cover letter for this job" — Stripe\'s letter, open and readable');
check(/deleted in 2[23] h/.test(P1.meta) && /base letter stays/.test(P1.meta), 'popup says when it will be deleted (and that the base letter stays)', P1.meta);
check(/Newco/.test(P1.others), 'other letters written today are one click away', P1.others);
await pp.click('#coverView'); const hid = await pp.evaluate(() => document.querySelector('#coverText').hidden); await pp.click('#coverView');
check(hid && !(await pp.evaluate(() => document.querySelector('#coverText').hidden)), 'View / Hide toggles the letter');
const [dl] = await Promise.all([pp.waitForEvent('download', { timeout: 8000 }).catch(() => null), pp.click('#coverDl')]);
const fname = dl ? dl.suggestedFilename() : '';
let isDocx = false; if (dl) { const fp = path.join(outDir, fname); await dl.saveAs(fp); const b = fs.readFileSync(fp); isDocx = b[0] === 0x50 && b[1] === 0x4b && b.includes(Buffer.from('word/document.xml')); }
check(/Cover_Letter_Stripe\.docx$/.test(fname) && /^Jordan_Ellis-Marlowe/.test(fname) && isDocx, 'Download .docx gives a Word file named for you and the company', fname);
await pp.evaluate(() => { try { navigator.clipboard.writeText = async () => {}; } catch (e) { /* ignore */ } });
await pp.click('#coverCopy'); await pause(300);
check(/copied/i.test(await pp.textContent('#status')), 'Copy copies the letter');
await pp.evaluate(() => document.querySelector('#coverOthers button').click()); await pause(400);
const P2 = await pp.evaluate(() => ({ title: document.querySelector('#coverTitle').textContent, for: document.querySelector('#coverFor').textContent, open: !document.querySelector('#coverText').hidden }));
check(/Newco/.test(P2.for) && P2.open, 'clicking another letter shows it', P2);
await pp.setViewportSize({ width: 400, height: 600 }); await pp.screenshot({ path: path.join(outDir, 'popup-cover.png') });
const [tab2] = await Promise.all([ctx.waitForEvent('page', { timeout: 5000 }).catch(() => null), pp.click('#coverOpen')]);
if (tab2) { await tab2.waitForLoadState().catch(() => {}); check(/tracker\.html#resumes\/v-new/.test(tab2.url()), 'Edit opens the letter in AI documents', tab2.url()); await tab2.waitForSelector('#v-v-new', { timeout: 8000 }).catch(() => {}); const meta = await tab2.evaluate(() => (document.querySelector('#v-v-new .meta') || {}).textContent || ''); check(/deleted in 2[12] h/.test(meta), 'AI documents shows when the letter will be deleted', meta); await tab2.close(); }
else check(false, 'Edit opens the letter in AI documents');
// no letter written for this job, but the application asks for one: your base letter, filled in for it
await sw.evaluate(async () => { const { resumeVersions = [] } = await chrome.storage.local.get('resumeVersions'); await chrome.storage.local.set({ resumeVersions: resumeVersions.filter(v => v.type !== 'cover') }); });
await job.bringToFront(); await pp.reload();
await pp.waitForFunction(() => !document.querySelector('#coverBox').hidden, null, { timeout: 8000 }).catch(() => {});
const P3 = await pp.evaluate(() => ({ hidden: document.querySelector('#coverBox').hidden, title: document.querySelector('#coverTitle').textContent, for: document.querySelector('#coverFor').textContent, text: document.querySelector('#coverText').textContent, edit: document.querySelector('#coverOpen').textContent }));
check(!P3.hidden && /base letter for this job/.test(P3.title) && /Stripe/.test(P3.for) && /Dear Stripe Hiring Team/.test(P3.text) && /base letter/.test(P3.edit), 'no letter written for this job: the popup shows your base letter filled in for Stripe', { title: P3.title, for: P3.for, text: P3.text.slice(0, 80) });
// a page that asks for no cover letter, and no letters written today: no box
await job.goto('https://jobs.lever.co/palantir/0a1b2c3d-1111-2222-3333-444455556666'); await companyIn(job); await job.bringToFront();
await pp.reload(); await pause(1200);
check(await pp.evaluate(() => document.querySelector('#coverBox').hidden), 'no cover letter asked for and none written in the last 24 h: no cover-letter box');
await pp.close(); await job.close();

// ------------------------------------------------------------------ 4. Workday career sites as job alerts; investment banks in Job matches
console.log('investment banking job search:');
const hlJobs = {
  summer: [{ title: '2028 Summer Financial Analyst - Financial Restructuring (Class of 2029) - Los Angeles', externalPath: '/job/Los-Angeles-CA-USA/2028-Summer-Financial-Analyst---Financial-Restructuring--Class-of-2029----Los-Angeles_R3680', locationsText: 'Los Angeles, CA', postedOn: 'Posted 3 Days Ago' },
    { title: 'Financial Analyst (Class of 2027), Capital Solutions - Los Angeles', externalPath: '/job/Los-Angeles-CA-USA/Financial-Analyst--Class-of-2027_R3531', locationsText: 'Los Angeles, CA', postedOn: 'Posted 30+ Days Ago' },
    { title: '2028 Summer Financial Analyst - Corporate Finance (M&A) - New York', externalPath: '/job/New-York-NY-USA/2028-Summer-Financial-Analyst---Corporate-Finance--M-A----New-York_R3600', locationsText: 'New York, NY', postedOn: 'Posted Today' }],
  intern: [], insight: [{ title: '2027 Spring Insight Week - Corporate Finance', externalPath: '/job/New-York-NY-USA/2027-Spring-Insight-Week---Corporate-Finance_R3694', locationsText: 'New York, NY', postedOn: 'Posted Yesterday' }]
};
// more than one page (Workday gives 20 at a time and reports the total on the first page only)
for (let i = 1; i <= 22; i++) hlJobs.summer.push({ title: `2028 Summer Financial Analyst - Coverage Group ${i} (Class of 2029)`, externalPath: `/job/New-York-NY-USA/2028-Summer-Financial-Analyst---Coverage-Group-${i}_R39${String(i).padStart(2, '0')}`, locationsText: 'New York, NY', postedOn: 'Posted 2 Days Ago' });
const seenWd = [];
await ctx.route(/myworkday(jobs|site)\.com\/wday\/cxs\//, route => {
  const u = route.request().url(); let b = {}; try { b = JSON.parse(route.request().postData() || '{}'); } catch (e) { /* ignore */ }
  seenWd.push({ u, method: route.request().method(), q: b.searchText, offset: b.offset, limit: b.limit });
  const list = /\/\/hl\.wd1\.myworkdayjobs\.com\/wday\/cxs\/hl\/Campus\/jobs$/.test(u) ? (hlJobs[b.searchText] || []) : [];
  const page = list.slice(b.offset || 0, (b.offset || 0) + (b.limit || 20));
  route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ total: b.offset ? 0 : list.length, jobPostings: page }) });
});
await ctx.route('https://boards-api.greenhouse.io/**', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(/\/jobs/.test(route.request().url()) ? { jobs: [] } : { name: 'Mock Board' }) }));
await ctx.route('https://api.lever.co/**', route => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
// J.P. Morgan's Oracle career site: the API its own page calls (25 a page, PostingEndDate on each posting)
const ymdOf = t => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const jpmJobs = {
  summer: [{ Id: '210700001', Title: '2028 Investment Banking Summer Analyst Program', PrimaryLocation: 'New York, NY, United States', PostedDate: ymdOf(Date.now() - 3 * 864e5), PostingEndDate: ymdOf(Date.now() + 5 * 864e5) },
    { Id: '210700002', Title: '2028 Markets Summer Analyst Program - Sales & Trading', PrimaryLocation: 'New York, NY, United States', PostedDate: ymdOf(Date.now() - 20 * 864e5), PostingEndDate: ymdOf(Date.now() - 2 * 864e5) }],
  intern: [{ Id: '210700003', Title: '2028 Software Engineer Program - Summer Internship', PrimaryLocation: 'Jersey City, NJ, United States', PostedDate: ymdOf(Date.now() - 1 * 864e5), PostingEndDate: null }],
  insight: []
};
const seenOr = [];
await ctx.route('https://jpmc.fa.oraclecloud.com/hcmRestApi/**', route => {
  const u = decodeURIComponent(route.request().url());
  if (/recruitingCEJobRequisitionDetails/.test(u)) {
    const id = (u.match(/Id="?(\d+)/) || [])[1];
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [{ Id: id, Title: '2028 Investment Banking Summer Analyst Program', PrimaryLocation: 'New York, NY', ExternalDescriptionStr: '<p>Join our Investment Banking team as a Summer Analyst. You will build financial models, prepare pitch materials and work on live M&amp;A and capital markets transactions alongside bankers across industry and product groups.</p>', ExternalQualificationsStr: '<ul><li>Pursuing a bachelor\'s degree, graduating between December 2027 and June 2028</li><li>Strong Excel and communication skills</li></ul>', PostingEndDate: jpmJobs.summer[0].PostingEndDate }] }) });
  }
  const kw = (u.match(/keyword=([^,&]+)/) || [])[1] || '', off = +((u.match(/offset=(\d+)/) || [])[1] || 0), site = (u.match(/siteNumber=([^,&]+)/) || [])[1];
  seenOr.push({ kw, off, site, method: route.request().method() });
  const list = site === 'CX_1001' ? (jpmJobs[kw] || []) : [];
  route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [{ TotalJobsCount: list.length, Keyword: kw, SiteNumber: site, requisitionList: list.slice(off, off + 25) }], count: 1, hasMore: false, limit: 25, offset: off }) });
});
await sw.evaluate(async () => { const { settings = {} } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, jobsMode: 'finance' }, watches: [], alertFeed: [], alertSeen: {}, jobsCache: { fetchedAt: Date.now(), items: [], newIds: [] } }); });
const dash = await ctx.newPage(); await dash.setViewportSize({ width: 1280, height: 900 });
await dash.goto(`chrome-extension://${extId}/tracker/tracker.html#jobs`);
await dash.waitForSelector('#ibCard', { state: 'visible', timeout: 10000 }).catch(() => {});
check(await dash.isVisible('#ibCard'), 'Job matches (Finance): offers to watch the investment banks\' career sites');
check(await dash.$$eval('#fCats [data-c]', bs => bs.map(b => b.dataset.c).join(',')).then(s => /Banking/.test(s) && /Consulting/.test(s)), 'category chips include Banking and Consulting');
await dash.click('#packBank2');
await dash.waitForFunction(() => document.querySelector('#ibCard').hidden, null, { timeout: 60000 }).catch(() => {});
const W = await sw.evaluate(async () => { const { watches = [], alertFeed = [] } = await chrome.storage.local.get(['watches', 'alertFeed']); return { names: watches.map(w => w.name), types: [...new Set(watches.map(w => w.type))], errs: watches.filter(w => w.lastError).map(w => w.name + ': ' + w.lastError), feed: alertFeed.map(j => [j.company, j.title, j.url, j.postedAt]) }; });
console.log('banks:', JSON.stringify({ n: W.names.length, types: W.types, errs: W.errs, feed: W.feed.map(f => f.slice(0, 2)) }));
check(W.names.length === 18 && W.names.includes('J.P. Morgan') && W.names.includes('Houlihan Lokey') && W.names.includes('Piper Sandler') && W.names.includes('LionTree') && W.types.includes('workday') && W.types.includes('oracle') && !W.errs.length, '"Watch investment banks": 18 career sites (Oracle, Workday, Greenhouse, Lever), each readable', W);
const jpm = await sw.evaluate(async () => ((await chrome.storage.local.get('alertFeed')).alertFeed || []).filter(j => j.company === 'J.P. Morgan').map(j => ({ t: j.title, url: j.url, d: j.deadline })));
const endDay = ymd => { const [y, m, d] = ymd.split('-').map(Number); return new Date(y, m - 1, d, 23, 59).getTime(); };
check(jpm.length === 3 && jpm.every(j => /^https:\/\/jpmc\.fa\.oraclecloud\.com\/hcmUI\/CandidateExperience\/en\/sites\/CX_1001\/job\/2107000\d\d$/.test(j.url)) && jpm.find(j => /Investment Banking/.test(j.t)).d === endDay(jpmJobs.summer[0].PostingEndDate), 'Oracle (J.P. Morgan): openings found, linked to the career site, each with its posting end date as the deadline', jpm);
check(seenOr.length && seenOr.every(r => r.method === 'GET' && r.site === 'CX_1001'), 'Oracle read through the API its own career site calls', seenOr.slice(0, 2));
// an Oracle site that refuses the short request gets the one its own page sends
const ewlbSeen = [];
await ctx.route('https://ewlb.fa.oraclecloud.com/hcmRestApi/**', route => {
  const u = decodeURIComponent(route.request().url()), full = /secondaryLocations/.test(u); ewlbSeen.push(full ? 'full' : 'short');
  if (!full) return route.fulfill({ status: 400, contentType: 'application/json', body: '{"title":"Bad Request"}' });
  const kw = (u.match(/keyword="?([^",&]+)/) || [])[1];
  const list = kw === 'summer' ? [{ Id: '9001', Title: '2028 Summer Analyst Program - Global Banking', PrimaryLocation: 'New York, NY', PostedDate: ymdOf(Date.now()), PostingEndDate: ymdOf(Date.now() + 30 * 864e5) }] : [];
  route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [{ TotalJobsCount: list.length, requisitionList: list }] }) });
});
await dash.goto(`chrome-extension://${extId}/tracker/tracker.html#alerts`); await dash.waitForSelector('#watchUrl');
await dash.fill('#watchUrl', 'https://ewlb.fa.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_2002/requisitions'); await dash.click('#addWatch');
for (let i = 0; i < 60; i++) { const n = await sw.evaluate(async () => ((await chrome.storage.local.get('alertFeed')).alertFeed || []).filter(j => /ewlb/.test(j.url || '')).length); if (n) break; await pause(250); }   // the watch is listed before its first read finishes
const ew = await sw.evaluate(async () => { const { watches = [], alertFeed = [] } = await chrome.storage.local.get(['watches', 'alertFeed']); const w = watches.find(x => /ewlb/.test(x.token)); return { w: w && { type: w.type, token: w.token, name: w.name, err: w.lastError }, feed: alertFeed.filter(j => j.watchId === (w || {}).id).map(j => j.title) }; });
check(ew.w && ew.w.type === 'oracle' && ew.w.token === 'ewlb.fa.oraclecloud.com/CX_2002' && ew.w.name === 'EWLB' && !ew.w.err && ew.feed.length === 1 && ewlbSeen[0] === 'short' && ewlbSeen.includes('full'), 'an Oracle site added by link: refused the short request, read with the full one', { ew, ewlbSeen: ewlbSeen.slice(0, 4) });
await dash.goto(`chrome-extension://${extId}/tracker/tracker.html#jobs`);
const hl = W.feed.filter(f => f[0] === 'Houlihan Lokey');
check(hl.some(f => /Class of 2029/.test(f[1])) && hl.some(f => /Spring Insight Week/.test(f[1])) && hl.some(f => /2028 Summer Financial Analyst/.test(f[1])) && !hl.some(f => /Class of 2027/.test(f[1])), 'Workday alerts: summer analyst programs (no "intern" in the title), your class (2029) and insight weeks — not another class year', hl.map(f => f[1]));
check(hl.every(f => /^https:\/\/hl\.wd1\.myworkdayjobs\.com\/Campus\/job\//.test(f[2]) && f[3]), 'Workday postings link to the career site and carry a posted date', hl.map(f => [f[2], f[3]]));
check(seenWd.length && seenWd.every(r => r.method === 'POST' && r.limit === 20), 'Workday read the way its own site does (POST, 20 a page)', seenWd.slice(0, 3));
check(hl.length === 25 && hl.filter(f => /Coverage Group/.test(f[1])).length === 22, 'all pages read: 25 Houlihan Lokey openings found, the 22 on page two included (Workday says the total on page one only)', hl.length);
// a posting that leaves the board leaves Job matches too; the board shows how many openings matched
hlJobs.summer = hlJobs.summer.filter(j => !/Coverage Group 5 /.test(j.title));
await dash.goto(`chrome-extension://${extId}/tracker/tracker.html#alerts`); await dash.waitForSelector('#checkNow');
await dash.click('#checkNow'); await dash.waitForFunction(() => !document.querySelector('#checkNow').disabled, null, { timeout: 60000 }).catch(() => {}); await pause(500);
const W2 = await sw.evaluate(async () => { const { watches = [], alertFeed = [] } = await chrome.storage.local.get(['watches', 'alertFeed']); const w = watches.find(x => x.name === 'Houlihan Lokey'); return { left: alertFeed.filter(j => j.company === 'Houlihan Lokey').map(j => j.title), total: w.lastTotal, matches: w.lastMatches, closed: w.lastClosed }; });
const rowHL = await dash.$$eval('#watchList .watch', ws => (ws.find(w => /Houlihan Lokey/.test(w.textContent)) || {}).textContent || '');
check(W2.left.length === 24 && !W2.left.some(t => /Coverage Group 5 /.test(t)) && W2.closed === 1, 'a posting taken down from the career site disappears from alerts and Job matches', W2);
check(/24 of 25 openings match/.test(rowHL.replace(/\s+/g, ' ')), 'Job alerts shows what each career site returned ("24 of 25 openings match")', rowHL.replace(/\s+/g, ' ').slice(0, 160));
// a site that answers with nothing once (a hiccup) does not wipe its postings
const keep = hlJobs.summer, keepIn = hlJobs.insight; hlJobs.summer = []; hlJobs.insight = [];
await dash.click('#checkNow'); await dash.waitForFunction(() => !document.querySelector('#checkNow').disabled, null, { timeout: 60000 }).catch(() => {}); await pause(500);
const W3 = await sw.evaluate(async () => ((await chrome.storage.local.get('alertFeed')).alertFeed || []).filter(j => j.company === 'Houlihan Lokey').length);
hlJobs.summer = keep; hlJobs.insight = keepIn;
check(W3 === 24, 'an empty answer from a career site (a hiccup) does not remove its openings', W3);
await dash.goto(`chrome-extension://${extId}/tracker/tracker.html#jobs`);
await dash.waitForFunction(() => document.querySelectorAll('#jobsTable tbody tr').length > 0, null, { timeout: 15000 }).catch(() => {});
await dash.click('#fCats [data-c="Banking"]'); await pause(700);
const rows = await dash.$$eval('#jobsTable tbody tr', trs => trs.map(t => t.textContent.replace(/\s+/g, ' ')));
console.log('banking matches:', rows);
check(rows.length >= 20 && rows.every(r => /Houlihan Lokey|J\.P\. Morgan|EWLB/.test(r) && /Banking/.test(r)) && rows.some(r => /Class of 2029/.test(r)) && !rows.some(r => /Class of 2027/.test(r)) && !rows.some(r => /Coverage Group 5 /.test(r)), 'Job matches → Banking: the banks\' summer analyst programs, ranked for Finance', rows.slice(0, 4));
const jpmRow = rows.find(r => /J\.P\. Morgan/.test(r) && /Investment Banking Summer Analyst/.test(r)) || '';
check(/Closes .* · 5 days/.test(jpmRow) && !rows.some(r => /Markets Summer Analyst Program/.test(r)), 'Job matches: J.P. Morgan\'s posting shows "Closes … · 5 days"; one whose end date has passed is not listed', { jpmRow, closedShown: rows.some(r => /Markets Summer Analyst Program/.test(r)) });
await dash.evaluate(() => Array.from(document.querySelectorAll('#jobsTable tbody tr')).find(r => /J\.P\. Morgan/.test(r.textContent) && /Investment Banking Summer Analyst/.test(r.textContent)).querySelector('.sv').click());
let jt = null;
for (let i = 0; i < 40 && !(jt && jt.description); i++) { await pause(250); jt = await sw.evaluate(async () => ((await chrome.storage.local.get('tracker')).tracker || []).find(t => t.company === 'J.P. Morgan')); }
check(jt && jt.deadline === endDay(jpmJobs.summer[0].PostingEndDate) && /financial models/.test(jt.description || '') && /graduating between December 2027/.test(jt.description || ''), 'saved from Job matches: the deadline comes along and the posting text is read from Oracle (description, qualifications)', jt && { d: jt.deadline && new Date(jt.deadline).toString(), text: jt.deadlineText, desc: (jt.description || '').slice(0, 80) });
await dash.screenshot({ path: path.join(outDir, 'jobs-banking.png') });
await dash.click('#fCats [data-c="Banking"]'); await pause(500);
// Type: the short programs (discovery / insight days and weeks) on their own, and the internships without them
await dash.click('#fKinds [data-k="program"]'); await pause(700);
await dash.screenshot({ path: path.join(outDir, 'jobs-programs.png') });
const progRows = await dash.$$eval('#jobsTable tbody tr', trs => trs.map(t => t.textContent.replace(/\s+/g, ' ')));
check(progRows.some(r => /Spring Insight Week/.test(r)) && progRows.every(r => /Short program/.test(r) && !/Summer Financial Analyst|Summer Analyst Program/.test(r)), 'Job matches → Type → Short programs: only the discovery / insight programs, tagged "Short program"', progRows);
await dash.click('#fKinds [data-k="program"]'); await pause(400); await dash.click('#fKinds [data-k="internship"]'); await pause(700);
const intRows = await dash.$$eval('#jobsTable tbody tr', trs => trs.map(t => t.textContent.replace(/\s+/g, ' ')));
check(intRows.length >= 20 && !intRows.some(r => /Insight Week|Short program/.test(r)), '…and Internships leaves them out', intRows.length);
await dash.click('#fKinds [data-k="internship"]'); await pause(400);
// a Workday posting page offers "Job alerts" for that bank, named as the page names it
const wd = await ctx.newPage(); await wd.goto('https://ghr.wd1.myworkdayjobs.com/en-US/Lateral-US/job/New-York/Investment-Banking-Summer-Analyst_R100'); await wd.bringToFront();
const watchLink = await wd.waitForFunction(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot && h.shadowRoot.querySelector('[data-a="watch"]'); }, null, { timeout: 15000 }).then(() => true).catch(() => false);
if (watchLink) {
  await wd.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('[data-a="watch"]').click()); await pause(1500);
  let w2 = null;   // (stored once the site's name is looked up, which can take a few seconds on a busy machine)
  for (let i = 0; i < 60 && !(w2 = await sw.evaluate(async () => ((await chrome.storage.local.get('watches')).watches || []).find(w => /ghr\.wd1/.test(w.token)))); i++) await pause(250);
  check(w2 && w2.type === 'workday' && w2.name === 'Bank of America' && w2.token === 'ghr.wd1.myworkdayjobs.com/ghr/Lateral-US', 'card "Job alerts" on a Workday posting watches that career site, named "Bank of America"', w2);
} else check(false, 'card offers "Job alerts" on a Workday posting');
await wd.close();

// ------------------------------------------------------------------ 5. application deadlines
console.log('deadlines:');
const dpg = await ctx.newPage(); await dpg.goto('https://job-boards.greenhouse.io/deadlineco/jobs/7000009'); await dpg.bringToFront();
const dueUp = await dpg.waitForFunction(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot && h.shadowRoot.querySelector('.due'); }, null, { timeout: 15000 }).then(() => true).catch(() => false);
const dueTxt = dueUp ? await dpg.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.due').textContent) : '';
const short5 = new Date(IN5).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
check(dueTxt === `Applications close ${short5} · in 5 days`, 'card: "Applications close <date> · in 5 days" read from the posting', dueTxt);
await dpg.screenshot({ path: path.join(outDir, 'card-deadline.png'), clip: { x: 760, y: 0, width: 440, height: 460 } });
await dpg.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('[data-a="save"]').click());
let saved = null;
for (let i = 0; i < 30 && !(saved && saved.deadline); i++) { await pause(200); saved = await sw.evaluate(async () => ((await chrome.storage.local.get('tracker')).tracker || []).find(t => t.company === 'Deadline Capital')); }
const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
check(saved && sameDay(saved.deadline, IN5) && /deadline/i.test(saved.deadlineText || '') && saved.rolling === true, 'Save job: the tracker keeps the deadline, the sentence it came from and "rolling basis"', saved && { deadline: saved.deadline && new Date(saved.deadline).toString(), text: saved.deadlineText, rolling: saved.rolling });
await dpg.close();
// saved from Job matches with only a link: the posting is read in the background for its deadline
await ctx.route('https://boards-api.greenhouse.io/v1/boards/linkonly/jobs/5550001', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ title: 'Sales & Trading Summer Analyst', location: { name: 'New York' }, content: '&lt;p&gt;Join our markets team. ' + 'You will learn trading, risk and client coverage. '.repeat(8) + `Applications close on ${longDate(IN2)}.&lt;/p&gt;` }) }));
await sw.evaluate(async ({ url }) => { const { jobsCache } = await chrome.storage.local.get('jobsCache'); jobsCache.items = [{ id: 'b:linkonly', source: 'board', company: 'Linkonly Securities', title: 'Sales & Trading Summer Analyst', url, locations: ['New York, NY'], category: 'Banking', sponsorship: 'Other', terms: [], degrees: [], posted: Date.now() }].concat(jobsCache.items || []); await chrome.storage.local.set({ jobsCache }); }, { url: 'https://job-boards.greenhouse.io/linkonly/jobs/5550001' });
const jm = await ctx.newPage(); await jm.setViewportSize({ width: 1280, height: 900 }); await jm.goto(`chrome-extension://${extId}/tracker/tracker.html#jobs`);
await jm.waitForFunction(() => Array.from(document.querySelectorAll('#jobsTable tbody tr')).some(r => /Linkonly/.test(r.textContent)), null, { timeout: 15000 }).catch(() => {});
await jm.evaluate(() => Array.from(document.querySelectorAll('#jobsTable tbody tr')).find(r => /Linkonly/.test(r.textContent)).querySelector('.sv').click());
let lo = null;
for (let i = 0; i < 40 && !(lo && lo.deadline); i++) { await pause(250); lo = await sw.evaluate(async () => ((await chrome.storage.local.get('tracker')).tracker || []).find(t => t.company === 'Linkonly Securities')); }
check(lo && sameDay(lo.deadline, IN2) && /trading/i.test(lo.description || ''), 'saved from Job matches (only a link): the posting is read in the background and its deadline kept', lo && { deadline: lo.deadline && new Date(lo.deadline).toString(), desc: (lo.description || '').slice(0, 60) });
// the dashboard: badges, "Closing this week", soonest first, a deadline you set yourself
await jm.goto(`chrome-extension://${extId}/tracker/tracker.html#applications`); await jm.evaluate(() => localStorage.setItem('ap-view', 'board')); await jm.reload();
await jm.waitForSelector('#board .kcard', { timeout: 10000 }).catch(() => {});
const B = await jm.evaluate(() => ({ bar: document.querySelector('#dueBar').hidden ? '' : document.querySelector('#dueBar').textContent, saved: Array.from(document.querySelectorAll('#board .col[data-st="Saved"] .kcard')).map(k => k.textContent.replace(/\s+/g, ' ')) }));
console.log('dashboard deadlines:', JSON.stringify(B));
check(/Closing this week/.test(B.bar) && /Linkonly Securities/.test(B.bar) && /Deadline Capital/.test(B.bar), 'Applications: "Closing this week" lists both saved jobs', B.bar);
check(/^Linkonly Securities/.test(B.saved[0] || '') && /Due .* · 2d/.test(B.saved[0]) && /^Deadline Capital/.test(B.saved[1] || '') && /· 5d/.test(B.saved[1]), 'Saved column: the job that closes first is on top, each with its countdown', B.saved.slice(0, 2));
await jm.screenshot({ path: path.join(outDir, 'dashboard-deadlines.png') });
await jm.evaluate(() => Array.from(document.querySelectorAll('#board .kcard')).find(k => /Deadline Capital/.test(k.textContent)).click());
await jm.waitForSelector('#dDeadline', { timeout: 5000 });
const src = await jm.textContent('.dsrc');
check(/From the posting: “.*deadline/i.test(src) && /reminder/.test(src), 'drawer: the deadline with the sentence it came from', src);
const mine = new Date(Date.now() + 20 * 864e5); const ymd = `${mine.getFullYear()}-${String(mine.getMonth() + 1).padStart(2, '0')}-${String(mine.getDate()).padStart(2, '0')}`;
await jm.fill('#dDeadline', ymd); await jm.dispatchEvent('#dDeadline', 'change'); await pause(800);
let dc = await sw.evaluate(async () => ((await chrome.storage.local.get('tracker')).tracker || []).find(t => t.company === 'Deadline Capital'));
check(dc.deadlineBy === 'you' && sameDay(dc.deadline, mine.getTime()), 'a deadline you set yourself replaces the posting\'s', { by: dc.deadlineBy, d: new Date(dc.deadline).toDateString() });
await jm.waitForSelector('#dDeadlineClear', { timeout: 5000 }); await jm.click('#dDeadlineClear'); await pause(800);
dc = await sw.evaluate(async () => ((await chrome.storage.local.get('tracker')).tracker || []).find(t => t.company === 'Deadline Capital'));
check(!dc.deadlineBy && sameDay(dc.deadline, IN5), 'Clear goes back to the posting\'s deadline', { by: dc.deadlineBy, d: new Date(dc.deadline).toDateString() });
// reminders: one per saved job and step (3 days / tomorrow / today), never twice; applied jobs never
await sw.evaluate(() => { globalThis.__notes = []; const orig = chrome.notifications.create.bind(chrome.notifications); chrome.notifications.create = (id, o, cb) => { globalThis.__notes.push({ id, title: o && o.title }); return orig(id, o, cb); }; });
const r1 = await send({ type: 'tracker.deadlines' }), r2 = await send({ type: 'tracker.deadlines' });
const sentNotes = await sw.evaluate(() => globalThis.__notes);
const notes = sentNotes.map(n => n.id);
console.log('reminders:', JSON.stringify(sentNotes));
check(r1.ok && r1.result.sent === 1 && r2.result.sent === 0 && notes.some(n => /^ap-deadline:/.test(n)) && /Linkonly Securities: applications close in 2 days/.test((sentNotes[0] || {}).title || ''), 'a reminder for the saved job closing in 2 days (once — not again on the next check); none for the one 5 days out', { r1: r1.result, r2: r2.result, notes });
await jm.close();

// ------------------------------------------------------------------ 6. any careers page that lists its jobs as links
console.log('careers pages:');
let cvJobs = ['2028 Summer Analyst – Investment Banking (New York)', '2028 Summer Analyst Program (Class of 2029)'];
const cvPage = () => `<!doctype html><html><head><title>Students | Centerview Partners</title></head><body><header><a href="/">Home</a> <a href="/about">About Us</a> <a href="/careers">Careers</a> <a href="/login">Sign in</a></header>
<main><h1>Students</h1><p>We hire a small class each year.</p><ul>${cvJobs.map((t, i) => `<li><a href="/students/jobs/${encodeURIComponent(t.replace(/\W+/g, '-').toLowerCase())}?utm_source=site">${t}</a></li>`).join('')}</ul>
<p><a href="/apply">Apply now</a> · <a href="https://www.linkedin.com/company/centerview-partners">Summer analysts on LinkedIn</a> · <a href="/privacy">Privacy</a></p></main></body></html>`;
await ctx.route('https://careers.centerview-example.com/**', route => route.fulfill({ status: 200, contentType: 'text/html', body: /\/students$/.test(route.request().url()) ? cvPage() : '<!doctype html><title>x</title>' }));
await ctx.route('https://careers.spa-example.com/**', route => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><html><head><title>Careers | SPA Bank</title></head><body><div id="root"></div><script src="/app.js"></script></body></html>' }));
await dash.goto(`chrome-extension://${extId}/tracker/tracker.html#alerts`); await dash.waitForSelector('#watchUrl');
await dash.fill('#watchUrl', 'https://careers.centerview-example.com/students'); await dash.click('#addWatch');
let cv = null;
for (let i = 0; i < 60; i++) { cv = await sw.evaluate(async () => { const { watches = [], alertFeed = [] } = await chrome.storage.local.get(['watches', 'alertFeed']); const w = watches.find(x => x.type === 'page'); return w ? { name: w.name, err: w.lastError, total: w.lastTotal, feed: alertFeed.filter(j => j.watchId === w.id).map(j => ({ t: j.title, u: j.url, n: j.isNew })) } : null; }); if (cv && cv.feed.length) break; await pause(250); }
console.log('page watch:', JSON.stringify(cv));
check(cv && cv.name === 'Centerview Partners' && !cv.err && cv.feed.length === 2 && cv.feed.every(j => /^https:\/\/careers\.centerview-example\.com\/students\/jobs\/[^?]+$/.test(j.u)), 'a careers page with no ATS feed: its two job links are watched (not Home / Apply now / LinkedIn / Privacy), named from the page title, tracking parameters dropped', cv);
cvJobs = ['2028 Summer Analyst Program (Class of 2029)', '2027 Sophomore Insight Day'];
await dash.click('#checkNow'); await dash.waitForFunction(() => !document.querySelector('#checkNow').disabled, null, { timeout: 60000 }).catch(() => {}); await pause(500);
const cv2 = await sw.evaluate(async () => { const { watches = [], alertFeed = [] } = await chrome.storage.local.get(['watches', 'alertFeed']); const w = watches.find(x => x.type === 'page'); return alertFeed.filter(j => j.watchId === w.id).map(j => ({ t: j.title, n: !!j.isNew })); });
check(cv2.length === 2 && cv2.some(j => /Insight Day/.test(j.t) && j.n) && !cv2.some(j => /Investment Banking \(New York\)/.test(j.t)), 'next check: the new "Sophomore Insight Day" is flagged new, the one taken down is gone', cv2);
await dash.fill('#watchUrl', 'https://careers.spa-example.com/jobs'); await dash.click('#addWatch');
// the watch is stored before its first check finishes (and the check can take seconds on a busy machine): wait for the note
let spa = null;
for (let i = 0; i < 80; i++) { spa = await sw.evaluate(async () => ((await chrome.storage.local.get('watches')).watches || []).find(x => /spa-example/.test(x.token))); if (spa && spa.lastError) break; await pause(250); }
check(spa && /builds the list in the browser/.test(spa.lastError || '') && spa.name === 'SPA Bank', 'a page that builds its list in the browser: watched, with a clear note that it can\'t be read in the background', spa && { name: spa.name, err: spa.lastError });
await dash.screenshot({ path: path.join(outDir, 'alerts-pages.png') });

await dash.close(); await opts.close(); await pg.close();

await ctx.close();
if (fails.length) { console.log(`\n${fails.length} FAILED`); process.exit(1); }
console.log('\nALL LETTERS & JOBS CHECKS PASSED');
