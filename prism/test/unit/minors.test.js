// Questions met on Dec. 1, 2026 that got a wrong answer: an under-18 follow-up given your state and a "No", a box asking
// for sponsorship details given "Yes", a 'type "I agree"' box given "Yes", and a preferred name made up from your first
// name. Fictional forms; the profile is the test profile with the facts each check needs.
// Run: node test/unit/minors.test.js
const { pick, profile } = require('./harness.js');
let fails = 0;
const eq = (got, want, name) => { const ok = JSON.stringify(got) === JSON.stringify(want); console.log(ok ? '✓' : '✗', name + (ok ? '' : `\n    got:  ${JSON.stringify(got)}\n    want: ${JSON.stringify(want)}`)); if (!ok) fails++; };
const P = { ...profile, country: 'United States', state: 'Massachusetts', preferredName: '', major: 'Economics and Computer Science' };
const one = (label, kind = 'text', options = [], extra = {}, prof = P) => pick({ label, kind, options, ...extra }, prof);

// ---- asked only of minors
eq(one('If you are under 18, please state your age').pick, null, '"If you are under 18, please state your age" stays empty for an adult (it got your state)');
eq(one('If you are under 18 years of age, do you have working papers?', 'select', ['Select', 'Yes', 'No', 'N/A']).pick, 'N/A', '"If you are under 18…, do you have working papers?" over Yes · No · N/A: N/A (it got No)');
eq(one('If under 18, can you provide working papers?', 'radio', ['Yes', 'No']).pick, null, '…with no N/A to pick, it is left alone');
eq(String(one('Are you at least 18 years of age?', 'radio', ['Yes', 'No']).pick).toLowerCase(), 'yes', '"Are you at least 18 years of age?" is still Yes');
eq(String(one('Are you under 18 years of age?', 'radio', ['Yes', 'No']).pick).toLowerCase(), 'no', '"Are you under 18 years of age?" is still No');
eq(one('State', 'select', ['Select', 'Massachusetts', 'New York']).pick, 'Massachusetts', '"State" is still your state');

// ---- sponsorship details in a box
eq(one('Visa sponsorship details').pick, null, '"Visa sponsorship details" is not answered "yes"');
eq(one('If you will require sponsorship, please provide details', 'textarea').pick, null, '"If you will require sponsorship, please provide details" is not answered "Yes"');
eq(String(one('Will you now or in the future require sponsorship?', 'radio', ['Yes', 'No']).pick).toLowerCase(), String(P.needsSponsorship || P.sponsorship || 'yes').toLowerCase().startsWith('n') ? 'no' : 'yes', 'the sponsorship question itself is still answered from your profile');

// ---- words to type
eq(one('Please type "I agree" to confirm that you have read and agree to the terms above').pick, 'I agree', 'a box that says type "I agree" gets exactly "I agree" (it got "Yes")');
eq(one('By typing I ACKNOWLEDGE below, you confirm the statements above are true').pick, 'I acknowledge', '…also when the words are not in quotes');

// ---- preferred name
eq(one('Preferred name').pick, null, 'an optional "Preferred name" with none in your profile stays empty (it got your first name)');
eq(one('Preferred name', 'text', [], { required: true }).pick, P.firstName, '…a required one gets your first name');
eq(one('Preferred name', 'text', [], {}, { ...P, preferredName: 'Sam' }).pick, 'Sam', '…and the name in your profile when there is one');

console.log(fails ? `\n${fails} FAILED` : '\nALL MINOR / DETAILS / TYPED-WORDS CHECKS PASSED');
process.exit(fails ? 1 : 0);
