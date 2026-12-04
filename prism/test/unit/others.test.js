// Whose details are asked for? A reference's phone, an emergency contact's e-mail, a supervisor's name, the employer's
// address are not yours: Prism leaves them for you (they used to get your own name, phone, e-mail and street address).
// Also: answers saved by an older version, labels with help text, date boxes told apart only by "MM" / "YYYY".
// Run: node test/unit/others.test.js
const { decide, profile } = require('./harness.js');
const M = globalThis.APMapper, S = globalThis.APStandard;
let fails = 0;
const eq = (got, want, msg) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) fails++; console.log(`${ok ? '  ✓' : '  ✗'} ${msg}${ok ? '' : ` — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`); };
const val = f => { const d = decide(f); return d ? d.value : null; };
const by = f => { const d = decide(f); return d ? d.by : null; };
const left = f => { const d = decide(f); return !d || d.value == null; };
const rule = f => M.ruleDecision({ kind: 'text', options: [], ...f }, profile);

console.log('— someone else\'s details are never filled with yours');
for (const label of ['Emergency contact phone', 'Emergency contact email', 'Reference 1 phone', 'Reference email', 'Reference 1: Full name', 'Supervisor phone', 'Supervisor email', 'Manager email', 'Parent or guardian phone', 'Parent email',
  'Referrer email', 'Referring employee email', 'Next of kin phone', 'Advisor email', 'Counselor phone', "Friend's email"]) eq(left({ label }), true, `"${label}" is left for you`);
for (const [label, section] of [['Name', 'Emergency Contact'], ['Phone', 'Emergency Contact'], ['Email', 'Emergency Contact'], ['First name', 'Emergency Contact'], ['Address', 'Emergency Contact'], ['Phone', 'References'], ['Email', 'References'], ['First Name', 'Reference 1'], ['Title', 'References'], ['Phone', 'Parent / Guardian information']])
  eq(left({ label, section }), true, `"${label}" under "${section}" is left for you`);
eq(rule({ label: 'Emergency contact phone' }).key, 'someoneElse', 'such a field is marked "someone else" (it shows under Needs you with a note)');
eq(/someone else/.test(rule({ label: 'Phone', section: 'References' }).note || ''), true, '…and says why');

console.log('— the employer\'s or school\'s own phone, address and website');
for (const label of ['Company phone', 'Employer phone number', 'School phone', 'Employer address', 'School address', 'Company website']) eq(left({ label }), true, `"${label}" is left for you`);
for (const [label, section] of [['City', 'Work Experience'], ['Country', 'Work Experience 2'], ['Location', 'Employment History'], ['State', 'Previous Employment']]) eq(left({ label, section }), true, `"${label}" under "${section}" is the job's, not your home`);
eq(val({ label: 'Phone Number', section: 'Employment Experience 2' }), profile.phone, '…but a bare "Phone Number" after a job block (a form without a heading of its own there) is still yours');
eq(val({ label: 'Company name' }), profile.currentCompany || null, '"Company name" is still your current employer');
eq(by({ label: 'School' }), 'rule:school', '"School" is still your university');
eq(val({ label: 'School email' }), profile.email, '"School email" is your own school address');
eq(val({ label: 'University e-mail address' }), profile.email, '…"University e-mail address" too');

console.log('— yours, even when someone else is mentioned');
eq(val({ label: 'Email address the recruiter can contact you at' }), profile.email, '"Email address the recruiter can contact you at"');
eq(val({ label: 'Best phone number for our recruiters to reach you' }), profile.phone, '"Best phone number for our recruiters to reach you"');
eq(val({ label: 'Phone (so the hiring manager can reach you)' }), profile.phone, '"Phone (so the hiring manager can reach you)"');
eq(val({ label: 'Preferred name (for reference only)' }), profile.preferredName, '"Preferred name (for reference only)" — "for reference" is not a reference');
eq(val({ label: 'Phone', section: 'My Experience' }), profile.phone, '"Phone" under Workday\'s "My Experience" page heading');
eq(val({ label: 'City', section: 'Apply for this job' }), profile.city, '"City" under "Apply for this job"');
eq(val({ label: 'Email', section: 'Experience & background questions' }), profile.email, '"Email" under a heading that merely contains "experience"');
eq(val({ label: 'Phone', section: 'Contact Information' }), profile.phone, '"Phone" under "Contact Information"');
eq(M.foreignSection('Emergency contact', 'Name') && M.foreignSection('References', 'Phone') && M.foreignSection('Work Experience 2', 'City') && !M.foreignSection('Work Experience 2', 'Phone') && !M.foreignSection('Personal information', 'City') && !M.foreignSection('My Experience', 'City') && !M.foreignSection('Apply for this job', 'Name'), true, 'sections about someone / something else are told from sections about you');

console.log('— labels with help text, hints and date parts');
eq(by({ label: 'Phone number include the area code', kind: 'tel' }), 'rule:phone', '"Phone number (include the area code)" is the whole number (it used to get "617")');
eq(by({ label: 'Phone number, including area code' }), 'rule:phone', '…"Phone number, including area code" too');
eq(by({ label: 'Area code' }), 'rule:phoneArea', '…while "Area code" alone is still the area code');
eq(by({ label: 'Cumulative GPA * On a 4.0 scale. Leave blank if your school does not report one.' }), 'rule:gpa', 'a GPA box whose help text mentions "your school" gets your GPA (it used to get "Harvard University")');
eq(by({ label: 'What is your GPA at your current university?' }), 'rule:gpa', '…"What is your GPA at your current university?" too');
eq(val({ label: 'Expected graduation', placeholder: 'MM' }), '05', '"Expected graduation" [MM] → 05');
eq(val({ label: 'Expected graduation', placeholder: 'YYYY' }), '2029', '…[YYYY] → 2029');
eq(val({ label: 'Expected graduation', placeholder: 'YY' }), '29', '…[YY] → 29');
eq(val({ label: 'Expected graduation', placeholder: 'MM', section: 'Apply for this job' }), '05', '…also under Greenhouse\'s "Apply for this job" heading (it read as a job section, so the date was thrown out)');
eq(decide({ label: 'End date', section: 'Work Experience' }), null, '…while an End date under "Work Experience" is still a job\'s');
eq(val({ label: 'Start date', placeholder: 'YYYY', section: 'Education' }), String(profile.startYear), 'an education start [YYYY] → your start year');
eq(left({ label: 'If a relative works here, give the name of your relative' }), true, 'a "name of your relative" text box is not typed "No" into');
eq(decide({ kind: 'select', label: 'Do you have any relatives employed at this company?', options: ['Yes', 'No'] }).value, ['No', 'N', 'False'], '…the yes/no question still gets No');

console.log('— answers saved by an older version');
const mk = (label, o) => ({ id: 'l' + label, label, normLabel: globalThis.APUtil.normalizeLabel(label), question: '', kind: 'text', value: '', optionText: '', blank: false, mode: 'finance', ts: Date.now(), ...o });
const learned = { a: mk('Favourite team', { value: 'Old answer' }), b: mk('Favourite team', { value: 'My answer', by: 'you', ts: Date.now() - 864e5 * 200 }) };
let ld = M.learnedDecision({ kind: 'text', label: 'Favourite team', options: [] }, learned, 'finance');
eq([ld.value, ld.verified], ['My answer', true], 'an answer you gave yourself is preferred over an older, unverified one for the same question');
ld = M.learnedDecision({ kind: 'text', label: 'Favourite team', options: [] }, { a: learned.a }, 'finance');
eq([ld.value, ld.verified], ['Old answer', false], 'an older answer is still offered, marked as not verified');
const own = e => M.ownAnswer(e, profile, {});
eq(M.sameAnswer(mk('Are you legally authorized to work in the United States?', { kind: 'radio', options: ['Yes', 'No'], optionText: 'Yes', value: '1' }), own(mk('Are you legally authorized to work in the United States?', { kind: 'radio', options: ['Yes', 'No'] }))), true, 'a saved "Yes" to a question Prism answers "Yes" itself only repeats it');
eq(M.sameAnswer(mk('School', { value: 'Aalto University' }), own(mk('School'))), false, 'a saved "School: Aalto University" differs from Prism\'s own answer');
eq(own(mk('School')).text, profile.school, '…which is your university');
eq(M.sameAnswer(mk('Home phone', { kind: 'tel', value: '+1 (617) 555-0142' }), own(mk('Home phone', { kind: 'tel' }))), true, 'a phone number written another way is the same answer');
eq(own(mk('Which campus club are you most involved in?')), null, 'a question Prism has no answer for has no "own answer"');

console.log('— today\'s date is today where you are');
{
  // 9:30 pm on November 15 in New York is already November 16 in UTC: a signature date must say the 15th
  const RealDate = Date, at = '2026-11-16T02:30:00Z', tz = process.env.TZ;
  process.env.TZ = 'America/New_York';
  globalThis.Date = class extends RealDate { constructor(...a) { if (a.length) super(...a); else super(at); } static now() { return new RealDate(at).getTime(); } };
  eq(val({ label: 'Date signed' }), '11/15/2026', 'a signature date in the evening is today\'s date, not tomorrow\'s (it used to be the UTC date)');
  eq(val({ label: "Today's date", kind: 'date' }), '2026-11-15', '…also in a date box');
  eq(globalThis.APUtil.localDay(new RealDate('2026-06-01T03:59:00Z')), '2026-05-31', 'localDay gives the calendar day in your time zone');
  globalThis.Date = RealDate; if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz;
}

console.log(fails ? `\n${fails} FAILED` : '\nALL OTHERS CHECKS PASSED');
process.exit(fails ? 1 : 0);
