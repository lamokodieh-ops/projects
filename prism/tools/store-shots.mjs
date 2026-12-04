/* The Chrome Web Store screenshots, taken from a made-up applicant. the user's profile (data/seed.json) is never used:
   the screenshots come from the store package itself, whose profile starts empty, and the profile, resume and tracker
   are filled in here with a fictional person (example.com address, 555 phone number).
     node tools/store-shots.mjs [--ext <unpacked package>]
   Without --ext it builds the package first (tools/build.mjs). AP_PORT is the fixture server's port (default 9551);
   PRISM_TMP is where the build and the browser profile go while it runs (default: the system's temporary folder).
   Saves in docs/store/ (never shipped), 1280×800 at device scale 1, as the store asks:
     1-card.png         the card on an application after Autofill (docs/store/fixtures/apply.html, a made-up company)
     2-review.png       "Review & essays" open beside the card, with an essay draft
     3-claude.png       Settings → Claude connection
     4-tracker.png      the application tracker
     promo-440x280.png  the small promo tile (docs/store/tile.html)
   Before each picture the page's text is checked against the user's profile (the build's personal-data checks); a hit stops
   the run and no picture of that page is saved. Outside requests are blocked: nothing is sent anywhere. */
import { createRequire } from 'node:module';
const { chromium } = await import('../test/pw.mjs');
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import { build, personalChecks, SRC } from './build.mjs';

const PORT = Number(process.env.AP_PORT) || 9551;
const TMP = path.resolve(process.env.PRISM_TMP || os.tmpdir());
const OUT = path.join(SRC, 'docs', 'store');
const FIX = path.join(OUT, 'fixtures');
const pause = ms => new Promise(r => setTimeout(r, ms));
const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : ''; };

// ------------------------------------------------------------------ the package
let ext = arg('--ext') ? path.resolve(arg('--ext')) : '', buildDir = '';
if (!ext) {
  buildDir = fs.mkdtempSync(path.join(TMP, 'prism-shots-build-'));
  const r = build({ out: buildDir, log: () => {} });
  if (!r.ok) { console.log('the build failed:\n  ' + r.errors.join('\n  ')); process.exit(1); }
  ext = r.dir;
}
const seed = JSON.parse(fs.readFileSync(path.join(ext, 'data', 'seed.json'), 'utf8'));
if (Object.keys((seed.profiles || {}).common || {}).length) { console.log(`${ext} carries a profile: use the store package (tools/build.mjs), never the source folder`); process.exit(1); }

// what must never be in a picture: his names, his school, and everything the build checks the package for
const pc = personalChecks(SRC);
// the owner's first name, short name and school, read from the source profile (a copy without one has nothing to forbid)
const own = (() => { try { return JSON.parse(fs.readFileSync(path.join(SRC, 'data', 'seed.json'), 'utf8')).profiles.common || {}; } catch (e) { return {}; } })();
const rx = s => String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const FORBIDDEN = [own.firstName && new RegExp('\\b' + rx(own.firstName) + '\\b', 'i'), own.preferredName && String(own.preferredName).length >= 3 && new RegExp('\\b' + rx(own.preferredName) + '\\b'), own.school && new RegExp(rx(String(own.school).split(/\s+/)[0]), 'i')].filter(Boolean);
const personal = t => FORBIDDEN.filter(re => re.test(t)).map(String).concat(pc.checks.filter(c => c.re.test(t) || c.re.test(t.replace(/\s+/g, ' '))).map(c => c.label));

// ------------------------------------------------------------------ the fictional applicant
// A one-page PDF made here, so no real resume is ever attached.
function tinyPdf(lines) {
  const text = lines.map((l, i) => `BT /F1 ${i ? 11 : 16} Tf 56 ${740 - i * 22} Td (${l.replace(/[()\\]/g, '')}) Tj ET`).join('\n');
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>', `<< /Length ${text.length} >>\nstream\n${text}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let pdf = '%PDF-1.4\n'; const at = [];
  objs.forEach((o, i) => { at.push(pdf.length); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = pdf.length;
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map(n => String(n).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1').toString('base64');
}
const RESUME = tinyPdf(['Jordan Rivera', 'jordan.rivera@example.com  (312) 555-0147  Chicago, IL', 'Lakeshore University, B.S. Computer Science, May 2028', 'Software Engineering Intern, Contoso, Summer 2026', 'Atlas: a course planner used by 1,200 students']);
const PROFILE = {
  common: {
    firstName: 'Jordan', lastName: 'Rivera', preferredName: 'Jordan', pronouns: 'they/them', email: 'jordan.rivera@example.com', phone: '(312) 555-0147', phoneCountryCode: 'United States (+1)', phoneType: 'Mobile',
    linkedin: 'https://www.linkedin.com/in/jordan-rivera-example', github: 'https://github.com/jordan-rivera-example', address1: '1200 Example Avenue', city: 'Chicago', state: 'Illinois', zip: '60614', country: 'United States', location: 'Chicago, Illinois, United States',
    school: 'Lakeshore University', schoolLocation: 'Chicago, IL', degree: 'Bachelor of Science', gpa: '3.7', gpaScale: '4.0', startMonth: 'September', startYear: '2024', gradMonth: 'May', gradYear: '2028', classYear: 'Sophomore',
    workAuthorized: 'yes', needSponsorship: 'no', usCitizen: 'yes', permanentResident: 'no', citizenship: 'United States', targetTerm: 'Summer 2027', availableStart: 'June 2027', hearAbout: 'LinkedIn', relocate: 'yes', otherLanguages: 'Spanish'
  },
  tech: {
    major: 'Computer Science', headline: 'Computer Science student building tools people use', skills: ['Python', 'Java', 'TypeScript', 'SQL', 'React', 'Git'],
    resumeFile: { name: 'Jordan_Rivera_Resume.pdf', type: 'application/pdf', base64: RESUME },
    resumeText: 'Jordan Rivera. Lakeshore University, B.S. Computer Science, May 2028. Software Engineering Intern, Contoso, Summer 2026: built an internal search service in Python. Atlas: a course planner used by 1,200 students (React, Node, PostgreSQL).',
    experiences: [{ company: 'Contoso', title: 'Software Engineering Intern', location: 'Chicago, IL', start: 'June 2026', end: 'August 2026', bullets: ['Built an internal search service in Python that answers in under 200 ms.'] }],
    projects: [{ name: 'Atlas: course planner', description: 'A course planner used by 1,200 students at Lakeshore University.' }]
  },
  finance: { major: 'Computer Science' }
};
const DRAFT = 'I want to intern at Acme Robotics because your robots turn route planning into something people can see on a warehouse floor. Last summer at Contoso I built a search service in Python and learned how much a small speedup matters to the people waiting on it. At Lakeshore I built Atlas, a course planner that 1,200 students now use, and most of my time went into the scheduling logic. I would like to bring that same care to planning routes for your fleet, and to learn from engineers who ship to real machines.';
const DAY = 864e5;
const JOBS = [
  { company: 'Acme Robotics', title: 'Software Engineering Intern, Summer 2027', status: 'Applied', score: 86, location: 'Chicago, IL', days: 1 },
  { company: 'Contoso', title: 'Software Engineer Intern', status: 'Interviewing', score: 81, location: 'Seattle, WA', days: 16 },
  { company: 'Fabrikam', title: 'Data Engineering Intern', status: 'Online assessment', score: 74, location: 'Remote', days: 9 },
  { company: 'Northwind Traders', title: 'Platform Engineering Intern', status: 'Saved', score: 69, location: 'Chicago, IL', days: 2, deadline: 6 },
  { company: 'Woodgrove Bank', title: 'Technology Analyst Intern', status: 'Applied', score: 77, location: 'New York, NY', days: 5, mode: 'finance' },
  { company: 'Adventure Works', title: 'Mobile Engineering Intern', status: 'Offer', score: 88, location: 'Austin, TX', days: 30 },
  { company: 'Tailspin Toys', title: 'Game Tools Intern', status: 'Saved', score: 62, location: 'Remote', days: 3, deadline: 12 },
  { company: 'Litware', title: 'Machine Learning Intern', status: 'Rejected', score: 58, location: 'Boston, MA', days: 24 }
];

// ------------------------------------------------------------------ fixtures and browser
const server = http.createServer((req, res) => {
  const f = path.join(FIX, decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'apply.html');
  if (!f.startsWith(FIX) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(fs.readFileSync(f));
});
await new Promise(r => server.listen(PORT, r));
const userData = fs.mkdtempSync(path.join(TMP, 'prism-shots-profile-'));
const ctx = await chromium.launchPersistentContext(userData, { headless: true, channel: 'chromium', viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, colorScheme: 'light', args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--no-first-run'] });
const saved = [];
try {
  await ctx.route(u => !/^(chrome-extension:|data:|blob:|about:|file:|http:\/\/localhost[:/])/.test(u.href), r => r.abort());
  let sw = ctx.serviceWorkers().find(w => /^chrome-extension:/.test(w.url()));
  if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 20000 });
  const id = new URL(sw.url()).host;
  for (let i = 0; i < 40; i++) { const s = await sw.evaluate(() => chrome.storage.local.get(['profiles', 'seedVersion'])); if (s.profiles && s.seedVersion) break; await pause(250); }
  for (const p of ctx.pages()) if (p.url().includes('options.html')) await p.close();
  await sw.evaluate(async P => {
    const { settings } = await chrome.storage.local.get('settings');
    // every profile field counts as one you have checked (no "check" tags in the picture)
    P.common.fieldTimes = Object.fromEntries(Object.keys(P.common).map(k => [k, Date.now()]));
    await chrome.storage.local.set({ profiles: P, settings: { ...settings, mode: 'tech', connection: 'claudeai', apiKey: '', aiMapping: false, continuousFill: false, onboarded: true } });
  }, PROFILE);

  const shoot = async (pg, name, extra = '') => {
    const t = await pg.evaluate(() => document.documentElement.innerText + '\n' + [...document.querySelectorAll('input, textarea, select')].map(e => e.value).join('\n')) + extra;
    const hit = personal(t);
    if (hit.length) throw new Error(`${name}: the page shows something personal (${hit.join(', ')}); no picture taken`);
    const file = path.join(OUT, name);
    await pg.screenshot({ path: file });
    saved.push(file); console.log('  saved', path.relative(SRC, file));
  };
  const shadowText = pg => pg.evaluate(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot ? h.shadowRoot.textContent : ''; });

  // the tracker: saved from an extension page, then spread over the last weeks
  const tr = await ctx.newPage(); await tr.goto(`chrome-extension://${id}/tracker/tracker.html#applications`); await pause(800);
  for (const j of [...JOBS].reverse()) await tr.evaluate(j => new Promise(r => chrome.runtime.sendMessage({ type: 'tracker.save', item: { company: j.company, title: j.title, status: j.status, score: j.score, location: j.location, mode: j.mode || 'tech', url: `https://careers.example.com/${encodeURIComponent(j.company.toLowerCase().replace(/\s+/g, '-'))}`, source: 'manual' } }, r)), j);
  await sw.evaluate(async ({ JOBS, DAY }) => {
    const { tracker } = await chrome.storage.local.get('tracker'); const now = Date.now();
    for (const it of tracker) {
      const j = JOBS.find(x => x.company === it.company); if (!j) continue;
      const at = now - j.days * DAY; it.savedAt = at - 2 * DAY; it.updatedAt = at; it.history = [{ status: 'Saved', at: at - 2 * DAY }].concat(j.status === 'Saved' ? [] : [{ status: j.status, at }]);
      if (j.status !== 'Saved') it.appliedAt = at - (j.status === 'Applied' ? 0 : 5 * DAY);
      if (j.deadline) { it.deadline = now + j.deadline * DAY; it.deadlineBy = 'you'; }
    }
    await chrome.storage.local.set({ tracker });
  }, { JOBS, DAY });

  // 1. the card on an application, after Autofill
  const pg = await ctx.newPage(); await pg.goto(`http://localhost:${PORT}/apply.html`); await pg.bringToFront();
  await pg.waitForFunction(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot && h.shadowRoot.querySelector('.go'); }, null, { timeout: 20000 });
  await pause(800);
  await pg.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go').click());
  await pg.waitForFunction(() => /\d+ filled/.test(document.querySelector('[data-applypilot-ui]').shadowRoot.textContent), null, { timeout: 90000 });
  await pause(1800);
  await pg.mouse.move(5, 795);
  await shoot(pg, '1-card.png', await shadowText(pg));

  // 2. "Review & essays" beside the card, an essay draft in it
  await pg.locator('a[data-a="details"]').click();
  let fr = null; for (let i = 0; i < 60 && !fr; i++) { fr = pg.frames().find(f => /popup\/popup\.html\?embed=1/.test(f.url())); if (!fr) await pause(150); }
  if (!fr) throw new Error('the review drawer did not open');
  await fr.waitForSelector('.tab[data-tab="essays"]', { timeout: 10000 });
  await fr.click('.tab[data-tab="essays"]'); await pause(600);
  const why = fr.locator('.essay', { hasText: 'Why do you want to intern at Acme Robotics' }).first();
  await why.locator('textarea').first().fill(DRAFT);
  const guide = why.locator('input.guid').last(); if (await guide.count()) await guide.fill('150 words, mention Atlas');
  await fr.evaluate(() => { const t = document.querySelector('.essay textarea'); if (t) t.scrollIntoView({ block: 'center' }); });
  await pause(700); await pg.mouse.move(5, 795);
  await shoot(pg, '2-review.png', (await fr.evaluate(() => document.documentElement.innerText)) + await shadowText(pg));

  // 3. Settings → Claude connection
  const op = await ctx.newPage(); await op.goto(`chrome-extension://${id}/options/options.html#claude`); await op.bringToFront(); await pause(1500);
  await op.evaluate(() => { const s = document.getElementById('claude'); if (s) s.scrollIntoView({ block: 'start' }); });
  await pause(500);
  await shoot(op, '3-claude.png');

  // 4. the tracker
  await tr.reload(); await tr.bringToFront(); await pause(1500);
  await shoot(tr, '4-tracker.png');

  // the small promo tile
  const tile = await ctx.newPage(); await tile.setViewportSize({ width: 440, height: 280 }); await tile.goto('file://' + path.join(OUT, 'tile.html')); await pause(500);
  await shoot(tile, 'promo-440x280.png');
} finally {
  await ctx.close().catch(() => {});
  server.close();
  fs.rmSync(userData, { recursive: true, force: true });
  if (buildDir) fs.rmSync(buildDir, { recursive: true, force: true });
}
console.log(`${saved.length} pictures in ${path.relative(process.cwd(), OUT) || OUT}`);
