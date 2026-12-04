/* Bank & quant applications: forms modelled on the platforms Jo's targets use — Oracle Recruiting Cloud's Candidate
   Experience (test/oracle_ce.html: pills, portal comboboxes, mm/dd/yyyy boxes, e-signature), a bank campus application
   on Oleeo / a GS-style preference screen (test/bank_campus.html: division and office rankings, disclosures, GPA scale,
   test scores) and a quant firm's own form (test/quant_apply.html: legal / preferred names, school email, degree being
   pursued, second major, "interviewed before?"). Filled through the real card; each page's own model is read back.
   Answers must stay truthful to the profile (F-1, needs sponsorship, EEO declined) and what Prism can't know (division
   rankings, criminal record, test scores, "interviewed with us before?") is left for Jo with a note.
   Run: AP_PORT=8841 node test/banks.mjs [page …] */
import { createRequire } from 'node:module';
import { EXT } from './ext.mjs';
const { chromium } = await import('./pw.mjs');
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
const PORT = Number(process.env.AP_PORT) || 8841;

const root = path.resolve(new URL('..', import.meta.url).pathname);
const ONLY = process.argv.slice(2);
const server = http.createServer((req, res) => {
  const f = path.join(root, 'test', decodeURIComponent(req.url.split('?')[0]));
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('nope'); return; }
  res.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : 'application/octet-stream' });
  res.end(fs.readFileSync(f));
});
await new Promise(r => server.listen(PORT, r));

const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'ap-banks-'));
const ctx = await chromium.launchPersistentContext(userData, {
  headless: true, channel: 'chromium',
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-first-run'],
  viewport: { width: 1200, height: 900 }
});
let sw = ctx.serviceWorkers()[0];
if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
await new Promise(r => setTimeout(r, 900));
for (const p of ctx.pages()) if (p.url().includes('options.html')) await p.close();
const pdf = fs.readFileSync(path.join(root, 'test', 'sample.pdf')).toString('base64');
await sw.evaluate(async pdf => {
  const { settings, profiles } = await chrome.storage.local.get(['settings', 'profiles']);
  for (const m of Object.keys(profiles || {})) if (m !== 'common' && profiles[m]) profiles[m].resumeFile = profiles[m].resumeFile || { name: 'Jordan_EllisMarlowe_Resume.pdf', type: 'application/pdf', base64: pdf };
  await chrome.storage.local.set({ profiles, settings: { ...settings, aiMapping: false, connection: 'claudeai', apiKey: '' } });
}, pdf);

const fails = [];
const check = (cond, msg, extra) => { if (cond) console.log('  ✓', msg); else { console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 700) : ''); fails.push(msg); } };
const card = pg => pg.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.wrap').innerText.replace(/\s+/g, ' '));

async function clickFill(pg) {
  await pg.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go').click());
  await pg.waitForFunction(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go.busy, .go[disabled]'), null, { timeout: 5000 }).catch(() => {});
  await pg.waitForFunction(() => { const g = document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go'); return g && !g.disabled && !g.classList.contains('busy'); }, null, { timeout: 180000 }).catch(() => {});
  await new Promise(r => setTimeout(r, 900));
}
// the fill report the card handed to the popup: every field's status, key and note
async function report(url) {
  return sw.evaluate(async url => {
    const tabs = await chrome.tabs.query({});
    const t = tabs.find(x => x.url && x.url.startsWith(url));
    if (!t) return [];
    const s = await chrome.storage.session.get('tab:' + t.id);
    const r = s['tab:' + t.id];
    return r && r.report ? r.report.fields.map(f => ({ label: String(f.label || '').slice(0, 90), question: String(f.question || '').slice(0, 90), kind: f.kind, status: f.status, key: f.key, value: String(f.value || '').slice(0, 60), note: String(f.note || '').slice(0, 140), source: f.source })) : [];
  }, url);
}
async function fill(url, mode = 'finance') {
  const pg = await ctx.newPage(); await pg.goto(`http://localhost:${PORT}/` + url); await pg.bringToFront();
  const up = await pg.waitForFunction(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot && h.shadowRoot.querySelector('.go'); }, null, { timeout: 15000 }).then(() => true).catch(() => false);
  const t0 = Date.now();
  if (up) {
    await pg.evaluate(m => { const b = document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector(`.seg button[data-m="${m}"]`); if (b && b.getAttribute('aria-pressed') !== 'true') b.click(); }, mode);
    await new Promise(r => setTimeout(r, 300));
    await clickFill(pg);
  }
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  const data = await pg.evaluate(() => window.__read());
  const rep = up ? await report(`http://localhost:${PORT}/` + url) : [];
  return { pg, up, secs, card: up ? await card(pg) : '', data, rep };
}
function compare(D, want) {
  const bad = [];
  for (const [k, v] of Object.entries(want)) {
    const got = D[k] == null ? '' : D[k];
    const ok = v instanceof RegExp ? v.test(String(got)) : typeof v === 'function' ? v(got) : String(got) === String(v);
    if (!ok) bad.push(k);
    console.log(`  ${ok ? '✓' : '✗'} ${k.padEnd(18)} ${JSON.stringify(got)}${ok ? '' : '   (want ' + (v instanceof RegExp ? String(v) : JSON.stringify(v)) + ')'}`);
  }
  return bad;
}
const leftFor = (rep, re) => rep.filter(r => re.test(r.label) && (r.status === 'needs-you' || r.status === 'unmatched'));
function showReport(rep) {
  if (process.env.DEBUG) for (const r of rep.filter(r => new RegExp(process.env.DEBUG, 'i').test(r.label + ' ' + r.question))) console.log('     DEBUG', JSON.stringify(r));
  for (const r of rep.filter(r => r.status === 'needs-you' || r.status === 'unmatched')) console.log(`     · left: ${r.label} [${r.kind}/${r.status}${r.key ? ' ' + r.key : ''}]${r.note ? ' — ' + r.note : ''}`);
}
async function again(pg, D, keys) {
  await clickFill(pg);
  const D2 = await pg.evaluate(() => window.__read());
  return keys.filter(k => String(D2[k] == null ? '' : D2[k]) !== String(D[k] == null ? '' : D[k])).map(k => [k, D[k], D2[k]]);
}
// today as the BROWSER sees it (its clock's time zone can differ from Node's: around midnight UTC the two disagreed)
const today = await sw.evaluate(() => { const d = new Date(); return `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}/${d.getFullYear()}`; });
const run = name => !ONLY.length || ONLY.some(x => name.includes(x));

// ---------------------------------------------------------------- Oracle Recruiting Cloud (Candidate Experience)
if (run('oracle_ce.html')) {
  console.log('\n== oracle_ce.html (Oracle Recruiting Cloud, J.P. Morgan-style) ==');
  const { pg, up, secs, card: c, data: D, rep } = await fill('oracle_ce.html');
  console.log('card up:', up, '· fill took', secs + 's');
  const want = {
    legalAgree: true, campaignOptIn: false, title: 'Mr.', firstName: 'Jordan', middleNames: '', lastName: 'Ellis-Marlowe', knownAs: 'Jo', email: 'jellismarlowe@harvard.example.edu',
    phoneCountry: '+1 United States', phoneNumber: '617-555-0142', country: 'United States', addressLine1: '12 Example Street', addressLine2: 'Room 204', postalCode: '02138', townOrCity: 'Cambridge', region2: 'Massachusetts',
    qAuth: 'Yes', qSponsor: 'Yes', qImmigration: 'F-1 Student Visa (CPT/OPT)', qHear: 'LinkedIn', qClassYear: 'Sophomore', qGradDate: '05/01/2029',
    qPrevEmployed: 'No', qPrevApplied: 'No', qRelatives: 'No', qNonCompete: 'No', qCriminal: '', qAge: 'Yes', qInsight: 'No',
    qRank1: '', qRank2: '', qRank3: '', prefLocations: 'New York, NY',
    eduSchool: 'Harvard University', eduDegree: 'Bachelor of Arts', eduMajor: 'Economics and Computer Science', eduStart: '08/2025', eduEnd: '05/2029', eduGpa: '3.86',
    resumeUpload: /Resume\.pdf$/, coverUpload: /Cover_Letter\.docx$/, linkedinUrl: /linkedin\.com\/in\/jordan-ellis-marlowe/,
    gender: "I don't wish to answer", ethnicity: "I don't wish to answer", veteran: "I don't wish to answer", disability: 'decline', disName: 'Jordan Ellis-Marlowe', disDate: today, esigName: 'Jordan Ellis-Marlowe',
    submitted: false
  };
  const bad = compare(D, want);
  check(up, 'the card offers to fill the Oracle Candidate Experience flow');
  check(!bad.length, `every Oracle field right (${Object.keys(want).length - bad.length}/${Object.keys(want).length})`, bad);
  check(leftFor(rep, /First Choice|Second Choice|Third Choice/).length === 3, 'the three program rankings are left for Jo', rep.filter(r => /Choice/.test(r.label)));
  check(leftFor(rep, /convicted/).length === 1, 'the criminal-record question is left for Jo', rep.filter(r => /convicted/.test(r.label)));
  showReport(rep);
  const moved = await again(pg, D, Object.keys(want));
  check(!moved.length, 'a second fill changes nothing', moved);
  console.log('card:', c.slice(0, 500));
  await pg.close();
}

// ---------------------------------------------------------------- bank campus application (Oleeo / GS-style preferences)
if (run('bank_campus.html')) {
  console.log('\n== bank_campus.html (Oleeo / tal.net campus application, Goldman-style Position Preference) ==');
  const { pg, up, secs, card: c, data: D, rep } = await fill('bank_campus.html');
  console.log('card up:', up, '· fill took', secs + 's');
  const want = {
    region: 'Americas', recruitYear: '2028', position: 'Summer Internship', role: 'Summer Analyst', location: 'New York City', division: '', subDivision: '', addedPref: '0',
    title: 'Mr', forename: 'Jordan', surname: 'Ellis-Marlowe', prefName: 'Jo', email: 'jellismarlowe@harvard.example.edu', email2: 'jellismarlowe@harvard.example.edu', mobile: '617-555-0142', residence: 'United States', nationality: 'Ghanaian',
    rtw: 'Yes', spons: 'Yes', enrolled: 'Yes', gradMonth: 'May', gradYear: '2029',
    university: 'Harvard University', degreeType: 'BA', major: 'Economics and Computer Science', yearOfStudy: '2nd Year', gpa: '3.86', majorGpa: '', gpaScale: '4.0', sat: '', act: '', coursework: /^Principles of Economics/, languages: 'English',
    groups: '', office1: 'New York', office2: 'Boston', office3: '', hear: 'LinkedIn', referrer: '', prevApplied: 'No', prevWorked: 'No', event: 'No', relatives: 'No', finra: 'No', gov: 'No', crim: '', orgs: 'colorstack',
    cv: /Finance_Resume\.pdf$/, cover: /Cover_Letter\.docx$/, transcript: /Transcript\.pdf$/, why: '',
    gender: 'Prefer not to say', race: 'Prefer not to say', veteran: 'Prefer not to say', disability: 'Prefer not to say',
    declare: true, signature: 'Jordan Ellis-Marlowe', sigDate: today, submitted: false
  };
  const bad = compare(D, want);
  check(up, 'the card offers to fill the campus application');
  check(!bad.length, `every campus-application field right (${Object.keys(want).length - bad.length}/${Object.keys(want).length})`, bad);
  check(leftFor(rep, /^(Division|Sub Division)/).length === 2 && leftFor(rep, /^(Division|Sub Division)/).every(r => r.status === 'needs-you' && /yours to make/.test(r.note)), 'Division and Sub Division are left for Jo, with a note', rep.filter(r => /Division/.test(r.label)));
  check(leftFor(rep, /Major GPA/).length === 1 && /cumulative GPA only/.test(leftFor(rep, /Major GPA/)[0].note), 'Major GPA is left for Jo, with a note', rep.filter(r => /Major GPA/.test(r.label)));
  check(leftFor(rep, /SAT|ACT/).length === 2 && leftFor(rep, /SAT|ACT/).every(r => /isn.t in your profile/.test(r.note)), 'SAT / ACT left blank with a note (not in the profile)', rep.filter(r => /SAT|ACT/.test(r.label)));
  check(rep.filter(r => /Groups of interest/.test(r.question || r.label) || ['Mergers & Acquisitions', 'Restructuring', 'Capital Markets Advisory', 'Private Funds Group', 'Equity Research'].includes(r.label)).every(r => r.status !== 'filled' || /unchecked/.test(r.value)), 'no group of interest is ticked for him');
  showReport(rep);
  const moved = await again(pg, D, Object.keys(want));
  check(!moved.length, 'a second fill changes nothing', moved);
  console.log('card:', c.slice(0, 500));
  await pg.close();
}

// ---------------------------------------------------------------- a quant firm's own form (Jane Street's fields)
if (run('quant_apply.html')) {
  console.log('\n== quant_apply.html (quant firm\'s own form, Jane Street-style) ==');
  const { pg, up, secs, card: c, data: D, rep } = await fill('quant_apply.html');
  console.log('card up:', up, '· fill took', secs + 's');
  const want = {
    first_name: 'Jordan', preferred_first_name: 'Jo', last_name: 'Ellis-Marlowe', email: 'jellismarlowe@harvard.example.edu', email_confirmation: 'jellismarlowe@harvard.example.edu',
    phone_country: 'United States (+1)', phone: '617-555-0142', pronouns: '', pronoun_self: '', linkedin: /linkedin\.com\/in\/jordan-ellis-marlowe/, employer: 'The AI Lab', hear: 'Online job board',
    timelines: 'No', interviewed: '', student: 'Yes', school: 'Harvard University', school_email: 'jellismarlowe@harvard.example.edu', no_school_email: false,
    education_level: 'Undergraduate', major: 'Economics', has_secondary: true, secondary_major: 'Computer Science', hs_grad_year: '', additional: '', resume: /Finance_Resume\.pdf$/, submitted: false
  };
  const bad = compare(D, want);
  check(up, 'the card offers to fill the quant form');
  check(!bad.length, `every quant-form field right (${Object.keys(want).length - bad.length}/${Object.keys(want).length})`, bad);
  check(leftFor(rep, /interviewed/).length === 1 && leftFor(rep, /interviewed/)[0].status === 'needs-you', '"Have you interviewed with us before?" is left for Jo, with a note', rep.filter(r => /interviewed/.test(r.label)));
  showReport(rep);
  const moved = await again(pg, D, Object.keys(want));
  check(!moved.length, 'a second fill changes nothing', moved);
  console.log('card:', c.slice(0, 500));
  await pg.close();
  // the same form with the Tech resume: Computer Science first, Economics as the secondary major
  const t = await fill('quant_apply.html', 'tech');
  check(t.data.major === 'Computer Science' && t.data.has_secondary === true && t.data.secondary_major === 'Economics' && /_Resume\.pdf$/.test(t.data.resume) && !/Finance/.test(t.data.resume), 'Tech mode: major Computer Science, secondary major Economics, the Tech resume', { major: t.data.major, sec: t.data.secondary_major, resume: t.data.resume });
  await t.pg.close();
}

// ---------------------------------------------------------------- an Avature career portal (Two Sigma-style), Tech resume
if (run('avature.html')) {
  console.log('\n== avature.html (Avature portal, Two Sigma-style) ==');
  const { pg, up, secs, card: c, data: D, rep } = await fill('avature.html', 'tech');
  console.log('card up:', up, '· fill took', secs + 's');
  const want = {
    f101: 'Jordan', f102: 'Ellis-Marlowe', f103: 'jellismarlowe@harvard.example.edu', f104: 'Mobile', f105: '617-555-0142', f106: 'Cambridge', f107: 'United States',
    school: 'Harvard University', f202: "Bachelor's", f203: 'Computer Science and Economics', f204m: 'May', f204d: '01', f204y: '2029', f205: '3.86',
    q301: 'Yes', q302: 'Yes', q303: 'No', q304: 'No', langs: 'cpp|python|java|r', f306: 'New York', f307: 'June 2028', f308: '12',
    q401: 'Decline to self-identify', f402: 'Decline to self-identify', f501: /_Resume\.pdf$/, f502: true, submitted: false
  };
  const bad = compare(D, want);
  check(up, 'the card offers to fill the Avature application');
  check(!bad.length, `every Avature field right (${Object.keys(want).length - bad.length}/${Object.keys(want).length})`, bad);
  showReport(rep);
  const moved = await again(pg, D, Object.keys(want));
  check(!moved.length, 'a second fill changes nothing', moved);
  console.log('card:', c.slice(0, 400));
  await pg.close();
}

await ctx.close(); server.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nALL PASSED');
process.exit(fails.length ? 1 : 0);
