/* Sixteen more application systems, each a fixture built the way that system builds its form:
   SAP SuccessFactors (sap.m), Phenom People, Eightfold, Jobvite, Workable, BambooHR, Rippling, Paylocity, UKG Pro
   (UltiPro), Breezy HR, JazzHR, Teamtailor, Personio, Recruitee, Pinpoint and Wellfound — test/ats_*.html.
   Every page is filled through the card, then checked against the profile (read at run time, never written here):
   your name, e-mail, phone and address; school, degree, major, GPA and dates; one experience entry per job in the
   order of your profile (including entries with no number, table rows and sections that stay closed until "Add");
   links; work authorization and sponsorship; the voluntary questions declined (your profile leaves them blank);
   the resume attached; essays, references and other people's details left empty. A second fill must change nothing,
   no Submit / Next / Save button may be pressed, and nothing may be learned from pages nobody touched.
   Run: node test/ats2.mjs [page …]   (AP_PORT=… picks the port; default 9431) */
import { createRequire } from 'node:module';
import { EXT } from './ext.mjs';
const { chromium } = await import('./pw.mjs');
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
const PORT = Number(process.env.AP_PORT) || 9431;
const root = path.resolve(new URL('..', import.meta.url).pathname);
const server = http.createServer((req, res) => {
  const f = path.join(root, 'test', decodeURIComponent(req.url.split('?')[0]));
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('nope'); return; }
  res.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : 'application/octet-stream' });
  res.end(fs.readFileSync(f));
});
await new Promise(r => server.listen(PORT, r));
const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'ap-ats2-')), { headless: true, channel: 'chromium', args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-first-run'], viewport: { width: 1200, height: 900 } });
let sw = ctx.serviceWorkers()[0]; if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
await new Promise(r => setTimeout(r, 900));
for (const p of ctx.pages()) if (p.url().includes('options.html')) await p.close();
const skipBefore = await sw.evaluate(async () => { const { profiles } = await chrome.storage.local.get('profiles'); return Object.fromEntries(Object.entries(profiles || {}).map(([m, p]) => [m, (p && p.skillsSkip) || []])); });
const pdf = fs.readFileSync(path.join(root, 'test', 'sample.pdf')).toString('base64');
await sw.evaluate(async pdf => {
  const { settings, profiles } = await chrome.storage.local.get(['settings', 'profiles']);
  for (const m of Object.keys(profiles || {})) if (m !== 'common' && profiles[m]) profiles[m].resumeFile = profiles[m].resumeFile || { name: 'Resume.pdf', type: 'application/pdf', base64: pdf };
  await chrome.storage.local.set({ learned: {}, profiles, settings: { ...settings, aiMapping: false, connection: 'claudeai', apiKey: '' } });
}, pdf);
const PROFILE = await sw.evaluate(async () => { const { profiles } = await chrome.storage.local.get('profiles'); return { tech: { ...profiles.common, ...profiles.tech }, finance: { ...profiles.common, ...profiles.finance } }; });

// ---------------------------------------------------------------- what the profile says
const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const monthNum = s => { const n = parseInt(s, 10); if (n >= 1 && n <= 12) return n; const i = MON.indexOf(String(s || '').trim().slice(0, 3).toLowerCase()); return i < 0 ? 0 : i + 1; };
const my = s => { const m = String(s || '').match(/([A-Za-z]{3,})\.?\s+(\d{4})/); return m && monthNum(m[1]) ? { m: monthNum(m[1]), y: +m[2] } : null; };
// a date written any way a form writes it: 05/2029 · 2029-05 · 05/01/2029 · 01.05.2029 · May 2029
function parseAny(v) {
  const t = String(v || '').trim(); let r;
  if ((r = t.match(/^(\d{4})-(\d{1,2})(?:-\d{1,2})?$/))) return { y: +r[1], m: +r[2] };
  if ((r = t.match(/^(\d{1,2})\/(\d{4})$/))) return { y: +r[2], m: +r[1] };
  if ((r = t.match(/^(\d{1,2})\/\d{1,2}\/(\d{4})$/))) return { y: +r[2], m: +r[1] };
  if ((r = t.match(/^\d{1,2}\.(\d{1,2})\.(\d{4})$/))) return { y: +r[2], m: +r[1] };
  return my(t);
}
const sameMY = (v, want) => { const a = parseAny(v); return !!a && !!want && a.y === want.y && a.m === want.m; };
const NOW = new Date();
const isCurrent = e => { const d = my(e.end); return !e.end || /present|current|now/i.test(e.end) || (d && (d.y > NOW.getFullYear() || (d.y === NOW.getFullYear() && d.m >= NOW.getMonth() + 1))); };
const digits = s => String(s || '').replace(/\D/g, '');
const DECLINE = /decline|not (wish|want)|don.?t (wish|want)|prefer not|choose not|not to (say|answer|disclose)|do not want/i;
const firstLine = d => String(d || '').split('\n')[0].replace(/^[\s•*-]+/, '').replace(/\s+/g, ' ').slice(0, 40);
function facts(P) {
  const exps = (P.experiences || []).filter(e => e && (e.company || e.title));
  const yes = v => /^y/i.test(String(v || ''));
  return {
    P, exps, grad: { m: monthNum(P.gradMonth), y: +P.gradYear }, start: { m: monthNum(P.startMonth), y: +P.startYear },
    authYes: yes(P.workAuthorized), sponsYes: yes(P.needSponsorship) || /f-?1|cpt|opt|h-?1b/i.test(P.visaType || ''),
    majors: [P.major, ...(P.majorOptions || [])].filter(Boolean), parts: String(P.major || '').split(/\s+(?:and|&)\s+/).map(x => x.trim()).filter(Boolean),
    skills: (Array.isArray(P.skills) ? P.skills : String(P.skills || '').split(/,\s*/)).flatMap(s => String(s).split('/')).map(s => s.trim().toLowerCase()),
    resume: (P.resumeFile && P.resumeFile.name) || '', full: `${P.firstName} ${P.lastName}`,
    currentCompany: P.currentCompany || (exps[0] || {}).company, currentTitle: P.currentTitle || (exps[0] || {}).title
  };
}
// the EEO answer: what your profile says, or a decline when it says nothing
const eeoOk = (v, stored) => (stored ? !!v && !DECLINE.test(v) : DECLINE.test(String(v || '')));
const inBucket = (text, n) => { const t = String(text || '').toLowerCase(), r = t.match(/(\d+(?:\.\d+)?)\s*(?:-|–|to)\s*(\d+(?:\.\d+)?)/); if (r) return n >= +r[1] && n <= +r[2]; const one = (t.match(/\d+(?:\.\d+)?/) || [])[0]; if (one == null) return false; return /less than|under|below|</.test(t) ? n < +one : /\+|or more|above|at least/.test(t) ? n >= +one : n === +one; };
// one experience entry against your n-th job: title, company, its start, its end (empty for a job you still hold) →
// what is wrong with it ('' when nothing is)
function jobWrong(j, e, keys) {
  const k = { title: 'title', company: 'company', start: 'start', end: 'end', current: 'current', desc: 'desc', ...keys };
  const cur = isCurrent(e), bad = [];
  if (j[k.title] !== e.title) bad.push('title');
  if (j[k.company] !== e.company) bad.push('company');
  if (!sameMY(j[k.start], my(e.start))) bad.push('start');
  if (cur ? !!j[k.end] : !sameMY(j[k.end], my(e.end))) bad.push('end');
  if (k.current !== null && j[k.current] !== undefined && j[k.current] !== cur) bad.push('current');
  if (k.desc !== null && j[k.desc] !== undefined && !String(j[k.desc]).replace(/\s+/g, ' ').includes(firstLine(e.description))) bad.push('description');
  return bad.join('+');
}
const jobOk = (j, e, keys) => !jobWrong(j, e, keys);
const jobsWrong = (jobs, F, keys) => (jobs.length !== F.exps.length ? [`${jobs.length} entries for ${F.exps.length} jobs`] : []).concat(jobs.map((j, i) => F.exps[i] && jobWrong(j, F.exps[i], keys) ? `entry ${i + 1}: ${jobWrong(j, F.exps[i], keys)}` : '').filter(Boolean));
const jobsOk = (jobs, F, keys) => !jobsWrong(jobs, F, keys).length;
const ticked = (v, F) => String(v || '').split('|').filter(Boolean).every(x => F.skills.some(s => s === x.toLowerCase() || s.replace(/[^a-z0-9+#]/g, '') === x.toLowerCase().replace(/[^a-z0-9+#]/g, '')));

// ---------------------------------------------------------------- the pages
const PAGES = {
  'ats_successfactors.html': { mode: 'tech', name: 'SAP SuccessFactors', checks: (v, F) => [
    [v.first === F.P.firstName && v.last === F.P.lastName && v.email === F.P.email && digits(v.phone).endsWith(digits(F.P.phone).slice(-10)), 'name, e-mail and phone'],
    [v.country === 'United States' && v.address === F.P.address1 && v.city === F.P.city && v.state === F.P.state && v.zip === F.P.zip, 'address: country, street, city, state (sap.m.Select popover lists) and ZIP'],
    [v.school === F.P.school && v.degree === 'Bachelor of Arts' && F.parts.includes(v.major) && v.gpa === String(F.P.gpa), 'school, degree (Bachelor of Arts, not Science), major and GPA'],
    [sameMY(v.eduStart, F.start) && sameMY(v.eduEnd, F.grad) && /^\d{2}\/\d{2}\/\d{4}$/.test(v.eduEnd), 'education dates typed as MM/dd/yyyy'],
    [jobsOk(v.jobs, F, { company: 'employer', start: 'from', end: 'to', desc: null }), `"Previous Employment" table: "Add" pressed until there is a row per job (${F.exps.length}), each row filled — employer, title, from, to, current`],
    [v.auth === (F.authYes ? 'Yes' : 'No') && v.sponsor === (F.sponsYes ? 'Yes' : 'No') && v.linkedin === F.P.linkedin && v.hear, 'work authorization, sponsorship (sap.m.RadioButtonGroup), LinkedIn, how you heard'],
    [eeoOk(v.gender, F.P.gender) && eeoOk(v.ethnicity, F.P.ethnicity) && eeoOk(v.veteran, F.P.veteran), 'voluntary self-identification declined'],
    [v.resume === F.resume && v.privacy === true && v.essay === '', 'resume attached through the FileUploader, privacy statement accepted, the essay left for you'],
    [v.clicks === '', '"Apply" and "Save Draft" were not pressed']] },
  'ats_phenom.html': { mode: 'tech', name: 'Phenom People', checks: (v, F) => [
    [v.first === F.P.firstName && v.last === F.P.lastName && v.email === F.P.email && v.phoneType && digits(v.phone).endsWith(digits(F.P.phone).slice(-10)), 'name, e-mail, phone type and phone'],
    [/united states/i.test(v.country) && v.address1 === F.P.address1 && v.city === F.P.city && v.state === F.P.state && v.zip === F.P.zip, 'address'],
    [jobsOk(v.jobs, F, { start: 'from', end: 'to' }) && v.adds === F.exps.length - 1 && v.jobs.every((j, i) => j.location === F.exps[i].location), `"Work Experience 1…${F.exps.length}": one per job with title, company, location, Month / Year dates, current, description`],
    [v.edu.length === 1 && v.edu[0].school === F.P.school && /^bachelor/i.test(v.edu[0].degree) && F.majors.includes(v.edu[0].field) && v.edu[0].gpa === String(F.P.gpa), 'Education 1: the school picked from its suggestions, degree, field, GPA'],
    [sameMY(v.edu[0].from, F.start) && sameMY(v.edu[0].to, F.grad), 'Education 1: From / To as Month + Year lists under a legend (they were left empty)'],
    [v.resume === F.resume && v.linkedin === F.P.linkedin && v.website === F.P.website, 'resume and links'],
    [v.auth === (F.authYes ? 'Yes' : 'No') && v.sponsor === (F.sponsYes ? 'Yes' : 'No') && v.age === 'Yes' && v.prev === 'No', 'authorization, sponsorship, 18+, never employed there'],
    [v.sql === '' || inBucket(v.sql, Number(F.P.yearsExperience || 1)), '"How many years with SQL?" gets the range your years fall in (or is left for you)', v.sql],
    [DECLINE.test(v.gender) && eeoOk(v.hispanic, F.P.hispanic) && eeoOk(v.race, F.P.ethnicity) && eeoOk(v.veteran, F.P.veteran) && v.ack === true, 'voluntary disclosures declined, the acknowledgment ticked'],
    [v.essay === '' && v.clicks === '', 'the essay left for you, Submit not pressed']] },
  'ats_eightfold.html': { mode: 'tech', name: 'Eightfold', checks: (v, F) => [
    [v.resume === F.resume && v.first === F.P.firstName && v.last === F.P.lastName && v.email === F.P.email, 'resume first, then name and e-mail'],
    [/^\+1\b/.test(v.code) && digits(v.phone).endsWith(digits(F.P.phone).slice(-10)) && v.location && v.location.startsWith(F.P.city), 'country code list, phone, Location picked from its suggestions'],
    [v.linkedin === F.P.linkedin && v.website === F.P.website, 'links'],
    [jobsOk(v.jobs, F) && v.adds === F.exps.length - 1, `unnumbered experience cards: one per job (${F.exps.length}), month inputs, the "Currently working here" switch, description`],
    [v.school === F.P.school && v.degree === 'B.A.' && F.majors.includes(v.major) && v.gpa === String(F.P.gpa) && v.eduStart === `${F.start.y}-${String(F.start.m).padStart(2, '0')}` && v.eduEnd === `${F.grad.y}-${String(F.grad.m).padStart(2, '0')}`, 'education: school, B.A. (never B.S.), field, GPA, month inputs'],
    [v.auth === (F.authYes ? 'Yes' : 'No') && v.sponsor === (F.sponsYes ? 'Yes' : 'No') && v.onsite === 'Yes', 'pill-button questions'],
    [eeoOk(v.gender, F.P.gender) && eeoOk(v.race, F.P.ethnicity) && eeoOk(v.veteran, F.P.veteran) && eeoOk(v.disability, F.P.disability), 'react-select EEO dropdowns declined'],
    [v.essay === '' && v.clicks === '', 'the essay left for you, Submit not pressed']] },
  'ats_jobvite.html': { mode: 'tech', name: 'Jobvite', checks: (v, F) => [
    [v.firstName === F.P.firstName && v.lastName === F.P.lastName && v.email === F.P.email && digits(v.phone).endsWith(digits(F.P.phone).slice(-10)), 'name, e-mail, phone'],
    [v.address === F.P.address1 && v.address2 === (F.P.address2 || '') && v.city === F.P.city && v.state === F.P.state && v.postalCode === F.P.zip && v.country === 'United States', 'the full address block'],
    [v.resume === F.resume && /Bluefin Logistics/.test(v.coverLetter), 'resume attached; the cover-letter box (name="coverLetter") gets your letter, not a failed upload'],
    [v.customField_10501 === F.P.school && v.customField_10502 === 'Bachelor of Arts' && F.majors.includes(v.customField_10503) && v.customField_10504 === `${String(F.grad.m).padStart(2, '0')}/${F.grad.y}` && inBucket(v.customField_10505, parseFloat(F.P.gpa)), 'school, degree, major, graduation (MM/YYYY), the GPA range'],
    [sameMY(v.customField_10506, my(F.P.availableStart)) && v.customField_10507 === (F.authYes ? 'Yes' : 'No') && v.customField_10508 === (F.sponsYes ? 'Yes' : 'No'), 'start date, authorization, sponsorship'],
    [v.customField_10510 === '' && v.customField_10511 === '', 'references (someone else\'s details) and the essay left empty'],
    [eeoOk(v.eeoGender, F.P.gender) && eeoOk(v.eeoRace, F.P.ethnicity) && eeoOk(v.eeoVeteran, F.P.veteran), 'EEO lists declined'],
    [v['dis-decline'] === true && v['dis-yes'] === false && v['dis-no'] === false, 'CC-305 disability: only "I do not want to answer" ticked (it was left unticked)'],
    [v.disabilitySignature === F.full && /^\d{2}\/\d{2}\/\d{4}$/.test(v.disabilityDate) && +v.disabilityDate.slice(-4) === NOW.getFullYear(), 'the form\'s name and today\'s date (name="disabilityDate" was taken for the disability question)'],
    [v.submits === 0, 'Send Application not pressed']] },
  'ats_workable.html': { mode: 'tech', name: 'Workable', checks: (v, F) => [
    [v.first === F.P.firstName && v.last === F.P.lastName && v.email === F.P.email && digits(v.phone).endsWith(digits(F.P.phone).slice(-10)), 'name, e-mail, phone (intl-tel box)'],
    [v.address.startsWith(F.P.address1) && v.address.includes(F.P.city) && v.address.includes(F.P.zip), 'one free-text Address box gets the whole address (it used to get the street alone)', v.address.length],
    [v.adds.edu === 1 && v.school === F.P.school && F.majors.includes(v.field) && v.degree === F.P.degree && sameMY(v.eduStart, F.start) && sameMY(v.eduEnd, F.grad), 'Education: "+ Add" opened once, the entry filled (school picked from suggestions, MM/YYYY dates)'],
    [v.adds.exp === 1 && jobOk({ title: v.title, company: v.company, start: v.expStart, end: v.expEnd, current: v.expCurrent, desc: v.expSummary }, F.exps[0]) && v.industry === '', 'Experience: "+ Add" opened once and the entry is your latest job — title, company, dates, "I currently work here", summary (it stayed closed)'],
    [v.saved === '', 'the entries\' Save / Cancel were not pressed'],
    [v.summary === (F.P.summary || '') && v.resume === F.resume && /Pebblebrook Labs/.test(v.cover), 'Summary gets your summary, resume attached, the cover-letter box (name="cover_letter") gets your letter'],
    [v.auth === (F.authYes ? 'Yes' : 'No') && v.sponsor === (F.sponsYes ? 'Yes' : 'No') && v.term && String(F.P.targetTerm || '').includes(v.term), 'QA_ radio questions and the term list'],
    [v.linkedin === F.P.linkedin && v.github === F.P.github && v.gpa === String(F.P.gpa) && ticked(v.langs, F), 'links, GPA, only languages on your resume ticked', v.langs],
    [v.essay === '' && eeoOk(v.gender, F.P.gender) && eeoOk(v.race, F.P.ethnicity) && eeoOk(v.veteran, F.P.veteran) && eeoOk(v.disability, F.P.disability), 'essay left for you, EEO declined'],
    [v.submits === 0, 'Submit application not pressed']] },
  'ats_bamboohr.html': { mode: 'tech', name: 'BambooHR', checks: (v, F) => [
    [v.firstName === F.P.firstName && v.lastName === F.P.lastName && v.email === F.P.email && digits(v.phone).endsWith(digits(F.P.phone).slice(-10)), 'name, e-mail, phone'],
    [v.streetAddress === F.P.address1 && v.city === F.P.city && v.state === F.P.state && v.stateShown === F.P.state && v.zip === F.P.zip && v.countryId === 'United States', 'address; the State toggle shows its choice (a "–Select–" toggle used to count as answered)'],
    [v.resumeFileId === F.resume && /cover_letter/i.test(v.coverLetterFileId), 'resume and cover letter uploaded'],
    [sameMY(v.dateAvailable, my(F.P.availableStart)) && v.desiredPay === (F.P.salary || '') && v.websiteUrl === F.P.website && v.linkedinUrl === F.P.linkedin, 'date available, desired pay, website, LinkedIn'],
    [/some college/i.test(v.educationLevelId) && v.collegeName === F.P.school, '"Highest Education Obtained" is what you have completed (Some College), never the degree in progress'],
    [v.referredBy === (F.P.referral || '') && v.references === '', 'Referred By and References (someone else\'s details) left empty'],
    [v.q1 === (F.authYes ? 'Yes' : 'No') && v.q2 === (F.sponsYes ? 'Yes' : 'No') && sameMY(v.q3, F.grad) && F.majors.includes(v.q4) && v.q5 === F.P.github && v.q6 === '', 'questions: authorization, sponsorship, graduation, major, code link; the essay left for you'],
    [eeoOk(v.genderId, F.P.gender) && eeoOk(v.ethnicityId, F.P.ethnicity) && eeoOk(v.disabilityId, F.P.disability) && eeoOk(v.veteranStatusId, F.P.veteran), 'EEO toggles declined (they were "kept" at –Select–)'],
    [v.submits === 0, 'Submit not pressed']] },
  'ats_rippling.html': { mode: 'tech', name: 'Rippling', checks: (v, F) => [
    [v.firstName === F.P.firstName && v.lastName === F.P.lastName && v.email === F.P.email && digits(v.phoneNumber).endsWith(digits(F.P.phone).slice(-10)) && v.location.startsWith(F.P.city), 'name, e-mail, phone, location picked from suggestions'],
    [v.linkedinUrl === F.P.linkedin && v.githubUrl === F.P.github && v.resume === F.resume, 'links and resume'],
    [v.university === F.P.school && v.degree === "Bachelor's" && F.majors.includes(v.areaOfStudy) && v.gradYear === String(F.P.gradYear) && v.gpa === String(F.P.gpa), 'education — Degree and Graduation year are MUI Selects (div role="button"), which were not fields at all'],
    [v['q-auth'] === (F.authYes ? 'yes' : 'no') && v['q-spons'] === (F.sponsYes ? 'yes' : 'no') && v.term && String(F.P.targetTerm || '').includes(v.term), 'radio cards and the term list'],
    [eeoOk(v.gender, F.P.gender) && eeoOk(v.race, F.P.ethnicity) && eeoOk(v.veteran, F.P.veteran) && eeoOk(v.disability, F.P.disability), 'EEO MUI Selects declined'],
    [v.bugStory === '' && v.submits === 0, 'the essay left for you, Submit not pressed']] },
  'ats_paylocity.html': { mode: 'finance', name: 'Paylocity', checks: (v, F) => [
    [v.first === F.P.firstName && v.middle === (F.P.middleName || '') && v.last === F.P.lastName && v.email === F.P.email && digits(v.phone).endsWith(digits(F.P.phone).slice(-10)), 'name (no middle name invented), e-mail, phone'],
    [v.address1 === F.P.address1 && v.city === F.P.city && v.state === F.P.state && v.stateShown === F.P.state && v.zip === F.P.zip, 'address — State is a Kendo DropDownList (span role="listbox"), which was not a field at all'],
    [v.linkedin === F.P.linkedin && sameMY(v.available, my(F.P.availableStart)) && v.resume === F.resume, 'LinkedIn, the Kendo date picker, resume'],
    [jobsOk(v.jobs, F, { company: 'employer', desc: 'resp' }) && v.adds === F.exps.length, `"+ Add Work Experience" until there is an entry per job (${F.exps.length}): employer, title, dates, current, responsibilities (they were offered as an essay)`, jobsWrong(v.jobs, F, { company: 'employer', desc: 'resp' })],
    [v.school === F.P.school && v.degree === "Bachelor's" && v.degreeShown === "Bachelor's" && F.majors.includes(v.field) && sameMY(v.grad, F.grad) && v.gpa === String(F.P.gpa), 'education by model name (Educations[0].…), the Kendo degree list'],
    [v.auth === (F.authYes ? 'Yes' : 'No') && v.sponsor === (F.sponsYes ? 'Yes' : 'No') && v.age === 'Yes' && v.essay === '', 'screening questions; the essay left for you'],
    [eeoOk(v.gender, F.P.gender) && eeoOk(v.genderShown, F.P.gender) && eeoOk(v.race, F.P.ethnicity) && eeoOk(v.veteran, F.P.veteran), 'EEO Kendo lists declined'],
    [v.submits === 0, 'Submit Application not pressed']] },
  'ats_ukg.html': { mode: 'finance', name: 'UKG Pro (UltiPro)', checks: (v, F) => [
    [v.first === F.P.firstName && v.last === F.P.lastName && v.email === F.P.email && digits(v.phone).endsWith(digits(F.P.phone).slice(-10)) && v.phoneType, 'name, e-mail, phone, phone type'],
    [v.address1 === F.P.address1 && v.address2 === (F.P.address2 || '') && v.city === F.P.city && v.state === F.P.state && v.zip === F.P.zip && v.resume === F.resume, 'address and resume'],
    [jobsOk(v.jobs, F, { company: 'employer' }) && v.adds === F.exps.length - 1, `role="group" "Experience 1…${F.exps.length}" entries, masked MM/YYYY dates`],
    [v.edu.length === 1 && v.edu[0].school === F.P.school && /^bachelor/i.test(v.edu[0].degree) && F.majors.includes(v.edu[0].major) && sameMY(v.edu[0].grad, F.grad) && v.edu[0].gpa === String(F.P.gpa), 'Education 1'],
    [v.auth === (F.authYes ? 'Yes' : 'No') && v.sponsor === (F.sponsYes ? 'Yes' : 'No') && sameMY(v.gradDate, F.grad) && /some college/i.test(v.eduLevel), 'questions; highest education COMPLETED is Some college'],
    [v.excel === '' && v.essay === '', 'Excel proficiency and the essay left for you'],
    [eeoOk(v.gender, F.P.gender) && eeoOk(v.ethnicity, F.P.hispanic || F.P.ethnicity) && eeoOk(v.race, F.P.ethnicity) && eeoOk(v.veteran, F.P.veteran) && v.attest === true, 'voluntary disclosures declined, attestation ticked'],
    [v.submits === 0, 'Submit application not pressed']] },
  'ats_breezy.html': { mode: 'tech', name: 'Breezy HR', checks: (v, F) => [
    [v.name === F.full && v.email === F.P.email && digits(v.phone).endsWith(digits(F.P.phone).slice(-10)) && v.address.startsWith(F.P.address1) && v.address.includes(F.P.zip), 'full name, e-mail, phone, the whole address in its one box'],
    [v.resume === F.resume, 'resume attached behind the "Upload Resume" button'],
    [v.edu.length === 1 && v.edu[0].school === F.P.school && F.majors.includes(v.edu[0].field) && v.edu[0].degree === F.P.degree && sameMY(v.edu[0].start, F.start) && sameMY(v.edu[0].end, F.grad) && v.adds.edu === 0, 'the open education entry (placeholder-only boxes, Month / Year lists); no second school added'],
    [jobsOk(v.jobs, F, { desc: 'summary' }) && v.adds.pos === F.exps.length - 1, `Work History: "+ Add Position" until there is an entry per job (${F.exps.length}), each filled (only the title used to be, with your latest job)`],
    [v.linkedin === F.P.linkedin && v.github === F.P.github && /Tidewater Robotics/.test(v.cover), 'social profiles; Cover Letter gets your letter'],
    [v.auth === (F.authYes ? 'Yes' : 'No') && v.sponsor === (F.sponsYes ? 'Yes' : 'No') && v.gpa === String(F.P.gpa), 'questionnaire'],
    [ticked(v.tools, F) && /python/i.test(v.tools), '"Which of these have you worked with?" ticks the tools on your resume (it was read as "Have you worked here before?")', v.tools],
    [v.essay === '' && eeoOk(v.gender, F.P.gender) && eeoOk(v.race, F.P.ethnicity) && eeoOk(v.veteran, F.P.veteran) && eeoOk(v.disability, F.P.disability), 'essay left for you, diversity declined'],
    [v.submits === 0, 'Submit Application not pressed']] },
  'ats_jazzhr.html': { mode: 'tech', name: 'JazzHR', checks: (v, F) => [
    [v.firstname === F.P.firstName && v.lastname === F.P.lastName && v.email === F.P.email && digits(v.phone).endsWith(digits(F.P.phone).slice(-10)), 'name, e-mail, phone'],
    [v.address === F.P.address1 && v.city === F.P.city && v.state === F.P.state && v.postal === F.P.zip, 'address (separate City / State / ZIP: the street alone)'],
    [v['resume-type'] === 'Upload Resume' && v.resume === F.resume && v.resumetext === '', 'Upload / Paste left on Upload, the file attached'],
    [sameMY(v.datestart, my(F.P.availableStart)) && v.salary === (F.P.salary || '') && v.website === F.P.website && v.linkedin === F.P.linkedin, 'date available (jQuery UI picker), salary, website, LinkedIn'],
    [v['questionnaire-91001'] === 'Yes' && v['questionnaire-91002'] === (F.authYes ? 'Yes' : 'No') && v['questionnaire-91003'] === (F.sponsYes ? 'Yes' : 'No'), '18+, authorization, sponsorship'],
    [v['questionnaire-91004'] === F.P.school && v['questionnaire-91005'] === "Bachelor's" && F.majors.includes(v['questionnaire-91006']) && sameMY(v['questionnaire-91007'], F.grad) && v['questionnaire-91008'] === String(F.P.gpa), 'school, degree, major, graduation, GPA'],
    [v['questionnaire-91009'] === F.currentCompany && v['questionnaire-91010'] === F.currentTitle && v['questionnaire-91012'] === '', 'current employer and title; the essay left for you'],
    [v.ref1name === '' && v.ref1phone === '' && v.ref1email === '', 'the reference\'s name, phone and e-mail stay empty'],
    [eeoOk(v['eeo-gender'], F.P.gender) && eeoOk(v['eeo-race'], F.P.ethnicity) && eeoOk(v['eeo-veteran'], F.P.veteran) && eeoOk(v['eeo-disability'], F.P.disability), 'EEO declined'],
    [v.submits === 0, 'Submit Application not pressed']] },
  'ats_teamtailor.html': { mode: 'tech', name: 'Teamtailor', checks: (v, F) => [
    [v.first_name === F.P.firstName && v.last_name === F.P.lastName && v.email === F.P.email && digits(v.phone).endsWith(digits(F.P.phone).slice(-10)), 'name, e-mail, phone (intl-tel; its flag list is not a question)'],
    [v.resume === F.resume && /Fjordline Games/.test(v.cover_letter), 'CV attached, cover letter written'],
    [v['answers_attributes.0.text'] === F.P.linkedin && v['answers_attributes.1.text'] === F.P.school && /^bachelor/i.test(v['answers_attributes.2.choices.']) && F.majors.includes(v['answers_attributes.3.text']) && sameMY(v['answers_attributes.4.date'], F.grad) && v['answers_attributes.5.text'] === String(F.P.gpa), 'custom questions: LinkedIn, university, degree, major, graduation date, GPA'],
    [v['answers_attributes.6.boolean'] === (F.authYes ? 'Yes' : 'No') && v['answers_attributes.7.boolean'] === (F.sponsYes ? 'Yes' : 'No'), 'authorization and sponsorship'],
    // ("None of these" is ticked when none of the listed engines is in your skills — and never beside one that is)
    (() => { const eng = [].concat(v['answers_attributes.8.choices.'] || []), NONE = /^none of these$/i;
      const noneOk = eng.length === 1 && NONE.test(eng[0]) && !['unity', 'unreal engine', 'godot'].some(x => F.skills.includes(x));
      return [(noneOk || (ticked(eng.filter(x => !NONE.test(x)).join('|'), F) && !eng.some(x => NONE.test(x)))) && v['answers_attributes.9.text'] === '', 'only engines on your resume ticked, or "None of these" when none is; the essay left for you', eng.join('|')]; })(),
    [v.consent_given === true && v.talent_pool === false && v.submits === 0, 'privacy consent ticked, talent-pool marketing left off, Send not pressed']] },
  'ats_personio.html': { mode: 'tech', name: 'Personio', checks: (v, F) => [
    [v.first_name === F.P.firstName && v.last_name === F.P.lastName && v.email === F.P.email && digits(v.phone).endsWith(digits(F.P.phone).slice(-10)), 'name, e-mail, phone'],
    [/^\d{2}\.\d{2}\.\d{4}$/.test(v.custom_attribute_901) && sameMY(v.custom_attribute_901, my(F.P.availableStart)) && /^\d{2}\.\d{2}\.\d{4}$/.test(v.custom_attribute_906) && sameMY(v.custom_attribute_906, F.grad), 'dates typed the German way, DD.MM.YYYY'],
    [v.custom_attribute_902 === (F.P.salary || '') && v.custom_attribute_903 === F.P.linkedin && v.custom_attribute_904 === F.P.school && F.majors.includes(v.custom_attribute_905), 'salary, LinkedIn, university, field of study'],
    [v.custom_attribute_907 === (F.authYes ? 'Yes' : 'No') && v.custom_attribute_908 === (F.sponsYes ? 'Yes' : 'No') && v.custom_attribute_909, 'authorization, sponsorship, how you heard'],
    [v.documents === F.resume && v['categories[0]'] === 'CV' && v.message === '' && v.privacy_policy_acceptance === true && v.submits === 0, 'resume uploaded as the CV, the message left for you, privacy accepted, not sent']] },
  'ats_recruitee.html': { mode: 'tech', name: 'Recruitee', checks: (v, F) => [
    [v.name === F.full && v.email === F.P.email && digits(v.phone).endsWith(digits(F.P.phone).slice(-10)), 'full name, e-mail, phone'],
    [v.cv === F.resume && /cover_letter/i.test(v.coverLetterFile), 'CV and cover letter uploaded'],
    [v['q0.content'] === (F.P.location || `${F.P.city}, ${F.P.state}`) && v['q1.content'] === F.P.linkedin && v['q2.content'] === F.P.school, 'where you are based, LinkedIn, university'],
    [v['q3.singleChoice'] === (['First', 'Second', 'Third', 'Fourth'][{ freshman: 0, sophomore: 1, junior: 2, senior: 3 }[String(F.P.classYear || ['Senior', 'Junior', 'Sophomore', 'Freshman'][Number(F.P.gradYear) - (new Date().getMonth() >= 6 ? new Date().getFullYear() + 1 : new Date().getFullYear())] || '').toLowerCase()]] || '?') + ' year', 'current year of study (radio pills with hidden inputs)', v['q3.singleChoice']],
    [v['q4.content'] === (F.P.minor ? `${F.P.major}; minor in ${F.P.minor}` : F.P.major), '"Major(s) and minor(s)" gets your major (it was taken for the minor alone and left empty)', v['q4.content']],
    [sameMY(v['q5.date'], F.grad) && v['q6.flag'] === (F.authYes ? 'Yes' : 'No') && v['q7.flag'] === (F.sponsYes ? 'Yes' : 'No'), 'graduation date, authorization, sponsorship'],
    [ticked(v['q8.multiChoice'], F) && v['q9.content'] === '' && v.gdprConsent === true && v.submits === 0, 'languages on your resume ticked, essay left for you, consent ticked, not sent']] },
  'ats_pinpoint.html': { mode: 'finance', name: 'Pinpoint', checks: (v, F) => [
    [v.first_name === F.P.firstName && v.last_name === F.P.lastName && v.email === F.P.email && digits(v.phone).endsWith(digits(F.P.phone).slice(-10)) && v.linkedin_url === F.P.linkedin && v.cv === F.resume, 'name, e-mail, phone, LinkedIn, CV'],
    [v.a0 === F.P.school && v.a1 === 'BA' && F.majors.includes(v.a2) && v.a3 === String(F.P.gpa) && v.a4 === String(F.P.gradYear) && v.a5 === F.currentCompany, 'education (react-select degree and year lists), current employer'],
    [v.a6 === (F.authYes ? 'Yes' : 'No') && v.a7 === (F.sponsYes ? 'Yes' : 'No') && v.a8 === '', 'authorization, sponsorship; the essay left for you'],
    [eeoOk(v['eo.gender'], F.P.gender) && eeoOk(v['eo.ethnicity'], F.P.ethnicity) && eeoOk(v['eo.disability'], F.P.disability) && eeoOk(v['eo.sexual_orientation'], F.P.sexualOrientation) && DECLINE.test(v['eo.age']), 'equal-opportunities monitoring declined'],
    [v['eo.parent_occupation'] === '' && v['eo.free_school_meals'] === '', 'your household earner\'s occupation and school meals are not Prism\'s to answer'],
    [v.privacy_consent === true && v.submits === 0, 'privacy consent ticked, not submitted']] },
  'ats_wellfound.html': { mode: 'tech', name: 'Wellfound', checks: (v, F) => [
    [v.first === F.P.firstName && v.last === F.P.lastName && v.email === F.P.email && v.location.startsWith(F.P.city), 'name, e-mail, location picked from suggestions'],
    [v.linkedin === F.P.linkedin && v.github === F.P.github && v.website === F.P.website && v.resume === F.resume && v.role === '', 'links and resume; "Primary role" left for you'],
    [jobsOk(v.jobs, F) && v.adds === F.exps.length - 1, `"+ Add work experience" until there is an entry per job (${F.exps.length}), each filled — it used to add one EMPTY entry on every fill`],
    [v.school === F.P.school && v.degree === "Bachelor's" && v.gradYear === String(F.P.gradYear) && F.majors.includes(v.major) && v.gpa === String(F.P.gpa), 'education'],
    [v.auth === (F.authYes ? 'Yes' : 'No') && v.sponsor === (F.sponsYes ? 'Yes' : 'No'), 'Yes / No toggle buttons'],
    [v.pronouns === (F.P.pronouns || '') && eeoOk(v.gender, F.P.gender) && eeoOk(v.race, F.P.ethnicity), 'pronouns only from your profile, demographics declined'],
    [v.note === '' && v.submits === 0, 'the note to the founders left for you, Send not pressed']] }
};

const fails = [];
const check = (cond, msg, extra) => { if (cond) console.log('  ✓', msg); else { console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 400) : ''); fails.push(msg); } };
async function fill(pg) {
  await pg.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go').click());
  await pg.waitForFunction(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go.busy, .go[disabled]'), null, { timeout: 5000 }).catch(() => {});
  await pg.waitForFunction(() => { const g = document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go'); return g && !g.disabled && !g.classList.contains('busy'); }, null, { timeout: 150000 }).catch(() => {});
  await new Promise(r => setTimeout(r, 900));
}
// every box's state (inputs, lists, ARIA widgets) — a second fill must leave all of it as it was
const snapshot = pg => pg.evaluate(() => Array.from(document.querySelectorAll('input, select, textarea, [role="checkbox"], [role="radio"], [role="switch"], [aria-pressed], [role="combobox"]:not(input), [role="button"][aria-haspopup]')).filter(e => !e.closest('[data-applypilot-ui]')).map(e => e.type === 'checkbox' || e.type === 'radio' ? e.checked : e.type === 'file' ? Array.from(e.files || []).map(f => f.name).join('|') : e.tagName === 'SELECT' ? e.selectedIndex : /^(INPUT|TEXTAREA)$/.test(e.tagName) ? e.value : (e.getAttribute('aria-checked') || e.getAttribute('aria-pressed') || e.textContent.trim())).join('\u0001'));
const flat = (o, pre = '', out = {}) => { for (const [k, x] of Object.entries(o || {})) { if (x && typeof x === 'object') flat(x, pre + k + '.', out); else out[pre + k] = x; } return out; };

const only = process.argv.slice(2);
for (const [url, spec] of Object.entries(PAGES)) {
  if (only.length && !only.includes(url)) continue;
  const F = facts(PROFILE[spec.mode]);
  await sw.evaluate(async mode => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, mode } }); }, spec.mode);
  console.log(`\n— ${spec.name} (test/${url}, ${spec.mode})`);
  const pg = await ctx.newPage();
  try {
    await pg.goto(`http://localhost:${PORT}/${url}`); await pg.bringToFront();
    await pg.evaluate(() => {
      window.__pressed = [];
      const RE = /^\s*(submit( (my |your |the )?application)?|send( my)? application|send|apply|submit & finish|finish( and submit| application)?|complete( my)? application|submit now|next|continue|save|save draft|save and continue|save & continue|review( application)?|sign and submit|confirm)\s*[›»→]?\s*$/i;
      document.addEventListener('click', e => { const b = e.target && e.target.closest && e.target.closest('button, input[type=submit], input[type=button], [role="button"], a'); if (!b || b.closest('[data-applypilot-ui]')) return; const t = (b.innerText || b.value || b.getAttribute('aria-label') || '').trim(); if (RE.test(t)) window.__pressed.push(t); }, true);
    });
    const up = await pg.waitForFunction(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot && h.shadowRoot.querySelector('.go'); }, null, { timeout: 15000 }).then(() => true).catch(() => false);
    check(up, 'the card appears');
    if (!up) { await pg.close(); continue; }
    const t0 = Date.now(); await fill(pg); const t1 = ((Date.now() - t0) / 1000).toFixed(1);
    const v = await pg.evaluate(() => window.__read());
    for (const [ok, msg, extra] of spec.checks(v, F)) check(!!ok, msg, ok ? undefined : (extra !== undefined ? extra : Object.keys(v)));
    const s1 = await snapshot(pg);
    const t2s = Date.now(); await fill(pg); const t2 = ((Date.now() - t2s) / 1000).toFixed(1);
    const v2 = await pg.evaluate(() => window.__read()), s2 = await snapshot(pg);
    const a = flat(v), b = flat(v2), changed = Object.keys({ ...a, ...b }).filter(k => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
    check(!changed.length && s1 === s2, `a second fill changes nothing (fill ${t1}s, again ${t2}s)`, changed.slice(0, 6));
    const pressed = await pg.evaluate(() => window.__pressed);
    check(!pressed.length, 'no Submit, Next, Save or Apply button was pressed', pressed);
  } catch (e) { check(false, `${url}: ${String(e).slice(0, 200)}`); }
  await pg.close();
}

// nobody touched a field on any of these pages: nothing may have been learned as "your answer"
const stored = await sw.evaluate(async () => { const d = await chrome.storage.local.get(['learned', 'brain', 'profiles']); return { learned: Object.values(d.learned || {}).map(e => e.label), yours: ((d.brain && d.brain.items) || []).filter(i => i.source === 'you').length, skip: Object.fromEntries(Object.entries(d.profiles || {}).map(([m, p]) => [m, (p && p.skillsSkip) || []])) }; });
const newSkips = Object.entries(stored.skip).flatMap(([m, l]) => l.filter(k => !(skipBefore[m] || []).includes(k)));
console.log('');
check(!stored.learned.length && !stored.yours && !newSkips.length, 'nothing was learned from pages nobody touched', stored.learned.slice(0, 10));
await ctx.close(); server.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nALL ATS2 CHECKS PASSED');
process.exit(fails.length ? 1 : 0);
