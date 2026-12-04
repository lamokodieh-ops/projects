// Field shapes from other platforms' forms (Jotform, Taleo, LinkedIn Easy Apply, Ant Design / Mantine pickers) → the
// value the mapper and the question bank give them. Run: node test/unit/forms.test.js
const { decide, pick, profile } = require('./harness.js');
const M = globalThis.APMapper;
const fails = [];
const eq = (got, want, msg) => { const ok = JSON.stringify(got) === JSON.stringify(want); console.log(ok ? '  ✓' : '  ✗', msg, ok ? '' : `— got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`); if (!ok) fails.push(msg); };
const val = f => { const d = decide(f); return d ? d.value : null; };
const key = f => { const d = decide(f); return d ? d.by : null; };

// Jotform: autocomplete tokens carry a section prefix; the phone is two boxes
eq(val({ label: 'Phone Number Area Code', kind: 'tel', autocomplete: 'section-input_5 tel-area-code' }), '617', 'area-code box (autocomplete "section-x tel-area-code") → 617');
eq(val({ label: 'Phone Number', kind: 'tel', autocomplete: 'section-input_5 tel-local' }), '555-0142', 'local-number box (tel-local) → 555-0142');
eq(key({ label: 'Campus Address Street Address', autocomplete: 'section-input_6 address-line1' }), 'rule:address1', 'street box with a section-prefixed address-line1 → address1');
eq(val({ label: 'Name* First Name', autocomplete: 'section-input_3 given-name' }), 'Jordan', '"Name First Name" (question + sub-label) → first name, not the full name');

// graduation date shapes
eq(val({ label: 'Expected graduation date', placeholder: 'Select month' }), 'May 2029', 'a month picker labelled "Expected graduation date" ("Select month") wants the whole date, not "May"');
eq(val({ label: 'Graduation month', placeholder: '' }), 'May', '"Graduation month" alone → May');
const MONTHS = ['Month', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
eq(pick({ label: 'Graduation Date', kind: 'select', options: MONTHS }).pick, 'May', 'Taleo: the month list under "Graduation Date" → May');
eq(pick({ label: 'Graduation Date Year', kind: 'select', options: ['Year', '2026', '2027', '2028', '2029', '2030'] }).pick, '2029', 'Taleo: the year list beside it → 2029');

// Taleo calls the major "Program" — only in the Education section
eq(key({ label: 'Program', section: 'Education' }), 'rule:major', '"Program" in Education → major');
eq(key({ label: 'Program', section: 'Personal Information' }) === 'rule:major', false, '"Program" elsewhere is not the major');

// LinkedIn: English proficiency picks the option's own words
eq(pick({ label: 'What is your level of proficiency in English?', kind: 'select', options: ['Select an option', 'None', 'Conversational', 'Professional', 'Native or bilingual'] }).pick, 'Native or bilingual', 'English proficiency → "Native or bilingual"');

// a multi-choice tools dropdown: the resume's skills (finance resume here)
const tools = val({ label: 'Which of these tools have you used?', kind: 'custom-select' }) || '';
const list = tools.split(/,\s*/), skip = (profile.skillsSkip || []).map(x => x.toLowerCase());
eq(['Python', 'Excel'].every(t => list.includes(t)), true, 'multi-choice "Which of these tools have you used?" → your skills (Python, Excel …)');
eq(/Kubernetes|Haskell/.test(tools) || list.some(t => skip.includes(t.toLowerCase())), false, '…and nothing that is not on your resume, nor a skill you took off before');

// numbered questions (Typeform "4 →", Microsoft Forms "1.", "Q3:"): the number is not part of the question
eq(key({ label: '4 →When do you graduate?', kind: 'buttons', options: ['2027', '2028', '2029'] }), 'rule:gradDate', '"4 →When do you graduate?" is the graduation question (it used to read as a yes/no question)');
eq(pick({ label: '4 →When do you graduate?', kind: 'buttons', options: ['2027', '2028', '2029', '2030'] }).pick, '2029', '…and picks 2029 from choice buttons');
eq(key({ label: '1.Full name*' }), 'rule:fullName', '"1.Full name*" → full name');
eq(key({ label: 'Q3: What is your GPA?' }), 'rule:gpa', '"Q3: What is your GPA?" → GPA');
eq(val({ label: 'Are you 18 years or older?', kind: 'select', options: ['Yes', 'No'] }), 'yes', 'a question that starts with a number but is not numbered keeps it ("18 years or older")');

// a profile filled from a resume: data shapes the bundled profile never had
const S = globalThis.APStandard;
const decideP = (p, f) => { f = { kind: 'text', ...f, options: (f.options || []).map((t, i) => (typeof t === 'string' ? { text: t, value: String(i) } : t)) }; const r = M.ruleDecision(f, p); if (r && r.value != null && !r.skip) return r.value; const sd = S.decide(f, p, {}); return sd ? sd.value : null; };
const imported = { ...profile, languages: ['Spanish', 'French'], otherLanguages: 'Spanish, French', gpa: '8.62', gpaScale: '10' };
eq(decideP(imported, { label: 'Languages' }), 'English, Spanish, French', 'a "Languages" text box gets every language as one line (English first) — not just the first of the list');
eq(decideP(imported, { label: 'Languages spoken other than English' }), ['Spanish, French'], '"…other than English" still gets only the others');
eq(decideP({ ...imported, languages: ['English', 'Twi'] }, { label: 'What languages do you speak?' }), 'English, Twi', 'English is not added twice');
eq(decideP(imported, { label: 'Cumulative GPA' }), '8.62', 'a GPA out of 10 goes into a plain GPA box');
eq(decideP(imported, { label: 'GPA (on a 4.0 scale)' }), null, '…but never into a box that asks for the 4.0 scale');
eq(decideP(imported, { label: 'GPA out of 4' }), null, '…("out of 4" too)');
eq(decideP(profile, { label: 'GPA (on a 4.0 scale)' }), '3.86', 'a 4.0-scale GPA still fills a 4.0-scale box');

// A new user whose profile came only from a resume: work authorization, sponsorship, citizenship, visa, term and start
// date are not on a resume — they are left for the person, never guessed (they used to get Jo's answers: authorized,
// needs sponsorship, F-1, not a citizen, Summer 2027, June 2027)
const fresh = { firstName: 'Maya', lastName: 'Okafor', email: 'maya.okafor@example.com', school: 'Northfield University', degree: 'Bachelor of Arts', gradYear: '2027', gradMonth: 'May' };
const yn = ['Yes', 'No'];
for (const [label, opts] of [['Are you legally authorized to work in the United States?', yn], ['Will you now or in the future require sponsorship for employment visa status (e.g. H-1B)?', yn],
  ['Do you currently require employer sponsorship?', yn], ['Are you a U.S. citizen?', yn], ['Are you a permanent resident (green card holder)?', yn], ['What is your current visa type?', ['F-1', 'H-1B', 'J-1', 'Not applicable']],
  ['Citizenship status', ['U.S. Citizen', 'Permanent Resident', 'Non-U.S. Citizen']], ['Which internship term are you applying for?', ['Summer 2027', 'Fall 2027', 'Spring 2028']], ['Earliest start date', []],
  ['Sponsorship', ['I require sponsorship at this time', 'I do not and will not require sponsorship', 'I do not require sponsorship right now, but will in the future']]])
  eq(decideP(fresh, { label, kind: opts.length ? 'select' : 'text', options: opts }), null, `new user, nothing in the profile: "${label}" is left for them`);
eq(decideP({ ...fresh, workAuthorized: 'yes', needSponsorship: 'no', usCitizen: 'yes' }, { label: 'Are you legally authorized to work in the United States?', kind: 'select', options: yn }), 'yes', '…and answered once the profile says so (authorized)');
eq(decideP({ ...fresh, workAuthorized: 'yes', needSponsorship: 'no', usCitizen: 'yes' }, { label: 'Will you now or in the future require sponsorship?', kind: 'select', options: yn }), 'no', '…(no sponsorship)');
eq(decideP({ ...fresh, usCitizen: 'yes' }, { label: 'Citizenship status', kind: 'select', options: ['U.S. Citizen', 'Permanent Resident', 'Non-U.S. Citizen'] }), 'U.S. Citizen', '…(a citizen\'s citizenship status)');
{ const v = decideP(fresh, { label: 'What is your office location preference?', kind: 'select', options: ['New York', 'Chicago', 'No preference'] }); eq(Array.isArray(v) && v[0] === 'No preference' && !v.includes('New York'), true, 'new user: an office-preference question gets only a no-preference choice, never a guessed city'); }
eq(decideP({ ...fresh, visaType: 'F-1' }, { label: 'Do you currently require employer sponsorship?', kind: 'select', options: yn }), 'yes', 'an F-1 visa in the profile still answers sponsorship (CPT/OPT)');

console.log(fails.length ? `\n${fails.length} FAILED` : '\nALL FORM CHECKS PASSED');
process.exit(fails.length ? 1 : 0);
