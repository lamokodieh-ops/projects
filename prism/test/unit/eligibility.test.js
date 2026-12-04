globalThis.window = globalThis; require('../../lib/eligibility.js');
const E = globalThis.APElig;
const me = { gradYear: '2029', gradMonth: 'May', needSponsorship: 'yes', visaType: 'F-1', classYear: 'Sophomore' };
const cases = [
  ['Candidates must be graduating between December 2027 and June 2028.', 'ineligible'],
  ['Open to students graduating in 2029 or 2030.', 'eligible'],
  ['This program is designed for rising juniors.', 'eligible'],
  ['Applicants must be a U.S. citizen due to export controls.', 'ineligible'],
  ['We are unable to offer visa sponsorship for this role.', 'ineligible'],
  ['Candidates must be authorized to work in the US without the need for sponsorship now or in the future.', 'ineligible'],
  ['Pursuing a Bachelor\'s degree with an expected graduation date of December 2028 – June 2029.', 'eligible'],
  ['Class of 2028 students only.', 'ineligible'],
  ['We welcome freshmen and sophomores from all majors.', 'eligible'],
  ['Summer 2027 internship for undergraduates in computer science.', 'unclear'],
  ['Open to rising seniors graduating in 2028.', 'ineligible'],
  ['We sponsor visas for interns. Graduating 2029.', 'eligible'],
  ['Expected graduation in 2028 or later.', 'eligible'],
  ['Class of 2028, preferred.', 'unclear'],
  ['You will graduate between December 2027-June 2028', 'ineligible'],
  ['Currently pursuing a degree in Economics and expected to graduate by Summer 2028.', 'ineligible'],
  ['Ideal candidates will be in their penultimate year of their PhD studies.', 'ineligible'],
  // Google SWE Intern, Summer 2027 (anitab.org mirror, Nov 2026): penultimate year is a *preferred* qualification
  ['Minimum qualifications:\nCurrently pursuing a Bachelor\'s, Master\'s, or Dual degree program in Computer Science, or a related technical field.\nPreferred qualifications:\nCurrently in your penultimate year of study.\nJoin us for a 10–12 week Summer Internship Program starting in May/June 2027.', 'unclear'],
  ['Preferred: Currently in your penultimate year of study.', 'unclear'],
  ['Minimum qualifications:\nCurrently in your penultimate year of study.\nPreferred qualifications:\nExperience with Go.', 'ineligible'],
  ['Nice to have: you are a rising senior. Required: pursuing a bachelor\'s degree, graduating 2028 or later.', 'eligible'],
  // Solomon Partners 2027 IB Summer Analyst (Greenhouse, Nov 2026)
  ['Requirements:\nCurrently enrolled in an undergraduate degree program with an anticipated graduation date between December 2027 - June 2028\nDemonstrated academic excellence; GPA of 3.5 or higher\nU.S. citizen or permanent resident\nWill not require future sponsorship', 'ineligible'],
  ['Qualifications\n- Pursuing a bachelor\'s degree, graduating 2029\n- U.S. citizen or permanent resident\n- Strong Excel skills', 'ineligible'],
  // Citizens 2027 IB Summer Analyst (Nov 2026)
  ['Currently enrolled undergraduate student graduating Winter 2027 – Spring 2028. Must be a U.S. resident with permanent authorization to work in the United States. Visa sponsorship is not available for intern or full-time Analyst positions.', 'ineligible'],
  ['Must be a U.S. resident with permanent authorization to work in the United States. Graduating 2029.', 'ineligible'],
  // IMC Trading SWE Intern Summer 2027 (Nov 2026): window excludes 2029; sponsorship likely
  ['Current university student graduating between September 2027 - July 2028, pursuing a Computer Science, Engineering, or a related technology degree. Must be able to start internship on June 7, 2027.', 'ineligible'],
  // Databricks SWE Intern (2027 Start) - Winter (Nov 2026): window is fall 2027 / spring 2028
  ['You will graduate in fall 2027 or spring 2028 with a degree in Computer Science, Engineering, or related subject. This application is ONLY for Winter 2027 (January-April). If access to export-controlled technology or source code is required for performance of job duties, it is within Employer\'s discretion whether to apply for a U.S. government license for such positions.', 'ineligible'],
  // Morgan Stanley IM 2027 Sophomore Summer Analyst (Nov 2026)
  ['The program is designed for sophomore students who want early exposure to investment management. Be pursuing a Bachelor\'s degree. Have an expected graduation date between December 2028 and June 2029. This 10-week internship begins in June 2027.', 'eligible'],
  // GCM Grosvenor, Oct 2026 — missed before, so it was recommended by mistake
  ['This position is not eligible for employer visa sponsorship now or in the future (including, but not limited to, H-1B, TN, or other employment-based visas).', 'ineligible'],
  ['Applicants must be currently authorized to work in the United States without the need for employer sponsorship now or in the future.', 'ineligible'],
  ['Applicants requiring future sponsorship for continued work authorization (for example, following F-1 OPT/CPT, or J-1 status) are not eligible.', 'ineligible'],
  ['Pursuing B.S., preferably M.S. Work authorization: US citizen', 'ineligible'],
  ['Must be pursuing a bachelor’s degree. Clearance eligibility may be required depending on program.', 'ineligible'],
  ['Legally authorized to work in the United States now and in the future.', 'ineligible'],
  ['Authorized to work for any US employer, both now and in the future.', 'ineligible'],
  ['Candidates must have unrestricted work authorization in the United States.', 'ineligible'],
  ['Due to the nature of our work, U.S. citizenship or permanent residency is required.', 'ineligible'],
  ['Students must be in their first or second year of undergraduate study.', 'eligible'],
  ['Must be a current junior or senior.', 'ineligible'],
  ['Third or fourth year students only.', 'ineligible'],
  ['Rising juniors and seniors are encouraged to apply.', 'eligible'],
  ['Open to juniors, seniors and graduate students graduating in 2028 or 2029.', 'eligible'],
  // real postings, read Nov 2026
  ['Must be pursuing a Bachelor\'s degree in an applicable major and continuing that pursuit after the summer. Must be legally authorized to work in the United States. Must not require visa sponsorship or have work authorization based on OPT or CPT.', 'ineligible'],   // SEP
  ['You are pursuing a B.S. or M.S. Degree in Computer Science or equivalent and are graduating between Fall 2028 to Summer 2029. Applicants must be authorized to work in the U.S. to be considered for this position. F-1 students are eligible if they are using Curricular Practical Training (CPT). DoorDash does not support students on J-1 visas at this time.', 'eligible'],   // DoorDash (J-1 rule is not about F-1)
  ['Client service intern positions are entry-level roles intended for job seekers who are in their third year of a four-year degree program or fourth year of a five-year program at the time of application. PwC does not intend to hire experienced or entry level job seekers who will need, now or in the future, PwC sponsorship through the H-1B lottery.', 'ineligible'],   // PwC
  ['Are pursuing a degree in a technical or quantitative disciplines (all levels welcome, from bachelor\'s to doctorate) with approximately one year remaining in your programs.', 'ineligible'],   // Two Sigma QR
  ['Pursuing a bachelor\'s or master\'s degree in computer science, engineering, or another related field. Must graduate before Summer 2028.', 'ineligible'],   // Notion
  ['Currently pursuing a Bachelor\'s, Master\'s, or Dual degree program in Computer Science, or a related technical field. Currently in your penultimate year of study.', 'ineligible'],   // Google
  ['Coursework towards a Bachelor\'s, Master\'s, or PhD degree in a technical or quantitative field. The summer internship program lasts 10 weeks.', 'unclear'],   // Two Sigma SWE
  // and not a false alarm on benefits wording (Pure Storage)
  ['We offer flexible time off, wellness resources, and company-sponsored team events. Graduation in or after December 2027.', 'eligible'],
];
let fail = 0;
for (const [t, want] of cases) { const r = E.check(t, me, { title: 'Summer Analyst Intern' }); const ok = r.verdict === want; if (!ok) fail++; console.log(`${ok ? '✓' : '✗'} ${want.padEnd(10)} ${r.verdict.padEnd(10)} ${t.slice(0, 70)} ${r.reasons.join(' ')}`); }
const t2 = E.check('Great role', me, { title: 'PhD Quantitative Research Intern' }); if (t2.verdict !== 'ineligible') { fail++; console.log('✗ PhD title'); } else console.log('✓ PhD title ineligible');
// stale-term guard reads the posting's own term, not a passing mention of last year's cohort
{
  const meF1 = { gradYear: '2029', gradMonth: 'May', needSponsorship: 'yes', visaType: 'F-1' };
  const filler = 'We build robots for warehouses. '.repeat(30);
  const r1 = E.check(filler + 'Last year our interns shipped the Summer 2026 demo to customers. You will work on perception.', meF1, { title: 'Software Engineer Intern' });
  const ok1 = !r1.reasons.some(x => /term is over/.test(x)); if (!ok1) fail++; console.log(`${ok1 ? '✓' : '✗'} a passing mention of "Summer 2026" deep in a posting does not make it stale`, ok1 ? '' : JSON.stringify(r1.reasons));
  const r2 = E.check(filler + 'This Summer 2026 internship runs June to August.', meF1, { title: 'Software Engineer Intern' });
  const ok2 = r2.reasons.some(x => /Summer 2026 — that term is over/.test(x)); if (!ok2) fail++; console.log(`${ok2 ? '✓' : '✗'} "This Summer 2026 internship…" in the text marks it stale`, ok2 ? '' : JSON.stringify(r2.reasons));
  const r3 = E.check('Summer 2026 Software Engineering Internship\nAn 11-week paid learning experience.', meF1, { title: 'Software Engineering Intern' });
  const ok3 = r3.reasons.some(x => /term is over/.test(x)); if (!ok3) fail++; console.log(`${ok3 ? '✓' : '✗'} the posting header naming Summer 2026 marks it stale`);
}
// a posting for a term that is already over (T-Mobile "Summer 2026 Software Engineering Internship", still listed in Nov 2026)
const nov26 = new Date('2026-11-02');
for (const [str, want] of [['Summer 2026 Software Engineering Internship', 'Summer 2026'], ['Software Engineer Intern - Summer 2027', ''], ['Our Summer 2026 cohort built X. The Summer 2027 internship runs June–August 2027.', ''], ['XMLNAME 2026 Summer Corporate Intern', 'Summer 2026'], ['Spring 2026 Co-op', 'Spring 2026'], ['Winter 2027 intern', '']]) { const got = E.pastTerm(str, nov26); if (got !== want) { fail++; console.log('✗ pastTerm', str, got); } else console.log('✓ pastTerm', str.slice(0, 50), JSON.stringify(got)); }
for (const [l, want] of [[['New York, NY'], true], [['London, UK'], false], [['Remote in USA'], true], [['Amsterdam, Netherlands', 'Chicago, IL'], true], [['Toronto, ON, Canada'], false], [['South SF'], true], [['California'], true], [['Iowa'], true], [['Carlsbad, Ca'], true], [['Georgia'], true], [['Ontario, Canada'], false], [['Remote in Canada'], false], [['Abu Dhabi - United Arab Emirates'], false]]) { const got = E.usLocation(l); if (got !== want) { fail++; console.log('✗ location', l); } else console.log('✓ location', l.join(' / '), got); }
// application deadlines (read on Nov 4, 2026): only dates next to deadline words; no year = the next one to come
{
  const now = new Date(2026, 10, 4, 12).getTime();
  const D = [
    ['Application deadline: November 15, 2026', '2026-11-15'],
    ['Please apply by 11/15/2026.', '2026-11-15'],
    ['Applications close on 15 November 2026 at 23:59 GMT.', '2026-11-15'],
    ['Applications will be accepted until Dec. 1st at 11:59 PM ET.', '2026-12-01'],
    ['The deadline to apply is Friday, January 9th.', '2027-01-09'],
    ['Closing date: 30/11/2026', '2026-11-30'],
    ['Start date: June 1, 2027. You should graduate between December 2027 and June 2028.', null],
    ['Priority deadline: October 1, 2026; final deadline: November 30, 2026.', '2026-11-30'],
    ['Job Posting End Date: 2026-11-20', '2026-11-20'],
    ['The program runs June 8 – August 14, 2027. Applications are due by March 1.', '2027-03-01'],
    ['Deadline: 11/30', '2026-11-30'],
    ['Submit your application no later than 5pm on 12/01/26.', '2026-12-01'],
    ['Application deadline: September 15, 2026', '2026-09-15'],
    ['Minimum GPA 3.5. Applications are reviewed as they come in.', null],
    ['<p><strong>Deadline:</strong> Sunday, November&nbsp;30th, 2026</p>', '2026-11-30'],
    ['We review applications on a rolling basis and encourage you to apply early. Applications close January 15.', '2027-01-15'],
    ['Application window: October 1 – November 15, 2026.', '2026-11-15'],
    ['Applications accepted from Oct 1 through Nov 15.', '2026-11-15'],
    ['The deadline has been extended to December 1.', '2026-12-01'],
    ['Expected close date: 11/30/2026', '2026-11-30'],
    ['Last day to apply: November 15', '2026-11-15'],
    ['Apply by: 15-Nov-2026', '2026-11-15'],
    ['Applications close at 11:59 pm on 11/15/2026.', '2026-11-15'],
    ['Please submit by 11.15.2026.', '2026-11-15'],
    ['Application dates: 10/01/2026 - 11/20/2026', '2026-11-20'],
    ['You will submit weekly reports to your manager. The program begins June 1, 2027.', null]
  ];
  for (const [txt, want] of D) { const r = E.deadline(txt, now); const got = r && r.date ? r.date : null; if (got !== want) { fail++; console.log('✗ deadline', JSON.stringify(txt), got, '≠', want); } else console.log('✓ deadline', txt.slice(0, 60), '→', got); }
  const roll = E.deadline('Applications are reviewed on a rolling basis, so we encourage you to apply early.', now);
  if (!(roll && roll.rolling && !roll.ts)) { fail++; console.log('✗ rolling', roll); } else console.log('✓ rolling basis → rolling, no date');
  const filled = E.deadline('This posting will remain open until the position is filled.', now);
  if (!(filled && filled.rolling)) { fail++; console.log('✗ until filled', filled); } else console.log('✓ "until the position is filled" → rolling');
  const both = E.deadline('We review on a rolling basis. Application deadline: 12/5/2026.', now);
  if (!(both && both.rolling && both.date === '2026-12-05' && /deadline/i.test(both.text))) { fail++; console.log('✗ rolling + date', both); } else console.log('✓ rolling basis and a date: both kept, with the sentence');
  if (E.deadline('', now) !== null || E.deadline('Great team, great pay.', now) !== null) { fail++; console.log('✗ no deadline → null'); } else console.log('✓ no deadline → null');
}
{
  // Summer 2028 (Nov. 20, 2026): a May 2029 graduate is a rising senior that summer — "rising seniors" fits a 2028 role,
  // not a 2027 one
  const p28 = { gradYear: '2029', gradMonth: 'May', degree: 'Bachelor of Arts', targetTerm: 'Summer 2028' };
  const a = E.check('The 2028 Summer Analyst Program is open to rising seniors pursuing a bachelor\'s degree.', p28, { title: '2028 Investment Banking Summer Analyst' });
  if (a.verdict !== 'eligible') { fail++; console.log('✗ rising seniors, summer 2028:', a.verdict, a.reasons.join(' ')); } else console.log('✓ "rising seniors" fits a Summer 2028 role for a May 2029 graduate');
  const b = E.check('The Summer 2027 internship is open to rising seniors only.', p28, { title: 'Summer 2027 Analyst Intern' });
  if (b.verdict !== 'ineligible') { fail++; console.log('✗ rising seniors, summer 2027:', b.verdict); } else console.log('✓ …but not a Summer 2027 one');
}
if (fail) { console.log(fail + ' FAILED'); process.exit(1); } else console.log('ALL ELIGIBILITY CHECKS PASSED');
