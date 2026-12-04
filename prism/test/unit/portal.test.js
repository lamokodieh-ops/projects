// Questions from two forms filled on Nov. 30, 2026 — a consulting firm's recruits portal (Avature) and a trading firm's
// program form (Greenhouse) — with the answers they should get. Fictional firms; the profile is the test profile.
// Run: node test/unit/portal.test.js
const { pick, decide, profile } = require('./harness.js');
const M = globalThis.APMapper;
let fails = 0;
const eq = (got, want, name) => { const ok = JSON.stringify(got) === JSON.stringify(want); console.log(ok ? '✓' : '✗', name + (ok ? '' : `\n    got:  ${JSON.stringify(got)}\n    want: ${JSON.stringify(want)}`)); if (!ok) fails++; };
const P = { ...profile, summerOffer: 'Fabrikam — Software Engineering Intern, Pittsburgh, Summer 2027', targetTerm: 'Summer 2028', satScore: '', actScore: '', personalEmail: '', altEmail: '' };
const one = (label, kind = 'text', options = [], extra = {}, prof = P, page) => pick({ label, kind, options, ...extra }, prof, page);
const by = r => (r.d || {}).by || null;
const YN = ['Select an option', 'No', 'Yes'];

// ---- a recruits portal's personal information page
eq(one('Secondary email address', 'email').pick, null, '"Secondary email address" never gets your primary address again (it was copied there)');
eq(one('Secondary email address', 'email', [], {}, { ...P, personalEmail: 'jordan.home@example.com' }).pick, 'jordan.home@example.com', '…it gets a different address of yours when you have one');
eq(one('Primary email address', 'email').pick, P.email, '"Primary email address" is still your email');
eq(one('Are you currently in school or starting school this calendar year?', 'select', YN).pick, 'Yes', '"Are you currently in school or starting school this calendar year?": Yes for a current student (it was left empty)');
eq(one('Current grade', 'text', [], { inputmode: 'decimal' }).pick, P.gpa, '"Current grade" in a number box beside "Current scale": your GPA, not your class year (it got "Sophomore")');
eq(one('Current scale', 'text', [], { inputmode: 'decimal' }).pick, String(P.gpaScale || '4.0'), '"Current scale": your GPA\'s scale');
eq(one('Grade', 'text', [], { hint: "If your university or program allows, please review or share your GPA or grades for each degree. Grades with decimal positions should be expressed using a dot '.' as a separator." }).pick, P.gpa, 'an education entry\'s "Grade" whose line asks for your GPA: your GPA (it was left empty)');
eq(one('Scale', 'text', [], { inputmode: 'decimal', section: 'Education history' }).pick, String(P.gpaScale || '4.0'), '…and its "Scale"');
eq(by(one('Current grade', 'select', ['Freshman', 'Sophomore', 'Junior', 'Senior'])), 'std:standing', '"Current grade" over Freshman · Sophomore… is still your class year');
eq(by(one('Grade')), null, 'a bare "Grade" box with nothing saying GPA is left alone');
eq(by(one('Start date', 'month', [], { hint: 'Share the month and year you started or anticipate starting your degree.' })), 'rule:eduStart', 'an education entry\'s "Start date" under "…started or anticipate starting your degree": when you started (it got your internship availability)');
{ const r = one('Available to start date', 'month', [], { sectionNote: 'Please add the month and year you would be available to start. If you are applying for an internship or program, please share the date you anticipate joining full time.' });
  const gm = Number(({ January: 1, February: 2, March: 3, April: 4, May: 5, June: 6, July: 7, August: 8, September: 9, October: 10, November: 11, December: 12 })[P.gradMonth] || 5), gy = Number(P.gradYear);
  eq(r.pick, gm === 12 ? `${gy + 1}-01` : `${gy}-${String(gm + 1).padStart(2, '0')}`, '"Available to start date" in a section asking "the date you anticipate joining full time": the month after you graduate'); }
eq(one('Available to start date', 'month').pick, M.ruleDecision({ label: 'Available to start date', kind: 'month', options: [] }, P).value, '…without that instruction it is still your internship availability');

// ---- test scores
{ const TESTS = ['Select an option', 'ACT Total', 'ACT Math', 'GMAT Total', 'SAT Total', 'SAT Math', 'SAT Reading'];
  const S = { ...P, satScore: '1490' }, A = { ...P, actScore: '33' };
  eq([one('I prefer to share my test scores', 'select', YN, {}, S).pick, one('I prefer to share my test scores', 'select', YN).pick], ['Yes', null], '"I prefer to share my test scores": Yes with an SAT or ACT in your profile; yours to decide without one');
  eq([one('Test name', 'select', TESTS, {}, S).pick, one('Test name', 'select', TESTS, {}, A).pick, one('Test name', 'select', TESTS).pick], ['SAT Total', 'ACT Total', null], '"Test name": SAT Total for an SAT, ACT Total for an ACT — never a section, and nothing without a score');
  eq([one('Test score', 'text', [], {}, S).pick, one('Test score', 'text', [], {}, A).pick, one('Test score').pick], ['1490', '33', null], '"Test score" beside it: the matching total'); }

// ---- work history and languages
eq(one('I have acquired professional work experience', 'select', YN, { sectionNote: "If you are applying to an internship or do not have professional work experience, please answer 'No' to the question 'I have acquired professional work experience'." }).pick, 'No', '"I have acquired professional work experience" with internships and student jobs only: No (it was left empty)');
eq(one('I have acquired professional work experience', 'select', YN, {}, { ...P, experiences: [{ company: 'Contoso', title: 'Data Analyst', start: 'Jul 2023', end: 'Jun 2025' }] }).pick, 'Yes', '…Yes with a full-time role');
eq(by(one('Do you have professional experience with Python?', 'select', YN)) === 'std:professional_experience', false, '"…professional experience with Python?" is a skill question, not this one');
eq(one('Additional language name', 'select', ['Select an option', 'Arabic', 'English', 'French', 'Spanish']).pick, null, '"Additional language name" is never English (it got English); nothing in your profile: left empty');
eq(one('Additional language name', 'select', ['Select an option', 'Arabic', 'English', 'French', 'Spanish'], {}, { ...P, otherLanguages: 'French' }).pick, 'French', '…your other language when you have one');

// ---- office preferences, work authorization, programs
eq([by(one('Office preference 1 (%)')), one('Office preference 1 (%)').pick], [null, null], '"Office preference 1 (%)" — the office\'s share of 100 points — never gets an office or "yes"');
eq(by(one('Office preference 1', 'select', ['Select an option', 'Boston', 'Chicago', 'New York'])), 'rule:preferredLocation', '"Office preference 1" is still your office');
{ const d = decide({ label: 'Based on the office preferences you selected above, please indicate which office(s) you will need work authorization assistance', kind: 'select', options: ['Boston', 'Dallas', 'New York'] }, { ...P, needSponsorship: 'Yes' });
  eq([d && d.by, d && d.value], ['rule:sponsorOffices', ['Boston', 'Dallas', 'New York']], '"…which office(s) you will need work authorization assistance": every office you chose, when you need sponsorship (it got "yes")'); }
eq(one('Based on the office preferences you selected earlier in this application, is your first-choice office located in the United States or Canada?', 'radio', ['United States', 'Canada'], {}, { ...P, country: 'United States' }).pick, 'United States', '"…is your first-choice office located in the United States or Canada?" over United States · Canada: United States');
eq(one('Have you accepted an internship offer for the summer of 2028?', 'radio', ['Yes', 'No']).pick, 'No', '"Have you accepted an internship offer for the summer of 2028?" with your offer for 2027: No (it was left empty)');
eq(one('Have you accepted an internship offer for the summer of 2027?', 'radio', ['Yes', 'No']).pick, 'Yes', '…and Yes for 2027');
eq(by(one('If you selected “Yes,” please provide additional details below (i.e., employer & location)', 'textarea')) === 'rule:currentCompany', false, '"If you selected Yes, please provide additional details below (i.e., employer & location)" is not your current employer (it got your fall internship)');
eq(M.isEssayField({ label: 'If you selected “Yes,” please provide additional details below (i.e., employer & location)', kind: 'textarea' }), false, '…nor an essay for AI');
eq([by(one('Please list all programs, fellowships, and scholarships you have applied to and your current status for each:', 'textarea')), M.isEssayField({ label: 'Please list all programs, fellowships, and scholarships you have applied to and your current status for each:', kind: 'textarea' })], [null, false], '"Please list all programs, fellowships, and scholarships you have applied to and your current status": not your honors (it got your awards) and not an essay for AI');
eq(by(one('Honors and awards')), 'rule:honors', '"Honors and awards" is still your honors');
eq(M.isEssayField({ label: 'Please specify', kind: 'textarea' }), false, '"Please specify" under "How did you hear about us?" is no essay for AI (a draft with "[Add the specific source…]" went in)');
eq(M.isEssayField({ label: 'Why are you interested in consulting?', kind: 'textarea' }), true, '"Why are you interested in consulting?" is still an essay');

// ---- a trading firm's program form
{ const OPTS = ['I am NOT currently in process for another Contoso program', 'I am currently in process for another Contoso program'], L = 'We will only consider you for one program/location at a time. Therefore, if you are interested in multiple roles, please submit an application for your first preference only.';
  eq([one(L, 'custom-select', OPTS, {}, P, { appliedBefore: true }).pick, one(L, 'custom-select', OPTS, {}, P, { appliedBefore: false }).pick, one(L, 'custom-select', OPTS).pick], [OPTS[1], OPTS[0], null], '"We will only consider you for one program at a time": in process when your tracker has an application there (it said NOT), not in process when it has none, yours to say when unknown'); }
{ const L = 'If there is any additional information you would like to share regarding your upcoming plans or recruiting timelines, please feel free to provide it below.';
  eq(one(L, 'textarea').pick, 'I have accepted an offer for the coming summer: Fabrikam — Software Engineering Intern, Pittsburgh, Summer 2027.', '"…your upcoming plans or recruiting timelines": the offer you accepted, in one line (an AI letter invented a clash of dates)');
  eq(M.isEssayField({ label: L, kind: 'textarea' }), false, '…never an essay for AI');
  eq(one(L, 'textarea', [], {}, { ...P, summerOffer: '' }).pick, null, '…nothing in your profile: left empty'); }

console.log(fails ? `\n${fails} FAILED` : '\nALL PORTAL-FORM CHECKS PASSED');
process.exit(fails ? 1 : 0);
