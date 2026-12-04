/* Job matches: one posting under many links / titles is recognised as one, so what you already applied to is never
   opened again. Run: node test/unit/jobs.test.js */
globalThis.window = globalThis;
const root = require('path').resolve(__dirname, '..', '..') + '/';
require(root + 'lib/util.js'); require(root + 'lib/eligibility.js'); require(root + 'lib/jobs.js');
const J = globalThis.APJobs;
let fail = 0;
const check = (ok, what, extra) => { if (!ok) fail++; console.log(`${ok ? '✓' : '✗'} ${what}${ok || extra == null ? '' : ' — ' + JSON.stringify(extra)}`); };

// posting ids
const same = [
  ['https://job-boards.greenhouse.io/hpiq/jobs/6114781004', 'https://job-boards.greenhouse.io/hpiq/jobs/6114781004?gh_src=simplify#application'],
  ['https://boards.greenhouse.io/embed/job_app?for=cloudflare&token=5678901', 'https://job-boards.greenhouse.io/cloudflare/jobs/5678901'],
  ['https://salesforce.wd12.myworkdayjobs.com/Futureforce_Internships/job/California---San-Francisco/Summer-2027-Intern---Software-Engineer_JR340771', 'https://salesforce.wd12.myworkdayjobs.com/en-US/External_Career_Site/job/California---San-Francisco/Summer-2027-Intern---Software-Engineer_JR340771-1'],
  ['https://jobs.lever.co/palantir/ac0dc094-2480-43c2-8495-26ade227ff4f/apply', 'https://jobs.lever.co/palantir/ac0dc094-2480-43c2-8495-26ade227ff4f'],
  ['https://jobs.ashbyhq.com/ramp/1b0a6c6b-3a6c-4b6e-9a4e-0c0f5b1d2e3f/application', 'https://jobs.ashbyhq.com/ramp/1b0a6c6b-3a6c-4b6e-9a4e-0c0f5b1d2e3f'],
  ['https://www.linkedin.com/jobs/view/software-intern-at-x-4312345678/', 'https://www.linkedin.com/jobs/search/?currentJobId=4312345678&f=x'],
  ['https://jobs.smartrecruiters.com/Visa/744000012345678-software-engineer-intern', 'https://jobs.smartrecruiters.com/Visa/744000012345678'],
  ['https://visa.wd1.myworkdayjobs.com/en-US/Jobs/job/Austin-TX/Software-Engineer-Intern---Sophomore_REF12345', 'https://visa.wd1.myworkdayjobs.com/Jobs/job/Austin-TX/Software-Engineer-Intern---Sophomore_REF12345-2'],
  ['https://visa.wd5.myworkdayjobs.com/Visa/job/US---Foster-City-CA/Data-Science-Intern--Data-and-AI-Team---Summer-2027_REF089883W-1', 'https://visa.wd5.myworkdayjobs.com/Visa_Early_Careers/job/US---Foster-City-CA/Data-Science-Intern--Data-and-AI-Team---Summer-2027_REF089883W']
];
for (const [a, b] of same) check(J.postingId(a) && J.postingId(a) === J.postingId(b), `same posting: ${J.postingId(a)}`, [J.postingId(a), J.postingId(b)]);
check(J.postingId('https://job-boards.greenhouse.io/hpiq/jobs/6114781004') !== J.postingId('https://job-boards.greenhouse.io/hpiq/jobs/6176783004'), 'different Greenhouse jobs differ');
check(J.postingId('https://www.example.com/careers') === '', 'unknown site → no id (falls back to the URL)');

// roles
check(J.roleSim('Software Engineer Intern - AML Platform', 'Software Engineering Intern, AML Platform (Summer 2027)') >= 0.8, 'same role, Simplify title vs page title');
check(J.roleSim('Software Engineer Intern', 'Software Engineering Intern - Summer 2027') >= 0.8, 'same role with a season suffix');
check(J.roleSim('Software Engineer Intern - Connectivity', 'Software Engineer Intern - AML Platform') < 0.8, 'different teams are different roles', J.roleSim('Software Engineer Intern - Connectivity', 'Software Engineer Intern - AML Platform'));
check(J.roleSim('Quantitative Trading Intern', 'Software Engineer Intern') < 0.3, 'unrelated roles');
check(J.companyKey('HP IQ') === J.companyKey('HP IQ, Inc.') && J.companyKey('Jane Street') === J.companyKey('Jane Street Group'), 'company key ignores suffixes');

// tracked index: applied via the page (page title + apply URL) vs the Simplify listing (list title + posting URL)
const tracker = [
  { id: 't1', company: 'HP IQ', title: 'Software Engineering Intern, AML Platform (Summer 2027)', url: 'https://job-boards.greenhouse.io/hpiq/jobs/6114781004#app', urls: [], status: 'Applied' },
  { id: 't2', company: 'Visa', title: 'Software Engineer Intern – Sophomore', url: '', urls: [], status: 'Applied' },
  { id: 't3', company: 'Datadog', title: 'Software Engineer Intern', url: 'https://careers.datadoghq.com/detail/1', urls: [], status: 'Saved' }
];
const idx = J.trackedIndex(tracker);
const hpAml = { company: 'HP IQ', title: 'Software Engineer Intern - AML Platform', url: 'https://job-boards.greenhouse.io/hpiq/jobs/6114781004', locations: ['San Francisco, CA'], category: 'Software', sponsorship: 'Other', terms: ['Summer 2028'], degrees: [], source: 'simplify', posted: Date.now() };
const hpConn = { ...hpAml, title: 'Software Engineer Intern - Connectivity', url: 'https://job-boards.greenhouse.io/hpiq/jobs/6176783004' };
const visa = { ...hpAml, company: 'Visa', title: 'Software Engineer Intern, Sophomore (Summer 2027)', url: 'https://visa.wd1.myworkdayjobs.com/Jobs/job/Austin-TX/x_REF1' };
const dd = { ...hpAml, company: 'Datadog', title: 'Software Engineer Intern - Summer 2027', url: 'https://careers.datadoghq.com/detail/999' };
check(J.findTracked(hpAml, idx) && J.findTracked(hpAml, idx).how === 'link', 'applied posting recognised by its link even with a different title');
check(J.findTracked(visa, idx) && J.findTracked(visa, idx).how === 'role', 'applied posting recognised by company + role when there is no link');
check(J.findTracked(hpConn, idx) === null, 'another role at the same company is not the same posting');
check(!!J.appliedAtCompany(hpConn, idx) && !J.appliedAtCompany(dd, idx), 'appliedAtCompany: HP IQ yes (Applied), Datadog no (only Saved)');
const ctx = { trackedIdx: idx, mode: 'tech', profile: {} };
check(!J.matches(hpAml, { hideTracked: true }, ctx) && !J.matches(visa, { hideTracked: true }, ctx), 'Job matches hides what you applied to');
check(J.matches(hpConn, { hideTracked: true }, ctx) && !J.matches(hpConn, { hideTracked: true, onePerCompany: true }, ctx), 'one-role-per-company hides the other HP IQ roles only when asked');
check(!J.matches(dd, { hideTracked: true }, ctx), 'a Saved job is hidden from matches too (same role, no link)');

// US-only filter (default on): Toronto is out, "SF" and "Remote in USA" are in
const tor = { ...hpAml, company: 'Qualcomm', title: 'AI Software Engineering Co-op Intern', url: 'https://careers.qualcomm.com/careers/job/446710', locations: ['Toronto, ON, Canada'] };
const sf = { ...hpAml, company: 'Figma', title: 'Software Engineer Intern', url: 'https://boards.greenhouse.io/figma/jobs/1', locations: ['SF'] };
check(!J.matches(tor, {}, ctx) && J.matches(sf, {}, ctx) && J.matches(tor, { usOnly: false }, ctx), 'U.S.-only filter hides Toronto, keeps SF, can be switched off');

// ranking: a plain SWE internship at a big company outranks "Technology Intern - Early Careers - Data Engineering"
// ("Early Careers" is a department, not an underclassman program); a Sophomore program still gets its bump
const base = { locations: ['New York, NY'], category: 'Software', sponsorship: 'Other', terms: ['Summer 2028'], degrees: [], source: 'simplify', posted: Date.now() - 9 * 864e5 };
const amazon = { ...base, company: 'Amazon', title: 'Software Engineer Intern - AWS Database', url: 'https://amazon.jobs/1' };
const wf = { ...base, company: 'Wells Fargo', title: 'Technology Intern - Early Careers - Data Engineering', category: 'AI/ML/Data', url: 'https://wf.wd1.myworkdayjobs.com/1', posted: Date.now() - 7 * 864e5 };
const soph = { ...base, company: 'Visa', title: 'Software Engineer Intern - Sophomore', url: 'https://visa.wd1.myworkdayjobs.com/2' };
check(J.fit(amazon, 'tech', {}) > J.fit(wf, 'tech', {}), 'Amazon SWE intern ranks above Wells Fargo "Early Careers" data engineering', [J.fit(amazon, 'tech', {}), J.fit(wf, 'tech', {})]);
check(J.fit(soph, 'tech', {}) > J.fit(amazon, 'tech', {}), 'a Sophomore program ranks above a generic SWE internship', [J.fit(soph, 'tech', {}), J.fit(amazon, 'tech', {})]);
// defense / ITAR employers: hidden for someone who needs sponsorship, shown for a citizen, never for "Offers Sponsorship"
const rtx = { ...base, company: 'RTX', title: 'Software Engineer Intern', url: 'https://careers.rtx.com/1' };
const needs = { trackedIdx: idx, mode: 'tech', profile: { needSponsorship: 'yes' } }, citizen = { trackedIdx: idx, mode: 'tech', profile: { needSponsorship: 'no' } };
check(J.usPersonOnly('RTX') && J.usPersonOnly('Northrop Grumman') && J.usPersonOnly('Lawrence Livermore National Laboratory (LLNL)') && !J.usPersonOnly('Argonne National Laboratory') && !J.usPersonOnly('Amazon') && !J.usPersonOnly('CNA'), 'U.S.-person-only employer list: RTX, Northrop, LLNL yes; Argonne, Amazon, CNA no');
check(!J.matches(rtx, {}, needs) && J.matches(rtx, {}, citizen) && J.matches({ ...rtx, sponsorship: 'Offers Sponsorship' }, {}, needs) && J.matches(rtx, { hideNoSponsor: false }, needs), 'RTX hidden when you need sponsorship, shown for a citizen / when tagged Offers Sponsorship / with the filter off');

// "Import applied…": pasted LinkedIn / Handshake "Applied" pages, CSV/TSV exports, one job per line
{
  const P = t => J.parseAppliedList(t).map(x => [x.company, x.title, x.url ? 'url' : '']);
  const li = P('Software Engineer Intern, Backend Infrastructure\nAcme Robotics\nBoston, MA (On-site)\nApplied 3d ago\nData Science Intern - Summer 2027\nGlobex Corporation\nNew York, NY (Hybrid)\nApplied 1w ago\nQuantitative Trading Intern\nJane Street\nNew York, NY\nApplication viewed\nApplied 2w ago');
  check(JSON.stringify(li) === JSON.stringify([['Acme Robotics', 'Software Engineer Intern, Backend Infrastructure', ''], ['Globex Corporation', 'Data Science Intern - Summer 2027', ''], ['Jane Street', 'Quantitative Trading Intern', '']]), 'LinkedIn "Applied" page: three jobs, titles with commas and dashes kept whole, no location/status junk', li);
  const hs = P('Software Engineering Intern\nHP IQ\nApplied Oct 12\nSummer Analyst\nEvercore\nApplied Oct 3');
  check(JSON.stringify(hs) === JSON.stringify([['HP IQ', 'Software Engineering Intern', ''], ['Evercore', 'Summer Analyst', '']]), 'Handshake applied list', hs);
  const csv = P('Company,Position,Status,Date Applied\nVisa,Software Engineer Intern,Applied,2026-10-12\n"Jane Street","Quant Trader, Intern",Applied,2026-10-01');
  check(JSON.stringify(csv) === JSON.stringify([['Visa', 'Software Engineer Intern', ''], ['Jane Street', 'Quant Trader, Intern', '']]), 'CSV export with a header row (quoted cells with commas); the header is not a job', csv);
  const plain = P('Acme Co 7 | Software Engineer Intern\nhttps://job-boards.greenhouse.io/hpiq/jobs/6114781004\nSonos — Software Engineer Intern\nMongoDB, Software Engineering Intern\nBoston, MA');
  check(JSON.stringify(plain) === JSON.stringify([['Acme Co 7', 'Software Engineer Intern', ''], ['', '', 'url'], ['Sonos', 'Software Engineer Intern', ''], ['MongoDB', 'Software Engineering Intern', '']]), 'one job per line (|, —, comma, bare link); a stray location line is dropped', plain);
}

// categories: investment banking and markets, consulting, quant, tech roles at banks
{
  const cat = (t, c = '') => J.normCategory(c, t);
  const cases = [
    ['2027 Investment Banking Summer Analyst - Restructuring', '', 'Banking'],
    ['Summer Analyst Intern - FICC and Equities - Sales and Trading', 'Quant', 'Banking'],
    ['Summer Analyst Intern', '', 'Banking'],
    ['Research Summer Analyst Intern', 'Quant', 'Quant'],
    ['CDS Intern - ECM Platform Management', 'Software', 'Software'],
    ['Product Strategy Intern', 'Product', 'Product'],
    ['2028 Summer Financial Analyst - Financial Restructuring (Class of 2029) - Los Angeles', '', 'Banking'],
    ['2027 MUFG UK Summer Analyst Programme: Capital Markets', '', 'Banking'],
    ['2027 Equity Research Summer Analyst', '', 'Banking'],
    ['Quantitative Trading Intern', 'Quant', 'Quant'],
    ['Trader Intern', '', 'Quant'],
    ['Quantitative Strats Analyst Intern - Americas - Investment Banking', 'Quant', 'Quant'],
    ['Technology Summer Analyst Intern - Application Development', 'Software', 'Software'],
    ['Summer Analyst: Global Technology Intern', 'Software', 'Software'],
    ['Private Equity Summer Analyst', '', 'Finance'],
    ['Asset Management Summer Analyst', '', 'Finance'],
    ['Economic Consulting Summer Intern', '', 'Consulting'],
    ['Management Consulting Intern', '', 'Consulting'],
    ['AI Consulting Associate Program – AI Engineer Intern', 'Software', 'Software'],
    ['Software Engineer Intern', 'Software', 'Software']
  ];
  for (const [t, c, want] of cases) check(cat(t, c) === want, `category: "${t}" → ${want}`, cat(t, c));
  check(J.CATS.includes('Banking') && J.CATS.includes('Consulting'), 'job matches can filter Banking and Consulting');
  // ranking for the Finance profile: banking programs come first; "Consumer & Retail" / "Real Estate" banking is not a retail job
  const job = (title, category, company = 'Northwind Capital') => ({ id: title, source: 'board', company, title, url: 'https://example.com/' + encodeURIComponent(title), locations: ['New York, NY'], category: category || J.normCategory('', title), sponsorship: 'Other', terms: [], degrees: [], posted: Date.now() });
  const fin = { mode: 'finance', profile: { gradYear: '2029' } };
  const ib = job('Investment Banking Summer Analyst - Consumer & Retail'), re = job('Real Estate Investment Banking 2027 Summer Analyst'), swe = job('Software Engineer Intern', 'Software'), cx = job('Customer Experience Analyst Intern', 'AI/ML/Data');
  check(J.fit(ib, 'finance', fin.profile) > J.fit(swe, 'finance', fin.profile) && J.fit(re, 'finance', fin.profile) > J.fit(cx, 'finance', fin.profile), 'Finance ranking: IB (even "Consumer & Retail", "Real Estate") above SWE and customer roles', [J.fit(ib, 'finance'), J.fit(re, 'finance'), J.fit(swe, 'finance'), J.fit(cx, 'finance')]);
  check(J.fit(swe, 'tech', {}) > J.fit(ib, 'tech', {}), 'Tech ranking: SWE above IB');
  // another class year is not yours; a board's full-time openings are not internships
  check(J.otherClass('Financial Analyst (Class of 2027) - Capital Solutions', '2029') && !J.otherClass('2028 Summer Financial Analyst (Class of 2029)', '2029') && !J.otherClass('Summer Analyst', '2029') && !J.otherClass('Class of 2027 Analyst', ''), 'class-year check');
  check(!J.matches(job('Class of 2027 Full Time Analyst'), {}, fin) && J.matches(job('2028 Summer Financial Analyst - Restructuring (Class of 2029)'), {}, fin) && !J.matches(job('Investment Banking Analyst - Full Time 2027'), {}, fin), 'job matches: class of 2027 / full-time hidden for the class of 2029; class of 2029 summer analyst shown');
  // starter pack: verified investment-bank career sites (Workday, Greenhouse, Lever) with names
  check(Array.isArray(J.STARTER.banking) && J.STARTER.banking.length >= 15 && J.STARTER.banking.every(x => x.url && x.name && /^https:\/\/([a-z0-9-]+\.wd\d+\.myworkdayjobs\.com|job-boards\.greenhouse\.io|jobs\.lever\.co|[a-z0-9-]+\.fa\.oraclecloud\.com)\//.test(x.url)) && J.STARTER.banking.some(x => x.name === 'J.P. Morgan'), 'investment-bank starter pack: named Oracle / Workday / Greenhouse / Lever career sites, J.P. Morgan included');
  // a posting whose end date has passed is not a match
  check(!J.matches({ ...job('2027 Investment Banking Summer Analyst'), deadline: Date.now() - 864e5 }, {}, fin) && J.matches({ ...job('2027 Investment Banking Summer Analyst'), deadline: Date.now() + 864e5 }, {}, fin), 'job matches: applications already closed are left out');
}

{
  // Summer 2028 (Nov. 20, 2026): another summer's internship is hidden, early programs in 2027 are not
  const p28 = { targetTerm: 'Summer 2028', gradYear: '2029' };
  const y = (t, terms) => J.otherYear(t, terms || [], p28.targetTerm);
  check(y('Software Engineer Intern, Summer 2027') && y('2027 Summer Analyst - Investment Banking') && y('Backend Software Engineering Intern 2027') && y("Quant Trading Intern (Summer '27)"), 'Summer 2027 internships are hidden once your term is Summer 2028');
  check(!y('2028 Summer Analyst Program (Class of 2029)') && !y('Software Engineering Intern, Summer 2028') && !y('Software Engineering Intern'), '…Summer 2028 ones and undated ones are kept (a "Class of 2029" is not a year of the internship)');
  check(!y('2027 Discovery Day') && !y('Early Insights Program 2027') && !y('Five Rings LINK 2027 Explore Program') && !y('Spring 2027 Launchpad'), '…and 2027 discovery / insight / explore programs still show');
  check(y('Apollo 2027 Sophomore Summer Analyst Program'), 'a sophomore summer analyst program in summer 2027 is an internship that summer — hidden');
  const ctx28 = { mode: 'tech', profile: p28 };
  const j27 = { ...base, id: 'x27', company: 'Acme', title: 'Software Engineer Intern', url: 'https://example.com/27', terms: ['Summer 2027'], source: 'simplify' };
  const prog = { ...j27, id: 'xp', title: 'Discovery Day 2027', terms: ['Spring 2027'] };
  check(!J.matches(j27, {}, ctx28) && J.matches(prog, {}, ctx28), 'Job matches: a Summer 2027 listing is out, a Spring 2027 discovery day is in');
}
{
  // Job matches → Type (Nov. 20): short programs (discovery, insight, sneak peeks, coffee chats…) vs internships
  const P = t => J.isProgram({ title: t });
  check(P('2027 Spring Insight Week - Corporate Finance') && P('Expression of Interest: 2027 Trading Sneak Peek Weeks') && P('Point72 Academy Coffee Chats — Class of 2029 (US)') && P('LINK 2027: Software Development Intensive Program') && P('2026 Sophomore Job Shadow Program'), 'short programs: insight weeks, sneak peeks, coffee chats, intensives, job shadows');
  check(!P('2028 Summer Analyst - Investment Banking') && !P('Software Engineering Intern, Summer 2028') && !P('2028 Point72 Academy Investment Analyst Summer Internship Program - US'), '…internships are not');
  const pj = { ...base, id: 'p1', company: 'Acme', title: 'Discovery Day 2027', url: 'https://example.com/p1', terms: ['Spring 2027'] }, ij = { ...base, id: 'i1', company: 'Acme', title: 'Software Engineer Intern', url: 'https://example.com/i1' };
  const c28 = { mode: 'tech', profile: { targetTerm: 'Summer 2028' } };
  check(J.matches(pj, { kinds: ['program'] }, c28) && !J.matches(ij, { kinds: ['program'] }, c28) && J.matches(ij, { kinds: ['internship'] }, c28) && !J.matches(pj, { kinds: ['internship'] }, c28) && J.matches(pj, {}, c28) && J.matches(ij, {}, c28), 'Type filter: short programs only, internships only, or both');
}
if (fail) { console.log(fail + ' FAILED'); process.exit(1); } else console.log('ALL JOBS CHECKS PASSED');
