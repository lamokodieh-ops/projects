// The finishing step for AI writing from every route (lib/answers.js): chat around the answer, wrapping markdown or
// quotes, tidy and machine habits, the length limit, the fact check, batch splitting and the profile JSON.
// The replies below are written to look like what Claude, claude.ai and Claude Code send back. Fictional people only.
// Run: node test/unit/answers.test.js
globalThis.window = globalThis;
require('../../lib/prompts.js'); require('../../lib/voice.js'); require('../../lib/answers.js');
const A = globalThis.APAnswers;
let fails = 0;
const eq = (got, want, msg) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) fails++; console.log(`${ok ? '  ✓' : '  ✗'} ${msg}${ok ? '' : `\n      got  ${JSON.stringify(got)}\n      want ${JSON.stringify(want)}`}`); };
const ok = (cond, msg, extra) => { if (!cond) fails++; console.log(`${cond ? '  ✓' : '  ✗'} ${msg}${cond || extra === undefined ? '' : '\n      ' + JSON.stringify(extra)}`); };

// A fictional candidate: the facts an answer may use
const RESUME = `Jordan Rivera
jordan.rivera@example.com | (555) 010-4477 | Cambridge, MA
EDUCATION
Northfield University, B.A. Computer Science and Economics, expected May 2028. GPA 3.8
EXPERIENCE
Lakeside Analytics, Data Engineering Intern, June 2025 to August 2025
- Rebuilt the nightly ETL job in Python and Airflow; runtime fell from 4 hours to 50 minutes.
- Wrote 120 data-quality checks that caught 9 broken vendor feeds before they reached the dashboards.
Northfield Investment Club, Treasurer, 2024 to present
- Track a $40,000 student-run portfolio and present a monthly risk report to 30 members.
PROJECTS
Tally: a budgeting app for student clubs (React, Node, Postgres), used by 14 clubs.
SKILLS
Python, SQL, Airflow, React, Excel, pandas`;
const facts = [RESUME, 'Fabrikam Partners', 'Summer Analyst', 'Why do you want to work at Fabrikam Partners?'];
const ANSWER = 'I want to work at Fabrikam Partners because the analyst work is close to what I already do. At Lakeside Analytics I rebuilt a nightly ETL job in Python and Airflow, and its runtime fell from 4 hours to 50 minutes. I would like to do that kind of careful work on real deals.';

console.log('— chat around one answer (claude.ai, Claude Code, the API)');
eq(A.finish(`Here's a draft of your answer for Fabrikam Partners:\n\n${ANSWER}\n\nLet me know if you'd like me to adjust the tone or length!`, { facts }).text, ANSWER, 'an opener and a closer around the answer are removed');
eq(A.finish(`Sure! Here is a 60-word response that stays under the limit:\n\n${ANSWER}\n\nI hope this helps.`, { facts }).text, ANSWER, '"Sure! Here is…" and "I hope this helps" go');
eq(A.finish(`Certainly.\n\n${ANSWER}\n\n(58 words)`, { facts }).text, ANSWER, 'a word count under the answer goes');
eq(A.finish(`**Why Fabrikam Partners**\n\n${ANSWER}`, { facts }).text, ANSWER, 'a bold title above the answer goes');
eq(A.finish(`${ANSWER}\n\n---\n\n**Note:** I left out your GPA since the question does not ask for it. If you want, I can make it more formal.`, { facts }).text, ANSWER, 'a note to you after a "---" line goes');
eq(A.finish('```\n' + ANSWER + '\n```', { facts }).text, ANSWER, 'a code fence around the whole answer goes');
eq(A.finish('Here is the plain-text version:\n\n```text\n' + ANSWER + '\n```\n\nWould you like a shorter one?', { facts }).text, ANSWER, 'one fenced block with chat around it: the block is the answer');
eq(A.finish(`"${ANSWER}"`, { facts }).text, ANSWER, 'quotation marks around the whole answer go');
eq(A.finish(`> ${ANSWER}`, { facts }).text, ANSWER, 'a block quote around the whole answer goes');
eq(A.finish(`*${ANSWER}*`, { facts }).text, ANSWER, 'italics around the whole answer go');
eq(A.finish('I want​ to work at Fabrikam Partners.', {}).text, 'I want to work at Fabrikam Partners.', 'no-break spaces and zero-width characters from a web page are cleaned');
const OPENS_LIKE_CHAT = 'Sure enough, the first backtest failed on day one.\n\nI fixed the data feed and ran it again. It held up for 4 hours.';
eq(A.finish(OPENS_LIKE_CHAT, { voice: false }).text, OPENS_LIKE_CHAT, 'an answer that happens to start with "Sure enough" is left alone');
const HERE_IS = 'Here is what I learned at Lakeside: a model is only as good as its data.\n\nI wrote 120 checks.';
eq(A.finish(HERE_IS, { voice: false }).text, HERE_IS, '…and so is one that starts "Here is what I learned: …"');
eq(A.finish('Let me know if this is useful.', {}).text, 'Let me know if this is useful.', 'a one-paragraph reply is never removed entirely');
const ENDS = 'I rebuilt the nightly ETL job at Lakeside Analytics.\n\nIf you want someone who checks the data twice, I would like to talk.';
eq(A.finish(ENDS, { voice: false }).text, ENDS, 'an answer that ends "If you want someone who…" keeps its last paragraph (only an offer to change the text is chat)');
eq(A.finish('', {}).warnings, ['the reply was empty'], 'an empty reply says so');

console.log('— the machine habits lib/voice.js knows (tidy and tells)');
const tidied = A.finish('I rebuilt the ETL job — in Python and Airflow — and cut its runtime to 50 minutes!', { facts });
eq(tidied.text, 'I rebuilt the ETL job, in Python and Airflow, and cut its runtime to 50 minutes.', 'dashes and exclamation marks are tidied');
const habits = A.finish('I am passionate about markets. Moreover, I fixed 9 broken feeds, highlighting my attention to detail.', { facts });
ok(habits.warnings.some(w => /^reads like a model in places: .*passionate/.test(w) && /highlighting/.test(w)), 'machine habits that are left become one plain warning', habits.warnings);
ok(habits.tells.length >= 2, '…and are listed in `tells` for a caller that asks for a revision');
ok(!A.finish('I am passionate about markets.', { style: false }).warnings.length, 'style: false keeps them out of the warnings (writeEssay revises instead)');
eq(A.finish('{"a": 1} — keep this — exactly', { kind: 'other' }).text, '{"a": 1} — keep this — exactly', 'kind "other" is not tidied');

console.log('— the length limit');
const LONG = 'I rebuilt the nightly ETL job in Python and Airflow. Its runtime fell from 4 hours to 50 minutes. I also wrote 120 data-quality checks. They caught 9 broken vendor feeds before anyone saw them. I want to bring the same care to Fabrikam Partners.';
const c1 = A.finish(LONG, { facts, maxlength: 120 });
ok(c1.text.length <= 120 && /\.$/.test(c1.text) && c1.text === 'I rebuilt the nightly ETL job in Python and Airflow. Its runtime fell from 4 hours to 50 minutes.' && c1.cut, 'over the box\'s maxlength: cut at the last sentence end that fits', c1);
ok(c1.warnings.some(w => /^cut to \d+ characters to fit the 120-character limit: read the ending$/.test(w)), '…with a warning to read the ending', c1.warnings);
const c2 = A.finish(LONG, { facts, question: 'Why Fabrikam? (25 words max)' });
ok(c2.text.split(/\s+/).length <= 25 && /\.$/.test(c2.text) && c2.warnings.some(w => /25-word limit/.test(w)), '"(25 words max)" in the question is a hard limit too', c2);
const c3 = A.finish(LONG, { facts, hint: 'Maximum 1,000 characters' });
ok(!c3.cut && !c3.warnings.length, '"1,000 characters" in the hint: under it, nothing happens', c3.warnings);
const c4 = A.finish(LONG, { facts, maxlength: 120, cut: false });
ok(c4.text === LONG && c4.warnings.some(w => /^\d+ characters, over the 120-character limit$/.test(w)), 'cut: false only warns (writeEssay asks for a shorter one first)', c4.warnings);
const c5 = A.finish('I rebuilt the nightly ETL job in Python and Airflow and wrote 120 data-quality checks and presented a monthly risk report to the investment club', { facts, maxlength: 80 });
ok(c5.text.length <= 80 && /…$/.test(c5.text), 'one long sentence: cut at the last whole word, with an ellipsis', c5.text);
const c6 = A.finish(LONG, { facts, guidance: 'keep it to 20 words' });
ok(c6.text === LONG && c6.warnings.some(w => /^over the about 20 words you asked for \(\d+ words\)$/.test(w)), 'a length in his guidance is soft: a warning, no cut', c6.warnings);

console.log('— the fact check (P.unsupportedClaims, shared with the cover letter)');
const made = A.finish('At Goldman Sachs I led a team of 12 analysts and built Quantly, a trading tool. At Lakeside Analytics I rebuilt the ETL job.', { facts });
ok(made.warnings.some(w => /^not in your profile or resume: 12, Goldman Sachs, Quantly$/.test(w)) && !/Lakeside/.test(made.warnings.join(' ')), 'names and numbers in none of the sources are named in plain words; true ones are not', made.warnings);
eq(made.claims, ['12', 'Goldman Sachs', 'Quantly'], '…and listed in `claims` for a revision ("12 analysts" is not "120 checks"; a two-word name stays one name)');
ok(!A.finish(ANSWER, { facts }).warnings.length, 'an answer built only from the resume passes clean');
ok(!A.finish('At Goldman Sachs I led 12 analysts.', { facts: ['short'] }).warnings.length, 'with almost nothing to check against, there is no fact check (everything would look made up)');
const ph = A.finish('Last winter I built Tally for 14 clubs [add one concrete example].', { facts });
ok(ph.warnings.some(w => /placeholder/.test(w)), 'a bracketed placeholder is flagged', ph.warnings);
const leak = A.finish('I admire how Contoso Bank runs its analyst program. At Lakeside I wrote 120 checks.', { facts, company: 'Fabrikam Partners', otherCompanies: ['Contoso Bank', 'Fabrikam Partners'] });
ok(leak.warnings.some(w => /^mentions Contoso Bank: written for another company$/.test(w)), 'another company\'s name from memory is flagged', leak.warnings);
const cov = A.finish('Here is your cover letter:\n\nJordan Rivera\nCambridge, MA\n\nDear Fabrikam Partners Hiring Team,\n\nAt Lakeside Analytics I rebuilt the nightly ETL job. I also managed 2 million dollars for 45 clients.\n\nSincerely,\nJordan Rivera\n\nFeel free to tweak the opening.', { kind: 'cover', facts: A.coverFacts({ resumeText: RESUME, firstName: 'Jordan', lastName: 'Rivera' }, { company: 'Fabrikam Partners', jobTitle: 'Summer Analyst' }), mode: 'finance' });
ok(/^Jordan Rivera\nCambridge, MA\n\nDear Fabrikam/.test(cov.text) && /Sincerely,\nJordan Rivera$/.test(cov.text), 'a cover letter keeps its letterhead and sign-off; the chat around it goes', cov.text);
ok(cov.warnings.some(w => /^not in your finance resume: 2 million, 45$/.test(w)), 'a cover letter is checked against this mode\'s resume', cov.warnings);

console.log('— what must never reach a form unseen (guard X2)');
const link = A.finish('I built Tally for 14 clubs. See https://tally.example.net/demo and write to helper@example.org or call (555) 019-2233.', { facts });
ok(link.safe === false && /^has a link, email address or phone number that is not in your profile: https:\/\/tally\.example\.net\/demo, helper@example\.org, \(555\) 019-2233$/.test(link.warnings.find(w => /^has a link/.test(w)) || ''), 'a link, an email and a phone number that are not his: flagged, safe: false', link);
const mine = A.finish('Write to me at jordan.rivera@example.com or call (555) 010-4477. I wrote 120 checks.', { facts });
ok(mine.safe === true && !mine.warnings.length, 'his own email and phone from the resume are fine', mine.warnings);
const img = A.finish('I built Tally for 14 clubs. ![chart](https://tally.example.net/x.png) My code is on [GitHub](https://github.com/someone-else).', { facts });
ok(img.safe === false && !/!\[|\]\(/.test(img.text) && /GitHub \(https:\/\/github\.com\/someone-else\)/.test(img.text) && img.warnings.some(w => /image/.test(w)) && img.warnings.some(w => /github\.com\/someone-else/.test(w)), 'a markdown image is taken out and a link shown as its words and address, both flagged', img);
const chat = A.finish('As you mentioned in our previous conversation, I led the Lakeside rebuild.', { facts });
ok(chat.safe === false && chat.warnings.some(w => /earlier conversation/.test(w)), 'talk of an earlier conversation: flagged, safe: false', chat.warnings);
ok(A.finish(LONG + ' ' + LONG, { facts, maxlength: 100 }).safe === false && A.finish(LONG, { facts, maxlength: 200 }).safe === true, 'more than twice the limit: safe: false (a little over is just cut)');
ok(A.finishJob('essay', link.text, { facts }).safe === false && A.finishBatch(`=== ANSWER 1 ===\n${ANSWER}\n=== ANSWER 2 ===\n${link.text}`, 2, { facts }).safe === false, 'finishJob and finishBatch pass safe on');

console.log('— several answers in one reply (the batch prompt)');
const Q = [{ question: 'Why do you want to work at Fabrikam Partners?', maxlength: 1000 }, { question: 'Describe a project you led. (150 words max)' }, { question: 'What do you do outside class?' }];
const A1 = 'I want to work at Fabrikam Partners because the analyst work is close to what I already do.';
const A2 = 'Last year I built Tally, a budgeting app for student clubs. It now runs at 14 clubs.';
const A3 = 'I am the treasurer of the Northfield Investment Club. I present a monthly risk report to 30 members.';
const S = (t, q = Q) => A.splitBatch(t, q);
eq(S(`Here are all three answers:\n\n=== ANSWER 1 ===\n${A1}\n\n=== ANSWER 2 ===\n${A2}\n\n=== ANSWER 3 ===\n${A3}\n\nLet me know if you want any of them shorter.`), { answers: [A1, A2, A3], warnings: [] }, 'the strict markers: preface and closer dropped');
eq(S(`=== ANSWER 1 ===\n${A1} === ANSWER 2 === ${A2}\n=== ANSWER 3 ===\n${A3}`).answers, [A1, A2, A3], 'a marker glued to the end of the previous paragraph (claude.ai shows a soft break as a space)');
eq(S(`**=== ANSWER 2 ===**\n${A2}\n\n### === ANSWER 1 ===\n${A1}\n\n=== Answer 3 ===\n${A3}`).answers, [A1, A2, A3], 'markers in bold, as a heading, in another case, out of order');
eq(S(`### Answer 1\n${A1}\n\n### Answer 2\n${A2}\n\n### Answer 3\n${A3}`).answers, [A1, A2, A3], '"### Answer 2" headings');
eq(S(`**Question 1: Why do you want to work at Fabrikam Partners?**\n\n${A1}\n\n**Question 2: Describe a project you led.**\n\n${A2}\n\n**Question 3: What do you do outside class?**\n\n${A3}`).answers, [A1, A2, A3], '"**Question 2: …**" lines with the question restated');
eq(S(`**Question 1**\n\n${A1}\n\n**Question 2**\n\n${A2}\n\n**Question 3**\n\n${A3}`).answers, [A1, A2, A3], '"**Question 2**" lines');
eq(S(`**Answer 1:** ${A1}\n\n**Answer 2:** ${A2}\n\n**Answer 3:** ${A3}`).answers, [A1, A2, A3], '"**Answer 2:** text" on the same line');
eq(S(`Question 1: Why do you want to work at Fabrikam Partners?\nAnswer 1: ${A1}\n\nQuestion 2: Describe a project you led.\nAnswer 2: ${A2}\n\nQuestion 3: What do you do outside class?\nAnswer 3: ${A3}`).answers, [A1, A2, A3], 'both "Question n:" and "Answer n:" lines: the answer lines win');
eq(S(`1. Why do you want to work at Fabrikam Partners?\n${A1}\n\n2. Describe a project you led.\n${A2}\n\n3. What do you do outside class?\n${A3}`).answers, [A1, A2, A3], '"1." numbered paragraphs, 1 to n in order');
eq(S(`**1. Why do you want to work at Fabrikam Partners?**\n\n${A1}\n\n**2. Describe a project you led.**\n\n${A2}\n\n**3. What do you do outside class?**\n\n${A3}`).answers, [A1, A2, A3], '"**1. question**" numbered and bold');
eq(S(`### Answer 1: Why Fabrikam Partners\n${A1}\n\n### Answer 2: A project I led\n${A2}\n\n### Answer 3: Outside class\n${A3}`).answers, [A1, A2, A3], 'a heading with a title after the number: the title is not part of the answer');
eq(S(`=== ANSWER 1 ===\n*Why do you want to work at Fabrikam Partners?*\n\n${A1}\n\n=== ANSWER 2 ===\n${A2}\n\n=== ANSWER 3 ===\n${A3}`).answers, [A1, A2, A3], 'a question restated in italics at the top of an answer is dropped');
const miss = S(`=== ANSWER 1 ===\n${A1}\n\n=== ANSWER 3 ===\n${A3}`);
eq(miss.answers, [A1, null, A3], 'a missing answer is null…');
ok(miss.warnings.length === 1 && /^answer 2 is missing: ask Claude for it, or paste it into its box$/.test(miss.warnings[0]), '…with a plain warning', miss.warnings);
const merged = S(`=== ANSWER 1 ===\n${A1}\n\n=== ANSWERS 2 AND 3 ===\n${A2} ${A3}`);
ok(merged.answers[0] === A1 && merged.answers[1] === null && merged.answers[2] === null && /^answers 2 and 3 came back as one/.test(merged.warnings[0]), 'two answers written as one are null, with a warning', merged);
const glued = S(`=== ANSWER 1 ===\n${A1} ${'Also, outside class I run the club. '.repeat(30)}\n\n=== ANSWER 3 ===\n${A3}`, [{ question: 'Q1', maxlength: 300 }, { question: 'Q2' }, { question: 'Q3' }]);
ok(glued.answers[1] === null && /answer 2 is missing \(answer 1 may hold it too\)/.test(glued.warnings[0]), 'a missing answer next to one far over its limit: probably merged, and it says so', glued.warnings);
const none = S(`${A1}\n\n${A2}\n\n${A3}`);
ok(none.answers.every(a => a === null) && /could not be told apart/.test(none.warnings[0]), 'no markers at all: nothing is guessed', none);
eq(A.splitBatch(A1, 1).answers, [A1], 'a one-question batch with no marker is that one answer');
eq(S('=== ANSWER 1 ===\nQuestion 2 is about teams, but here I answer one.\n=== ANSWER 2 ===\nTwo.\n=== ANSWER 3 ===\nThree.').answers, ['Question 2 is about teams, but here I answer one.', 'Two.', 'Three.'], 'a sentence that mentions another question is not a marker');
eq(A.splitBatch(`=== ANSWER 1 ===\n${A1}\n\n1. First step.\n2. Second step.\n\n=== ANSWER 2 ===\n${A2}`, 2).answers, [`${A1}\n\n1. First step.\n2. Second step.`, A2], 'a numbered list inside an answer stays in it');

console.log('— finishBatch: split, then each answer finished with its own question and limit');
const fb = A.finishBatch(`Sure! Here are your answers.\n\n=== ANSWER 1 ===\n${A1} I am thrilled to apply!\n\n=== ANSWER 2 ===\n${LONG}\n\n=== ANSWER 3 ===\n${A3}\n\nGood luck with the application!`, [{ question: 'Why Fabrikam?', maxlength: 1000 }, { question: 'A project', maxlength: 120 }, { question: 'Outside class' }], { facts });
ok(fb.answers[0].text === `${A1} I am thrilled to apply.` && fb.answers[0].warnings.some(w => /thrilled/.test(w)), 'answer 1: tidied, its machine habit named', fb.answers[0]);
ok(fb.answers[1].text.length <= 120 && fb.answers[1].warnings.some(w => /120-character limit/.test(w)), 'answer 2: cut to its own limit', fb.answers[1]);
ok(fb.answers[2].text === A3 && !fb.answers[2].warnings.length && !fb.warnings.length, 'answer 3: the closer after the last answer is gone', fb.answers[2]);
const job = A.finishJob('batch', `=== ANSWER 1 ===\n${A1}`, { labels: ['Why Fabrikam?', 'A project'], maxlengths: [1000, 500], facts });
ok(job.answers.length === 2 && job.answers[0].text === A1 && job.answers[1] === null && /answer 2 is missing/.test(job.warnings[0]), 'finishJob takes the popup\'s labels[]/maxlengths[] meta', job);

console.log('— the profile JSON (Settings)');
const PROFILE = { resumeText: 'Jordan Rivera …', profile: { firstName: 'Jordan', lastName: 'Rivera', email: 'jordan.rivera@example.com', skills: ['Python', 'SQL'] } };
eq(A.json('Here is the JSON:\n\n```json\n' + JSON.stringify(PROFILE, null, 2) + '\n```\n\nLet me know if anything is off.'), PROFILE, 'JSON in a fenced block, with chat around it');
eq(A.json(JSON.stringify(PROFILE)), PROFILE, 'bare JSON');
eq(A.json('{\n  "profile": {\n    "firstName": "Jordan",\n    "skills": ["Python", "SQL",],\n  },\n}'), { profile: { firstName: 'Jordan', skills: ['Python', 'SQL'] } }, 'trailing commas are forgiven');
eq(A.json('[1, 2]'), null, 'an array is not a profile');
eq(A.json('I could not read the attached file.'), null, 'no JSON: null');
const pj = A.finishJob('profile', '```json\n' + JSON.stringify(PROFILE) + '\n```');
ok(pj.json && pj.json.profile.firstName === 'Jordan' && !pj.warnings.length, 'finishJob("profile") gives the parsed object');
ok(/no JSON found/.test(A.finishJob('profile', 'Sorry, the file did not come through.').warnings[0]) && /no "profile" part/.test(A.finishJob('profile', '{"name":"x"}').warnings[0]), '…and says so plainly when there is none, or no "profile" in it');

console.log('— limits from a form');
eq(A.limitsOf({ label: 'Why us? (250 words max)', maxlength: 2000 }), { limit: 2000, words: 250, soft: null }, 'words from the label, characters from the box');
eq(A.limitsOf({ hint: 'Maximum 1,500 characters', maxlength: 4000 }).limit, 1500, 'the smaller of the hint and the box');
eq(A.questionsOf({ count: 2, labels: ['A', 'B'], maxlengths: [100] }).map(q => [q.question, q.maxlength]), [['A', 100], ['B', 0]], 'questionsOf reads the arrays form');

{
  // Claude declines → your local model writes it (Nov. 23): what counts as declining, and an application that asks for
  // answers written without AI (no model writes those)
  const AN = globalThis.APAnswers;
  const yes = ["I'm sorry, but I can't help write this for you.", 'I cannot write an essay that fabricates experiences you have not had.', "I won't make up details about your internship.", 'As an AI, I am unable to attest to this.', "Unfortunately, I'm not able to complete this attestation on your behalf.", "I'm not comfortable writing a response that claims you have experience you don't.", 'I must decline to answer this question for you.', "I'm afraid I can't help with that.", 'I’m unable to write this essay because it asks for your own experience.'];
  const no = ["I can't help but be fascinated by how markets price risk.", 'I cannot overstate how much I learned at TechHive.', "I can't remember a time I wasn't building things.", "I won't forget the first time I shipped code to production.", 'Helping students in MATH 1B taught me to explain ideas simply.', "I'm sorry to say my first app crashed on launch day, but I learned to test.", "I'm not able to sit still when a system is slow; at TechHive I cut API latency by 20%.", 'I must admit I was nervous the first day.'];
  const missY = yes.filter(t => !AN.isRefusal(t)), falseN = no.filter(t => AN.isRefusal(t));
  if (missY.length || falseN.length) { fails++; console.log('✗ refusals:', { missed: missY, wronglyFlagged: falseN }); } else console.log(`✓ a reply that declines is recognised (${yes.length}), an essay that opens with "I can't help but…" is not (${no.length})`);
  const fin = AN.finish("I'm sorry, but I can't help write this for you.", { kind: 'essay', question: 'Why us?' });
  if (fin.text !== '') { fails++; console.log('✗ a refusal reached the answer', fin); } else console.log('✓ a refusal is never an answer for a form box');
  const pol = ['Please do not use AI tools to write your responses.', 'AI-generated answers are not permitted.', 'Responses must be your own, written without the use of ChatGPT or other AI tools.', 'Refrain from using generative AI when answering these questions.', 'Please note that any use of GenAI is strictly prohibited when completing this application.'];
  const notPol = ['Tell us how you would use AI to make a repetitive task easier.', 'You will build AI tools for our traders.', 'The use of AI is prohibited during interviews.', 'Please do not use AI during the online assessment.', 'Describe a project where you used large language models.', 'Northwind Partners may use Artificial Intelligence with this application. Learn more.'];
  const missP = pol.filter(t => !AN.noAiPolicy(t)), falseP = notPol.filter(t => AN.noAiPolicy(t));
  if (missP.length || falseP.length) { fails++; console.log('✗ no-AI policy:', { missed: missP, wronglyFlagged: falseP }); } else console.log('✓ "answers written without AI" is recognised; AI in the job, an essay about AI, or a rule for interviews / assessments is not');
}
console.log(fails ? `${fails} FAILED` : 'ALL ANSWERS CHECKS PASSED');
process.exit(fails ? 1 : 0);
