// A double major over lists of fields rather than majors (Citadel's "Discipline" lists, Dec. 1, 2026): one of your
// majors, in your order, wherever the list names it — never "Other" and never left empty when a field fits.
// Fictional forms; the profile is the test profile with the major each check needs.
// Run: node test/unit/majors.test.js
const { pick, profile } = require('./harness.js');
let fails = 0;
const eq = (got, want, name) => { const ok = JSON.stringify(got) === JSON.stringify(want); console.log(ok ? '✓' : '✗', name + (ok ? '' : `\n    got:  ${JSON.stringify(got)}\n    want: ${JSON.stringify(want)}`)); if (!ok) fails++; };
const P = { ...profile, major: 'Economics and Computer Science', majorOptions: undefined };
const one = (label, options, kind = 'select', prof = P) => pick({ label, kind, options }, prof).pick;

eq(one('Discipline', ['Select', 'Computer Science / Engineering', 'Economics / Finance', 'Mathematics / Statistics', 'Other']), 'Economics / Finance', '"Economics / Finance" among fields: your first major\'s field (it got "Other")');
eq(one('Discipline', ['Select', 'Computer Science or Engineering', 'Economics or Finance', 'Other']), 'Economics or Finance', '…also when the list says "or"');
eq(one('Discipline', ['Select', 'Computer Science / Engineering', 'Mathematics / Statistics', 'Other']), 'Computer Science / Engineering', '…your second major\'s field when the first is not listed');
eq(one('Area of study', ['Quantitative (Math, Statistics, Physics, CS)', 'Finance', 'Other'], 'radio'), 'Quantitative (Math, Statistics, Physics, CS)', '"Quantitative (Math, Statistics, Physics, CS)": CS is in it');
eq(one('Field of Study', ['STEM', 'Business', 'Humanities', 'Other']), 'STEM', '"STEM · Business · Humanities": STEM, for Computer Science');
eq(one('What is your major?', ['Economics', 'Computer Science', 'Other']), 'Economics', 'both majors listed: the first one in your profile');
eq(one('What is your major?', ['Economics', 'Computer Science', 'Other'], 'select', { ...P, majorOptions: ['Computer Science', 'Economics'] }), 'Computer Science', '…or the first of the majors your profile lists for this mode');
eq(one('Major', ['Accounting', 'Finance', 'History']), null, 'a list with none of your fields: left for you, never a guess');
eq(one('Major', ['Economics', 'Finance', 'Other'], 'select', { ...P, major: 'Economics' }), 'Economics', 'a single major is matched as before');

console.log(fails ? `\n${fails} FAILED` : '\nALL MAJOR-LIST CHECKS PASSED');
process.exit(fails ? 1 : 0);
