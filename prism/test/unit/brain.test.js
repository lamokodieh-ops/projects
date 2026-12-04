/* Brain: memory of answers, letters and companies. Run: node test/unit/brain.test.js */
globalThis.window = globalThis;
const root = require('path').resolve(__dirname, '..', '..') + '/';
require(root + 'lib/util.js'); require(root + 'lib/brain.js');
const B = globalThis.APBrain;
let fail = 0;
const check = (ok, what, extra) => { if (!ok) fail++; console.log(`${ok ? '✓' : '✗'} ${what}${ok || extra == null ? '' : ' — ' + JSON.stringify(extra)}`); };

let b = B.empty();
const hp = 'I\'m most excited to work on the infrastructure that makes AI models useful in real products. I built Cortex, a RAG study assistant with FAISS retrieval and SSE streaming. On the AML Platform team at HP IQ I would learn how inference is profiled.';
const generic = 'I am most excited to build systems other engineers rely on. At TechHive I developed C# and ASP.NET Core backend features that improved API performance by 20%, and in Cortex I built a deterministic mock mode so the whole pipeline can be demoed end to end.';
B.remember(b, { type: 'essay', company: 'HP IQ', title: 'Software Engineering Intern, AML Platform (Summer 2027)', question: 'What are you most excited to work on in your next internship? *', text: hp, mode: 'tech', source: 'ai', model: 'claude' });
B.remember(b, { type: 'essay', company: 'Sonos', title: 'Software Engineer Intern', question: 'What are you most excited to work on in your next internship? (200 words max)', text: generic, mode: 'tech', source: 'you' });
B.remember(b, { type: 'essay', company: 'HP IQ', title: 'Software Engineering Intern, AML Platform (Summer 2027)', question: 'Why HP IQ?*', text: 'HP IQ is building AI that runs on devices people use every day, and that is the kind of applied AI work I want to do. My experience spans backend APIs in C# at TechHive and a full-stack RAG app.', mode: 'tech', source: 'ai', approved: true });
B.remember(b, { type: 'cover', company: 'HP IQ', title: 'Software Engineering Intern, Connectivity (Summer 2027)', text: 'Jordan Ellis-Marlowe\n\nDear HP IQ Hiring Team,\n\nHP IQ builds on-device AI and I build software end to end. '.padEnd(600, 'x'), mode: 'tech', source: 'ai' });

// keys
check(B.qKey('Why HP IQ?*', 'HP IQ') === B.qKey('Why Sonos?', 'Sonos'), 'question key ignores the company name', [B.qKey('Why HP IQ?*', 'HP IQ'), B.qKey('Why Sonos?', 'Sonos')]);
check(B.qKey('What are you most excited to work on in your next internship? *') === B.qKey('What are you most excited to work on in your next internship? (200 words max)'), 'question key ignores length limits and stars');
check(B.companyKey('HP IQ') === B.companyKey('HP IQ, Inc.'), 'company key ignores Inc.');

// exact reuse: same question, same company
let d = B.decide(b, { question: 'What are you most excited to work on in your next internship?*', company: 'HP IQ', mode: 'tech' });
check(d.reuse === 'exact' && d.item.text === hp, 'same question at the same company → exact reuse', d.reuse);
// same question at a new company: the HP text names HP IQ, the Sonos text (yours, no company names) is reusable
d = B.decide(b, { question: 'What are you most excited to work on this summer? *', company: 'Datadog', mode: 'tech' });
check(d.reuse === 'adapt' && d.item.company === 'Sonos', 'near-identical question elsewhere → adapt from the company-free answer', { reuse: d.reuse, from: d.item && d.item.company, score: d.score });
// "Why X?" at a new company: the only answer names HP IQ → no reuse, but it is offered as prior material
d = B.decide(b, { question: 'Why Datadog?', company: 'Datadog', mode: 'tech' });
check(d.reuse === null && d.prior.length === 1 && d.prior[0].company === 'HP IQ', '"Why <company>?" answers that name the company are prior material only', { reuse: d.reuse, prior: d.prior.length });
// a finance answer is not reused for a tech question
check(B.decide(b, { question: 'Why HP IQ?', company: 'HP IQ', mode: 'finance' }).reuse === null, 'answers written for another mode are not reused');
// an unrelated question
check(B.decide(b, { question: 'Describe a time you resolved a conflict on a team.', company: 'HP IQ', mode: 'tech' }).reuse === null, 'unrelated question → nothing reused');
// blocked items are never reused
B.update(b, b.items.find(x => x.company === 'Sonos').id, { block: true });
check(B.decide(b, { question: 'What are you most excited to work on this summer?', company: 'Datadog', mode: 'tech' }).reuse === null, '"Don\'t reuse" is respected');
B.update(b, b.items.find(x => x.company === 'Sonos').id, { block: false });

// your edit of an AI draft replaces it (same slot)
const edited = hp.replace('I would learn', 'I want to learn');
B.remember(b, { type: 'essay', company: 'HP IQ', question: 'What are you most excited to work on in your next internship? *', text: edited, mode: 'tech', source: 'you' });
const slot = b.items.filter(x => x.company === 'HP IQ' && /excited/.test(x.question));
check(slot.length === 1 && slot[0].source === 'you' && slot[0].text === edited && slot[0].edited, 'your edited version replaces the AI draft for that question');
// identical text saved twice is one memory
const n0 = b.items.length; B.remember(b, { type: 'essay', company: 'HP IQ', question: 'What are you most excited to work on in your next internship? *', text: edited, mode: 'tech', source: 'you' });
check(b.items.length === n0, 'duplicate text is not stored twice');

// companies: about lines + facts from a posting
B.rememberCompany(b, { company: 'Datadog', url: 'https://careers.datadoghq.com/detail/123/', title: 'Software Engineer Intern', description: 'Who We Are: Datadog is the monitoring and security platform for cloud applications. Founded in 2010, we have 5,000+ employees and are headquartered in New York. About the role: you will build pipelines. Requirements: Python.' });
const dd = b.companies[B.companyKey('Datadog')];
check(dd && /monitoring and security platform/.test(dd.about) && dd.facts.some(f => /founded in 2010/i.test(f)) && dd.facts.some(f => /5,000\+ employees/i.test(f)), 'company memory keeps the about line and facts', dd && { about: dd.about.slice(0, 60), facts: dd.facts });

// prompt material
const pm = B.forPrompt(b, { company: 'HP IQ', question: 'Why do you want to join HP IQ?', mode: 'tech' });
check(/ALREADY SENT TO HP IQ/.test(pm) && /Cover letter/.test(pm) && /Q: Why HP IQ/.test(pm), 'prompt block lists what was already sent to this company');
const pm2 = B.forPrompt(b, { company: 'Datadog', question: 'What are you most excited to work on this summer?', mode: 'tech' });
check(/ABOUT DATADOG/.test(pm2) && /EARLIER ANSWERS TO SIMILAR QUESTIONS/.test(pm2) && /\(Sonos\)/.test(pm2), 'prompt block has company facts + similar earlier answers', pm2.slice(0, 200));
check(B.forPrompt(b, { company: 'Datadog', mode: 'tech', type: 'cover' }).includes('MOST RECENT COVER LETTER'), 'cover prompt gets your most recent letter as a voice reference');

// compact list for the content script → exact reuse without AI
const list = B.compact(b, { mode: 'tech' });
const dc = B.decideCompact(list, { question: 'Why HP IQ?', company: 'HP IQ', mode: 'tech' });
check(dc.reuse === 'exact' && /on devices people use every day/.test(dc.item.text), 'content script can fill a known essay from the compact list');
check(B.decideCompact(list, { question: 'Why Sonos?', company: 'Sonos', mode: 'tech' }).reuse === null, 'compact: an answer that names HP IQ is not reused for Sonos');

// search + stats + touch
check(B.search(b, 'excited hp').length === 1, 'search matches across company and question');
B.touch(b, slot[0].id);
const st = B.stats(b);
check(st.items === 4 && st.reused === 1 && st.yours === 2 && st.companies === 3, 'stats', st);

// rebuild from the other stores
let b2 = B.rebuild(B.empty(), { tracker: [{ company: 'MongoDB', title: 'SWE Intern', url: 'https://mongodb.com/careers/1', status: 'Applied', description: 'About us: MongoDB is the developer data platform. '.padEnd(300, 'y') }], resumeVersions: [{ type: 'cover', status: 'ready', company: 'MongoDB', title: 'SWE Intern', text: 'Dear MongoDB team, '.padEnd(500, 'z'), mode: 'tech', createdAt: 1 }], learned: { 'tech:why us': { label: 'Why us', value: 'A long answer '.repeat(30), mode: 'tech', ts: 2 } } });
check(b2.items.length === 2 && b2.companies[B.companyKey('MongoDB')].applied === 1, 'rebuild indexes letters, long learned answers and applications', { n: b2.items.length });

// compact list for a page: only what could be reused there (this company's answers + company-free ones)
{
  const forDatadog = B.compact(b, { mode: 'tech', company: 'Datadog' });
  const forHp = B.compact(b, { mode: 'tech', company: 'HP IQ' });
  check(!forDatadog.some(x => /HP IQ/.test(x.text)) && forDatadog.some(x => x.company === 'Sonos'), 'compact for Datadog: no answers that name HP IQ; the company-free Sonos answer is there', forDatadog.map(x => x.company + ': ' + x.text.slice(0, 30)));
  check(forHp.some(x => x.company === 'HP IQ' && /HP IQ/.test(x.text)), 'compact for HP IQ: its own answers (which name it) are there', forHp.map(x => x.company));
  check(B.compact(b, { mode: 'tech' }).length >= forDatadog.length, 'without a company the full list is sent (as before)');
}
// drafts nobody approved (2.30): an automatic essay from the local model, or a draft left in the popup, is never placed on
// a page from memory, never listed as already sent, and never reused for an automatic answer; once you insert it, it is
{
  const bv = B.empty();
  const q = 'Tell us one thing that is not on your resume that you are proud of.';
  B.remember(bv, { type: 'essay', company: 'Palantir Technologies', question: q, text: 'I am proud of the time I spent volunteering with a local group to set up a program for students in my town.', mode: 'tech', source: 'ai', model: 'ollama/llama3.2' });
  check(!B.compact(bv, { mode: 'tech', company: 'Palantir Technologies' }).length, 'an AI draft nobody approved is not in the list the page fills from');
  check(!B.decide(bv, { question: q, company: 'Palantir Technologies', mode: 'tech', vettedOnly: true }).reuse, '…nor reused for an automatic answer');
  check(!/ALREADY SENT/.test(B.forPrompt(bv, { company: 'Palantir Technologies', question: 'Why Palantir?', mode: 'tech' })), '…nor shown to the AI as already sent');
  B.remember(bv, { type: 'essay', company: 'Palantir Technologies', question: q, text: 'I am proud of the time I spent volunteering with a local group to set up a program for students in my town.', mode: 'tech', source: 'ai', approved: true });
  check(B.compact(bv, { mode: 'tech', company: 'Palantir Technologies' }).length === 1 && B.decide(bv, { question: q, company: 'Palantir Technologies', mode: 'tech', vettedOnly: true }).reuse === 'exact', 'once you insert it into a form it is yours to reuse');
  check(typeof B.vetted === 'function' && B.vetted({ source: 'you' }) && !B.vetted({ source: 'ai' }), 'vetted() is exported for the clean-up');
}
if (fail) { console.log(fail + ' FAILED'); process.exit(1); } else console.log('ALL BRAIN CHECKS PASSED');
