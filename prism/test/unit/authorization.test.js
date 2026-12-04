// Work authorization and sponsorship — the answers on a form that must not be wrong.
// Three things are read before answering: WHERE the question is about (your saved answers are about the United States),
// which WAY it asks ("will you require sponsorship?" / "can you work without sponsorship?"), and what each written-out
// option SAYS ("I do not require sponsorship" is not "…require sponsorship").
// Run: node test/unit/authorization.test.js
const { decide, pick, profile } = require('./harness.js');
const M = globalThis.APMapper, S = globalThis.APStandard, U = globalThis.APUtil, E = M.eligibility;
let fails = 0;
const eq = (got, want, msg) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) fails++; console.log(`${ok ? '  ✓' : '  ✗'} ${msg}${ok ? '' : ` — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`); };
// the seed profile: an F-1 student, authorized to work (CPT/OPT), will need sponsorship, a citizen of Ghana
const me = profile;
const citizen = { ...me, visaType: '', needSponsorship: 'no', workAuthorized: 'yes', usCitizen: 'yes', permanentResident: 'no', citizenshipStatus: 'U.S. Citizen', citizenshipCountry: 'United States', citizenship: '', nationality: 'American' };
const worker = { ...me, visaType: 'H-1B' };                              // sponsored now, not a student
const fresh = { ...me, visaType: '', needSponsorship: '', workAuthorized: '', usCitizen: '', permanentResident: '', citizenshipStatus: '', citizenshipCountry: '', citizenship: '', nationality: '' };
const YN = ['Yes', 'No'];
const ans = (label, options = YN, prof = me, page) => pick({ label, kind: 'select', options }, prof, page).pick;
const tick = (label, prof = me) => { const d = decide({ label, kind: 'checkbox' }, prof); return d ? d.value : null; };
const short = o => (o.length > 3 ? o.slice(0, 3).join(' | ') + ' | …' : o.join(' | '));

console.log('— "will you require sponsorship?": Yes for a student visa, No for a citizen');
for (const q of ['Will you now or in the future require sponsorship for employment visa status (e.g., H-1B visa status)?', 'Do you now or will you in the future require sponsorship?', 'Do you require visa sponsorship?', 'Would you require sponsorship to work for us?',
  'Visa sponsorship required?', 'Will you require the company to sponsor a work visa?', 'Is sponsorship required for you to work in the US?', 'Will you require sponsorship to be legally authorized to work in the United States?'])
  eq([ans(q), ans(q, YN, citizen)], ['Yes', 'No'], q);

console.log('— the opposite question: "can you work WITHOUT sponsorship?" (these were answered Yes for a student visa)');
for (const q of ['Can you work in the US without sponsorship?', 'Are you able to work in the United States without visa sponsorship, now and in the future?', 'Can you confirm that you do not require sponsorship to work in the United States?',
  'Are you able to work without requiring sponsorship?', 'Will you be able to work without sponsorship after graduation?', 'Do you have authorization to work in the U.S. that does not require sponsorship?', 'Do you not require sponsorship?',
  'Are you authorized to work in the US without sponsorship?', 'Are you authorized to work in the United States without the need for current or future sponsorship?', 'Are you legally authorized to work in the U.S. on a permanent basis without requiring sponsorship?',
  'This role is not eligible for visa sponsorship. Are you authorized to work in the US without sponsorship?'])
  eq([ans(q), ans(q, YN, citizen)], ['No', 'Yes'], q);
eq([ans('Can you work in the US without sponsorship?', ['Yes', 'No', 'Not sure']), ans('Can you work in the US without sponsorship?', ['Yes', 'No', 'Not sure'], citizen)], ['No', 'Yes'], '…also with a third "Not sure" option');
eq([tick('I confirm that I do not require visa sponsorship to work in the US'), tick('I confirm that I do not require visa sponsorship to work in the US', citizen)], ['no', 'yes'], 'a tick box "I confirm that I do not require visa sponsorship…" is not ticked for a student visa');
eq([tick('I do not require sponsorship'), tick('I do not require sponsorship', citizen)].map(v => (Array.isArray(v) ? v[0] : v)), ['No', 'Yes'], '…nor a bare "I do not require sponsorship" box');
eq([tick('I will require visa sponsorship to work in the United States'), tick('I will require visa sponsorship to work in the United States', citizen)], ['yes', 'no'], '…while "I will require visa sponsorship…" is');
eq(ans('We do not sponsor visas for this role. Do you require sponsorship?'), 'Yes', '"We do not sponsor visas… Do you require sponsorship?" is still the direct question');
eq(ans('This position does not offer sponsorship. Will you now or in the future require sponsorship?'), 'Yes', '…and "This position does not offer sponsorship. Will you … require sponsorship?"');
eq(ans('Are you authorized to work without sponsorship? Will you require sponsorship in the future?'), null, 'two opposite questions under one Yes/No are left for you');
eq([E.way({ label: 'Will you require sponsorship?' }), E.way({ label: 'Can you work without sponsorship?' }), E.way({ label: 'Do you need sponsorship, or can you work without sponsorship?' })], ['direct', 'inverse', 'both'], 'the three ways a sponsorship question can ask');

console.log('— written-out options are read for what they say');
const Q = 'Will you now or in the future require visa sponsorship?';
for (const [o, mine, theirs] of [
  [['I do not require sponsorship', 'I require sponsorship', 'Not sure'], 'I require sponsorship', 'I do not require sponsorship'],
  [['No, I will not require sponsorship', 'Yes, I will require sponsorship', 'Prefer not to say'], 'Yes, I will require sponsorship', 'No, I will not require sponsorship'],
  [['I will not require sponsorship', 'I will require sponsorship'], 'I will require sponsorship', 'I will not require sponsorship'],
  [['I require sponsorship at this time', 'I do not and will not require sponsorship', 'I do not require sponsorship right now, but will in the future'], 'I do not require sponsorship right now, but will in the future', 'I do not and will not require sponsorship'],
  [['I am a U.S. citizen or permanent resident', 'I am authorized to work but will require sponsorship in the future', 'I require sponsorship now'], 'I am authorized to work but will require sponsorship in the future', 'I am a U.S. citizen or permanent resident'],
  [['Does not require sponsorship', 'Requires sponsorship now', 'Will require sponsorship in the future'], 'Will require sponsorship in the future', 'Does not require sponsorship'],
  [['Yes, now', 'Yes, in the future', 'No'], 'Yes, in the future', 'No'],
  [['Yes', 'No', 'Not now, but I will in the future'], 'Not now, but I will in the future', 'No'],
  [['Sponsorship not required', 'Sponsorship required now', 'Sponsorship required in future'], 'Sponsorship required in future', 'Sponsorship not required'],
  [['No sponsorship required', 'Sponsorship required'], 'Sponsorship required', 'No sponsorship required'],
  [['Not required', 'Required'], 'Required', 'Not required'],
  [['I do not now, and will not in the future, require sponsorship', 'I do not now, but will in the future, require sponsorship', 'I currently require sponsorship'], 'I do not now, but will in the future, require sponsorship', 'I do not now, and will not in the future, require sponsorship'],
  [['US Citizen', 'Green Card Holder', 'Require sponsorship (H-1B, etc.)', 'Other'], 'Require sponsorship (H-1B, etc.)', 'US Citizen'],
  [['I am authorized to work in the US without sponsorship', 'I will require sponsorship'], 'I will require sponsorship', 'I am authorized to work in the US without sponsorship'],
  [['I am not a US citizen and I require sponsorship', 'I am a US citizen', 'I have a green card and do not need sponsorship'], 'I am not a US citizen and I require sponsorship', 'I am a US citizen'],
  [['I require sponsorship as I am not a citizen', 'I do not require sponsorship'], 'I require sponsorship as I am not a citizen', 'I do not require sponsorship'],
  [["I don't need sponsorship", "I'll need sponsorship", "I'm not sure if I need sponsorship"], "I'll need sponsorship", "I don't need sponsorship"],
  [['No, I require sponsorship', 'Yes, I am authorized without sponsorship'], 'No, I require sponsorship', 'Yes, I am authorized without sponsorship'],
  [['I would not need sponsorship', 'I would need sponsorship to begin employment', 'I would need sponsorship after OPT'], 'I would need sponsorship after OPT', 'I would not need sponsorship'],
  [['No - I do not need sponsorship', 'Yes - I need sponsorship'], 'Yes - I need sponsorship', 'No - I do not need sponsorship'],
  [['Yes', 'No', 'N/A'], 'Yes', 'No']
]) eq([ans(Q, o), ans(Q, o, citizen)], [mine, theirs], short(o));
eq(ans(Q, ['I require sponsorship at this time', 'I do not and will not require sponsorship', 'I do not require sponsorship right now, but will in the future'], worker), 'I require sponsorship at this time', 'someone sponsored today (H-1B) takes "at this time", not "in the future"');
eq(ans(Q, ['No, I am a US citizen or permanent resident', 'No, I have another work authorization', 'Yes, I will need sponsorship'], { ...citizen, usCitizen: '' }), null, 'two different "No, …" answers and nothing to tell them apart: left for you');
eq(ans(Q, ['Yes, I need H-1B sponsorship', 'Yes, I need TN sponsorship', 'No']), null, '…two different "Yes, …" answers too');
eq(ans(Q, ['Yes, I am on F-1 and will need sponsorship', 'Yes, I am on H-1B and need a transfer', 'No']), 'Yes, I am on F-1 and will need sponsorship', '…unless one of them names your visa');
eq(ans(Q, ['I do not require sponsorship', 'I require sponsorship', 'Not sure'], fresh), null, 'nothing in the profile: left for you');
eq(ans('Can you work in the US without sponsorship?', ['Yes, I can', 'No, I will need sponsorship']), 'No, I will need sponsorship', 'the opposite question with written-out options');

console.log('— what one option says');
for (const [t, k] of [['I do not require sponsorship', 'never'], ['I require sponsorship', 'yes'], ['I will require sponsorship in the future', 'later'], ['I currently require sponsorship', 'now'], ['I do not require sponsorship now but will in the future', 'later'],
  ['I do not now, and will not in the future, require sponsorship', 'never'], ['I am not a citizen and require sponsorship', 'yes'], ['I require sponsorship because I am not a citizen', 'yes'], ['No sponsorship required', 'never'], ['Sponsorship is not required', 'never'],
  ['Sponsorship required', 'yes'], ['No, I require sponsorship', 'yes'], ['Yes, I am authorized without sponsorship', 'never'], ["I won't need sponsorship", 'never'], ['I will never need sponsorship', 'never'], ['Yes', 'yes'], ['No', 'never'], ['Yes, in the future', 'later'],
  ['Yes, now', 'now'], ['No, but I will in the future', 'later'], ['Not sure', ''], ['Prefer not to say', ''], ['N/A', ''], ['I am a US citizen', ''], ['Other', ''], ["I'm not sure if I need sponsorship", ''], ['I am authorized to work for any employer', '']])
  eq(E.sponsorKind(t), k, `"${t}" → ${k || 'says nothing about it'}`);
eq([E.sponsorKind('Yes', true), E.sponsorKind('No', true), E.sponsorKind('No, I will need sponsorship', true), E.sponsorKind('Yes, I can work without sponsorship', true)], ['never', 'yes', 'yes', 'never'], 'after "can you work without sponsorship?" a bare Yes means none is needed');

console.log('— "are you authorized to work?"');
for (const q of ['Are you legally authorized to work in the United States?', 'Are you legally eligible to work in the country in which this job is located?', 'Are you authorized to work in the US on a full-time basis?', 'Are you legally able to work in the United States?', 'Work authorization',
  'Are you authorized to work in the US? (We are unable to sponsor visas for this role.)'])
  eq([ans(q), ans(q, YN, citizen)], ['Yes', 'Yes'], q);
for (const q of ['Do you have unrestricted work authorization in the US?', 'Do you have the unrestricted right to work in the United States?', 'Are you eligible to work in the US for any employer?', 'Are you authorized to work in the US indefinitely?', 'Do you have permanent work authorization in the United States?',
  'Are you currently authorized to work in the U.S. for any employer without restrictions?'])
  eq([ans(q), ans(q, YN, citizen)], ['No', 'Yes'], q);
eq([tick('I am legally authorized to work in the United States'), tick('I am authorized to work in the United States without sponsorship')], ['yes', 'no'], 'tick boxes: "I am legally authorized…" is ticked, "…without sponsorship" is not');
eq(ans('Are you legally authorized to work in the United States?', YN, fresh), null, 'nothing in the profile: left for you');
eq(ans('Are you authorized to work in the US without sponsorship?', YN, { ...fresh, workAuthorized: 'yes' }), null, 'authorized, sponsorship not known: "…without sponsorship?" is left for you');
eq(ans('Are you authorized to work in the US without sponsorship?', ['Yes - I am authorized without sponsorship', 'No - I require sponsorship']), 'No - I require sponsorship', '"…without sponsorship?" with written-out options');
eq([ans('Are you legally authorized to work in the United States?', ['Yes, I am a U.S. citizen', 'Yes, I hold a visa', 'No']), ans('Are you legally authorized to work in the United States?', ['Yes, I am a U.S. citizen', 'Yes, I hold a visa', 'No'], citizen)], ['Yes, I hold a visa', 'Yes, I am a U.S. citizen'], '"Yes, I am a U.S. citizen | Yes, I hold a visa | No": the one that is yours (the first used to be taken — a citizen, for a visa holder)');
eq(ans('Are you legally authorized to work in the United States?', ['Yes, on a full-time basis', 'Yes, on a part-time basis', 'No']), null, 'two different "Yes, …" answers and nothing to tell them apart: left for you');
eq([ans('Which best describes your right to work in the US?', ['I am a US citizen or permanent resident', 'I have a visa that allows me to work (with or without sponsorship)', 'I do not have the right to work in the US']), ans('Which best describes your right to work in the US?', ['I am a US citizen or permanent resident', 'I have a visa that allows me to work (with or without sponsorship)', 'I do not have the right to work in the US'], citizen)],
  ['I have a visa that allows me to work (with or without sponsorship)', 'I am a US citizen or permanent resident'], '"…a visa that allows me to work (with or without sponsorship)" says nothing about sponsorship either way');
eq(ans('Are you legally authorized to work in the United States?', ['Yes, I am a U.S. citizen or permanent resident', 'Yes, I am on a student visa (F-1)', 'No']), 'Yes, I am on a student visa (F-1)', '…unless one names your visa');

console.log('— lists of statuses');
for (const q of ['Work authorization status', 'Which best describes your work authorization?', 'Citizenship status', 'What is your citizenship status?', 'Immigration status', 'What is your current visa status?', 'Work status', 'Residency status'])
  for (const [o, mine, theirs] of [[['US Citizen', 'Green Card Holder', 'Visa Holder', 'Other'], 'Visa Holder', 'US Citizen'], [['U.S. Citizen', 'Permanent Resident', 'Non-U.S. Citizen'], 'Non-U.S. Citizen', 'U.S. Citizen'],
    [['Citizen', 'Permanent resident', 'F-1 (OPT/CPT)', 'H-1B', 'TN', 'Other'], 'F-1 (OPT/CPT)', 'Citizen'], [['I am a U.S. citizen or national', 'I am a lawful permanent resident', 'I am an alien authorized to work', 'None of the above'], 'I am an alien authorized to work', 'I am a U.S. citizen or national']])
    eq([ans(q, o), ans(q, o, citizen)], [mine, theirs], `${q}: ${short(o)}`);
eq(ans('What is your work authorization status?', ['I am a US citizen or permanent resident', 'I am on a student visa (F-1)', 'I require sponsorship', 'Other']), 'I am on a student visa (F-1)', 'your own status by name comes before "I require sponsorship"');
eq(ans('Work authorization status', ['F-1 CPT', 'F-1 OPT', 'F-1 STEM OPT', 'H-1B', 'U.S. Citizen']), null, 'three F-1 options: which one is yours to say');
eq(ans('Citizenship status', ['U.S. Citizen', 'Permanent Resident', 'Visa Holder', 'Other'], { ...me, visaType: '' }), null, 'not a citizen and no visa in the profile: "Visa Holder" is not assumed');
eq(ans('Citizenship status', ['U.S. Citizen', 'Permanent Resident', 'Non-U.S. Citizen'], { ...me, usCitizen: 'no', permanentResident: 'yes', visaType: '' }), 'Permanent Resident', 'a permanent resident');
eq(ans('Citizenship status', ['Citizen of the United States', 'Citizen of another country'], citizen), null, 'two "citizen" options: left for you');
eq(ans('Country of citizenship', ['United States', 'Ghana', 'Other']), 'Ghana', 'a list of countries still gets your country');
eq(E.statusOption(['Citizen', 'Visa', 'Opt out'], me), null, '"Opt out" is not OPT');

console.log('— a question about another country (your saved answers are about the United States)');
const std = (label, prof = me, page, options = YN) => S.decide({ label, kind: 'select', options: options.map((t, i) => ({ text: t, value: String(i) })) }, prof, page || {});
for (const q of ['Are you legally authorized to work in the United Kingdom?', 'Are you legally authorized to work in Canada?', 'Do you have the right to work in the UK?', 'Are you eligible to work in Singapore without a work pass?', 'Do you have the right to work in the U.K. without sponsorship?',
  'Are you authorised to work in the EU?', 'Do you have the legal right to work in Hong Kong?'])
  eq([ans(q), ans(q, YN, citizen)], ['No', 'No'], `${q} (they were answered Yes)`);
eq([M.ruleDecision({ label: 'Do you have the right to work in the UK?', kind: 'select', options: [] }, me).value, std('Do you have the right to work in the UK?').id, std('Do you have the right to work in the UK?').confirm, /other than the United States/.test(std('Do you have the right to work in the UK?').note)], [null, 'auth_other_country', true, true], '…by the question bank, flagged to check, with the reason');
eq([ans('Are you legally authorized to work in Ghana?'), ans('Do you have the right to work in Accra, Ghana?')], ['Yes', 'Yes'], 'your own country of citizenship: Yes');
eq([ans('Will you require sponsorship to work in Ghana?'), ans('Can you work in Ghana without sponsorship?')], ['No', 'Yes'], '…and no sponsorship needed there');
eq([ans('Will you require sponsorship to work in the UK?'), ans('Will you require sponsorship to work in the UK?', YN, citizen), ans('Will you require visa sponsorship to be authorised to work in Canada?', YN, citizen)], ['Yes', 'Yes', 'Yes'], '"Will you require sponsorship to work in the UK?" → Yes, also for a U.S. citizen (it was No)');
eq([ans('Can you work in the UK without sponsorship?'), ans('Can you work in the UK without sponsorship?', YN, citizen)], ['No', 'No'], '"Can you work in the UK without sponsorship?" → No');
eq(ans('Will you require sponsorship to work in Germany?', ['I will require sponsorship', 'I will not require sponsorship'], citizen), 'I will require sponsorship', '…with written-out options');
eq([ans('Are you authorized to work in the US or Canada?'), ans('Are you legally authorized to work in New Mexico?'), ans('Are you eligible to work in New England?'), ans('Are you authorized to work in Indiana?')], ['Yes', 'Yes', 'Yes', 'Yes'], 'the United States named too, New Mexico, New England, Indiana: still about the U.S.');
eq(E.away(me, { label: 'Would you require sponsorship to work for us?' }), '', '"…to work for us" is not the US — and not abroad either');
eq([ans('Are you legally authorized to work for Royal Bank of Canada?'), ans('Will you require sponsorship to work at China Renaissance?'), ans('Are you authorized to work in the country in which you are applying? (For candidates in Canada, select your province below.)')], ['Yes', 'Yes', 'Yes'], 'a country in an employer\'s name, or in an aside in brackets, is not where the work is');
eq([E.away(me, { label: 'Do you have UK right to work?' }), E.away(me, { label: 'Are you eligible to work in Leeds, United Kingdom?' }), E.away(me, { label: 'Are you legally authorized to work in New South Wales, Australia?' }), E.away(me, { label: 'Are you authorised to work within the EU?' })], ['united kingdom', 'united kingdom', 'australia', 'eu'], '"UK right to work", "in Leeds, United Kingdom", "in New South Wales, Australia", "within the EU"');

console.log('— …or a posting in another country');
const london = { location: 'London, England' }, nyc = { location: 'New York, NY' }, dublinOH = { location: 'Dublin, OH' }, accra = { location: 'Accra' };
eq([ans('Are you legally authorized to work in the country in which this job is located?', YN, me, london), ans('Are you legally authorized to work in the country in which this job is located?', YN, citizen, london)], ['No', 'No'], 'a London posting: "authorized to work in the country in which this job is located?" → No (it was Yes)');
eq([ans('Will you now or in the future require sponsorship?', YN, me, london), ans('Will you now or in the future require sponsorship?', YN, citizen, london)], ['Yes', 'Yes'], '…and sponsorship → Yes, for a U.S. citizen too');
eq([ans('Are you legally authorized to work in the United States?', YN, me, london), ans('Will you require sponsorship to work in the United States?', YN, citizen, london)], ['Yes', 'No'], '…but a question that names the United States is still about the United States');
eq([ans('Are you legally authorized to work in the country in which this job is located?', YN, me, nyc), ans('Are you legally authorized to work in the country in which this job is located?', YN, me, dublinOH), ans('Will you now or in the future require sponsorship?', YN, citizen, dublinOH)], ['Yes', 'Yes', 'No'], 'New York, NY and Dublin, OH are in the United States');
eq([ans('Are you legally authorized to work in the country in which this job is located?', YN, me, accra), ans('Will you now or in the future require sponsorship?', YN, me, accra)], ['Yes', 'No'], 'a posting in Accra, for a citizen of Ghana: authorized, no sponsorship');
for (const [loc, where] of [['London', 'united kingdom'], ['Toronto, ON', 'canada'], ['Singapore', 'singapore'], ['Hong Kong', 'hong kong'], ['Zürich', 'switzerland'], ['São Paulo', 'brazil'], ['Bengaluru, Karnataka', 'india'], ['Hybrid - London', 'united kingdom'], ['Dublin, Ireland', 'ireland'],
  ['New York, NY', ''], ['New York; London', ''], ['Remote', ''], ['Paris, TX', ''], ['Cambridge, MA', ''], ['Vancouver, WA', ''], ['Boston', ''], ['Multiple locations', ''], ['', '']])
  eq(E.away(citizen, { label: 'Are you legally authorized to work?' }, { location: loc }), where, `posting in "${loc}" → ${where || 'the United States, as far as Prism can tell'}`);

console.log('— matching an answer to a list');
const O = a => a.map((t, i) => ({ text: t, value: String(i) }));
eq((U.pickOption(O(['Yes, now', 'Yes, in the future', 'No']), 'yes') || {}).text, undefined, '"Yes" among "Yes, now" · "Yes, in the future" · "No": not guessed (the first used to be taken)');
eq((U.pickOption(O(['Yes, I am 18 or older', 'No']), 'yes') || {}).text, 'Yes, I am 18 or older', '…one "Yes, …" is still your Yes');
eq((U.pickOption(O(['Yes', 'Yes, with accommodation', 'No']), 'yes') || {}).text, 'Yes', '…and a plain "Yes" beats "Yes, with…"');
eq((U.pickOption(O(['No, never', 'No, not currently', 'Yes']), 'no') || {}).text, undefined, '…the same for two "No, …"');
eq((U.pickOption(O(['Yes', 'No', 'Not now, but I will in the future']), 'Not now, but I will in the future') || {}).text, 'Not now, but I will in the future', 'an option chosen by its own words is that option (it was read as "No")');
eq((U.pickOption(O(['Yes', 'No']), 'I do not require sponsorship right now, but will in the future') || {}).text, undefined, 'a sentence that begins "I do not…" and goes on "but…" is not a plain No');
eq((U.pickOption(O(['Yes', 'No']), 'No, I do not') || {}).text, 'No', '…"No, I do not" still is');
eq((U.pickOption(O(['Yes', 'No']), 'Yes - I am at least 18 years old') || {}).text, 'Yes', '…and "Yes - I am at least 18 years old" a Yes');
eq([U.plainYesNo('yes'), U.plainYesNo('No'), U.plainYesNo('I am'), U.plainYesNo('I do not'), U.plainYesNo('Yes, I do'), U.plainYesNo('Not now, but I will in the future'), U.plainYesNo('I am authorized to work for any employer'), U.plainYesNo('No, but I will later'), U.plainYesNo('Harvard University')],
  ['yes', 'no', 'yes', 'no', 'yes', '', '', '', ''], 'what counts as a plain Yes or No');

console.log(fails ? `\n${fails} FAILED` : '\nALL AUTHORIZATION CHECKS PASSED');
process.exit(fails ? 1 : 0);
