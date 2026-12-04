// Answers that differ by a "not" are opposites, however many words they share.
// Settings keeps "I am not a protected veteran" and "No, I do not have a disability"; forms word their own options
// ("Yes | No | Decline", "Veteran | Not a Veteran", "I have a disability | I don't have a disability"). Matching by
// shared words picked the opposite: "Yes, I am a veteran", "I have a disability", "Yes" — and "Female" for "Male".
// Run: node test/unit/polarity.test.js
const { pick, decide, profile } = require('./harness.js');
const M = globalThis.APMapper, U = globalThis.APUtil, E = M.eligibility;
let fails = 0;
const eq = (got, want, msg) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) fails++; console.log(`${ok ? '  ✓' : '  ✗'} ${msg}${ok ? '' : ` — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`); };
const O = a => a.map((t, i) => ({ text: t, value: String(i) }));
const po = (opts, v) => (U.pickOption(O(opts), v) || {}).text || null;
// what Settings stores for someone who answered every voluntary question
const no = { ...profile, veteran: 'I am not a protected veteran', disability: 'No, I do not have a disability', hispanic: 'No', gender: 'Male', ethnicity: 'Black or African American' };
const yes = { ...profile, veteran: 'I identify as one or more of the classifications of a protected veteran', disability: 'Yes, I have a disability (or previously had a disability)', hispanic: 'Yes', gender: 'Female', ethnicity: 'White' };
const ans = (label, options, prof, kind = 'select') => pick({ label, kind, options }, prof).pick;
const tick = (label, prof, question) => { const d = decide({ label, kind: 'checkbox', question, groupLabel: question }, prof); return d ? d.value : null; };
const both = (label, options) => [ans(label, options, no), ans(label, options, yes)];

console.log('— veteran status');
eq(both('Veteran status', ['I am a protected veteran', 'I am not a protected veteran', 'I do not wish to answer']), ['I am not a protected veteran', 'I am a protected veteran'], 'I am a protected veteran | I am not a protected veteran | I do not wish to answer');
eq(both('Veteran status', ['Veteran', 'Not a Veteran', 'Decline to answer']), ['Not a Veteran', 'Veteran'], 'Veteran | Not a Veteran | Decline to answer');
eq(both('Veteran status', ['Yes, I am a veteran', 'No, I am not a veteran', 'Prefer not to say']), ['No, I am not a veteran', 'Yes, I am a veteran'], 'Yes, I am a veteran | No, I am not a veteran (it was "Yes, I am a veteran" for someone who is not)');
eq(both('Are you a protected veteran?', ['Yes', 'No', 'Decline to self-identify']), ['No', 'Yes'], '"Are you a protected veteran?" Yes | No | Decline (it was Yes for someone who is not)');
eq(both('Veteran status', ['I identify as one or more of the classifications of a protected veteran', 'I am not a protected veteran', "I don't wish to answer"]), ['I am not a protected veteran', 'I identify as one or more of the classifications of a protected veteran'], 'the standard three options');
eq(both('Veteran status', ['Protected veteran', 'Decline to answer']), [null, 'Protected veteran'], 'no "not a veteran" option in the list: left for you, never the opposite');
eq(both('Veteran status', ['I am not a veteran', 'I am a veteran, but not a protected veteran', 'I am a protected veteran', 'I choose not to answer']), ['I am not a veteran', 'I am a protected veteran'], '"a veteran, but not a protected veteran" goes both ways: not taken for either');
eq(ans('Veteran status', ['Not a veteran', 'Disabled veteran', 'Recently separated veteran', 'Armed forces service medal veteran', 'Decline'], yes), null, 'four kinds of veteran and nothing says which: yours to choose');
eq(both('Have you ever served in the military?', ['Yes', 'No']), [null, 'Yes'], '"Have you ever served in the military?" is not what "not a protected veteran" says: left for you');
eq([tick('I am a protected veteran', no, 'Veteran status'), tick('I am not a protected veteran', no, 'Veteran status'), tick('I am a protected veteran', yes, 'Veteran status'), tick('I am not a protected veteran', yes, 'Veteran status')], ['no', 'yes', 'yes', 'no'], 'tick boxes: only the one that goes your way is ticked (every veteran box used to be)');
eq(ans('Veteran status', ['I am a protected veteran', 'I am not a protected veteran', 'I do not wish to answer'], profile), 'I do not wish to answer', 'nothing in Settings: declined, as before');

console.log('— disability');
eq(both('Disability status', ['Yes, I have a disability, or have had one in the past', 'No, I do not have a disability and have not had one in the past', 'I do not want to answer']), ['No, I do not have a disability and have not had one in the past', 'Yes, I have a disability, or have had one in the past'], 'the standard three options');
eq(both('Disability', ['I have a disability', "I don't have a disability", 'Prefer not to answer']), ["I don't have a disability", 'I have a disability'], 'I have a disability | I don\'t have a disability (it was "I have a disability" for someone who has none)');
eq(both('Do you have a disability?', ['Yes', 'No', 'Prefer not to say']), ['No', 'Yes'], 'Yes | No | Prefer not to say');
eq(both('Disability status', ['I have a disability', 'Prefer not to say']), [null, 'I have a disability'], 'no "I do not" option in the list: left for you');
eq([tick('Yes, I have a disability, or have had one in the past', no, 'Disability'), tick('No, I do not have a disability and have not had one in the past', no, 'Disability'), tick('I do not want to answer', no, 'Disability status')], ['no', 'yes', 'no'], 'the three tick boxes of the federal form');

console.log('— Hispanic or Latino, race, gender');
eq(both('Are you Hispanic or Latino?', ['Yes', 'No', 'Decline to self-identify']), ['No', 'Yes'], 'Yes | No | Decline');
eq(both('Hispanic or Latino', ['Hispanic or Latino', 'Not Hispanic or Latino', 'Decline']), ['Not Hispanic or Latino', 'Hispanic or Latino'], 'Hispanic or Latino | Not Hispanic or Latino');
eq(both('Are you Hispanic/Latino?', ['Hispanic or Latino', 'I do not wish to answer']), [null, 'Hispanic or Latino'], 'no "Not Hispanic" option: left for you');
eq(both('Race / Ethnicity', ['American Indian or Alaska Native (Not Hispanic or Latino)', 'Asian (Not Hispanic or Latino)', 'Black or African American (Not Hispanic or Latino)', 'Hispanic or Latino', 'White (Not Hispanic or Latino)', 'Two or More Races (Not Hispanic or Latino)', 'I do not wish to answer']),
  ['Black or African American (Not Hispanic or Latino)', 'White (Not Hispanic or Latino)'], 'a race with "(Not Hispanic or Latino)" behind it is still that race');
eq(both('Race', ['Asian', 'Black', 'White', 'Other']), ['Black', 'White'], 'Asian | Black | White | Other');
eq(both('Race', ['Asian', 'African American', 'Caucasian', 'Other']), ['African American', 'Caucasian'], 'Asian | African American | Caucasian | Other');
eq(both('Race', ['Not Hispanic or Latino - Black or African American', 'Not Hispanic or Latino - White', 'Hispanic or Latino']), ['Not Hispanic or Latino - Black or African American', 'Not Hispanic or Latino - White'], '…also with the note in front');
eq(both('Gender', ['Male', 'Female', 'Non-binary', 'Prefer not to say']), ['Male', 'Female'], 'Male | Female | Non-binary');
eq(both('Gender', ['Man', 'Woman', 'Non-binary', 'Decline']), ['Man', 'Woman'], 'Man | Woman | Non-binary');
eq(both('Gender', ['Female', 'Non-binary', 'Prefer not to say']), [null, 'Female'], 'a list without "Male": left for you ("male" is in "female" — that was taken)');
eq(both('Gender', ['Woman', 'Non-binary', 'Prefer not to say']), [null, 'Woman'], '…and "man" is in "woman"');
eq(both('Gender', ['M', 'F', 'X']), ['M', 'F'], 'M | F | X');
eq(ans('Gender', ['Male', 'Female', 'Non-binary', 'Prefer not to say'], { ...no, gender: 'Non-binary' }), 'Non-binary', 'Non-binary');

console.log('— the matcher itself');
eq(po(['Hispanic or Latino', 'Decline'], 'Not Hispanic or Latino'), null, '"Not Hispanic or Latino" is never "Hispanic or Latino"');
eq(po(['Veteran', 'Decline to answer'], 'Not a veteran'), null, '"Not a veteran" is never "Veteran"');
eq(po(['I have a disability', 'Prefer not to say'], 'I do not have a disability'), null, '"I do not have a disability" is never "I have a disability"');
eq(po(['U.S. Citizen', 'Permanent Resident', 'Visa Holder', 'Other'], 'Non-U.S. Citizen'), null, '"Non-U.S. Citizen" is never "U.S. Citizen" ("Work status" on a form without that option got it)');
eq(po(['Non-U.S. Citizen', 'Permanent resident'], 'U.S. Citizen'), null, '…nor the other way round');
eq(po(['Employed', 'Student'], 'Unemployed'), null, '"Unemployed" is never "Employed"');
eq(po(['Yes', 'No', "I don't wish to answer"], 'I do not have a disability'), null, 'a sentence beginning "I do not…" is not a Yes (it began like "I do")');
eq(po(['Yes', 'No'], 'I am not a protected veteran'), null, '…nor one beginning "I am not…" (it began like "I am")');
eq([U.yesNo('I do not'), U.yesNo('I am not authorized'), U.yesNo('I am'), U.yesNo('I do'), U.yesNo('not'), U.yesNo('No'), U.yesNo('yes'), U.yesNo(true), U.yesNo(false), U.yesNo('Harvard')], ['no', 'no', 'yes', 'yes', 'no', 'no', 'yes', 'yes', 'no', 'harvard'], 'yesNo: "I do not" and "I am not" are No');
eq(po(['I am not a protected veteran', 'I am a protected veteran'], 'I am not a veteran'), 'I am not a protected veteran', 'two answers that agree on the "not" still match by their words');
eq(po(['I do not wish to answer', 'Yes', 'No'], "I don't wish to answer"), 'I do not wish to answer', '"I don\'t" and "I do not" are the same');
eq(po(['Black or African American (Not Hispanic or Latino)', 'White (Not Hispanic or Latino)'], 'Black or African American'), 'Black or African American (Not Hispanic or Latino)', 'a race matches its option with the note');
eq(po(['Male', 'Female'], 'Male'), 'Male', 'an exact option is that option');
eq(po(['United States', 'United States Minor Outlying Islands'], 'United States'), 'United States', '…also when another option begins with it');
eq(po(['United States of America', 'Canada'], 'United States'), 'United States of America', 'a longer name of the same thing still matches');
eq(po(["Bachelor's Degree", "Master's Degree"], "Bachelor's"), "Bachelor's Degree", '…"Bachelor\'s" → "Bachelor\'s Degree"');
eq([U.negated('Not a veteran'), U.negated('Veteran'), U.negated("I don't have one"), U.negated('Non-binary'), U.negated('White (Not Hispanic or Latino)'), U.negated('Not Hispanic or Latino'), U.negated('No'), U.negated('None'), U.negated('Norway'), U.negated('Notes'), U.negated('Northeastern University')], [true, false, true, true, false, true, true, true, false, false, false], 'what counts as a "not"');
eq([E.stanceOf('I am not a protected veteran'), E.stanceOf('Yes, I have a disability, or have had one in the past'), E.stanceOf("I don't wish to answer"), E.stanceOf('I am a veteran, but not a protected veteran'), E.stanceOf('N/A'), E.stanceOf('Prefer not to say'), E.stanceOf('No')], ['no', 'yes', 'decline', '', '', 'decline', 'no'], 'which way a written-out answer goes');

console.log('— a question worded the other way round');
{
  const YN = ['Yes', 'No'];
  const a = label => pick({ label, kind: 'select', options: YN }).pick;
  const t = label => { const d = decide({ label, kind: 'checkbox' }); const v = d && d.value; return Array.isArray(v) ? String(v[0]).toLowerCase() : v; };
  for (const q of ['Are you at least 18 years of age?', 'Are you 18 years of age or older?', 'Are you over the age of 18?']) eq(a(q), 'Yes', q);
  for (const q of ['Are you under 18 years of age?', 'Are you under the age of 18?', 'Are you younger than 18?', 'Are you a minor (under 18)?', 'Is your age below 18?']) eq(a(q), 'No', `${q} (it was Yes, or left)`);
  eq([t('I am at least 18 years old'), t('I am under 18 years of age')], ['yes', 'no'], 'tick boxes: "I am at least 18" is ticked, "I am under 18" is not (it was)');
  eq([a('Are you legally authorized to work in the United States?'), a('Are you not legally authorized to work in the United States?')], ['Yes', 'No'], '"Are you NOT legally authorized to work…?" → No (it was Yes)');
  eq([t('I am legally authorized to work in the United States'), t('I am not legally authorized to work in the United States'), t('I am not authorized to work in the United States without sponsorship')], ['yes', 'no', 'yes'], '…and the tick boxes: "I am not legally authorized" is not ticked (it was); "…not authorized without sponsorship" is true of a student visa');
  eq([a('Are you willing to relocate?'), a('Are you unwilling or unable to relocate?'), t('I am willing to relocate'), t('I am not willing to relocate')], ['Yes', 'No', 'yes', 'no'], 'relocating: "unwilling or unable" → No; the box "I am not willing to relocate" is not ticked (it was)');
  eq([a('Are you currently enrolled in a degree program?'), t('I am currently enrolled in a degree program'), t('I am not currently enrolled in a degree program')], ['Yes', 'yes', 'no'], 'enrolled: the box "I am not currently enrolled" is not ticked (it was)');
  eq([a('Do you have any relatives employed at this company?'), a('Can you confirm that you have no relatives employed at this company?'), t('I do not have any relatives employed at this company')], ['No', 'Yes', 'yes'], 'relatives: "confirm that you have no relatives…" → Yes (it was No); "I do not have any relatives…" is ticked');
  eq([a('Are you subject to a non-compete agreement?'), a('Can you confirm you are not subject to any non-compete agreement?'), a('Are you free of any non-compete or non-solicitation obligations?'), t('I am not subject to a non-compete agreement'), t('I am subject to a non-compete agreement')], ['No', 'Yes', 'Yes', 'yes', 'no'], 'a non-compete, asked five ways');
  eq([a('Have you previously worked for this company?'), t('I have not previously been employed by Litware Capital'), t('I have previously been employed by Litware Capital'), t('I am not a current or former employee')], ['No', 'yes', 'no', 'yes'], 'worked here before');
  eq([a('Are you able to work in the office 5 days a week?'), a('Are you unable to work on-site?')], ['Yes', 'No'], '"Are you unable to work on-site?" → No (it was Yes)');
  eq(t('I do not wish to receive marketing emails'), 'yes', '"I do not wish to receive marketing emails" is ticked');
  eq([t('I certify that the information provided is true and complete'), t('I agree not to disclose confidential information'), t('I certify that I have not withheld any information'), t('I do not consent to the processing of my personal data'), t('I do not agree to the terms')], ['yes', 'yes', 'yes', 'no', 'no'],
    'consent boxes: "I agree not to…" and "I certify that I have not withheld…" are still a Yes; "I do not consent…" is not ticked (it was)');
  eq([t('I certify that I have never been convicted of a felony'), t('I confirm that I have not been terminated from a previous employer')], [null, null], 'a statement about your record is yours to make: not ticked for you (it was)');
  eq([a('Do you have any relatives employed at this company? If you do not, select No.'), a('Are you willing to relocate? You are not required to answer.'), a('Have you previously worked for this company? (If not, leave this blank.)'), a('Are you willing to relocate? We do not cover relocation costs.')], ['No', 'Yes', 'No', 'Yes'],
    'a "not" in the help text after the question turns nothing round');
  eq(a('Are you at least 18 years of age? (If you are under 18, a work permit is required.)'), 'Yes', '"Are you at least 18…? (If you are under 18, …)" is still the plain question');
  eq([t('I understand that my employment is at will and can be terminated at any time'), t('I understand that false statements may result in my being discharged')], ['yes', 'yes'], 'an acknowledgment that mentions termination is still ticked');
  { const box = (label, question) => { const d = decide({ label, kind: 'checkbox', question, groupLabel: question }); const v = d && d.value; return Array.isArray(v) ? String(v[0]).toLowerCase() : v; };
    eq([box('I do not know', 'Do you have any relatives employed at this company?'), box('I do not wish to answer', 'Do you have any relatives employed at this company?')].map(v => v !== 'yes'), [true, true], 'one tick box of a group ("I do not know", "I do not wish to answer") is not ticked by turning the group\'s answer round'); }
  const inv = l => { const w = E.inverse(l); return w.top ? 'top' : w.clause ? 'clause' : ''; };
  eq(['I am not willing to relocate', 'Are you not currently employed?', 'Have you never worked here?', "I don't have a school email.", 'I have no relatives here', '* 7. I do not have a degree', 'Are you unable to travel?', 'Can you confirm that you are not related to an employee?', 'I certify that I have not omitted anything',
    'Are you willing to relocate?', 'You are not required to answer. Are you a student?', 'Do you agree not to compete?', 'If you do not have one, leave this blank', 'Do you have a non-compete agreement?', 'Notice period'].map(inv),
  ['top', 'top', 'top', 'top', 'top', 'top', 'top', 'clause', 'clause', '', '', '', '', '', ''], 'what reads as worded the other way round');
}

console.log(fails ? `\n${fails} FAILED` : '\nALL POLARITY CHECKS PASSED');
process.exit(fails ? 1 : 0);
