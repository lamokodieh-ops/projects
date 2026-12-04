// Questions from forms filled on Nov. 30, 2026 (a boutique bank on Ashby, Five Rings LINK, Citadel) → expected answers.
// Run: node test/unit/boutique.test.js
const { pick, decide, profile } = require('./harness.js');
const M = globalThis.APMapper;
let fails = 0;
const eq = (got, want, name) => { const ok = JSON.stringify(got) === JSON.stringify(want); console.log(ok ? '✓' : '✗', name + (ok ? '' : `\n    got:  ${JSON.stringify(got)}\n    want: ${JSON.stringify(want)}`)); if (!ok) fails++; };
const P = { ...profile, honors: "Dean's List, Fall 2026\nNorthfield Scholar Award 2024\nRegional Mathematics Olympiad, Silver Medal 2023" };
const one = (label, kind = 'text', options = [], extra = {}, prof = P, page) => pick({ label, kind, options, ...extra }, prof, page);
const TERMS = ['Spring 2029', 'December 2028', 'Spring 2028', '2027', '2030', 'Other'];

// ---- graduation: the date before the word ("expected date of graduation")
eq(one('What is your expected date of graduation?', 'radio', TERMS).pick, 'Spring 2029', '"What is your expected date of graduation?" over terms and years: Spring 2029 for May 2029 (it got Other)');
eq(one('Anticipated date of graduation', 'select', TERMS).pick, 'Spring 2029', '"Anticipated date of graduation": the same');
eq(one('Expected date of graduation', 'text').pick, 'May 2029', '…and in a box you type into: May 2029');
// one tick box of that list: only the box that holds your date
eq(TERMS.filter(t => { const d = decide({ label: t, question: 'What is your expected date of graduation?', kind: 'checkbox' }, P); return d && d.value === t; }), ['Spring 2029'], 'as tick boxes: Spring 2029 alone is yours');

// ---- degree: the short form where the question lists short forms
eq(one('Degree type (i.e., BA, BS, MA, MS, PhD)').pick, 'BA', '"Degree type (i.e., BA, BS, MA, MS, PhD)": BA');
eq(one('Degree type', 'text', [], { hint: '(i.e., BA, BS, MA, MS, PhD)' }).pick, 'BA', '…the same with the short forms in the description under it');
eq(one('Degree (e.g. B.A., B.S., M.S.)').pick, 'B.A.', '"Degree (e.g. B.A., B.S., M.S.)": written their way, B.A.');
eq(one('Degree type').pick, 'Bachelor of Arts', 'no short forms listed: the degree in full, as before');
eq(one('Degree (BS, MS or PhD)').pick, 'Bachelor of Arts', 'a list without yours (BS, MS, PhD): the degree in full');
eq(one('Degree type (i.e., BA, BS, MA, MS, PhD)', 'text', [], {}, { ...P, degree: 'Bachelor of Science' }).pick, 'BS', 'a Bachelor of Science: BS');
eq(one('Degree', 'select', ['BA', 'BS', 'MA', 'MS', 'PhD']).pick, 'BA', 'a list of short forms was already matched: BA');

// a degree you do not have yet is not your degree
eq((one('If so, please specify the type of degree you plan to pursue.', 'select', ["Master's", 'PhD', 'MBA', 'Other']).d || {}).by === 'rule:degree', false, '"the type of degree you plan to pursue" is not your current degree');
eq((one('What further education are you considering?', 'text').d || {}).by === 'rule:degree', false, '"further education" neither');
eq(one('What degree are you currently pursuing?', 'select', ["Bachelor's", "Master's", 'PhD']).pick, "Bachelor's", '"What degree are you currently pursuing?" is still yours');

// ---- how you heard, asked as "What prompted you to apply?" over a list of sources
const SOURCES = ['Campus or Northwind Office Visit/ Info Session', 'Handshake', 'Website', 'University Society or club', 'Referral', 'Other'];
eq(one('What prompted you to apply?', 'radio', SOURCES).d.by, 'rule:hearAbout', '"What prompted you to apply?" over a list of sources asks where you heard of it');
eq(one('What prompted you to apply?', 'radio', SOURCES).pick, 'Other', `…${P.hearAbout} is not in that list: Other`);
eq(one('What prompted you to apply?', 'radio', SOURCES, {}, { ...P, hearAbout: 'Handshake' }).pick, 'Handshake', '…and a source that is in it is taken');
eq((one('What prompted you to apply?', 'textarea').d || {}).by || null, null, 'the same words over a box you write in ask for an essay: no rule answers it');
eq(M.isEssayField({ label: 'What prompted you to apply?', kind: 'textarea' }), true, '…and it stays an essay question');
eq((one('What prompted you to apply?', 'radio', ['Yes', 'No', 'Maybe']).d || {}).by || null, null, 'a list that names no sources is not a hear-about question');

// ---- work history questions
eq(one('Do you have any employment / internship experience?', 'radio', ['Yes', 'No']).pick, 'Yes', '"Do you have any employment / internship experience?": Yes');
eq(one('Do you have any prior work or internship experience?', 'radio', ['Yes', 'No']).pick, 'Yes', '"…any prior work or internship experience?": Yes');
eq(one('Do you have any employment / internship experience?', 'radio', ['Yes', 'No'], {}, { ...P, experiences: [] }).pick, 'No', '…No with an empty work history');

// ---- a program called LINK is not a web link
eq((one('Please indicate which LINK sessions you will be available for.', 'custom-select', ['LINK[0]: January 4-8, 2027', 'LINK[1]: January 11-15, 2027']).d || {}).by || null, null, '"Please indicate which LINK sessions you will be available for": not your website');
eq((one('Which LINK sessions can you attend?', 'text').d || {}).by || null, null, '…nor in a box you type into');
eq(one('Portfolio link', 'text').d.by, 'rule:website', '"Portfolio link" is still your website');
eq(one('Website', 'url').d.by, 'rule:website', '"Website" is still your website');
eq((one('Website', 'select', ['Company site', 'Other']).d || {}).by === 'rule:website', false, 'a list is never your website');

// ---- the department a posting names
const DEPTS = ['Quantitative Trading', 'Research', 'Software Development'];
eq(one('Which department are you most interested in at Fabrikam Rings?', 'select', DEPTS, {}, P, { jobTitle: 'LINK 2027: Software Development Intensive Program' }).pick, 'Software Development', '"Which department are you most interested in?" on a Software Development program: that one');
eq(one('Which department are you most interested in at Fabrikam Rings?', 'select', DEPTS).d.by, 'std:position_applied', '…with no title to go by, your usual roles answer it');

// ---- honors and awards (Settings → Honors and awards): a list of yours, never an essay for AI
const HON1 = "Dean's List, Fall 2026; Northfield Scholar Award 2024; Regional Mathematics Olympiad, Silver Medal 2023", HONL = P.honors;
for (const l of ['Honors and awards', 'Awards', 'Academic Honors / Awards', 'Scholarships & Awards received', 'Honours, awards and achievements', 'Please list any academic honors or awards you have received', 'What honors or awards have you received?', 'University honors and awards']) {
  eq([one(l).d.by, one(l).pick], ['rule:honors', HON1], `"${l}": your honors on one line`);
}
eq(one('Honors and awards', 'textarea').pick, HONL, 'in a big box: one per line');
eq(one('Honors and awards', 'text', [], { maxlength: 60 }).pick, "Dean's List, Fall 2026; Northfield Scholar Award 2024", 'a short box takes as many whole ones as fit');
eq(M.isEssayField({ label: 'Please list any academic honors or awards you have received', kind: 'textarea' }), false, 'a list of honors is no essay for AI to write');
eq(one('Honors and awards', 'text', [], {}, { ...profile, honors: '' }).pick, null, 'no honors in your profile: left for you');
for (const l of ['What achievement are you most proud of?', 'Are you in an honors program?', 'Tell us about a time you won an award', 'Scholarship amount', 'Honor code', 'Describe an accomplishment']) {
  eq((one(l).d || {}).by === 'rule:honors', false, `"${l}" does not ask for your list of honors`);
}
eq(one('School / University').pick, P.school, '"School / University" is still your university');

// ---- a talent community's "What types of updates would you like to receive?" (HRT): openings, programs and events
{ const Q = 'What types of updates would you like to receive? *', box = (o, prof = P) => { const d = decide({ label: o, question: Q, groupLabel: Q, kind: 'checkbox' }, prof); return d && d.by === 'std:updates_wanted' ? (d.value ? d.value[0] : null) : (d ? d.by : null); };
  const OPTS = ['New Blog Posts', 'Company Updates', 'DEI Student Programs (e.g. Inside Fabrikam, Women in Trading and Technology Day)', 'Early Student Programs (First and second year undergraduate students)', 'Events', 'Internship / Job Openings', 'PhD Programs'];
  eq(OPTS.map(o => box(o, { ...P, ethnicity: '', gender: '', firstGen: '' })), ['No', 'No', null, 'Yes', 'Yes', 'Yes', 'No'], 'openings, early programs and events: Yes · blog posts, company updates, PhD programs: No · a DEI program with nothing in your profile about it: yours');
  eq(box(OPTS[2], { ...P, ethnicity: 'Black or African American' }), 'Yes', '…DEI programs when your profile says you are in an underrepresented group');
  eq(box(OPTS[2], { ...P, ethnicity: 'White', gender: 'Male', firstGen: '' }), null, '…and left for you otherwise');
  eq([box('Women in Trading Day', { ...P, gender: 'Female' }), box('Women in Trading Day', { ...P, gender: 'Male' })], ['Yes', null], '"Women in Trading Day": only for a woman');
  eq((decide({ label: 'Subscribe to our newsletter', kind: 'checkbox' }, P) || {}).by, 'std:job_alerts', 'a lone newsletter box is still the marketing opt-in (No)'); }

// ---- SAT / ACT (Settings → Education): the score the question asks for
{ const S1 = { ...P, satScore: '1480', actScore: '' }, S2 = { ...P, satScore: '1480', actScore: '33' }, S3 = { ...P, satScore: '', actScore: '', testScores: 'SAT 1510; ACT 34' };
  const sc = (label, kind = 'text', options = [], prof = S1) => { const r = pick({ label, kind, options }, prof); return r.pick != null ? r.pick : (r.d && r.d.value); };
  eq([sc('What was your SAT score?'), sc('What was your ACT score?'), sc('SAT score (optional)', 'number')], ['1480', null, '1480'], '"What was your SAT score?": your SAT total — and an ACT question gets no SAT score');
  eq([sc('SAT/ACT score'), sc('SAT/ACT score', 'text', [], S2)], ['SAT 1480', 'SAT 1480 / ACT 33'], '"SAT/ACT score" in one box names the test');
  eq([sc('SAT Math score'), sc('What percentile was your SAT score?'), sc('GMAT score', 'text', [], S2)], [null, null, null], 'a section, a percentile or another test is left for you');
  eq([sc('SAT score', 'select', ['Below 1200', '1200-1290', '1300-1390', '1400-1490', '1500+', 'N/A']), sc('SAT score', 'select', ['Under 1400', '1400 or above']), sc('ACT score', 'select', ['Below 28', '28-31', '32-34', '35-36'], S2)], ['1400-1490', '1400 or above', '32-34'], 'a list of ranges gets the range yours is in');
  eq([sc('What was your SAT score?', 'text', [], S3), sc('What was your ACT score?', 'text', [], S3), sc('Standardized test scores', 'text', [], S3)], ['1510', '34', 'SAT 1510; ACT 34'], 'scores saved as one line of text are read from it');
  eq(sc('What was your SAT score?', 'text', [], { ...P, satScore: '', actScore: '', testScores: '' }), null, 'no score in your profile: left for you'); }
// …and from a resume
{ const R = (require('../../lib/resumeParse.js'), globalThis.APResume), base = 'Jordan Ellis-Marlowe\njordan@example.com | 617-555-0142\nEDUCATION\nNorthfield University, Boston, MA\nBachelor of Arts in Economics, GPA 3.8/4.0, expected May 2029\n', tail = '\nEXPERIENCE\nAcme Corp — Intern, Summer 2026\n- Built things\n';
  const rs = line => { const o = R.parse(base + line + tail); return [o.satScore || '', o.actScore || '']; };
  eq([rs('SAT: 1520 (Math 800, EBRW 720); ACT: 34'), rs('Standardized Tests: SAT - 1550'), rs('ACT Composite: 35'), rs('GPA: 3.9; SAT: 1560; ACT: 35')], [['1520', '34'], ['1550', ''], ['', '35'], ['1560', '35']], 'a resume\'s "SAT: 1520 … ACT: 34" fills both');
  eq([rs('SAT Math 800, SAT Verbal 760'), rs('Led ACT prep sessions for 30 students'), rs('Member of the Student ACT 2 committee'), rs('SAT Subject Tests: Math II 800'), rs('ACT 25 members of the club')], [['', ''], ['', ''], ['', ''], ['', ''], ['', '']], 'a section score, a prep class or a committee is no total'); }

// ---- certifications, interests and activities: lists of yours, never an essay for AI
{ const C = { ...P, certifications: 'Certified Widget Analyst (2025); Spreadsheet Modeling Certificate (2024)', interests: 'Distance running, chess, West African history', activitiesText: 'Robotics Club (Treasurer); Intramural Soccer' };
  const got = (label, kind = 'text') => { const r = pick({ label, kind, options: [] }, C); return [r.d ? r.d.by : null, r.pick != null ? r.pick : (r.d && r.d.value)]; };
  eq(got('Certifications'), ['rule:certifications', 'Certified Widget Analyst (2025); Spreadsheet Modeling Certificate (2024)'], '"Certifications": yours, on one line (it had no answer)');
  eq(got('Please list any professional certifications or licenses you hold', 'textarea'), ['rule:certifications', 'Certified Widget Analyst (2025)\nSpreadsheet Modeling Certificate (2024)'], 'in a big box: one per line');
  eq(M.isEssayField({ label: 'Certifications and licenses', kind: 'textarea' }), false, '…and no essay for AI (it was one)');
  for (const l of ['Certification number', 'I certify that the above is true', 'Do you hold any certifications?', 'Certificate expiration date', "Driver's license"]) eq(got(l)[0] === 'rule:certifications', false, `"${l}" does not ask for your list of certifications`);
  eq(got('Hobbies and interests', 'textarea'), ['rule:interests', C.interests], '"Hobbies and interests": the line from your resume');
  eq([got('Interests')[0], got('Personal interests')[0], got('Hobbies')[0]], ['rule:interests', 'rule:interests', 'rule:interests'], '"Interests" · "Personal interests" · "Hobbies" too');
  eq(M.isEssayField({ label: 'Hobbies and interests', kind: 'textarea' }), false, '…never an essay for AI');
  for (const l of ['Areas of interest', 'Career interests', 'Research interests', 'What interests you about this role?']) eq(got(l)[0] === 'rule:interests', false, `"${l}" is another question`);
  eq(pick({ label: 'Interests', kind: 'text', options: [] }, { ...C, interests: '' }).pick, null, 'no interests in your profile: left for you');
  eq([got('Activities'), got('Activities and societies')[0], got('Clubs')[0]], [['std:student_orgs', C.activitiesText], 'std:student_orgs', 'std:student_orgs'], '"Activities" · "Activities and societies" · "Clubs": your student organizations (they had no answer)');
  eq(got('Outside business activities')[0] === 'std:student_orgs', false, '"Outside business activities" is a conflict-of-interest question, not your clubs'); }

// ---- an upload named the way the form asks ("Resume File name: Firstname Lastname – Resume")
const U = globalThis.APUtil, WHO = { firstName: 'Jordan', lastName: 'Ellis-Marlowe' }, fn = (t, o = 'Jordan_Resume_Finance.pdf') => U.requestedFileName(t, WHO, o);
eq(fn('Please upload your resume Resume File name: Firstname Lastname – Resume'), 'Jordan Ellis-Marlowe – Resume.pdf', '"Resume File name: Firstname Lastname – Resume": your name in that pattern, the file\'s own extension');
eq(fn('Please upload your resume — Resume File name: Firstname Lastname – Resume — Upload File or drag and drop here'), 'Jordan Ellis-Marlowe – Resume.pdf', '…also with the upload box\'s own words after it');
eq(fn('Please name your file LastName_FirstName_Resume.pdf'), 'Ellis-Marlowe_Jordan_Resume.pdf', '"LastName_FirstName_Resume.pdf"');
eq(fn('Please save your resume as "First Name Last Name - Resume"'), 'Jordan Ellis-Marlowe - Resume.pdf', '"save your resume as First Name Last Name - Resume"');
eq(fn('File name format: [Last Name], [First Name] - CV', 'cv.docx'), 'Ellis-Marlowe, Jordan - CV.docx', '"[Last Name], [First Name] - CV" keeps a .docx a .docx');
eq(fn('Cover letter. File name: YourName_CoverLetter'), 'Jordan_Ellis-Marlowe_CoverLetter.pdf', '"YourName_CoverLetter"');
for (const t of ['Upload your resume (the file name should include your first and last name)', 'Resume', 'Upload File name', 'What is your first name and last name?', 'Resume file name: anything you like'])
  eq(fn(t), '', `no pattern to follow in "${t}": the file keeps its own name`);
eq(U.requestedFileName('Resume File name: Firstname Lastname – Resume', { firstName: 'Jordan' }, 'r.pdf'), '', 'no last name in the profile: the file keeps its own name');

console.log(fails ? `\n${fails} FAILED` : '\nALL BOUTIQUE-FORM CHECKS PASSED');
process.exit(fails ? 1 : 0);
