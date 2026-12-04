// The rules behind test/ats2.mjs (SuccessFactors, Workable, Jobvite, Breezy, BambooHR, Recruitee, JazzHR …): what a
// box gets when its machine name says one thing and its label another, when one box asks for two things, when a
// list only says how a file is handed in, and when a tick-box list asks about tools rather than your past employers.
// Run: node test/unit/ats2.test.js
const { decide, profile } = require('./harness.js');
const M = globalThis.APMapper;
let fails = 0;
const eq = (got, want, msg) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) fails++; console.log(`${ok ? '  ✓' : '  ✗'} ${msg}${ok ? '' : ` — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`); };
const by = f => { const d = decide(f); return d ? d.by : null; };
const val = f => { const d = decide(f); return d ? d.value : null; };
const rule = f => M.ruleDecision({ kind: 'text', options: [], name: '', idAttr: '', placeholder: '', ...f }, profile);

console.log('— an upload field\'s machine name only names an upload field');
eq(by({ kind: 'textarea', label: 'Cover letter (Optional)', name: 'cover_letter', idAttr: 'cover_letter' }), 'rule:coverLetterText', 'a <textarea name="cover_letter"> (Workable) gets your letter\'s text, not Greenhouse\'s upload rule');
eq(by({ kind: 'textarea', label: 'Cover Letter', name: 'coverLetter', idAttr: 'jv-field-coverLetter' }), 'rule:coverLetterText', '…name="coverLetter" (Jobvite, Breezy) too');
eq(by({ kind: 'file', label: 'Cover Letter', name: 'cover_letter', idAttr: 'cover_letter' }), 'rule:coverLetterFile', 'the upload box of that name still gets the letter as a file');
eq(by({ kind: 'file', label: 'Resume', name: 'resume', idAttr: 'resume' }), 'rule:resumeFile', '…and a resume upload box your resume');

console.log('— the voluntary questions are lists: a typed box needs its own label to be one');
eq(by({ label: "Today's Date", name: 'disabilityDate', idAttr: 'jv-field-sigdate', placeholder: 'mm/dd/yyyy' }), 'std:today', 'the CC-305 form\'s "Today\'s Date" (name="disabilityDate") is today\'s date, not the disability question');
eq(rule({ label: 'Gender', name: 'eeoGender' }).key, 'gender', '"Gender" is still the gender question');
eq(rule({ kind: 'select', label: 'Your answer', name: 'veteranStatus', options: [{ text: 'Yes' }, { text: 'No' }] }).key, 'veteran', 'a list named only by its machine name is still read from it');

console.log('— one box, two things');
eq(val({ label: 'Major(s) and minor(s)' }), profile.minor ? `${profile.major}; minor in ${profile.minor}` : profile.major, '"Major(s) and minor(s)" gets your major (and minor when you have one)');
eq(rule({ label: 'Minor (if different from your major)' }).key, 'minor', '"Minor (if different from your major)" is still the minor');
eq((rule({ label: 'Do you have a major and a minor?', kind: 'select', options: [{ text: 'Yes' }, { text: 'No' }] }) || {}).key === 'majorMinor', false, 'a yes / no question about majors is not answered with your major');

console.log('— a big box that is only your summary');
eq(val({ kind: 'textarea', label: 'Summary (Optional)', name: 'summary' }), profile.summary || null, 'Workable\'s "Summary" box gets your summary');
eq(by({ kind: 'textarea', label: 'Summary of your thesis research', name: 'q1' }) === 'rule:summary', false, '"Summary of your thesis research" is not your profile summary');

console.log('— references and emergency contacts are never an essay to draft');
eq(M.isEssayField({ kind: 'textarea', label: 'References', name: 'references' }), false, 'a "References" box is not offered as an essay');
eq(M.isEssayField({ kind: 'textarea', label: 'Emergency contact', name: 'ec' }), false, '…nor an "Emergency contact" box');
eq(M.isEssayField({ kind: 'textarea', label: 'Why do you want to join us?', name: 'q2' }), true, 'a real essay still is one');

console.log('— "Resume: ( ) Upload ( ) Paste" is how the file is handed in');
eq(rule({ kind: 'radio', label: 'Resume *', options: [{ text: 'Upload Resume' }, { text: 'Paste Resume' }] }).key, 'uploadMode', 'JazzHR\'s Upload / Paste switch is recognised (and left as it is: your file is attached)');
eq(rule({ kind: 'radio', label: 'Resume *', options: [{ text: 'Upload Resume' }, { text: 'Paste Resume' }] }).value, null, '…with nothing to choose');

console.log('— a tick-box list of tools is about tools');
const tools = ['Python', 'Excel', 'Haskell'];
for (const t of tools) eq(by({ kind: 'checkbox', label: t, question: 'Which of these have you worked with? (select all that apply)', groupLabel: 'Which of these have you worked with? (select all that apply)' }), 'std:tech_checklist', `"Which of these have you worked with?" — ${t}: the tools-on-your-resume question, not "have you worked here before?"`);
eq(by({ kind: 'checkbox', label: 'Unity', question: 'Which game engines have you used?', groupLabel: 'Which game engines have you used?' }), 'std:tech_checklist', '"Which game engines have you used?" too');
eq(by({ kind: 'select', label: 'Have you worked with us before?', options: ['Yes', 'No'] }), 'std:prev_employed', '"Have you worked with us before?" is still the previous-employment question');

console.log(fails ? `\n${fails} FAILED` : '\nALL ATS2 RULE CHECKS PASSED');
process.exit(fails ? 1 : 0);
