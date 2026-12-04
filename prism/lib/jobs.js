/* ApplyPilot job matches (like Simplify's job board): normalises the public SimplifyJobs internship list and
   your watched company boards into one list, applies "dealbreaker" filters and ranks by fit.
   Classic script: attaches to globalThis.APJobs (used by the background worker and the dashboard). */
(function () {
  const SOURCES = {
    simplify: 'https://raw.githubusercontent.com/SimplifyJobs/Summer2028-Internships/dev/.github/scripts/listings.json',
    simplifyPrev: 'https://raw.githubusercontent.com/SimplifyJobs/Summer2027-Internships/dev/.github/scripts/listings.json'
  };
  const CATS = ['Software', 'AI/ML/Data', 'Quant', 'Banking', 'Finance', 'Consulting', 'Product', 'Hardware'];
  const FIN = /\b(financ\w*|accounting|audit|tax|treasury|bank(ing)?|invest\w*|trad(er|ing)|equit(y|ies)|credit|capital markets|asset management|wealth|private equity|venture|hedge|portfolio|economics?|fp&a|m&a|summer analyst|valuation|risk|actuar\w*|underwrit\w*)\b/i;
  const QUANT = /\b(quant\w*|trader|trading|market mak\w*)\b/i;
  const DATA = /\b(data|machine learning|\bml\b|\bai\b|analytics|scien\w*)\b/i;
  const PRODUCT = /\b(product manag\w*|\bapm\b|\bpm\b)\b/i;
  const HW = /\b(hardware|electrical|embedded|firmware|asic|fpga|circuit|mechanical|silicon|rf\b)\b/i;

  // Investment banking and markets (sell-side): advisory, capital markets, sales & trading, research, corporate banking
  const MARKETS = /\b(sales\s*(and|&)\s*trading|s&t|global markets|markets division|ficc|equities|fixed income|structuring|sales\s*(and|&)\s*structuring)\b/i;
  const BANKING = /\b(investment bank\w*|\bib\b|m&a|mergers|capital markets|equity capital|debt capital|leveraged finance|lev ?fin|restructuring|corporate (and|&) investment bank\w*|corporate banking|global banking|financial sponsors|strategic advisory|financial advisory|corporate finance advisory|equity research|commercial banking)\b/i;
  // a bank's "Summer Analyst" with no other clue is a banking program; buy-side ones ("Private Equity Summer Analyst") are Finance
  const SUMMER_ANALYST = /\bsummer (financial |investment banking )?analyst\b/i;
  const BUYSIDE = /\b(private equity|asset management|wealth|investment management|hedge|venture|portfolio|credit (fund|investing)|real estate invest\w*|risk|audit|tax|accounting|compliance|operations|treasury|fp&a)\b/i;
  const CONSULT = /\b(consult\w*|antitrust|litigation (support|analyst))\b/i;
  const TECHY = /\b(software|engineer\w*|developer|technolog\w*|\bdata\b|machine learning|\bai\b|\bml\b|cyber\w*|cloud|devops|\bit\b|digital|applications?)\b/i;
  function normCategory(c, title) {
    const t = String(title || '');
    const s = String(c || '').toLowerCase();
    // "Sales and Trading Summer Analyst" is markets (banking), "Trader Intern" at a trading firm is quant
    if (MARKETS.test(t) && !/\b(quant\w*|strats?)\b/i.test(t) && !TECHY.test(t)) return 'Banking';
    // the list's Quant roles stay Quant unless the title says banking ("…Investment Banking Analyst") or plain finance
    if (/quant/.test(s) || QUANT.test(t)) return BANKING.test(t) && !QUANT.test(t) && !TECHY.test(t) ? 'Banking' : FIN.test(t.replace(SUMMER_ANALYST, '')) && !QUANT.test(t) ? 'Finance' : 'Quant';
    if (BANKING.test(t) && !TECHY.test(t)) return 'Banking';
    if (CONSULT.test(t) && !/\b(software|developer|engineer\w*)\b/i.test(t)) return 'Consulting';
    if (SUMMER_ANALYST.test(t) && !TECHY.test(t) && !BUYSIDE.test(t)) return 'Banking';
    if (FIN.test(t) && !TECHY.test(t)) return 'Finance';                    // "Technology Summer Analyst" at a bank is a tech role
    if (/hardware/.test(s)) return 'Hardware';
    if (/product/.test(s)) return 'Product';
    if (/ai|ml|data/.test(s)) return 'AI/ML/Data';
    if (/software/.test(s)) return 'Software';
    if (HW.test(t)) return 'Hardware'; if (PRODUCT.test(t)) return 'Product'; if (DATA.test(t)) return 'AI/ML/Data';
    return 'Software';
  }

  function fromSimplify(list) {
    return (Array.isArray(list) ? list : []).filter(x => x && x.active && x.is_visible !== false && x.url).map(x => ({
      id: 's:' + x.id, source: 'simplify', company: x.company_name || '', title: x.title || '', url: x.url,
      locations: Array.isArray(x.locations) ? x.locations : [], category: normCategory(x.category, x.title),
      sponsorship: x.sponsorship || 'Other', terms: Array.isArray(x.terms) ? x.terms : [], degrees: Array.isArray(x.degrees) ? x.degrees : [],
      posted: (x.date_posted || x.date_updated || 0) * 1000
    }));
  }
  function fromFeed(feed) {
    return (feed || []).map(j => ({ id: 'b:' + j.key, source: 'board', company: j.company || '', title: j.title || '', url: j.url, locations: j.location ? [j.location] : [],
      category: normCategory('', j.title), sponsorship: 'Other', terms: [], degrees: [], posted: j.postedAt ? Date.parse(j.postedAt) || j.foundAt : j.foundAt, deadline: j.deadline || null }));
  }

  const DEFAULT_FILTERS = { terms: ['Summer 2028'], kinds: [], categories: [], hideNoSponsor: true, sponsorOnly: false, location: '', remoteOnly: false, usOnly: true, days: 0, hideTracked: true, q: '', sort: 'fit', degree: "Bachelor's" };

  function trackedKey(company, title) { return `${String(company || '').toLowerCase().replace(/[^a-z0-9]+/g, '')}|${String(title || '').toLowerCase().replace(/[^a-z0-9]+/g, '')}`; }

  // ---- one posting, many links. The same job shows up as a Simplify link, a Greenhouse page, its /apply page, a Workday
  // posting on two career sites (JR340771 and JR340771-1)… and with a slightly different title on each. These helpers
  // recognise it as ONE posting so an application you already made is never opened again.
  function companyKey(name) { return String(name || '').toLowerCase().replace(/\b(inc|llc|ltd|corp|corporation|co|company|group|holdings|plc|technologies|technology|labs?|careers?|jobs)\b\.?/g, ' ').replace(/[^a-z0-9]+/g, '').trim(); }
  function postingId(url) {
    let u; try { u = new URL(String(url || '')); } catch (e) { return ''; }
    const h = u.hostname.replace(/^www\./, '').toLowerCase(), p = u.pathname, q = u.searchParams; let m;
    if (/greenhouse\.io$/.test(h)) { if ((m = p.match(/\/jobs\/(\d+)/))) return 'gh:' + m[1]; if (q.get('gh_jid')) return 'gh:' + q.get('gh_jid'); if (q.get('token') && /^\d+$/.test(q.get('token'))) return 'gh:' + q.get('token'); }
    if (/lever\.co$/.test(h) && (m = p.match(/\/([0-9a-f]{8}-[0-9a-f-]{27,})/i))) return 'lever:' + m[1].toLowerCase();
    if (/ashbyhq\.com$/.test(h) && (m = p.match(/\/([0-9a-f]{8}-[0-9a-f-]{27,})/i))) return 'ashby:' + m[1].toLowerCase();
    if (/myworkdayjobs\.com$|myworkdaysite\.com$/.test(h) && (m = p.match(/\/job\/[^/]*\/[^/]*_([A-Za-z]{0,6}-?\d{3,}[A-Za-z]{0,3})(?:-\d{1,2})?\/?$/))) return 'wd:' + h.split('.')[0] + ':' + m[1].toUpperCase().replace(/^([A-Z]+)-/, '$1');   // JR340771, JR340771-1, R6688, REF089883W
    if (/smartrecruiters\.com$/.test(h) && (m = p.match(/\/(\d{6,})/))) return 'sr:' + m[1];
    if (/icims\.com$/.test(h) && (m = p.match(/\/jobs\/(\d+)/))) return 'icims:' + m[1];
    if (/simplify\.jobs$/.test(h) && (m = p.match(/\/p\/([0-9a-f-]{20,})/i))) return 'simplify:' + m[1].toLowerCase();
    if (/linkedin\.com$/.test(h)) { if ((m = p.match(/\/jobs\/view\/(?:[^/]*-)?(\d+)/))) return 'li:' + m[1]; if (q.get('currentJobId')) return 'li:' + q.get('currentJobId'); }
    if (/amazon\.jobs$/.test(h) && (m = p.match(/\/jobs\/(\d+)/))) return 'amazon:' + m[1];
    if (/metacareers\.com$/.test(h) && (m = p.match(/\/jobs\/(\d+)/))) return 'meta:' + m[1];
    if (/(tiktok|bytedance)\.com$/.test(h) && (m = p.match(/\/position\/(\d+)/))) return 'bd:' + m[1];
    if (/tesla\.com$/.test(h) && (m = p.match(/\/job\/[^/]*?(\d{5,})/))) return 'tesla:' + m[1];
    if (/eightfold\.ai$/.test(h) && (q.get('pid') || (m = p.match(/\/job\/(\d+)/)))) return 'ef:' + (q.get('pid') || m[1]);
    if (/oraclecloud\.com$/.test(h) && (m = p.match(/\/job\/(\d+)/))) return 'oracle:' + m[1];
    if (/successfactors\.(com|eu)$/.test(h) && (q.get('jobId') || q.get('job'))) return 'sf:' + (q.get('jobId') || q.get('job'));
    if ((m = (p + '?' + u.search).match(/(?:jobId|jobid|job_id|reqId|requisitionId|jk|gh_jid|pid)=([\w-]{4,})/i))) return h + ':' + m[1].toLowerCase();
    if (/workable\.com$/.test(h) && (m = p.match(/\/j\/([A-Za-z0-9]{6,})/))) return 'workable:' + m[1].toUpperCase();
    if (/rippling\.com$/.test(h) && (m = p.match(/\/([0-9a-f]{8}-[0-9a-f-]{27,})/i))) return 'rippling:' + m[1].toLowerCase();
    if (/myworkdayjobs\.com$|myworkdaysite\.com$/.test(h) && (m = p.match(/\/job\/[^/]*\/[^/]*_([^/_]+?)(?:-\d{1,2})?\/?$/))) return 'wd:' + h.split('.')[0] + ':' + m[1].toUpperCase();   // REQ26-1093, 2026-9003, 2026-01835-1
    // generic: a UUID, or the last long number in the path (TikTok /search/7616…, Apple /details/200664323, Google /results/1138…, Meta /jobs/1940…, Amazon /jobs/10517567/, EA /JobDetail/…/216236, Goldman /roles/175424, L3Harris /…/1428452400/)
    if ((m = p.match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i))) return h + ':' + m[1].toLowerCase();
    const nums = p.match(/\d{5,}/g); if (nums && nums.length) return h.replace(/^(jobs|careers|apply|www)\./, '') + ':' + nums[nums.length - 1];
    return '';
  }
  // the role without season/year/location noise: "Software Engineer Intern - AML Platform" ≈ "Software Engineering Intern, AML Platform (Summer 2027)"
  const ROLE_STOP = new Set(['summer', 'fall', 'spring', 'winter', 'intern', 'interns', 'internship', 'internships', 'program', 'programme', 'the', 'and', 'of', 'for', 'in', 'a', 'an', 'us', 'usa', 'remote', 'hybrid', 'onsite', 'co', 'op', 'coop', 'student', 'students', 'undergraduate', 'graduate', 'new', 'grad', 'early', 'careers', 'career', 'team', 'role', 'position', 'opportunity', 'hiring', 'now', 'all', 'levels', 'level', 'year', 'years', 'class', 'at', 'with', 'to', 'on']);
  function roleKey(title) {
    return [...new Set(String(title || '').toLowerCase().replace(/\(.*?\)|\[.*?\]/g, ' ').replace(/\b20\d\d\b|\b(?:[a-z]{2}|[a-z]+ [a-z]+), [a-z]{2}\b/g, ' ').replace(/[^a-z0-9+#.]+/g, ' ').split(/\s+/)
      .map(w => w.replace(/^(engineering|engineer|eng)$/, 'engineer').replace(/^(developer|development|dev)$/, 'developer').replace(/^(analytics|analyst|analysis)$/, 'analyst').replace(/^(sciences?|scientist)$/, 'science').replace(/s$/, ''))
      .filter(w => w.length > 1 && !ROLE_STOP.has(w)))].sort().join(' ');
  }
  function roleSim(a, b) {
    const ta = new Set(roleKey(a).split(' ').filter(Boolean)), tb = new Set(roleKey(b).split(' ').filter(Boolean));
    if (!ta.size && !tb.size) return 1; if (!ta.size || !tb.size) return 0;
    let inter = 0; for (const t of ta) if (tb.has(t)) inter++;
    return 0.5 * (inter / (ta.size + tb.size - inter)) + 0.5 * (inter / Math.min(ta.size, tb.size));
  }
  // an index of what you have already saved / applied to: each entry = { pids:[], ck, title, status }
  function trackedIndex(tracker) {
    return (tracker || []).map(t => ({ id: t.id, status: t.status || 'Saved', ck: companyKey(t.company), title: t.title || '', company: t.company || '',
      pids: [...new Set([t.url].concat(t.urls || []).map(postingId).filter(Boolean))] }));
  }
  const APPLIED = /^(Applied|Online assessment|Interviewing|Offer)$/;
  // which tracked item is this posting? (same posting id, or same company + the same role under a slightly different title)
  function findTracked(j, idx) {
    if (!idx || !idx.length) return null;
    const pid = postingId(j.url), ck = companyKey(j.company);
    for (const t of idx) if (pid && t.pids.includes(pid)) return { item: t, how: 'link' };
    for (const t of idx) if (ck && t.ck === ck && roleSim(j.title, t.title) >= 0.8) return { item: t, how: 'role' };
    return null;
  }
  function appliedAtCompany(j, idx) { const ck = companyKey(j.company); return (idx || []).find(t => t.ck === ck && APPLIED.test(t.status)) || null; }

  // Employers whose internships are open to U.S. persons only (defense, ITAR / export-controlled aerospace, weapons
  // labs, cleared contractors — the open-science DOE labs such as Argonne do take F-1 students and stay). The list tags them "Other", but an F-1 student cannot be hired there.
  const US_PERSON_ONLY = ['rtx', 'raytheon', 'collins aerospace', 'pratt & whitney', 'pratt and whitney', 'northrop grumman', 'northrop', 'lockheed martin', 'lockheed', 'general dynamics', 'gdit', 'l3harris', 'l3 harris', 'bae systems', 'leidos', 'saic', 'booz allen', 'mitre', 'anduril', 'shield ai', 'draper', 'johns hopkins applied physics', 'jhu apl', 'applied physics laboratory', 'sandia', 'los alamos', 'lawrence livermore', 'llnl', 'nasa', 'jet propulsion', 'jpl', 'spacex', 'blue origin', 'relativity space', 'rocket lab', 'sierra space', 'sierra nevada corporation', 'peraton', 'caci', 'mantech', 'parsons', 'huntington ingalls', 'hii', 'textron', 'bell flight', 'aerojet', 'ball aerospace', 'maxar', 'kratos', 'aerovironment', 'epirus', 'saronic', 'hadrian', 'palantir usg', 'raytheon technologies', 'boeing defense', 'boeing', 'honeywell aerospace', 'general atomics', 'northrop grumman mission systems', 'leonardo drs', 'drs', 'elbit systems of america', 'rheinmetall', 'oshkosh defense', 'am general', 'bwx technologies', 'bwxt', 'amentum', 'v2x', 'vectrus', 'scientific research corporation', 'riverside research', 'the aerospace corporation', 'aerospace corporation', 'lincoln laboratory', 'mit lincoln', 'georgia tech research institute', 'gtri', 'national security agency', 'nsa', 'cia', 'fbi', 'department of defense', 'dod', 'us army', 'u.s. army', 'us navy', 'u.s. navy', 'air force', 'space force', 'naval research', 'army research', 'federal bureau', 'department of energy', 'department of homeland', 'dhs', 'nro', 'nga', 'anduril industries', 'vannevar labs', 'rebellion defense', 'second front', 'govini', 'scale ai federal', 'palantir federal', 'firestorm labs', 'castelion', 'true anomaly', 'apex space', 'k2 space', 'varda', 'impulse space', 'stoke space', 'astranis', 'hermeus', 'ursa major', 'x-bow', 'firefly aerospace', 'astra', 'abl space', 'phantom space', 'york space', 'terran orbital', 'redwire', 'intuitive machines', 'axiom space', 'voyager space', 'northrop grumman space', 'lockheed martin space', 'ula', 'united launch alliance', 'raytheon intelligence', 'nightwing', 'two six technologies', 'parry labs', 'systems planning and analysis', 'spa', 'institute for defense analyses', 'ida'];
  const usPersonOnly = company => { const c = String(company || '').toLowerCase().replace(/[^a-z0-9&. ]+/g, ' ').replace(/\s+/g, ' ').trim(); return US_PERSON_ONLY.some(k => k.length <= 4 ? new RegExp('(^|\\s)' + k.replace(/[.&]/g, '\\$&') + '(\\s|$)').test(c) : c.includes(k)); };

  // "Class of 2027" / "(Class of 2028)" in a title that is not your class
  // short early-career programs, not internships: discovery / insight days and weeks, launchpads, externships, summits
  const EARLY_PROGRAM = /\b(insights?|discovery|discover|explore|exploration|launch ?pad|externship|immersion|boot ?camp|open (day|house)|first look|preview|summit|spring week|winter week|sneak peek|taster|spotlight|coffee chats?|job shadow\w*|shadow day|intensive (program(me)?|week|course)|(trading|case|stock pitch) (challenge|competition|camp)|hackathon|(one|1|two|2|three|3)[- ]day|(one|1)[- ]week)\b/i;
  // a short program (Job matches → Type): a discovery / insight day or week, a launchpad, a coffee chat — not an internship
  function isProgram(j) { return EARLY_PROGRAM.test(String((j && j.title) || '')); }
  const INTERNISH = /\b(intern|interns|internships?|summer (financial |investment banking )?analysts?|summer associates?|co-?ops?|placement)\b/i;
  // an internship for another year than your term ("Software Engineer Intern, Summer 2027" once your term is Summer
  // 2028: you already have that summer) — short programs ("2027 Discovery Day", "Early Insights") still count, and a
  // title without a year is kept
  function otherYear(title, terms, targetTerm) {
    const want = Number((String(targetTerm || '').match(/\b(20\d\d)\b/) || [])[1]); if (!want) return false;
    const t = String(title || '').replace(/\bclass of\s*'?\d{2,4}\b/gi, ' ');
    if (EARLY_PROGRAM.test(t) || !INTERNISH.test(t)) return false;
    const ys = [...t.matchAll(/\b(20\d\d)\b|'(\d\d)\b/g)].map(m => Number(m[1] || '20' + m[2]));
    const tys = (Array.isArray(terms) ? terms : []).map(x => Number((String(x).match(/\b(20\d\d)\b/) || [])[1])).filter(Boolean);
    const all = ys.concat(tys);
    return all.length > 0 && !all.includes(want);
  }
  function otherClass(title, gradYear) {
    const y = String(gradYear || '').trim(); if (!/^20\d\d$/.test(y)) return false;
    const ys = [...String(title || '').matchAll(/\bclass of\s*'?(20\d\d|\d\d)\b/gi)].map(m => m[1].length === 2 ? '20' + m[1] : m[1]);
    return ys.length > 0 && !ys.includes(y);
  }
  function matches(j, f, ctx) {
    f = { ...DEFAULT_FILTERS, ...(f || {}) };
    if (f.terms && f.terms.length && j.source === 'simplify' && j.terms.length && !j.terms.some(t => f.terms.includes(t)) && !EARLY_PROGRAM.test(j.title)) return false;   // (a discovery / insight program in another term still shows)
    if (ctx && ctx.profile && otherYear(j.title, j.source === 'simplify' ? [] : j.terms, ctx.profile.targetTerm)) return false;   // another summer's internship (you have Summer 2027)
    if (globalThis.APElig && globalThis.APElig.pastTerm && globalThis.APElig.pastTerm(`${j.title} ${String(j.url || '').replace(/[-_]/g, ' ')}`)) return false;   // "Summer 2026 …" still listed in the 2027 list
    if (f.categories && f.categories.length && !f.categories.includes(j.category)) return false;
    if (f.kinds && f.kinds.length && !f.kinds.includes(isProgram(j) ? 'program' : 'internship')) return false;   // Type: internships / short programs
    if (ctx && ctx.profile && otherClass(j.title, ctx.profile.gradYear)) return false;
    if (j.source === 'board' && /\b(full[- ]time|new grad(uate)?s?|experienced hire)\b/i.test(j.title)) return false;   // a watched board's full-time openings
    if (f.hideNoSponsor && /does not offer|citizenship/i.test(j.sponsorship)) return false;
    if (f.hideNoSponsor && usPersonOnly(j.company) && !/offers sponsorship/i.test(j.sponsorship) && !(ctx && ctx.profile && /^n/i.test(String(ctx.profile.needSponsorship || 'y')))) return false;   // defense / ITAR employer: U.S. persons only
    if (f.sponsorOnly && !/offers sponsorship/i.test(j.sponsorship)) return false;
    if (f.degree && j.degrees && j.degrees.length && !j.degrees.includes(f.degree)) return false;
    const loc = j.locations.join(' · ');
    if (f.remoteOnly && !/remote/i.test(loc)) return false;
    if (f.usOnly && globalThis.APElig && globalThis.APElig.usLocation && !globalThis.APElig.usLocation(j.locations)) return false;
    if (f.location) { const want = f.location.split(',').map(s => s.trim().toLowerCase()).filter(Boolean); if (want.length && !want.some(w => loc.toLowerCase().includes(w) || (w === 'nyc' && /new york/i.test(loc)))) return false; }
    if (f.days && j.posted && Date.now() - j.posted > f.days * 864e5) return false;
    if (j.deadline && j.deadline < Date.now()) return false;                         // applications already closed
    if (f.q) { const q = f.q.toLowerCase(); if (!`${j.company} ${j.title} ${loc}`.toLowerCase().includes(q)) return false; }
    if (f.hideTracked && ctx) {
      if (ctx.trackedIdx && findTracked(j, ctx.trackedIdx)) return false;
      if (ctx.tracked && ctx.tracked.has && ctx.tracked.has(trackedKey(j.company, j.title))) return false;
      if (f.onePerCompany && ctx.trackedIdx && appliedAtCompany(j, ctx.trackedIdx)) return false;
    }
    return true;
  }

  // Fit for the current mode. What you asked for: software / quant / finance / data-AI roles that take sophomores, at
  // reputable companies, anywhere in the US. The list is full of "Customer Experience Data Analyst Intern" roles at
  // insurers and "IT Systems Intern" roles labelled Software — those are pushed down; real engineering / quant / finance
  // roles and well-known employers come first.
  const ROLE_UP = /\b(software (engineer|engineering|developer|development|dev)|swe|sde|backend|back-end|frontend|front-end|full[- ]?stack|platform engineer|infrastructure|distributed systems|systems engineer|site reliability|devops|cloud engineer|security engineer|mobile|ios|android|machine learning|\bml\b|\bai\b|artificial intelligence|applied scientist|research (engineer|scientist|intern)|computer vision|nlp|robotics|autonomy|quant\w*|trading|trader|developer|programmer|engineering intern|technology (analyst|intern)|tech(nology)? (summer )?analyst)\b/i;
  const DATA_OK = /\b(data (scien\w*|engineer\w*)|analytics engineer|applied (ai|ml)|ai\/ml)\b/i;
  const ROLE_DOWN = /\b(data analyst|business (intelligence|analyst|analytics|systems)|\bbi\b|customer|marketing|sales|communications?|hr\b|human resources|people (ops|operations|team)|talent|recruit\w*|supply chain|manufacturing|operations|logistics|procurement|purchasing|sourcing|it support|help ?desk|service desk|desktop support|systems? (admin|intern|analyst)|it (and|&) systems|it intern|information technology|regulatory|compliance|audit|legal|paralegal|midstream|upstream|nuclear|facilities|quality (assurance|control|engineer)|mechanical|electrical|civil|chemical|biomed\w*|pharma\w*|clinical|laboratory|\blab\b|environmental|safety|construction|field|warehouse|retail|store|hospitality|nursing|health(care)? (admin|services)|project (management|coordinator)|program (management|coordinator)|administrative|office|executive assistant|graphic|content|social media|brand|merchandis\w*|real estate|insurance claims|claims|underwriting|actuar\w*)\b/i;
  const FIN_UP = /\b(investment banking|\bib\b|summer analyst|sales (and|&) trading|markets|capital markets|equity research|asset management|wealth management|private equity|venture|hedge|quant\w*|trading|trader|portfolio|finance intern|financial analyst|corporate finance|fp&a|m&a|treasury|risk (analyst|management)|strategy|consulting|economics?)\b/i;
  // employers people recognise: a boost, never a filter
  const REPUTABLE = ['google', 'alphabet', 'microsoft', 'amazon', 'aws', 'apple', 'meta', 'netflix', 'nvidia', 'tesla', 'uber', 'lyft', 'airbnb', 'doordash', 'instacart', 'stripe', 'databricks', 'snowflake', 'datadog', 'mongodb', 'cloudflare', 'palantir', 'salesforce', 'adobe', 'oracle', 'ibm', 'intel', 'amd', 'qualcomm', 'cisco', 'vmware', 'broadcom', 'dell', 'hp', 'hp iq', 'hewlett', 'roblox', 'pinterest', 'snap', 'reddit', 'dropbox', 'box', 'atlassian', 'twilio', 'shopify', 'square', 'block', 'coinbase', 'robinhood', 'plaid', 'ramp', 'brex', 'rippling', 'figma', 'notion', 'canva', 'duolingo', 'openai', 'anthropic', 'scale ai', 'perplexity', 'cohere', 'hugging face', 'waymo', 'cruise', 'rivian', 'lucid', 'zoox', 'nuro', 'aurora', 'samsara', 'okta', 'crowdstrike', 'zscaler', 'cloudera', 'splunk', 'servicenow', 'workday', 'nutanix', 'pure storage', 'netapp', 'arista', 'juniper', 'cadence', 'synopsys', 'texas instruments', 'micron', 'marvell', 'applied materials', 'lam research', 'asml', 'arm', 'linkedin', 'indeed', 'glassdoor', 'yelp', 'zillow', 'redfin', 'expedia', 'booking', 'tripadvisor', 'spotify', 'sonos', 'peloton', 'nike', 'disney', 'warner', 'paramount', 'nbcuniversal', 'comcast', 'verizon', 'at&t', 't-mobile', 'visa', 'mastercard', 'american express', 'amex', 'capital one', 'paypal', 'intuit', 'bloomberg', 'thomson reuters', 'factset', 'morningstar', 'moody', 's&p', 'msci', 'nasdaq', 'nyse', 'intercontinental exchange', 'cme', 'cboe', 'goldman', 'morgan stanley', 'jpmorgan', 'jp morgan', 'chase', 'citi', 'bank of america', 'wells fargo', 'barclays', 'ubs', 'deutsche', 'hsbc', 'bnp', 'rbc', 'td bank', 'td securities', 'scotiabank', 'bmo', 'jefferies', 'lazard', 'evercore', 'moelis', 'pjt', 'centerview', 'houlihan', 'guggenheim', 'rothschild', 'nomura', 'mizuho', 'mufg', 'smbc', 'societe generale', 'natixis', 'macquarie', 'blackstone', 'kkr', 'apollo', 'carlyle', 'tpg', 'blackrock', 'vanguard', 'fidelity', 'state street', 'bny', 'northern trust', 'invesco', 'pimco', 'wellington', 't. rowe', 'franklin templeton', 'citadel', 'jane street', 'two sigma', 'de shaw', 'd. e. shaw', 'point72', 'millennium', 'hudson river trading', 'hrt', 'jump trading', 'imc', 'optiver', 'susquehanna', 'sig', 'akuna', 'tower research', 'virtu', 'flow traders', 'drw', 'belvedere', 'bridgewater', 'aqr', 'man group', 'balyasny', 'schonfeld', 'qube', 'five rings', 'radix', 'old mission', 'xtx', 'quantlab', 'headlands', 'wolverine', 'geneva trading', 'chicago trading', 'ctc', 'transmarket', 'mckinsey', 'bcg', 'boston consulting', 'bain', 'deloitte', 'accenture', 'ey', 'ernst', 'pwc', 'kpmg', 'oliver wyman', 'kearney', 'booz allen', 'mitre', 'lockheed', 'raytheon', 'rtx', 'northrop', 'boeing', 'general dynamics', 'l3harris', 'spacex', 'blue origin', 'anduril', 'shield ai', 'johnson & johnson', 'pfizer', 'merck', 'regeneron', 'moderna', 'genentech', 'roche', 'novartis', 'abbvie', 'eli lilly', 'amgen', 'gilead', 'medtronic', 'stryker', 'ge', 'general electric', 'siemens', 'honeywell', 'schneider', '3m', 'caterpillar', 'john deere', 'deere', 'ford', 'general motors', 'gm', 'toyota', 'honda', 'procter', 'p&g', 'unilever', 'pepsico', 'coca-cola', 'walmart', 'target', 'costco', 'home depot', 'lowe', 'best buy', 'chewy', 'wayfair', 'etsy', 'ebay', 'epic', 'cerner', 'optum', 'unitedhealth', 'cvs', 'cigna', 'humana', 'anthem', 'elevance', 'kaiser', 'mayo', 'cleveland clinic', 'nasa', 'jpl', 'national labs', 'lawrence livermore', 'los alamos', 'oak ridge', 'argonne', 'sandia', 'federal reserve', 'world bank', 'imf', 'harvard', 'mit', 'stanford', 'ramp', 'affirm', 'chime', 'sofi', 'klarna', 'marqeta', 'adyen', 'wise', 'revolut', 'nubank', 'two sigma', 'akamai', 'unity', 'electronic arts', 'ea', 'activision', 'riot', 'epic games', 'valve', 'nintendo', 'sony', 'playstation', 'tiktok', 'bytedance', 'x corp', 'twitter', 'zoom', 'slack', 'asana', 'airtable', 'hubspot', 'zendesk', 'docusign', 'dropbox', 'gitlab', 'github', 'hashicorp', 'confluent', 'elastic', 'mongodb', 'redis', 'cockroach', 'planetscale', 'vercel', 'netlify', 'supabase', 'retool', 'scale', 'weights & biases', 'anyscale', 'modal', 'together ai', 'mistral', 'character.ai', 'inflection', 'midjourney', 'runway', 'glean', 'harvey', 'sierra', 'cursor', 'anysphere', 'replit', 'codeium', 'windsurf', 'cognition', 'magic', 'poolside', 'adept', 'imbue', 'lambda', 'coreweave', 'crusoe', 'cerebras', 'groq', 'sambanova', 'graphcore', 'tenstorrent', 'd-matrix', 'etched', 'lightmatter', 'ayar'];
  const REP_SET = new Set(REPUTABLE.map(x => companyKey(x)));
  function reputable(company) { const k = companyKey(company); if (!k) return false; if (REP_SET.has(k)) return true; for (const r of REP_SET) if (r.length >= 5 && (k === r || k.startsWith(r) || k.endsWith(r))) return true; return false; }
  // "Research Scientist Intern - PhD", "Quantitative Master’s Intern", "MBA Product Management Intern", "Graduate Associate"
  const GRAD_TITLE = /\b(ph\.?\s?d\.?|doctoral|doctor of|mba|master['’]?s|master of|m\.s\.|ms(?=\s*(intern|[-–,/|]|$))|graduate (student|intern|associate|hci|researcher|research)|postdoc)\b/i;
  function gradTitle(t) { t = String(t || ''); return GRAD_TITLE.test(t) && !/\b(bachelor|undergrad|bs\s*\/\s*ms|ms\s*\/\s*bs|b\.?s\.?\b|ba\/bs)\b/i.test(t); }
  function fit(j, mode, profile) {
    const pref = mode === 'finance'
      ? { Banking: 3.2, Quant: 3, Finance: 2.9, Consulting: 2.2, 'AI/ML/Data': 1.5, Software: 1.2, Product: 1, Hardware: 0.2 }
      : { Software: 3, 'AI/ML/Data': 2.2, Product: 1.6, Quant: 2.2, Consulting: 1, Banking: 0.9, Hardware: 0.4, Finance: 0.8 };
    let s = pref[j.category] || 1;
    const t = j.title;
    if (mode === 'finance') { if (FIN_UP.test(t) || BANKING.test(t)) s += 1.5; else if (ROLE_UP.test(t)) s += 0.6; }
    else { if (ROLE_UP.test(t)) s += 1.5; else if (DATA_OK.test(t)) s += 0.8; }
    // "Consumer & Retail Investment Banking", "Real Estate M&A", "Midstream Energy Coverage" and "Global Markets Sales"
    // are real finance roles, not retail / real-estate / sales jobs
    const finRole = BANKING.test(t) || MARKETS.test(t) || SUMMER_ANALYST.test(t) || /\b(private equity|venture capital|asset management|wealth management|hedge fund|portfolio (management|analyst)|corporate finance|investment (analyst|management|research))\b/i.test(t);
    if (ROLE_DOWN.test(t) && !ROLE_UP.test(t) && !finRole) s -= 2.2;                      // "Customer Experience Data Analyst" is not a data role
    if (reputable(j.company)) s += 1.5;
    if (usPersonOnly(j.company) && !/offers sponsorship/i.test(j.sponsorship) && !(profile && /^n/i.test(String(profile.needSponsorship || 'y')))) s -= 4;   // you need sponsorship: defense / ITAR employers can't hire you
    if (/offers sponsorship/i.test(j.sponsorship)) s += 0.8;
    const roles = String((profile && profile.targetRoles) || '').toLowerCase().split(/[,;/]+/).map(x => x.trim()).filter(x => x.length > 2);
    if (roles.some(r => t.toLowerCase().includes(r))) s += 1;
    if (gradTitle(t)) s -= 2;
    if (/\b(sophomore|freshman|first[- ]year|second[- ]year|early(?![- ](careers?|talent|professionals?|stage))|explore|discovery|insight|launch|pathways?|emerging|underclass)\b/i.test(t)) s += 1.2;   // programs aimed at underclassmen ("Early Careers" is just a department name)
    const ageDays = j.posted ? (Date.now() - j.posted) / 864e5 : 60;
    s += Math.max(0, 1 - ageDays / 30);
    return s;
  }

  function filterAndRank(all, filters, ctx) {
    const f = { ...DEFAULT_FILTERS, ...(filters || {}) };
    const out = all.filter(j => matches(j, f, ctx));
    if (f.sort === 'new') out.sort((a, b) => (b.posted || 0) - (a.posted || 0));
    else if (f.sort === 'company') out.sort((a, b) => a.company.localeCompare(b.company));
    else out.sort((a, b) => fit(b, ctx && ctx.mode, ctx && ctx.profile) - fit(a, ctx && ctx.mode, ctx && ctx.profile) || (b.posted || 0) - (a.posted || 0));
    return out;
  }

  // Verified public boards (Greenhouse / Lever / Ashby) that post internships, for one-click "starter packs" of job alerts.
  const STARTER = {
    banking: [
      { url: 'https://jpmc.fa.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1001', name: 'J.P. Morgan' },
      { url: 'https://hl.wd1.myworkdayjobs.com/en-US/Campus', name: 'Houlihan Lokey' },
      { url: 'https://pipersandler.wd501.myworkdayjobs.com/en-US/Piper_Sandler_Careers', name: 'Piper Sandler' },
      { url: 'https://raymondjames.wd1.myworkdayjobs.com/en-US/RaymondJamesEarlyCareers', name: 'Raymond James' },
      { url: 'https://keybank.wd5.myworkdayjobs.com/en-US/External_Career_Site', name: 'KeyBanc Capital Markets' },
      { url: 'https://pnc.wd5.myworkdayjobs.com/en-US/HarrisWilliams', name: 'Harris Williams' },
      { url: 'https://td.wd3.myworkdayjobs.com/en-US/TD_Bank_Careers', name: 'TD Securities' },
      { url: 'https://barclays.wd3.myworkdayjobs.com/en-US/External_Career_Site_Barclays', name: 'Barclays' },
      { url: 'https://mizuho.wd1.myworkdayjobs.com/en-US/mizuhoamericas', name: 'Mizuho' },
      { url: 'https://mufgub.wd3.myworkdayjobs.com/en-US/MUFG-Careers', name: 'MUFG' },
      { url: 'https://cibc.wd3.myworkdayjobs.com/en-US/campus', name: 'CIBC' },
      { url: 'https://bmo.wd3.myworkdayjobs.com/en-US/External', name: 'BMO' },
      { url: 'https://job-boards.greenhouse.io/liontree', name: 'LionTree' },
      { url: 'https://job-boards.greenhouse.io/solomonpartnersstudentsgraduates', name: 'Solomon Partners' },
      { url: 'https://job-boards.greenhouse.io/williamblair', name: 'William Blair' },
      { url: 'https://job-boards.greenhouse.io/financialtechnologypartners', name: 'FT Partners' },
      { url: 'https://job-boards.greenhouse.io/glcadvisors', name: 'GLC Advisors' },
      { url: 'https://jobs.lever.co/aerispartners.com', name: 'Aeris Partners' }
    ],
    finance: ['https://job-boards.greenhouse.io/janestreet', 'https://job-boards.greenhouse.io/point72', 'https://job-boards.greenhouse.io/imc', 'https://job-boards.greenhouse.io/optiverus', 'https://job-boards.greenhouse.io/jumptrading',
      'https://job-boards.greenhouse.io/wehrtyou', 'https://job-boards.greenhouse.io/akunacapital', 'https://job-boards.greenhouse.io/towerresearchcapital', 'https://job-boards.greenhouse.io/drweng', 'https://job-boards.greenhouse.io/virtu',
      'https://job-boards.greenhouse.io/dvtrading', 'https://job-boards.greenhouse.io/schonfeld', 'https://job-boards.greenhouse.io/flowtraders', 'https://job-boards.greenhouse.io/bridgewater89', 'https://job-boards.greenhouse.io/williamblair',
      'https://job-boards.greenhouse.io/aqr', 'https://jobs.lever.co/belvederetrading'],
    tech: ['https://job-boards.greenhouse.io/stripe', 'https://job-boards.greenhouse.io/databricks', 'https://job-boards.greenhouse.io/coinbase', 'https://job-boards.greenhouse.io/figma', 'https://job-boards.greenhouse.io/scaleai',
      'https://job-boards.greenhouse.io/roblox', 'https://job-boards.greenhouse.io/pinterest', 'https://job-boards.greenhouse.io/robinhood', 'https://job-boards.greenhouse.io/anthropic', 'https://job-boards.greenhouse.io/affirm',
      'https://job-boards.greenhouse.io/cloudflare', 'https://job-boards.greenhouse.io/datadog', 'https://job-boards.greenhouse.io/mongodb', 'https://job-boards.greenhouse.io/duolingo', 'https://jobs.lever.co/palantir',
      'https://jobs.ashbyhq.com/ramp', 'https://jobs.ashbyhq.com/openai', 'https://jobs.ashbyhq.com/perplexity', 'https://jobs.ashbyhq.com/notion', 'https://jobs.ashbyhq.com/plaid']
  };

  // ---- "Import applied…": whatever you paste — one job per line ("Company — Role", "Company | Role", a link), a CSV/TSV
  // export with a header row (Simplify, a spreadsheet), or the text of LinkedIn's / Handshake's "Applied" list, where each
  // job is a block of lines (title, company, location, "Applied 3d ago") — becomes [{ company, title, url }].
  const ROLE_RE = /\b(intern(ship)?s?|co-?op|engineer(ing)?|developer|analyst|associate|scientist|researcher|trader|quant\w*|fellow(ship)?|program(me)?|apprentice\w*|assistant|specialist|consultant|designer|swe|sde|summer|technolog(y|ist)|strateg(y|ist)|product manag\w*)\b/i;
  const NOISE_RE = /^(applied|application (viewed|submitted|sent|received|in review|under review)|viewed|saved|archived|in progress|under review|not selected|no longer (accepting|under consideration)|rejected|offer|interview(ing)?|actively (recruiting|hiring)|promoted|easy apply|be an early applicant|reposted|posted|status|date applied|resume (downloaded|viewed)|\d+\s*(applicants?|clicks?|views?)|\d+\s*[hdwmy]( ago)?|\d+\s*(hours?|days?|weeks?|months?|years?) ago|today|yesterday|show more|see (more|all)|view (job|application)|withdraw|message|follow|on-?site|remote|hybrid|full-?time|part-?time|internship|contract|temporary|•|·|-)\b/i;
  const DATE_RE = /^((jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.? \d{1,2}(,? \d{4})?|\d{1,2}\/\d{1,2}\/\d{2,4}|\d{4}-\d{2}-\d{2})$/i;
  const LOC_RE = /^([A-Z][\w .'-]+,\s*([A-Z]{2}|[A-Z][a-z]+)(,\s*[A-Z][\w ]+)?|remote|united states|usa|anywhere)(\s*\((on-?site|remote|hybrid)\))?$|\((on-?site|remote|hybrid)\)$/i;
  const isNoise = l => NOISE_RE.test(l) || DATE_RE.test(l) || LOC_RE.test(l) || /^\d+$/.test(l) || l.length > 140;
  function splitOne(line) {
    const parts = line.split(/\s+[—–|]\s+|\s+-\s+|\t+/).map(x => x.trim()).filter(Boolean);
    if (parts.length >= 2) return parts;
    const c = line.split(/\s*,\s*/);                                   // "Company, Role" only when one side reads like a role
    if (c.length === 2 && (ROLE_RE.test(c[1]) || ROLE_RE.test(c[0])) && !LOC_RE.test(line)) return c.map(x => x.trim());
    return [line];
  }
  function orderPair(a, b) { return ROLE_RE.test(a) && !ROLE_RE.test(b) ? { company: b, title: a } : { company: a, title: b }; }
  function parseAppliedList(text) {
    const raw = String(text || '').split(/\r?\n/).map(l => l.replace(/\s+$/, ''));
    const lines = raw.map(l => l.trim()).filter(Boolean);
    const out = [];
    // CSV / TSV with a header row
    const sep = lines.length > 1 && /\t/.test(lines[0]) ? '\t' : (lines.length > 1 && (lines[0].match(/,/g) || []).length >= 1 && /company|employer|organi[sz]ation/i.test(lines[0]) ? ',' : '');
    if (sep && /company|employer|organi[sz]ation/i.test(lines[0]) && /position|role|title|job/i.test(lines[0])) {
      const cells = l => (sep === ',' ? (l.match(/("([^"]|"")*"|[^,]*)(,|$)/g) || []).map(x => x.replace(/,$/, '').replace(/^"|"$/g, '').replace(/""/g, '"').trim()) : l.split('\t').map(x => x.trim()));
      const head = cells(lines[0]).map(h => h.toLowerCase());
      const ci = head.findIndex(h => /company|employer|organi[sz]ation/.test(h)), ti = head.findIndex(h => /position|role|title|job/.test(h) && !/company/.test(h)), ui = head.findIndex(h => /url|link/.test(h));
      for (const l of lines.slice(1)) { const c = cells(l); if (c[ci] || c[ti]) out.push({ company: c[ci] || '', title: c[ti] || '', url: ui >= 0 ? (c[ui] || '') : '' }); }
      return out.filter(x => x.company || x.url);
    }
    let pending = [];                                                     // a LinkedIn / Handshake block: title, company, …
    const flush = () => {
      const t = pending.filter(l => !isNoise(l)); pending = [];
      if (!t.length) return;
      if (t.length === 1) { const p = splitOne(t[0]); if (p.length >= 2 && !(ROLE_RE.test(p[0]) && ROLE_RE.test(p[1]))) { out.push({ ...orderPair(p[0], p[1]), url: '' }); } else if (!ROLE_RE.test(t[0])) out.push({ company: t[0], title: '', url: '' }); return; }
      const roleIdx = t.findIndex(l => ROLE_RE.test(l));
      if (roleIdx >= 0) { const title = t[roleIdx]; const company = (t.find((l, i) => i !== roleIdx && !ROLE_RE.test(l)) || t.find((l, i) => i !== roleIdx) || '').split(/\s+·\s+/)[0]; out.push({ company, title, url: '' }); }
      else out.push({ company: t[1].split(/\s+·\s+/)[0], title: t[0], url: '' });
    };
    // a pasted "Applied" page has status/location/date lines between jobs; a plain list has (almost) none
    const noiseN = lines.filter(isNoise).length;
    const blocky = noiseN >= 2 && noiseN >= lines.length / 5 && lines.some(l => !/[—–|\t]/.test(l) && !/^https?:/.test(l));
    // inside a block, "Company — Role" is its own entry only when it clearly is one: a tab or " | ", or a non-role left
    // side with a role on the right ("Sonos — Software Engineer Intern"); "Data Science Intern - Summer 2027" is a title
    const oneLiner = l => { if (/\t|\s\|\s/.test(l)) return splitOne(l); const m = l.split(/\s+[—–-]\s+/); return m.length === 2 && !ROLE_RE.test(m[0]) && ROLE_RE.test(m[1]) && !isNoise(m[0]) ? m : null; };
    for (const l of lines) {
      const m = l.match(/https?:\/\/\S+/);
      if (m) {                                                            // a link line (optionally with "Company — Role")
        flush();
        const url = m[0].replace(/[),.;]+$/, ''); const rest = l.replace(m[0], '').replace(/[\s\-–—|,:]+$/, '').replace(/^[\s\-–—|,:]+/, '').trim();
        const p = rest ? splitOne(rest) : [];
        out.push({ ...(p.length >= 2 ? orderPair(p[0], p[1]) : { company: p[0] || '', title: '' }), url });
        continue;
      }
      if (!blocky) { const p = splitOne(l); if (p.length >= 2) out.push({ ...orderPair(p[0], p[1]), url: '' }); else if (!isNoise(l)) out.push({ company: l, title: '', url: '' }); continue; }
      const one = oneLiner(l);
      if (one) { flush(); out.push({ ...orderPair(one[0], one[1]), url: '' }); continue; }
      if (isNoise(l)) { if (/^(applied|application|viewed|saved|archived|\d+\s*[hdwmy]|today|yesterday)/i.test(l) || DATE_RE.test(l)) flush(); else pending.push(l); continue; }
      // a new title after a complete title+company block starts the next job
      if (pending.filter(x => !isNoise(x)).length >= 2 && ROLE_RE.test(l)) flush();
      pending.push(l);
    }
    flush();
    return out.filter(x => (x.company || x.url) && !/^(company|employer)$/i.test(x.company));
  }

  globalThis.APJobs = { SOURCES, CATS, DEFAULT_FILTERS, EARLY_PROGRAM, isProgram, otherYear, fromSimplify, fromFeed, matches, fit, reputable, usPersonOnly, gradTitle, parseAppliedList, filterAndRank, normCategory, otherClass, trackedKey, companyKey, postingId, roleKey, roleSim, trackedIndex, findTracked, appliedAtCompany, APPLIED, STARTER };
})();
