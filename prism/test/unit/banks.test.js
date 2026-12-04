// Bank & quant application questions (Oracle Recruiting, Oleeo / tal.net, a Goldman-style preference screen, Jane
// Street's own form): what Prism answers from the profile (finance mode), and what it leaves for Jo with a note.
// Run: node test/unit/banks.test.js
const { decide, pick, profile } = require('./harness.js');
const M = globalThis.APMapper, S = globalThis.APStandard;
let fails = 0;
const eq = (got, want, msg) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) fails++; console.log(`${ok ? '  ✓' : '  ✗'} ${msg}${ok ? '' : ` — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`); };
const opts = list => list.map((t, i) => ({ text: t, value: String(i) }));
// what the fill would do with no rule and no learned answer: the bank's id, value and whether it is left for you
const bank = f => { const r = M.ruleDecision({ kind: 'text', ...f, options: opts(f.options || []) }, profile); if (r && r.value != null) return { by: 'rule:' + r.key, value: r.value }; const s = S.decide({ kind: 'text', ...f, options: opts(f.options || []) }, profile, {}); return s ? { by: 'std:' + s.id, value: s.value, leave: !!s.leave } : (r ? { by: 'rule:' + r.key, value: null } : null); };
const left = f => { const d = bank(f); return !!(d && d.value == null && d.leave); };

console.log('— Oracle Recruiting (Candidate Experience) pills and sections');
eq(pick({ label: 'Which of the following best describes your current immigration status?', kind: 'buttons', options: ['U.S. Citizen or National', 'U.S. Lawful Permanent Resident', 'F-1 Student Visa (CPT/OPT)', 'H-1B Visa', 'Other'] }).pick, 'F-1 Student Visa (CPT/OPT)', 'immigration-status pills → F-1 Student Visa');
eq(pick({ label: 'What is your current class year?', kind: 'buttons', options: ['Freshman', 'Sophomore', 'Junior', 'Senior', 'Graduate Student'] }).pick, 'Sophomore', '"current class year" with Freshman…Senior pills is your standing, not your graduation year');
eq(pick({ label: 'Class year', kind: 'select', options: ['2027', '2028', '2029', '2030'] }).pick, '2029', '…while a "Class year" list of years is still the graduation year');
eq(decide({ label: 'What is your expected graduation date?', placeholder: 'mm/dd/yyyy', section: 'Job Application Questions' }).by, 'rule:gradDate', 'graduation date under Oracle\'s "Job Application Questions" section (it read as a job section)');
eq(decide({ label: 'End Date', section: 'Work Experience' }), null, '…but an End Date under Work Experience is still a job\'s, never graduation');
eq(decide({ label: 'Start Date', placeholder: 'mm/yyyy', section: 'Education' }).value, 'August 2025', 'an education Start Date box that takes mm/yyyy gets August 2025 (a bare 2025 was thrown away)');
eq(decide({ label: 'Start date year', section: 'Education' }).value, '2025', '…a start YEAR box still gets 2025');
eq(decide({ label: 'Start Date', kind: 'date', section: 'Education' }).value, '2025-08-01', '…and a date input a whole date');
eq(pick({ label: 'Select the locations you would like to be considered for', kind: 'buttons', options: ['New York, NY', 'Chicago, IL', 'Houston, TX', 'Boston, MA'] }).pick, 'New York, NY', 'Oracle "Preferred Locations" → your first preferred office');

console.log('— rankings and choices only Jo can make');
eq(left({ label: 'Program Preference - First Choice', kind: 'custom-select' }), true, 'program ranking (first choice) is left for you');
eq(left({ label: 'Program Preference - Second Choice', kind: 'custom-select' }), true, '…second choice too');
eq(left({ label: 'Which division are you most interested in? (first choice)', kind: 'select', options: ['Investment Banking', 'Global Markets', 'Research'] }), true, 'division of interest is left for you');
eq(left({ label: 'Please rank your top three business areas of interest', kind: 'select', options: ['Banking', 'Markets', 'Wealth'] }), true, '"rank your top three business areas" is left for you');
eq(left({ label: 'Division', kind: 'select', section: 'Preference 1', options: ['Engineering', 'Global Banking & Markets', 'Research'] }), true, 'Goldman-style "Division" is left for you (Engineering used to be picked for a finance applicant)');
eq(left({ label: 'Sub Division', kind: 'select', section: 'Preference 1', options: ['General', 'Coverage'] }), true, '…and "Sub Division"');
eq(left({ label: 'Groups of interest (select up to two)', kind: 'checkbox', question: 'Groups of interest (select up to two)' }), true, 'Evercore-style groups of interest (max two) are left for you');
eq(pick({ label: 'Which engineering team are you most interested in? (first choice)', kind: 'select', options: ['Backend', 'Frontend', 'Machine Learning'] }).pick !== null, true, 'an engineering team list still gets an engineering area (unchanged)');
eq(bank({ label: 'Which type of work interests you most? (first choice)', kind: 'select', options: ['Investment Banking', 'Data & Analytics', 'Research'] }).value, null, '…but a list of bank divisions never gets "Data & Analytics" from the engineering list');

console.log('— offices: your own preference order, never guessed beyond it');
eq(pick({ label: 'Location', kind: 'select', section: 'Preference 1', options: ['Chicago', 'Dallas', 'New York City', 'Salt Lake City'] }).pick, 'New York City', '"Location" in a preference block is the office (not where you live)');
eq(pick({ label: 'Location', kind: 'select', section: 'Preference 2', options: ['Chicago', 'New York City', 'Boston'] }).pick, 'Boston', '…the second preference block gets your second office');
eq(pick({ label: 'Office preference - 1st choice', kind: 'select', options: ['Chicago', 'New York', 'Boston'] }).pick, 'New York', 'office ranking: 1st choice = New York');
eq(pick({ label: 'Office preference - 2nd choice', kind: 'select', options: ['Chicago', 'New York', 'Boston'] }).pick, 'Boston', '…2nd choice = Boston (not New York again)');
eq(bank({ label: 'Office preference - 3rd choice', kind: 'select', options: ['Chicago', 'New York', 'Boston', 'Houston'] }).value, null, '…3rd choice left for you (you named two offices)');
eq(pick({ label: 'What is your office location preference?', kind: 'select', options: ['Austin', 'Chicago', 'New York', 'No preference'] }).pick, 'New York', 'a single office preference is unchanged');
eq(decide({ label: 'Location' }).by, 'rule:location', 'a plain "Location" box outside a preference block is still where you live');

console.log('— Goldman-style position preference');
eq(pick({ label: 'Recruiting Year', kind: 'select', options: ['2026', '2027', '2028'] }).pick, '2028', 'Recruiting Year → 2028 (Summer 2028)');
eq(pick({ label: 'Position', kind: 'select', options: ['New Analyst', 'Summer Internship', 'Off-Cycle Internship'] }).pick, 'Summer Internship', 'Position → Summer Internship');
eq(pick({ label: 'Role', kind: 'select', options: ['Summer Analyst', 'Summer Associate'] }).pick, 'Summer Analyst', 'Role → Summer Analyst (undergraduate level)');
eq((bank({ label: 'Role', kind: 'select', options: ['Engineer', 'Analyst'] }) || {}).value || null, null, 'a "Role" list without a summer / intern choice is not answered');

console.log('— facts not in the profile are left for you');
eq(left({ label: 'SAT score (optional)' }), true, 'SAT score left for you (not in the profile)');
eq(left({ label: 'ACT composite score (optional)' }), true, 'ACT composite left for you');
eq(left({ label: 'Have you interviewed with Tidewater Trading before?', kind: 'radio', options: ['Yes', 'No'] }), true, '"Have you interviewed with us before?" left for you');
eq(left({ label: 'Have you ever been convicted of a criminal offense?', kind: 'radio', options: ['Yes', 'No'] }), true, 'criminal record left for you (and says so)');
eq(bank({ label: 'What year did you graduate from high school?', kind: 'select', options: ['2027', '2026', '2025', '2024'] }).value, null, 'high-school graduation year is not answered "Yes" (no year in the profile)');

console.log('— disclosures and prior relationship');
eq(pick({ label: 'Do you have any recruiting timelines we should be aware of?', kind: 'radio', options: ['Yes', 'No'] }).pick, 'No', 'recruiting timelines → No (like competing offers; flagged to check)');
eq(pick({ label: 'Do you have any relatives employed by Marlowe Partners or its affiliates?', kind: 'select', options: ['Yes', 'No'] }).pick, 'No', '"relatives employed by" → No (the plural never matched)');
eq(pick({ label: 'Did you attend a Marlowe Partners recruiting event this year?', kind: 'select', options: ['Yes', 'No'] }).pick, 'No', '"Did you attend a recruiting event" → No');
eq(bank({ label: 'If you were referred by a Marlowe Partners employee, please provide their name' }).value, null, 'a referrer-name box never gets "No"');
eq(pick({ label: 'Are you currently registered with FINRA or do you hold any securities licenses (e.g., SIE, Series 7, Series 63)?', kind: 'radio', options: ['Yes', 'No'] }).pick, 'No', 'FINRA / securities licences → No');
eq(pick({ label: 'Are you subject to any agreement (such as a non-compete or non-solicitation agreement) that could restrict your ability to work for Halberd & Co.?', kind: 'buttons', options: ['Yes', 'No'] }).pick, 'No', 'non-compete → No');

console.log('— GPA formats and regions');
eq(decide({ label: 'Cumulative GPA (format X.XX/X.XX)' }).value, '3.86/4.00', '"GPA (format X.XX/X.XX)" → 3.86/4.00');
eq(decide({ label: 'GPA', placeholder: '3.50/4.00' }).value, '3.86/4.00', '…and a "3.50/4.00" placeholder');
eq(decide({ label: 'Cumulative GPA' }).value, '3.86', 'a plain GPA box still gets 3.86');
eq(left({ label: 'Major GPA (optional)' }), true, 'Major GPA is left for you with a note (it used to get your major\'s NAME)');
eq(left({ label: 'GPA in your major', kind: 'select', options: ['3.5 - 3.69', '3.7 - 4.0'] }), true, '…also as a GPA range list (never your cumulative bucket)');
eq(pick({ label: 'Region', kind: 'select', options: ['Americas', 'EMEA', 'APAC'] }).pick, 'Americas', 'Region (Americas / EMEA / APAC) → Americas (it used to try "Massachusetts")');
eq(decide({ label: 'State / Region' }).value, 'Massachusetts', '…a State / Region box is still your state');

console.log('— organizations, majors, languages, sources');
const org = label => bank({ label, kind: 'checkbox', question: 'Are you a member of any of the following organizations?' }).value;
eq(org('ColorStack'), 'Yes', 'ColorStack (in your activities) → ticked');
eq(org('National Society of Black Engineers (NSBE)'), 'No', 'NSBE (not yours; HSBSE is a different society) → left unticked');
eq(org('Sponsors for Educational Opportunity (SEO)'), 'No', 'SEO → left unticked');
eq(M.ruleDecision({ kind: 'checkbox', name: 'org', label: 'ColorStack', question: 'Are you a member of any of the following organizations?', options: [] }, profile), null, 'a tick box named "org" is not Lever\'s current-company field');
eq(bank({ label: 'I have a secondary major.', kind: 'checkbox' }).value, ['Yes', 'Y', 'True'], '"I have a secondary major" → ticked (Economics and Computer Science)');
eq(pick({ label: 'Do you have a double major?', kind: 'select', options: ['Yes', 'No'] }).pick, null, '…but "Do you have a double major?" stays yours (a joint concentration is not strictly a double major)');
eq(decide({ label: 'Languages (and proficiency)' }).value, 'English', '"Languages (and proficiency)" → English (it used to get "None")');
eq(pick({ label: 'How did you hear about us?', kind: 'select', options: ['Campus', 'Conference', 'Online job board', 'Social media', 'Other'] }).pick, 'Online job board', 'a list of source categories: LinkedIn → Online job board');
eq(pick({ label: 'How did you hear about us?', kind: 'select', options: ['Handshake', 'LinkedIn', 'Online job board'] }).pick, 'LinkedIn', '…LinkedIn itself when the list has it');
eq(decide({ label: 'Other languages' }).value, ['None', 'N/A', 'No other languages'], '"Other languages" is the ones besides English (none in your profile → "None"), never "English"');
eq(decide({ label: 'Additional languages spoken' }).by, 'std:languages_other', '…"Additional languages" too');
const orgP = { ...profile, activitiesText: 'SWE intern at a startup; Chess Club' };
eq(S.decide({ kind: 'checkbox', label: 'Society of Women Engineers (SWE)', question: 'Are you a member of any of the following organizations?', options: [] }, orgP, {}).value, 'No', 'an acronym that is everyday shorthand ("SWE" = software engineer) never ticks an organization');
eq(pick({ label: 'Which region are you from?', kind: 'select', options: ['Americas', 'EMEA', 'APAC'] }).pick, null, '"Which region are you from?" is about you, not the job — left for you (never "Americas" by default)');

console.log(fails ? `\n${fails} FAILED` : '\nALL BANK CHECKS PASSED');
process.exit(fails ? 1 : 0);
