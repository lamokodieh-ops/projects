// Questions from three forms filled on Dec. 1, 2026 — an advisory firm's tal.net application, a trading firm's iCIMS
// program form and a consulting firm's Eightfold event registration — with the answers they should get. Fictional
// firms; the profile is the test profile with the facts each check needs.
// Run: node test/unit/campus.test.js
const { pick, decide, profile } = require('./harness.js');
const U = globalThis.APUtil;
let fails = 0;
const eq = (got, want, name) => { const ok = JSON.stringify(got) === JSON.stringify(want); console.log(ok ? '✓' : '✗', name + (ok ? '' : `\n    got:  ${JSON.stringify(got)}\n    want: ${JSON.stringify(want)}`)); if (!ok) fails++; };
const P = { ...profile, country: 'United States', middleName: '', preferredName: '', major: 'Economics and Computer Science', gradMonth: 'May', gradYear: '2029', gpa: '3.86', gpaScale: '4.0' };
const one = (label, kind = 'text', options = [], extra = {}, prof = P) => pick({ label, kind, options, ...extra }, prof);
const by = r => (r.d || {}).by || null;
const MAJORS = ['Select', 'Accounting', 'Computer Science', 'Economics', 'Mathematics'];

// ---- tal.net: names and the phone
eq([one('Middle name').pick, by(one('Middle name'))], [null, 'rule:middleName'], '"Middle name" with none in your profile stays empty (a model put "LA")');
eq(one('Phone number (mobile) Country Code', 'select', ['Choose one...', 'Canada +1', 'Ghana +233', 'United States of America +1', 'United States Minor Outlying Islands +1']).pick, 'United States of America +1', 'the phone\'s country code over "Canada +1 · … · United States of America +1": the United States one');
eq(one('Country *', 'select', ['Select', 'United Kingdom', 'United States Minor Outlying Islands', 'United States of America', 'Uruguay'], { section: 'Mailing Address', sectionNote: 'Please make sure it is correct for the upcoming school year as this is the address we will send communication to.' }).pick, 'United States of America', 'mailing "Country" under "…correct for the upcoming school year…": your country, not the Minor Outlying Islands');

// ---- tal.net: education
eq([one('Subject / Major 1 *', 'select', MAJORS).pick, one('Subject / Major 2', 'select', MAJORS).pick], ['Economics', 'Computer Science'], '"Subject / Major 1" and "Subject / Major 2": one major in each (both got "Economics")');
eq(one('Subject / Major 2', 'select', MAJORS, {}, { ...P, major: 'Economics' }).pick, null, '…with one major, "Subject / Major 2" is left empty');
eq(by(one('Major', 'select', MAJORS)), 'rule:major', '"Major" alone is still your major');
const MONTHS = ['mm', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const YEARS = ['yyyy', '2026', '2027', '2028', '2029', '2030'];
eq([one('Month', 'select', MONTHS, { hint: 'Please enter your graduation date.' }).pick, one('Year', 'select', YEARS, { hint: 'Please enter your graduation date.' }).pick], ['May', '2029'], '"Month" and "Year" under "Please enter your graduation date.": your graduation month and year (a model put December 2026)');
eq([by(one('Month', 'select', MONTHS, { hint: 'Please enter the date you started your degree.' })), by(one('Year', 'select', YEARS))], [null, null], '…but "Month" and "Year" under a start date, or under nothing, are not your graduation');
{ const S = 'Current/Most Recent University/School', H = { section: S, hint: 'Please enter your graduation date.' };
  eq([one(`${S} Month`, 'select', MONTHS, H).pick, one(`${S} Year`, 'select', YEARS, H).pick], ['May', '2029'], '…also when they reach the rules with their section in front ("Current/Most Recent University/School Month"), and never as your school (they were "needs you" under School)'); }
eq(one('Result Scale Instance 1 *', 'select', ['Select', 'GPA', '0 - 100 score', 'Numeric scale out of', 'Other']).pick, 'GPA', '"Result Scale": GPA (it got "Numeric scale out of")');
eq(one('GPA Scale Out Of *', 'select', ['Select', 'GPA out of 4', 'GPA out of 4.3', 'GPA out of 5', 'Other']).pick, 'GPA out of 4', '"GPA Scale Out Of": GPA out of 4');
{ const R = ['Below 2.0 /4', 'GPA 2.0 /4', 'GPA 3.5 /4', 'GPA 3.6 /4', 'GPA 3.7 /4', 'GPA 3.8 /4', 'GPA 3.9 /4', 'GPA 4.0 /4'], O = R.map(t => ({ text: t, value: t }));
  eq(by(one('Result *', 'select', ['Select'].concat(R))), 'rule:gpa', '"Result" over "GPA 3.5 /4 · GPA 3.6 /4 …" is your GPA (it was left empty)');
  eq([U.gpaBucket(O, '3.86').text, U.gpaBucket(O, '3.86', { round: true }).text, U.gpaBucket(O, '3.7').text], ['GPA 3.8 /4', 'GPA 3.9 /4', 'GPA 3.7 /4'], '…its step: the highest not above your GPA (3.86 → 3.8), 3.9 only when the form says to round');
  eq(by(one('Result', 'select', ['Select', 'Pass', 'Merit', 'Distinction'])), null, '"Result" over Pass · Merit · Distinction is not a GPA'); }

// ---- Eightfold event registration
eq(one('What factors influenced your office preference selection?').pick, null, '"What factors influenced your office preference selection?" is a question about why, never "yes" or a list of offices');
eq(by(one('Office preference', 'select', ['Select', 'Boston', 'Chicago', 'New York'])), 'rule:preferredLocation', '"Office preference" is still your office');
eq(one('By clicking this box you confirm that your resume and office preferences are updated in your profile before proceeding with the event registration', 'checkbox').pick, null, 'a box confirming that your resume and office preferences are updated in your profile is yours to tick (it was ticked)');
eq(one('I certify that the information in this application is true and complete', 'checkbox').pick, 'yes', '…a plain certification is ticked as before');
eq(one('Degree (BA, MA, BS, MS)*').pick, 'BA', '"Degree (BA, MA, BS, MS)": the short form, BA (it got "Bachelor\'s Degree")');

console.log(fails ? `\n${fails} FAILED` : '\nALL CAMPUS-FORM CHECKS PASSED');
process.exit(fails ? 1 : 0);
