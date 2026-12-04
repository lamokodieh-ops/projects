// School and Degree: which rule a question goes to, and which option of a list is picked — the way the filler picks it
// (content.js hands School to APUtil.matchSchool and Degree to APUtil.matchDegree). Run: node test/unit/education.test.js
const { decide, profile } = require('./harness.js');
const U = globalThis.APUtil;
const fails = [];
const eq = (got, want, msg) => { const ok = JSON.stringify(got) === JSON.stringify(want); console.log(ok ? '  ✓' : '  ✗', msg, ok ? '' : `— got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`); if (!ok) fails.push(msg); };
const O = list => list.map(t => ({ text: t, value: t }));
const key = f => { const d = decide(f); return d ? d.by : null; };
// the filler's choice: School and Degree by meaning, everything else by the generic matcher
function choose(f) {
  const d = decide(f); if (!d || d.value == null) return null;
  const opts = O(f.options || []), k = d.by.replace(/^(rule|std):/, '');
  const first = Array.isArray(d.value) ? d.value[0] : d.value;
  let p;
  if (k === 'school' || k === 'highSchool') p = U.matchSchool(opts, first, U.schoolNorm(first) === U.schoolNorm(profile.school) ? profile.schoolAliases : null);
  else if (k === 'degree' || k === 'degree_level') p = U.matchDegree(opts, d.value, { studying: true });
  else p = Array.isArray(d.value) ? U.pickOptionAny(opts, d.value) : U.pickOption(opts, d.value);
  return p ? p.text : null;
}
const SCHOOLS = ['Harding University', 'Harvard Business School', 'Harvard College', 'Harvard Extension School', 'Harvard Law School', 'Harvard University', 'Harvard-Westlake School', 'Harvey Mudd College', 'Howard University'];

console.log('School lists');
eq(choose({ label: 'University', kind: 'select', options: SCHOOLS }), 'Harvard University', 'the exact name, among Harvard\'s graduate schools and look-alikes');
eq(choose({ label: 'School', kind: 'select', options: SCHOOLS.filter(s => s !== 'Harvard University') }), 'Harvard College', 'no "Harvard University" in the list → Harvard College (the same school), never Harvard Business / Extension School');
eq(choose({ label: 'School', kind: 'select', options: ['Harvard Business School', 'Harvard Extension School', 'Howard University', 'Harvard-Westlake School'] }), null, 'only other schools → nothing picked (left for you)');
eq(choose({ label: 'Institution', kind: 'select', options: ['Harvard Business School - Boston, MA', 'Harvard University - Cambridge, MA'] }), 'Harvard University - Cambridge, MA', 'a location after the name');
eq(choose({ label: 'College/University', kind: 'select', options: ['Harvard Bus. Sch.', 'Harvard Univ.', 'Howard Univ.'] }), 'Harvard Univ.', 'abbreviated names');
eq(choose({ label: 'School name', kind: 'select', options: ['HARVARD BUSINESS SCHOOL', 'HARVARD UNIVERSITY'] }), 'HARVARD UNIVERSITY', 'all caps');
eq(choose({ label: 'University', kind: 'select', options: ['Harvard University (Cambridge, MA, US)', 'Harvard University - Extension School'] }), 'Harvard University (Cambridge, MA, US)', '"(Cambridge, MA, US)" is a place; "- Extension School" is another school');
eq(U.matchSchool(O(['University of California, Los Angeles', 'University of California, Berkeley']), 'University of California, Berkeley').text, 'University of California, Berkeley', 'UC Berkeley is not UCLA (the comma is part of the name)');
eq(U.matchSchool(O(['Boston College']), 'Boston University'), null, 'Boston College is not Boston University');
eq(U.matchSchool(O(['Cornell', 'Big Red U']), 'Cornell University', ['Big Red U']).text, 'Big Red U', 'another name you added in Settings');
eq(U.schoolQueries('Harvard University'), ['Harvard University', 'Harvard College', 'Harvard'], 'what is typed into a school search: the name, its other name, then "Harvard"');

console.log('Which questions are the school');
eq(key({ label: 'Which university are you currently enrolled in?' }), 'rule:school', '"Which university are you currently enrolled in?" → your school (it used to get "yes")');
eq(key({ label: 'Name of the college or university you attend' }), 'rule:school', '"Name of the college or university you attend" → your school');
eq(key({ label: 'Are you currently enrolled in a university?', kind: 'radio', options: ['Yes', 'No'] }), 'rule:currentlyEnrolled', '"Are you currently enrolled in a university?" stays a yes/no');
eq(key({ label: 'If you are currently enrolled in university or a program, what is your expected graduation date?' }) === 'rule:school', false, '"…what is your expected graduation date?" is not the school');

console.log('Degree lists');
const deg = (label, options, extra = {}) => choose({ label, kind: 'select', options, ...extra });
eq(key({ label: 'Degree', kind: 'select', options: ['BS', 'BA', 'MS', 'MBA', 'PhD'] }), 'rule:degree', 'a Degree list with "MS" in it is not a Mr/Ms title list');
eq(deg('Degree', ['BS', 'BA', 'MS', 'MBA', 'PhD']), 'BA', 'BS listed first → still BA');
eq(deg('Degree type', ['B.S.', 'B.A.', 'M.S.', 'M.A.']), 'B.A.', 'B.S. / B.A. → B.A.');
eq(deg('Degree', ['S.B.', 'A.B.', 'A.M.', 'Ph.D.']), 'A.B.', 'Harvard\'s own names: A.B. is a Bachelor of Arts (S.B. used to win)');
eq(deg('Degree', ['Bachelor of Science (BS)', 'Bachelor of Arts (BA)', 'Master of Arts (MA)']), 'Bachelor of Arts (BA)', '"Bachelor of Science (BS)" first → Bachelor of Arts (BA)');
eq(deg('Degree', ['BA/BS', 'MA/MS', 'MBA', 'PhD']), 'BA/BS', '"BA/BS"');
eq(deg('Degree Pursuing', ['High School Diploma', '2 Year Degree', '4 Year Degree', 'Graduate Degree']), '4 Year Degree', '"4 Year Degree"');
eq(deg('Type of degree', ['Undergraduate', 'Graduate', 'MBA', 'PhD']), 'Undergraduate', '"Undergraduate" (not "Graduate")');
eq(deg('Degree sought', ['Associates', 'Bachelors', 'Masters', 'Doctorate']), 'Bachelors', '"Bachelors"');
eq(deg('Degree', ['Bachelor of Science', 'Master of Science', 'Doctor of Philosophy']), null, 'only a Bachelor of Science → left for you (never claimed)');
eq(deg('Degree', ['Bachelor of Science', "Bachelor's Degree", "Master's Degree"]), "Bachelor's Degree", 'a plain "Bachelor\'s Degree" beats someone else\'s Bachelor of Science');
eq(deg('Degree status', ["Bachelor's Degree - Completed", "Bachelor's Degree - In Progress", "Master's Degree - Completed"]), "Bachelor's Degree - In Progress", 'still studying → "In Progress", never "Completed"');
eq(deg('Degree', ["Bachelor's Degree (BA, BS, etc.)", "Master's Degree (MA, MS, etc.)"]), "Bachelor's Degree (BA, BS, etc.)", '"Bachelor\'s Degree (BA, BS, etc.)"');
eq(choose({ label: 'Degree Obtained', section: 'Education', kind: 'select', options: ['High School Diploma', "Associate's Degree", "Bachelor's Degree"] }), "Bachelor's Degree", '"Degree Obtained" inside an education entry → the degree you are earning there');
eq(U.degreeQueries('Bachelor of Arts'), ['Bachelor of Arts', 'Bachelor', 'Undergraduate', 'BA'], 'what is typed into a degree search');
eq(U.valueCandidates('Bachelor of Arts').some(c => /^(bs|b\.s\.|bachelor of science)$/.test(c)), false, 'the generic matcher never offers "BS" for a Bachelor of Arts either');

console.log('Education completed (truthful while studying)');
eq(choose({ label: 'Highest level of education completed', kind: 'select', options: ['High School Diploma or GED', 'Some College', "Associate's Degree", "Bachelor's Degree"] }), 'Some College', 'highest level COMPLETED → Some College');
eq(choose({ label: 'Highest degree obtained', kind: 'select', options: ['High School', "Associate's", "Bachelor's", "Master's"] }), 'High School', '"Highest degree obtained" with no "Some College" → High School (it used to claim a bachelor\'s)');
eq(choose({ label: 'Highest level of education', kind: 'select', options: ['High School', 'Some College', "Associate's Degree", "Bachelor's Degree"] }), 'Some College', '"Highest level of education" → what you have so far (Some College), not the degree in progress');
eq(choose({ label: 'Degree', kind: 'select', options: ['BS', 'BA'] }), 'BA', 'your degree is a BA: the profile decides between BA and BS');
eq(U.matchDegree(O(['BS', 'BA']), ["Bachelor's Degree", 'Bachelor of Arts']).text, 'BA', 'a plain "Bachelor\'s Degree" remembered from another site still means your BA');
eq(choose({ label: 'What is your current level of education?', kind: 'select', options: ['High School', "Undergraduate (currently pursuing a Bachelor's)", "Bachelor's Degree", 'Graduate'] }), "Undergraduate (currently pursuing a Bachelor's)", 'current level → the "currently pursuing" choice');

console.log('Questions next to School and Degree');
const val = f => { const d = decide(f); return d ? d.value : null; };
eq(val({ label: 'Degree & Major' }), 'Bachelor of Arts in Economics and Computer Science', '"Degree & Major" in one box → "Bachelor of Arts in Economics and Computer Science"');
eq(key({ label: 'Degree and major', kind: 'select', options: ['BA', 'BS'] }), 'rule:degree', '…while a "Degree and major" dropdown still takes the degree');
eq(val({ label: 'University location' }), 'Cambridge, MA', '"University location" → Cambridge, MA (it used to get the school\'s name)');
eq(val({ label: 'School city' }), 'Cambridge', '"School city" → Cambridge');
eq(val({ label: 'State of your university', kind: 'select', options: ['California', 'Massachusetts', 'New York'] }), 'Massachusetts', '"State of your university" → Massachusetts');
eq(val({ label: 'University country' }), 'United States', '"University country" → United States');
eq(key({ label: 'Campus Address Postal / Zip Code', name: 'q6_campusAddress[postal]', autocomplete: 'section-input_6 postal-code' }), 'rule:zip', '"Campus Address" is your mailing address at school (ZIP 02138), not where the school is');
eq(val({ label: 'Uni' }), 'Harvard University', 'UK "Uni" → your university');
eq(key({ label: 'What are you studying?' }), 'rule:major', '"What are you studying?" → your major');
eq(val({ label: 'Second major' }), 'Computer Science', '"Second major" → the other half of your joint concentration');
eq(val({ label: 'Do you have a double major?', kind: 'radio', options: ['Yes', 'No'] }), null, '"Do you have a double major?" is not answered with a subject');
eq(choose({ label: 'Are you an undergraduate or graduate student?', kind: 'radio', options: ['Undergraduate', 'Graduate', 'PhD'] }), 'Undergraduate', '"Are you an undergraduate or graduate student?" → Undergraduate');
eq(choose({ label: 'Program level', kind: 'select', options: ['Graduate', 'Undergraduate', 'MBA'] }), 'Undergraduate', '"Program level" → Undergraduate');

console.log('High school questions are about your high school');
eq(val({ label: 'High school graduation year' }), null, '"High school graduation year" is not your university\'s 2029 (left for you without an education history)');
eq(val({ label: 'High school GPA' }), null, '"High school GPA" is not your college GPA');
eq(val({ label: 'High school city' }), null, '"High school city" is not where you live now');
eq(val({ label: 'Graduation year', kind: 'select', options: ['2023', '2024', '2029'], section: 'High School Information' }), null, 'a "Graduation year" in a High School section is not 2029');
eq(choose({ label: 'High school diploma or GED?', kind: 'radio', options: ['Yes', 'No'] }), 'Yes', '"High school diploma or GED?" → Yes');
eq(choose({ label: 'Did you graduate from high school?', kind: 'radio', options: ['Yes', 'No'] }), 'Yes', '"Did you graduate from high school?" → Yes');
eq(val({ label: 'High school name' }), profile.highSchool, '"High school name" → your high school');
{
  const saved = profile.education;
  profile.education = [{ school: 'Northfield University', degree: 'Bachelor of Arts', end: 'May 2029' }, { school: 'Westbrook High School', level: 'secondary', location: 'Springfield, IL', end: 'Jun 2024' }];
  eq(val({ label: 'High school graduation year' }), '2024', 'with an education history: the high school\'s year');
  eq(val({ label: 'High school city' }), 'Springfield', '…and its city');
  profile.education = saved;
}
{
  // Settings → Profile → Education: "High school graduation year" and "High school city, country" (2.30.3; Palantir's
  // "Year of High School Graduation" was left empty because only the school's name was in the profile)
  const saved = { y: profile.highSchoolGradYear, l: profile.highSchoolLocation };
  profile.highSchoolGradYear = '2024'; profile.highSchoolLocation = 'Kumasi, Ghana';
  eq(val({ label: 'Year of High School Graduation' }), '2024', 'your high school graduation year from Settings: "Year of High School Graduation" (Palantir) → 2024');
  eq(choose({ label: 'Year of High School Graduation', kind: 'select', options: ['Choose...', '2022', '2023', '2024', '2025'] }), '2024', '…picked from a list of years');
  eq(val({ label: 'Graduation year', kind: 'select', options: ['2023', '2024', '2029'], section: 'High School Information' }), '2024', '…and a "Graduation year" in a High School section');
  eq(val({ label: 'High school city' }), 'Kumasi', 'High school city, country → its city');
  eq(val({ label: 'High school country' }), 'Ghana', '…its country');
  eq(val({ label: 'High school location' }), 'Kumasi, Ghana', '…or both');
  eq(val({ label: 'High school name' }), profile.highSchool, 'the name is still the name');
  eq(val({ label: 'Expected graduation year' }), profile.gradYear, 'your university graduation year is untouched');
  profile.education = [{ school: 'Westbrook High School', level: 'secondary', location: 'Springfield, IL', end: 'Jun 2023' }];
  eq(val({ label: 'High school graduation year' }), '2024', 'what you typed in Settings wins over a year read from a resume');
  profile.education = undefined;
  Object.assign(profile, { highSchoolGradYear: saved.y, highSchoolLocation: saved.l });
}

console.log(fails.length ? `\n${fails.length} FAILED` : '\nALL EDUCATION CHECKS PASSED');
process.exit(fails.length ? 1 : 0);
