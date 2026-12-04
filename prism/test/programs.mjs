/* Program applications seen Nov. 24, 2026 (Five Rings LINK, GSA, Discover Citadel) — test/programs.html:
   - Greenhouse's School first filters the page it has ("No options" for a moment) before the server answers: the school
     must still be found (it was "not in this list")
   - a GPA over ranges in a react-select: the range yours is in (it was left for you)
   - an "If you answered yes" box under a react-select answered No stays empty (it got "None at this time.")
   - a list whose button is aria-label'd "Dropdown trigger": its <label for> ("Degree") names it — Bachelors, not Other
   - an employer search that offers "Not listed? Click here to enter": your employer, entered (it was left for you)
   - "…whether you received a return offer" with no internship this summer: No (it got Yes); late-stage processes: yours
   Run: node test/programs.mjs   (AP_PORT=… picks the port; default 8851) */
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
  const f = path.join(root, 'test', decodeURIComponent(req.url.split('?')[0]));
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('nope'); return; }
  res.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : 'application/octet-stream' });
  res.end(fs.readFileSync(f));
});
await new Promise(r => server.listen(PORT, r));

const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'ap-programs-'));
const ctx = await chromium.launchPersistentContext(userData, {
  headless: true, channel: 'chromium',
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-first-run'],
  viewport: { width: 1200, height: 900 }
});
let sw = ctx.serviceWorkers()[0];
if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
await new Promise(r => setTimeout(r, 900));
for (const p of ctx.pages()) if (p.url().includes('options.html')) await p.close();
await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, aiMapping: false, connection: 'claudeai', apiKey: '', mode: 'tech' } }); });
// your race as many profiles hold it (with the "Not Hispanic or Latino" part), and no internship this summer
await sw.evaluate(async () => { const { profiles } = await chrome.storage.local.get('profiles'); profiles.common = { ...profiles.common, ethnicity: 'Black or African American (Not Hispanic or Latino)' }; await chrome.storage.local.set({ profiles }); });
const P = await sw.evaluate(async () => { const { profiles } = await chrome.storage.local.get('profiles'); return { ...profiles.common, ...profiles.tech }; });

const fails = [];
const check = (cond, msg, extra) => { if (cond) console.log('  ✓', msg); else { console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 700) : ''); fails.push(msg); } };
const pause = ms => new Promise(r => setTimeout(r, ms));
async function fillPage(url) {
  const pg = await ctx.newPage(); await pg.goto(`http://localhost:${PORT}/${url}`); await pg.bringToFront();
  await pg.waitForFunction(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot && h.shadowRoot.querySelector('.go'); }, null, { timeout: 15000 });
  await pg.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go').click());
  await pg.waitForFunction(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go.busy, .go[disabled]'), null, { timeout: 5000 }).catch(() => {});
  await pg.waitForFunction(() => { const g = document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go'); return g && !g.disabled && !g.classList.contains('busy'); }, null, { timeout: 120000 }).catch(() => {});
  await pause(900);
  const tabId = await sw.evaluate(async u => ((await chrome.tabs.query({})).find(t => (t.url || '').includes(u)) || {}).id, url);
  const rows = await sw.evaluate(async id => { const k = 'tab:' + id; const d = await chrome.storage.session.get(k); return (((d[k] || {}).report || {}).fields || []).map(f => ({ label: f.label, status: f.status, key: f.key || '', value: f.value || '', note: f.note || '' })); }, tabId);
  return { pg, v: await pg.evaluate(() => window.__read()), rows };
}

console.log('— program forms (test/programs.html)');
const t0 = Date.now();
const { pg, v, rows } = await fillPage('programs.html');
const row = re => rows.find(r => re.test(r.label)) || {};
check(v.school === 'Harvard University' && v.noneFlash >= 1, 'School: Harvard University, though the list first said "No options" for it (it was "not in this list")', { school: v.school, noneFlash: v.noneFlash, row: row(/^School/) });
check(v.gpa === '3.5 - 3.9', `GPA over ranges in a react-select: ${P.gpa} → "3.5 - 3.9" (it was left for you)`, { gpa: v.gpa, row: row(/overall GPA/) });
check(v.offers === 'No' && v.offerDetails === '', 'outstanding offers: No, and the "If you answered yes…" box under it stays empty (it got "None at this time.")', { offers: v.offers, details: v.offerDetails, row: row(/If you answered yes/) });
check(v.degree === 'Bachelors' && v.degreeNative === 'Bachelors', 'a list labelled "Dropdown trigger" is the Degree its <label for> names: Bachelors (it got Other)', { degree: v.degree, native: v.degreeNative });
check(!rows.some(r => /dropdown trigger/i.test(r.label)) && row(/^Degree/).status === 'filled', 'no question is named "Dropdown trigger" on the card', rows.map(r => r.label.slice(0, 30)));
check(v.employer === P.currentCompany && v.employerChosen, `employer search with "Not listed? Click here to enter": ${P.currentCompany}, entered (it was left for you)`, { employer: v.employer, chosen: v.employerChosen, row: row(/Employer/) });
check(v.returnOffer === 'false', 'a return offer from this summer\'s internship, with none this summer: No (it got Yes)', { returnOffer: v.returnOffer, row: row(/return offer/) });
check(v.lateStage === '' && row(/late stage/).status === 'needs-you', 'late-stage processes with competing companies: left for you', { lateStage: v.lateStage, row: row(/late stage/) });
// lists whose choices are only known once they are open: the rules are asked again with them
check(v.gradTerm === 'Spring/Summer 2029', 'a term list for a May 2029 graduation: Spring/Summer 2029 (HRT\'s got Fall 2029)', { gradTerm: v.gradTerm, row: row(/expected graduation date/) });
check(v.gpaGap === '3.7-4.0', `GPA ranges with a gap ("3.3-3.6 · 3.7-4.0"): ${P.gpa} → "3.7-4.0"`, { gpaGap: v.gpaGap, row: row(/undergraduate GPA on a 4.0 scale/) });
check(v.gpaRound === '3.9', `"the option closest to your rounded GPA" over 3.8 · 3.9: ${P.gpa} → 3.9`, { gpaRound: v.gpaRound, row: row(/current cumulative GPA/) });
check(v.hear === 'Other' && v.hearOther === P.hearAbout, `how you heard, with none of your sources offered: Other, and "${P.hearAbout}" in the "If Other, how?" box (both were left for you)`, { hear: v.hear, other: v.hearOther });
check(v.engaged === '' && v.engagedMore === '' && row(/^If "Yes", please elaborate/).status === 'needs-you', 'a "please elaborate" box under a question only you can answer is left empty and is no essay for AI', { engaged: v.engaged, more: v.engagedMore, row: row(/^If "Yes", please elaborate/) });
check(v.areas === 'Software Engineering - Python', '"Software Engineering - C++ · Software Engineering - Python": the language your resume lists first (it got Systems & Site Reliability Engineering)', { areas: v.areas, row: row(/areas of interest/) });
// Five Rings LINK, Nov. 30, 2026
check(v.further === 'No' && v.furtherDegree === '' && row(/^If so, please specify the type of degree/).status !== 'needs-you', 'further education: No — and the list under it ("If so… the type of degree you plan to pursue") stays empty and is no question for you (it got a degree)', { further: v.further, degree: v.furtherDegree, row: row(/^If so, please specify the type of degree/) });
check(v.dept === 'Software Development', '"Which department are you most interested in?" on a Software Development program: that one (it was left for you)', { dept: v.dept, row: row(/Which department/) });
check(v.sessions === '' && !rows.some(r => /LINK sessions/.test(r.label) && r.key === 'website'), 'a list of sessions of a program called LINK is no web link: nothing chosen, not read as your website', { sessions: v.sessions, rows: rows.filter(r => /LINK sessions/.test(r.label)) });
check(v.heardBoxes.join() === P.hearAbout, `how you first heard, as ten tick boxes with GitHub, ${P.hearAbout} and Other among them: ${P.hearAbout} alone (Other was ticked)`, v.heardBoxes);
check(v.heardBoxes2.join() === 'LinkedIn Job Posting', `…and where "${P.hearAbout}" is worded "LinkedIn Job Posting": that box alone, before Other`, v.heardBoxes2);
// HRT's Campus Talent Community, Dec. 2026 (the profile here says Black or African American)
check(v.updates.join(' | ') === 'DEI Student Programs | Early Student Programs | Events | Internship / Job Openings' && row(/Internship \/ Job Openings/).key === 'updates_wanted', '"What types of updates would you like to receive?" (required): programs, events and openings are ticked — blog posts and company updates are not (every box was left for you)', { updates: v.updates, row: row(/Internship \/ Job Openings/) });
console.log(`  (filled in ${((Date.now() - t0) / 1000).toFixed(1)} s)`);
await pg.close();

// ---- an Ashby application with a flat work history, and Citadel's tick boxes (test/programs2.html)
console.log('— a boutique bank on Ashby, and a tick-box group (test/programs2.html)');
await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, mode: 'finance' } }); });
await sw.evaluate(async () => { const { profiles } = await chrome.storage.local.get('profiles'); profiles.common = { ...profiles.common, honors: "Dean's List, Fall 2026\nNorthfield Scholar Award 2024", preferredLocations: ['New York', 'Boston'], satScore: '1480', actScore: '', certifications: 'Certified Widget Analyst (2025); Spreadsheet Modeling Certificate (2024)' }; profiles.finance = { ...profiles.finance, interests: 'Distance running, chess, West African history' }; await chrome.storage.local.set({ profiles }); });
const F = await sw.evaluate(async () => { const { profiles } = await chrome.storage.local.get('profiles'); return { ...profiles.common, ...profiles.finance }; });
const exps = (F.experiences || []).filter(e => e && (e.company || e.title));
const t1 = Date.now();
const b = await fillPage('programs2.html');
const row2 = re => b.rows.find(r => re.test(r.label)) || {};
check(b.v.level === 'Undergraduate', '"Education Level (highest level pursuing / received)" over Graduate · Undergraduate, its title a label inside the fieldset: Undergraduate', { level: b.v.level, row: row2(/^Education Level/) });
check(b.v.grad === 'Spring 2029', '"What is your expected date of graduation?" as six tick boxes (Spring 2029 · December 2028 · … · Other): Spring 2029 alone (Other was ticked)', { grad: b.v.grad, rows: b.rows.filter(r => /Spring 20|December 2028|^2027|^2030|^Other/.test(r.label)).map(r => [r.label, r.status, r.key, r.value]) });
check(b.v.degree === 'BA', '"Degree type" with "(i.e., BA, BS, MA, MS, PhD)" under it: BA', { degree: b.v.degree, row: row2(/^Degree type/) });
check(b.v.af === '' && !b.v.parsed, 'the site\'s "Autofill from resume" box above the form is left alone: its parser never runs, so nothing is written over your answers (it wrote "Yes" into Degree type)', { af: b.v.af, parsed: b.v.parsed });
check(b.v.hasExp === 'Yes', '"Do you have any employment / internship experience?": Yes (it was left for you)', { hasExp: b.v.hasExp });
check(b.v.regRep === 'No' && b.v.auth === 'Yes' && b.v.spLater === 'Yes', 'Yes / No buttons under "Work Authorization": never a registered representative (No), authorized (Yes), sponsorship in the future (Yes)', { regRep: b.v.regRep, auth: b.v.auth, spNow: b.v.spNow, spLater: b.v.spLater });
check(exps.length >= 2 && b.v.emp1 === exps[0].company && b.v.emp2 === exps[1].company, `two "Employer Name" boxes under Industry 1 / Industry 2: ${exps[0] && exps[0].company}, then ${exps[1] && exps[1].company} (both got your current employer)`, { emp1: b.v.emp1, emp2: b.v.emp2 });
check(b.v.type1 === (/intern/i.test(exps[0].title) ? 'Internship' : /fellow|assistant|tutor|part[- ]time/i.test(exps[0].title) ? 'Part-time' : '') && b.v.type2 === (/intern/i.test(exps[1].title) ? 'Internship' : /fellow|assistant|tutor|part[- ]time/i.test(exps[1].title) ? 'Part-time' : ''), `"Employment Type" beside each: what that job's title says (${exps[0].title} · ${exps[1].title})`, { type1: b.v.type1, type2: b.v.type2 });
check(b.v.ind1 === '' && b.v.ind2 === '', '"Industry 1 / 2": nothing in your profile says it — left empty', { ind1: b.v.ind1, ind2: b.v.ind2 });
check(b.v.prompted === 'Other' && b.v.referrer === '' && row2(/who referred you/).status === 'skipped', `"What prompted you to apply?" over a list of sources without ${F.hearAbout}: Other — and "If referral, who referred you?" is no question left for you`, { prompted: b.v.prompted, referrer: b.v.referrer, row: row2(/who referred you/) });
check(b.v.resume === `${F.firstName} ${F.lastName} – Resume.pdf` && b.v.video === '', `the resume is in the form's own "Please upload your resume" box under the name it asks for ("Firstname Lastname – Resume": ${F.firstName} ${F.lastName} – Resume.pdf), and the video box is left alone`, { af: b.v.af, resume: b.v.resume, video: b.v.video });
// a second fill: the renamed resume is recognised as yours, nothing is attached twice
{ const before = await b.pg.evaluate(() => window.__uploads || 0);
  await b.pg.evaluate(() => { window.__uploads = 0; document.getElementById('_systemfield_resume').addEventListener('change', () => { window.__uploads++; }); document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go').click(); });
  await b.pg.waitForFunction(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go.busy, .go[disabled]'), null, { timeout: 5000 }).catch(() => {});
  await b.pg.waitForFunction(() => { const g = document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go'); return g && !g.disabled && !g.classList.contains('busy'); }, null, { timeout: 120000 }).catch(() => {});
  await pause(900);
  const again = await b.pg.evaluate(() => ({ ...window.__read(), uploads: window.__uploads }));
  check(again.uploads === 0 && again.resume === b.v.resume && again.emp2 === b.v.emp2 && again.grad === 'Spring 2029' && again.offices.join() === 'New York', 'Fill again changes nothing: the resume is not attached a second time, the second employer and the one ticked office stay', { uploads: again.uploads, resume: again.resume, emp2: again.emp2, offices: again.offices, before }); }
check(b.v.honors1 === "Dean's List, Fall 2026; Northfield Scholar Award 2024" && b.v.honors2 === "Dean's List, Fall 2026\nNorthfield Scholar Award 2024" && row2(/^Honors and awards/).key === 'honors', '"Honors and awards": yours from Settings — one line in a small box, one per line in a big one, and no essay for AI', { honors1: b.v.honors1, honors2: b.v.honors2, row: row2(/academic honors/) });
check(b.v.sat === '1480' && b.v.act === '' && row2(/ACT score/).status !== 'filled', '"What was your SAT score?": 1480 from Settings — and "What was your ACT score?" stays empty (no ACT in the profile)', { sat: b.v.sat, act: b.v.act, row: row2(/ACT score/) });
check(b.v.certs === 'Certified Widget Analyst (2025)\nSpreadsheet Modeling Certificate (2024)' && b.v.hobbies === 'Distance running, chess, West African history' && !b.rows.some(r => /Certifications and licenses|Hobbies and interests/.test(r.label) && r.status === 'essay'), '"Certifications and licenses" and "Hobbies and interests" in big boxes: yours from the profile, not essays for AI', { certs: b.v.certs, hobbies: b.v.hobbies, rows: b.rows.filter(r => /Certifications and licenses|Hobbies and interests/.test(r.label)).map(r => [r.status, r.key]) });
check(b.v.offices.join() === 'New York', `a tick-box group whose boxes have an empty <label for> before the worded one: your first choice alone (${b.v.offices.join(', ') || 'none'}; every box was ticked)`, { offices: b.v.offices, clicks: b.v.clicks, rows: b.rows.filter(r => /Chicago|New York|Miami|Boston|Houston|London/.test(r.label)).map(r => [r.label, r.status, r.value]) });
console.log(`  (filled in ${((Date.now() - t1) / 1000).toFixed(1)} s)`);
await b.pg.close();

// ---- a consulting firm's recruits portal (Avature's wizard) and its program questions (test/programs3.html)
console.log('— a recruits portal: datasets, rules that hide questions, a late country list (test/programs3.html)');
await sw.evaluate(async () => { const { profiles } = await chrome.storage.local.get('profiles'); profiles.common = { ...profiles.common, summerOffer: 'Fabrikam — Software Engineering Intern, Pittsburgh, Summer 2027', targetTerm: 'Summer 2028', needSponsorship: 'Yes', personalEmail: '', altEmail: '', otherLanguages: '' }; await chrome.storage.local.set({ profiles }); });
const G = await sw.evaluate(async () => { const { profiles } = await chrome.storage.local.get('profiles'); return { ...profiles.common, ...profiles.finance }; });
const t3 = Date.now();
const d = await fillPage('programs3.html');
const v3 = d.v, row3 = re => d.rows.find(r => re.test(r.label)) || {};
const mm = x => String(({ january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12 })[String(x || '').toLowerCase()] || '').padStart(2, '0');
const digits = String(G.phone || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
check(v3.email === G.email && v3.email2 === '', `"Secondary email address" stays empty — never your first address again (it held ${v3.email2 || 'nothing'})`, { email2: v3.email2 });
check(digits.length !== 10 || v3.phone === `+1-${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`, '"Primary phone number" under "(+) [Country code] – [area/city code] – [phone number]": with the country code, the way it asks', { phone: v3.phone });
check(v3.country === 'United States' && v3.countriesAt > 0, `Country from a list that arrives after the page: United States (it was left empty) — ${v3.country || 'empty'}`, { country: v3.country, row: row3(/^Country/) });
check(v3.state === G.state, `State/Province, whose list comes from the server once the country is chosen: ${G.state} (${v3.state || 'empty'})`, { state: v3.state, row: row3(/^State/) });
check(v3.inSchool === 'Yes' && v3.highest === '', '"Are you currently in school or starting school this calendar year?": Yes (it was left empty) — and the "Highest degree achieved" it hides stays empty', { inSchool: v3.inSchool, highest: v3.highest });
check(v3.curUni === G.school && v3.curDegree === 'Bachelor - BA' && !!v3.curField, `the questions that Yes shows: ${G.school}, Bachelor - BA, a field of study`, { curUni: v3.curUni, curDegree: v3.curDegree, curField: v3.curField });
check(v3.curGrade === G.gpa && v3.curScale === String(G.gpaScale || '4.0'), `"Current grade" / "Current scale" (number boxes): ${G.gpa} out of ${G.gpaScale || '4.0'} — never "Sophomore"`, { curGrade: v3.curGrade, curScale: v3.curScale });
check(v3.curGrad === `${G.gradYear}-${mm(G.gradMonth)}`, `"Expected graduation date": ${G.gradYear}-${mm(G.gradMonth)}`, { curGrad: v3.curGrad });
check(v3.school === G.school && v3.degree === 'Bachelor - BA' && !!v3.major && !!v3.field, 'the education entry: school (a select2 search), degree, major, field of study', { school: v3.school, degree: v3.degree, major: v3.major, field: v3.field });
check(v3.eduStart === `${G.startYear}-${mm(G.startMonth)}` && v3.eduGrad === `${G.gradYear}-${mm(G.gradMonth)}`, `the entry's "Start date" ("…started or anticipate starting your degree"): ${G.startYear}-${mm(G.startMonth)}, not your internship availability`, { eduStart: v3.eduStart, eduGrad: v3.eduGrad });
check(v3.grade === G.gpa && v3.scale === String(G.gpaScale || '4.0'), '"Grade" under "please review or share your GPA or grades for each degree", and "Scale": your GPA and its scale (they were left empty)', { grade: v3.grade, scale: v3.scale });
check(v3.sampleDegree === '' && v3.sampleMajor === '', 'the hidden template row of the education entries is left alone', { sampleDegree: v3.sampleDegree, sampleMajor: v3.sampleMajor });
check(v3.share === 'Yes' && v3.testName === 'SAT Total' && v3.testScore === String(G.satScore || ''), `test scores: share Yes, "Test name" SAT Total, "Test score" ${G.satScore} (they were left empty)`, { share: v3.share, testName: v3.testName, testScore: v3.testScore });
check(v3.profExp === 'No' && v3.company0 === 'Fabrikam Analytics, Department of Mathematics', '"I have acquired professional work experience": No, as the section says for internship applicants — and the parser\'s rows it hides are left as they were', { profExp: v3.profExp, company0: v3.company0, row: row3(/professional work experience/) });
check(v3.english === 'Native or bilingual proficiency' && v3.lang2 === '' && v3.jlpt === '', '"English language proficiency level": Native or bilingual — "Additional language name" is never English (it got English), and the hidden JLPT box is left alone', { english: v3.english, lang2: v3.lang2, jlpt: v3.jlpt });
check(v3.pw === '', 'the password boxes are never touched');
check(v3.office1 === 'New York' && v3.office2 === 'Boston' && v3.pct1 === '' && v3.pct2 === '' && v3.pct3 === '', `office preferences New York, Boston — and their "(%)" boxes are yours to split (one got "yes")`, { office1: v3.office1, pct1: v3.pct1, office2: v3.office2, pct2: v3.pct2 });
check(v3.sponsor === 'Yes' && (!v3.waShown || v3.waOffices.join() === [v3.office1, v3.office2].filter(Boolean).join()), `sponsorship Yes — and "…which office(s) you will need work authorization assistance": every office you chose (${v3.waOffices.join(', ') || 'none'})`, { sponsor: v3.sponsor, waShown: v3.waShown, waOffices: v3.waOffices, row: row3(/work authorization assistance/) });
check(v3.start === (mm(G.gradMonth) === '12' ? `${Number(G.gradYear) + 1}-01` : `${G.gradYear}-${String(Number(mm(G.gradMonth)) + 1).padStart(2, '0')}`), `"Available to start date" in a section asking "the date you anticipate joining full time": the month after you graduate (${v3.start || 'empty'})`, { start: v3.start });
check(v3.alumni === 'No' && v3.affinity === '', 'never employed there: No — the affinity-group question is yours', { alumni: v3.alumni, affinity: v3.affinity });
check(v3.source === G.hearAbout && !v3.specifyShown && v3.specify === '', `"How did you hear about Northwind?": ${G.hearAbout} — and no "Please specify" draft (a bracketed placeholder went in)`, { source: v3.source, specify: v3.specify });
check(!!v3.transcript === !!(G.transcriptFile && G.transcriptFile.base64) && v3.transcriptHidden === '' && v3.extra === '', 'the transcript goes into the Transcript box only — never into the two the form hides (it went into both) — and the resume never into "Additional document"', { transcript: v3.transcript, hidden: v3.transcriptHidden, extra: v3.extra, uploads: v3.uploads });
check(v3.overview === 'Yes' && v3.usCanada === 'United States' && v3.programs.length === 0, '"Programs Overview" (its question is the last line of its description: "I am a sophomore… graduating winter 2028/spring 2029"): Yes — first-choice office in the United States — the programs are yours to choose', { overview: v3.overview, usCanada: v3.usCanada, programs: v3.programs, row: row3(/sophomore|Programs Overview/) });
check(v3.leadership === '' && v3.applied === '', 'leadership roles and "programs… you have applied to and your current status" are yours — never your honors, never an AI essay', { leadership: v3.leadership, applied: v3.applied });
check(v3.offer27 === 'Yes' && v3.offer27Details === G.summerOffer && v3.offer28 === 'No' && v3.offer28Details === '', `accepted an offer for summer 2027: Yes, with its details (they got your current employer); for summer 2028: No (it was left empty)`, { offer27: v3.offer27, details: v3.offer27Details, offer28: v3.offer28, details28: v3.offer28Details });
console.log(`  (filled in ${((Date.now() - t3) / 1000).toFixed(1)} s)`);
await d.pg.close();

// ---- Greenhouse's School when a mousedown toggles the menu shut (test/school_toggle.html)
console.log('— a school list that searches only while its menu is open (test/school_toggle.html)');
const e4 = await fillPage('school_toggle.html');
check(e4.v.school === G.school && e4.v.searches >= 1, `School on a list whose menu the opening click toggled shut: ${G.school} (typed into the closed menu, it was never searched and was left for you)`, { v: e4.v, row: e4.rows.find(r => /^School/.test(r.label)) });
await e4.pg.close();

// ---- an advisory firm's tal.net application (test/oleeo2.html), Dec. 1, 2026
console.log('— a tal.net application: shared dial codes, late states, two majors, Month/Year, GPA result (test/oleeo2.html)');
const e5 = await fillPage('oleeo2.html'), v5 = e5.v;
const US = /^(united states( of america)?|usa?|u\.s\.a?\.?)$/i.test(String(G.country || '').trim());
if (US) check(v5.dial === 'United States of America +1', 'the phone\'s country code: United States of America +1, though Canada +1 comes first with the same value (it showed Canada)', { dial: v5.dial });
check(v5.middle === String(G.middleName || ''), 'Middle name: only the one in your profile, never initials (a model put "LA")', { middle: v5.middle });
if (US) check(v5.country === 'United States of America', 'mailing Country: United States of America, not the Minor Outlying Islands listed before it', { country: v5.country });
{ const AB = { MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', NY: 'New York', PA: 'Pennsylvania', TX: 'Texas' }, st = AB[String(G.state || '').trim().toUpperCase()] || ['Maryland', 'Massachusetts', 'Michigan', 'New York', 'Pennsylvania', 'Texas'].find(n => n === String(G.state || '').trim());
  if (US && st) check(v5.state === st, `County / State, whose list loads once the country is chosen: ${st}`, { state: v5.state }); }
{ const parts = String(G.major || '').split(/\s+(?:and|&)\s+|\s*\/\s*/).map(x => x.trim()).filter(Boolean), have = ['Accounting', 'Computer Science', 'Economics', 'Mathematics'];
  if (parts.length >= 2 && have.includes(parts[0]) && have.includes(parts[1])) check(v5.maj1 === parts[0] && v5.maj2 === parts[1], 'Subject / Major 1 and 2: one major in each (both got the first)', { maj1: v5.maj1, maj2: v5.maj2 });
  else if (parts.length === 1 && have.includes(parts[0])) check(v5.maj1 === parts[0] && v5.maj2 === '', 'Subject / Major 1: your major; Major 2 stays empty with one major', { maj1: v5.maj1, maj2: v5.maj2 }); }
{ const MN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const gmi = MN.findIndex(m => m.slice(0, 3).toLowerCase() === String(G.gradMonth || '').slice(0, 3).toLowerCase()), gyr = Number(G.gradYear);
  if (gmi >= 0 && gyr >= 2022 && gyr <= 2030) check(v5.gm === MN[gmi] && v5.gy === String(gyr), 'the graduation date as two lists labelled only "Month" and "Year" under "Please enter your graduation date.": your month and year (a model put December 2026)', { gm: v5.gm, gy: v5.gy, rows: e5.rows.filter(r => /month|year|grad/i.test(`${r.label} ${r.key}`)).map(r => [r.label, r.key, r.status, r.value]) }); }
{ const g = parseFloat(G.gpa), sc = parseFloat(G.gpaScale || '4');
  if (g >= 2 && Math.abs(sc - 4) < 0.01) { const want = `GPA ${(Math.floor(g * 10 + 1e-9) / 10).toFixed(1)} /4`;
    check(v5.scale === 'GPA' && v5.outof === 'GPA out of 4' && v5.result === want, `Result Scale → GPA, then GPA out of 4, then your GPA's step: ${want} (never one above it)`, { scale: v5.scale, outof: v5.outof, result: v5.result }); } }
check(v5.srch === '' && !e5.rows.some(r => /type to search/i.test(r.label || '')), 'a dropdown\'s own "— Type to Search —" box is left alone and never listed as a question', { srch: v5.srch, rows: e5.rows.filter(r => /search/i.test(r.label || '')) });
await e5.pg.close();

// ---- a Greenhouse job board's Employment section (test/greenhouse_employment.html), Dec. 1, 2026
console.log('— Greenhouse employment: a block per job, each with its own dates (test/greenhouse_employment.html)');
const e6 = await fillPage('greenhouse_employment.html'), v6 = e6.v;
const XP = (Array.isArray(P.experiences) ? P.experiences : []).filter(x => x && (x.company || x.title));
const J6 = v6.jobs, key6 = j => (j.company + '|' + j.title).toLowerCase();
check(J6.length > 1 && J6.length >= Math.min(XP.length, 13), 'one Employment block per job in your profile, "Add another" pressed for each (only the first was filled)', { blocks: J6.length, jobs: XP.length });
check(J6.every(j => j.company && j.title) && new Set(J6.map(key6)).size === J6.length, 'every block holds a different job: its company and its title', { filled: J6.filter(j => j.company && j.title).length, distinct: new Set(J6.map(key6)).size });
check(XP.every(x => J6.some(j => j.company === String(x.company || '') && j.title === String(x.title || ''))), 'each job in your profile is in a block of its own', { found: XP.filter(x => J6.some(j => j.company === String(x.company || ''))).length, of: XP.length });
check(J6.every(j => /^(19|20)\d{2}$/.test(j.sy) && !!j.sm), 'each block: its own start month and year', { withDates: J6.filter(j => /^(19|20)\d{2}$/.test(j.sy) && j.sm).length, of: J6.length });
check(J6.every(j => j.cur ? !j.em && !j.ey : (!!j.em && /^(19|20)\d{2}$/.test(j.ey))), 'each block: an end month and year, or "Current role" ticked with no end date', { ok: J6.filter(j => j.cur ? !j.em && !j.ey : (!!j.em && /^(19|20)\d{2}$/.test(j.ey))).length, of: J6.length });
check(v6.eduAdds === 0, 'Education\'s own "Add another" is left alone', { eduAdds: v6.eduAdds });
await e6.pg.close();

// ---- an advisory firm's Ashby Yes / No questions (test/ashby_yesno.html), Dec. 1, 2026
console.log('— Ashby Yes / No: the buttons answer, never the tick box that mirrors them (test/ashby_yesno.html)');
const e7 = await fillPage('ashby_yesno.html'), v7 = e7.v;
check(v7.rr === 'No', '"…ever been a registered representative in the securities industry?": No (the hidden tick box was ticked, which made it Yes)', v7);
check(!!v7.auth && !!v7.future, 'the work authorization and sponsorship questions are still answered', v7);
await e7.pg.close();

await ctx.close(); server.close();
try { fs.rmSync(userData, { recursive: true, force: true }); } catch (e) { /* ignore */ }
if (fails.length) { console.log(`\n${fails.length} FAILED`); process.exit(1); }
console.log('\nALL PROGRAM-FORM CHECKS PASSED');
process.exit(0);
