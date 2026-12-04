/* ApplyPilot standard answers: a question bank distilled from real application forms
   (Greenhouse boards such as Virtu, Five Rings and Point72; Workday portals such as TD and Mosaic;
   Eightfold portals such as Qualcomm; tal.net portals used by Rothschild, Morgan Stanley and BofA;
   Avature, iCIMS, SmartRecruiters, LinkedIn Easy Apply, Simplify and Symplicity).
   Each entry: id, q (what the question means), patterns (tested against the field's label, question,
   placeholder and section), optional kinds, answer (string | array of candidates in priority order |
   function(profile, field, ctx) -> value), confirm (true = default worth checking in Settings), note.
   Classic script: attaches to globalThis.APStandard. */
(function () {
  const U = globalThis.APUtil;

  function academicStanding(p) {
    const gy = parseInt(p.gradYear, 10);
    if (!gy) return p.classYear || null;
    const now = new Date();
    const academicStart = now.getMonth() >= 6 ? now.getFullYear() : now.getFullYear() - 1;
    const left = gy - academicStart;      // 4 = first-year, 3 = sophomore, 2 = junior, 1 = senior
    const map = { 4: ['Sophomore', 'Freshman', 'First year', '1st year', 'First-year', 'Undergraduate'], 3: ['Sophomore', 'Second year', '2nd year', 'Second-year', 'Undergraduate', 'Bachelor'], 2: ['Junior', 'Third year', '3rd year', 'Undergraduate'], 1: ['Senior', 'Fourth year', '4th year', 'Final year', 'Undergraduate'] };
    if (left === 4) return ['Freshman', 'First year', '1st year', 'First-year', 'Undergraduate'];
    return map[left] || ['Undergraduate', 'Bachelor'];
  }

  // jobs on your resume that teach a course: "Course Assistant, MATH 1B", "Teaching Fellow", "Peer Tutor"
  const TA_TITLE = /\b(course assistant|teaching assistant|teaching fellow|tutor|grader|section leader|peer instructor)\b/i;
  // "…If no, write N/A." (Bridgewater): a box that wants N/A, not "No"
  function writeNA(f) { return !!(f && ['text', 'textarea'].includes(f.kind) && /\b(write|enter|type|put|state|respond|answer)\s+["'“‘]?n\s*\/?\s*a\b/i.test(`${f.label || ''} ${f.question || ''} ${f.hint || ''}`)); }
  function taJobs(p) { return (Array.isArray(p.experiences) ? p.experiences : []).filter(e => TA_TITLE.test(String((e && e.title) || ''))); }
  // "MATH 1B (Course Assistant, Harvard University, Sep 2026 – Dec 2026): integration, series, and differential equations"
  function taLine(e) {
    const t = String(e.title || '').trim(), course = (t.match(/,\s*(.+)$/) || [])[1] || '', role = t.replace(/,\s*.+$/, '').trim();
    const org = String(e.company || '').split(',')[0].trim(), when = [e.start, e.end].filter(Boolean).join(' – ');
    const topics = (String(e.bullets || e.description || '').match(/\b(?:on|covering)\s+([a-z][^.;\n]{3,80}?)\s*(?:;|\.|\n|$)/i) || [])[1] || '';
    const head = course ? `${course} (${[role, org, when].filter(Boolean).join(', ')})` : `${role}${org ? ' at ' + org : ''}${when ? ` (${when})` : ''}`;
    return head + (topics ? ': ' + topics : '');
  }
  // your class during the internship's summer — the year of your internship term, not always next year's class: a May
  // 2029 graduate is a rising junior in summer 2027 and a rising senior in summer 2028
  function risingFor(p) {
    const gy = parseInt(p.gradYear, 10); if (!gy) return null;
    const t = String(p.targetTerm || '').match(/\bsummer\b\D{0,3}(20\d\d)\b/i) || String(p.availableStart || '').match(/\b(?:may|jun\w*|jul\w*)\b\D{0,4}(20\d\d)\b/i);
    if (!t) return null;
    const gm = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(String(p.gradMonth || 'may').slice(0, 3).toLowerCase()) + 1 || 5;
    const done = 4 - ((gm >= 9 ? gy + 1 : gy) - Number(t[1]));   // years finished by that summer: 2 → a rising junior
    return ['Sophomore', 'Junior', 'Senior'][done - 1] || null;
  }

  // a question about the summer before your internship term (summer 2027 while your term is Summer 2028): "this / next /
  // coming summer" or that year named next to "summer"
  function comingSummer(L, p) {
    const t = String((p && p.targetTerm) || '').match(/\b(20\d\d)\b/); const y = t ? Number(t[1]) - 1 : 0;
    const now = new Date(), upcoming = now.getMonth() <= 7 ? now.getFullYear() : now.getFullYear() + 1;   // "this / next summer": the next one to come (2027 until August 2027)
    return (upcoming === y && /\b(this|next|the coming|the upcoming|coming|upcoming) summer\b/i.test(L)) || (!!y && new RegExp('\\bsummer\\b\\D{0,4}' + y + '\\b|\\b' + y + '\\b\\D{0,12}\\bsummer\\b', 'i').test(L));
  }

  // a summer after the coming one, named by its year: "…for the summer of 2028?" in 2026 (the coming summer is 2027)
  function laterSummer(L, p) {
    const m = String(L || '').match(/\bsummer\b\D{0,6}(20\d\d)\b|\b(20\d\d)\b\D{0,12}\bsummer\b/i); if (!m) return 0;
    const y = Number(m[1] || m[2]), now = new Date(), upcoming = now.getMonth() <= 7 ? now.getFullYear() : now.getFullYear() + 1;
    return y > upcoming ? y : 0;
  }

  function todayFor(f) {
    const iso = U.localDay(new Date());                          // today where you are, not in UTC
    if (f.kind === 'date') return iso;
    const [y, m, day] = iso.split('-');
    return `${m}/${day}/${y}`;
  }

  // SAT / ACT (Settings → Education): the score the question asks for — the total, never a section or a percentile you
  // did not save; "SAT/ACT score" in one box names the test; a list of ranges gets the range yours is in. Other tests,
  // and anything not in your profile, are left for you. ("What was your ACT score?" used to get whatever test-score
  // text you had saved, an SAT score included.)
  function scoreRange(opts, n) {
    if (!Number.isFinite(n)) return null;
    for (const t of opts) {
      const s = String(t || '').replace(/,/g, ''), nums = (s.match(/\d{2,4}/g) || []).map(Number);
      if (!nums.length) continue;
      if (nums.length >= 2 && nums[0] <= n && n <= nums[1]) return t;
      if (nums.length === 1 && /\b(below|under|less than|lower than|up to)\b|<|≤/i.test(s) && (/\bup to\b|≤/i.test(s) ? n <= nums[0] : n < nums[0])) return t;
      if (nums.length === 1 && /\+|\b(or (above|higher|more|over)|above|over|greater than|higher than|at least)\b|>|≥/i.test(s) && (/\b(above|over|greater than|higher than)\b|>(?!=)/i.test(s) && !/\bor (above|higher|more|over)\b|\+|≥|>=/i.test(s) ? n > nums[0] : n >= nums[0])) return t;
      if (nums.length === 1 && nums[0] === n && /^\D*\d{2,4}\D*$/.test(s)) return t;
    }
    return null;
  }
  function testScore(p, f) {
    const U3 = globalThis.APUtil, L = U3.normalizeLabel(`${(f && f.label) || ''} ${(f && f.question) || ''}`), saved = String(p.testScores || '').trim();
    const from = re => { const m = saved.match(re); return m ? m[1] : ''; };
    const sat = String(p.satScore || '').trim() || from(/\bSAT\b\D{0,12}(\d{3,4})\b/i), act = String(p.actScore || '').trim() || from(/\bACT\b\D{0,12}(\d{1,2})\b/i);
    if (/\bpercentiles?\b/.test(L)) return null;
    const asksSat = /\bsat\b/.test(L), asksAct = /\bact\b/.test(L);
    const section = /\b(math|maths|mathematics|quantitative|verbal|reading|writing|english|science|ebrw|essay|section|subject)\b/.test(L);
    let v;
    if (asksSat && !asksAct) v = section ? '' : sat;
    else if (asksAct && !asksSat) v = section ? '' : act;
    else if (asksSat && asksAct) v = section ? '' : (sat && act ? `SAT ${sat} / ACT ${act}` : sat ? `SAT ${sat}` : act ? `ACT ${act}` : '');
    else v = /\b(gmat|gre|lsat|ib|a-?levels?)\b/.test(L) ? '' : (saved || [sat && `SAT ${sat}`, act && `ACT ${act}`].filter(Boolean).join(' / '));
    if (!v) return null;
    const opts = ((f && f.options) || []).map(o => String((o && o.text) || o || '').trim()).filter(Boolean);
    if (opts.length) { const one = asksAct && !asksSat ? act : sat || act; return scoreRange(opts, Number(String(one).replace(/\D/g, ''))) || null; }
    if (f && f.kind === 'number') { const one = asksAct && !asksSat ? act : asksSat ? sat : (sat || act); return /^\d+$/.test(one) ? one : null; }
    return v;
  }
  function initials(p) { return [p.firstName, p.lastName].filter(Boolean).map(s => s.trim()[0].toUpperCase()).join(''); }

  // One option of "Are you a member of any of the following organizations?" (SEO, MLT, ColorStack, NSBE…): Yes only when
  // that organization is in your activities, by its name — "National Society of Black Engineers" is not "Harvard Society
  // of Black Scientists & Engineers"
  function orgMember(p, option) {
    const t = String(option || '').trim();
    if (!t || /^(none|n\/a|not applicable|other|prefer not)\b/i.test(t)) return 'No';
    const name = x => ` ${U.normalizeLabel(String(x).replace(/\(.*?\)/g, ' ')).replace(/&/g, ' and ').replace(/\s+/g, ' ').trim()} `;
    // (an acronym that is also everyday shorthand — "SWE" is a software engineer, "PM" a product manager — is not proof)
    const acro0 = (t.match(/\(([A-Za-z&]{2,8})\)/) || [])[1];
    const acro = acro0 && acro0.length >= 3 && !/^(swe|sde|ceo|cfo|cto|coo|vp|pm|ta|ra|hr|it|ai|ml|cs|ops|qa|ux|ui|mba|phd)$/i.test(acro0) ? acro0 : '';
    const want = name(t);
    if (want.trim().length < 3) return 'No';
    const acts = String(p.activitiesText || '').split(/[;\n•|]+/).map(x => x.trim()).filter(Boolean);
    const hit = acts.some(a => { const n = name(a); return n === want || (want.trim().length >= 5 && n.includes(want)) || (acro && new RegExp(`(^|[^a-z])${acro.toLowerCase()}([^a-z]|$)`).test(a.toLowerCase())); });
    return hit ? 'Yes' : 'No';
  }

  // the question at the end of a long preamble is "What is your current immigration status?" (Akuna): the visa answer
  const STATUS_ASK = /\bwhat is your (current |present )?(immigration|visa)( or work authori[sz]ation)? status\b|\b(current|present) immigration status\b|\bwhen does it expire\b|\bextension options\b|\b(list|describe|explain|specify|state)\b.{0,30}\b(type|kind)s? of (support|sponsorship|assistance)\b|\b(type|kind) of (support|sponsorship|assistance) you\b|\b(what|which) (type|kind) of (support|sponsorship|assistance)\b|\bif yes,? what (kind|type)\b|\b(details|information|more) (about|on|regarding) (the |your |any )?(sponsorship|work authori[sz]ation|visa|immigration)\b/;
  // "Do you require work authorization?" (Waymo) asks whether you need it, not whether you have it
  const NEED_AUTH = /\b(do|will|would) you (now |currently |ever )?(require|need)\b[^?]{0,20}\bwork authori[sz]ation\b/;
  // your visa in a sentence, for a box that asks for it in words
  const visaSentence = p => (/f-?1/i.test(p.visaType || '') && /^y/i.test(String(p.needSponsorship || 'y'))) ? 'F-1 student visa — CPT work authorization for the internship; OPT / STEM OPT after graduation, H-1B sponsorship in the future.' : (p.visaType || '');
  const Y = ['Yes', 'Y', 'True'];
  const N = ['No', 'N', 'False'];
  const DECLINE = '__DECLINE__';
  // the "none of them" box of a check-all-that-apply list
  const NONE_OF_THESE = /^\s*(none( of (these|the above|them|the following))?|i have(n't| not) used any( of (these|them|the above))?|no experience with any( of (these|them|the above))?)\s*\.?\s*$/i;

  // Work authorization and sponsorship are answered by one piece of code (lib/mapper.js), here as in the rules: it
  // reads where the question is about, which way it asks, and what each written-out option says.
  const E = () => globalThis.APMapper.eligibility;
  const ynList = v => (v === 'yes' ? Y : v === 'no' ? N : v ? [v] : null);
  // "I am not a protected veteran" / "No, I do not have a disability" among a form's own options, or for one tick box of
  // a group ("Yes" · "No" · "I do not want to answer"): chosen by which way it goes — see polarAnswer in lib/mapper.js
  const polar = (stored, f, inverseQ, prefer) => { const v = E().polar(stored, f || {}, null, inverseQ, prefer); return v == null || v === DECLINE ? v : (v === 'yes' || v === 'no') ? v : Array.isArray(v) ? v : [v]; };
  const AUTH_PATTERNS = [/\b(legally |lawfully )(authori[sz]ed|eligible|permitted|able|entitled)\b.*\b(work|employ)/, /\b(authori[sz]ed|eligible|permitted|entitled)\b.*\b(work|employ)/, /\bwork authori[sz]ation\b/, /\bright to work\b/, /\bable to work\b.*\b(united states|u\.?\s?s\.?|country|legally|lawfully|without sponsorship)\b/];
  // entries that read their own wording (see lib/mapper.js), and entries where "I certify that I have not…" is still a Yes
  const OWN_WORDING = new Set(['auth_us', 'auth_other_country', 'sponsor_other_country', 'sponsor_now', 'sponsor_future', 'cpt_opt', 'hispanic', 'disability', 'veteran_status', 'military_service', 'us_citizen', 'perm_resident']);
  const CONSENT_IDS = new Set(['background_check', 'acknowledge_read', 'privacy_consent', 'certify_truth', 'sms_consent', 'job_alerts', 'contact_employer', 'consider_other_roles', 'pay_ok', 'proof_eligibility']);
  const ABROAD_NOTE = 'This asks about a country other than the United States, where your saved answers do not apply: answered as someone with no right to work there yet. Change it if you have one — what you answer is remembered.';
  // What you have COMPLETED, for "Highest level of education completed" / "Highest degree obtained". Still studying for a
  // bachelor's: "Some College" where the list has it, else your high school diploma — never the degree in progress.
  function eduCompleted(p) {
    const own = String((p && p.educationCompleted) || '').trim();
    const studying = !(p && p.gradYear) || Number(p.gradYear) >= new Date().getFullYear();
    const some = ['Some College', 'Some college, no degree', 'Some college coursework completed', 'Some University', 'Currently enrolled'];
    const hs = ['High School Diploma', 'High school diploma or equivalent', 'High School Diploma or GED', 'High School', 'High School Graduate', 'Secondary School', 'GED'];
    if (own && !/^some (college|university)|currently enrolled|in progress/i.test(own)) return [own];
    return studying || /^some/i.test(own) ? [own, ...some, ...hs].filter(Boolean) : (own ? [own] : null);
  }

  const BANK = [
    // A box that tells you the words to type: 'Please type "I agree" to confirm…' takes exactly those words (it got "Yes",
    // the first answer of "I have read…"). Flagged, since typing them agrees to the terms.
    { id: 'typed_phrase', q: 'Type the exact words the box asks for ("I agree")', kinds: ['text'], confirm: true, patterns: [/\b(type|typing|enter|entering|write|writing|input)\b.{0,30}\b(i agree|i accept|i acknowledge|i consent|i certify|i understand|agree|accept|acknowledged?)\b/], answer: (p, f) => { const raw = String((f && f.label) || ''), m = raw.match(/\b(?:type|typing|enter|entering|write|writing|input)\b[^"“'‘]{0,30}["“'‘]([^"”'’]{1,40})["”'’]/i); if (m) return m[1].trim(); const n = globalThis.APUtil.normalizeLabel(raw).match(/\b(?:type|typing|enter|entering|write|writing|input)\b.{0,30}?\b(i agree|i accept|i acknowledge|i consent|i certify|i understand)\b/); return n ? n[1].replace(/^i\b/, 'I') : null; } },
    // "Do you require work authorization?" then "If yes, what kind? … CPT · OPT · TN · J-1 · Other · I don't know · Not
    // applicable" (Waymo): CPT while you are studying on F-1, OPT once you have graduated
    { id: 'auth_kind', q: 'Which kind of work authorization (CPT, OPT, …)?', kinds: ['select', 'custom-select', 'radio', 'buttons'], when: f => (f.options || []).some(o => /^\s*(cpt|opt)\b/i.test(String((o && o.text) || o || '').trim())), patterns: [/\bwhat (kind|type)\b.*\b(authori[sz]ation|sponsorship|visa)\b/, /\b(kind|type) of (work )?authori[sz]ation\b/], answer: p => {
      const v = String(p.visaType || ''), need = U.yesNo(p.needSponsorship), studying = !(Number(p.gradYear) && Number(p.gradYear) < new Date().getFullYear());
      if (need === 'no' || U.yesNo(p.usCitizen) === 'yes') return ['Not applicable', 'N/A', 'None'];
      if (/\bf-?1\b/i.test(v)) return studying ? ['CPT', 'CPT (Curricular Practical Training)'] : ['OPT', 'STEM OPT'];
      if (/\bj-?1\b/i.test(v)) return ['J-1'];
      if (/\btn\b/i.test(v)) return ['TN'];
      return null;
    }, confirm: true },
    // "When would you like to intern with us?" Summer · Off-cycle · Open to either (QuantCo): from your start date
    { id: 'intern_season', q: 'Which internship season (Summer / off-cycle)?', kinds: ['select', 'custom-select', 'radio', 'buttons'], when: f => (f.options || []).some(o => /^\s*summer\b/i.test(String((o && o.text) || o || '').trim())), patterns: [/\bwhen would you like to (intern|start|join)\b/, /\b(which|what) (season|term|period|cycle)\b.*\bintern/, /\b(winter|summer|fall|spring|autumn) or (a |an )?(winter|summer|fall|spring|autumn) intern/, /\bprefer\b.{0,30}\b(winter|summer|fall|spring|autumn)\b.{0,30}\bintern/], answer: p => { const m = String(p.availableStart || '').match(/([a-z]+)/i), mi = m && U.monthNumber(m[1]); return mi && mi >= 5 && mi <= 7 ? ['Summer'] : null; }, confirm: true },
    // "If offered a position, will you be able to start within 3 weeks?" (CFS): from your start date
    { id: 'start_within', q: 'Able to start within N weeks of an offer?', kinds: ['select', 'custom-select', 'radio', 'buttons'], patterns: [/\b(start|begin|join)\b.{0,15}\bwithin (\d+|one|two|three|four|five|six|eight) (days?|weeks?|months?)\b/], answer: (p, f) => {
      const m = String(p.availableStart || '').match(/([a-z]+)\.?\s+((?:19|20)\d\d)/i), mi = m && U.monthNumber(m[1]); if (!mi) return null;
      const L = U.normalizeLabel(String((f && f.label) || '')), w = L.match(/\bwithin (\d+|one|two|three|four|five|six|eight) (days?|weeks?|months?)\b/); if (!w) return null;
      const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, eight: 8 }, k = NUM[w[1]] || Number(w[1]), days = /^day/.test(w[2]) ? k : /^week/.test(w[2]) ? k * 7 : k * 30;
      return new Date(Number(m[2]), mi - 1, 1) <= new Date(Date.now() + days * 864e5) ? Y : N;
    }, confirm: true },
    // "Are you interested in an Intern position (3 months) or a Co-op position (4 or 6 months)?" (CFS): from your weeks
    { id: 'intern_or_coop', q: 'Internship or co-op?', kinds: ['select', 'custom-select', 'radio', 'buttons'], when: f => (f.options || []).some(o => /^\s*intern/i.test(String((o && o.text) || o || '').trim())) && (f.options || []).some(o => /\bco-?op\b/i.test(String((o && o.text) || o || '').trim())), patterns: [/\bintern\w*\b.*\bco-?op\b|\bco-?op\b.*\bintern/], answer: p => { const w = parseFloat(p.weeksAvailable); return !w ? null : w <= 14 ? ['Intern', 'Internship'] : ['Either', 'Co-op']; }, confirm: true },
    // "Please enter your relevant employment … using the + Add Another Employment link." over one option, "Thank you"
    // (Lyft): an instruction to acknowledge, not a question
    { id: 'instruction_ack', q: 'Acknowledge an instruction (Thank you / OK)', kinds: ['select', 'custom-select', 'radio', 'buttons'], when: f => { const o = (f.options || []).map(o => String((o && o.text) || o || '').trim()).filter(t => t && !/^(select|choose|please select)\b/i.test(t)); return o.length === 1 && /^(thank you|thanks|ok|okay|got it|noted|i understand|i undertand|understood)[.!]?$/i.test(o[0]); }, patterns: [/\b(please|kindly|remember|note|make sure|be sure)\b/], exclude: /\b(privacy|polic(y|ies)|terms|consent|agree\w*|personal data|gdpr|certif\w*|attest\w*|truth\w*|accura\w*|legal\w*|law|background check|record\w*|monitor\w*|ai[- ]use|artificial intelligence|plagiar\w*|falsif\w*)\b/, answer: (p, f) => (f.options || []).map(o => String((o && o.text) || o || '').trim()).filter(t => /^(thank you|thanks|ok|okay|got it|noted|i understand|i undertand|understood)[.!]?$/i.test(t)) },
    // "Please select your immigration status (Singapore and Hong Kong Applicants only)" with an N/A option (Squarepoint),
    // when you are not one of them: N/A
    { id: 'others_only', q: 'A question only for applicants elsewhere (… applicants only)', kinds: ['select', 'custom-select', 'radio', 'buttons', 'checkbox'], when: f => (f.options || []).some(o => /^(n\/?a|not applicable)\b/i.test(String((o && o.text) || o || '').trim())), patterns: [/\bapplicants only\b/, /\bonly (for|applies to) (applicants|candidates) (in|from|applying (to|for))\b/], answer: (p, f) => {
      const L = U.normalizeLabel(String((f && f.label) || '')), home = String(p.country || '').toLowerCase();
      if (!home) return null;
      const alias = /^(united states|usa|us)$/.test(home) ? /\b(united states|u ?s ?a?|us|america|american)\b/ : new RegExp('\\b' + home.replace(/[^a-z ]/g, '') + '\\b');
      if (alias.test(L)) return null;   // it is for you: yours to answer
      return (f.options || []).map(o => String((o && o.text) || o || '').trim()).filter(t => /^(n\/?a|not applicable)\b/i.test(t));
    } },
    { id: 'in_person', q: 'Able to work in person / on site?', patterns: [/\b(work|be) (in[- ]person|on[- ]?site|in (the )?office)\b/, /\b(\d) days (a|per) week\b.*\b(office|in[- ]person|on[- ]?site)\b/, /\bhybrid\b.*\b(able|willing|comfortable)\b/], answer: 'Yes' },
    // "Which degrees have you already completed? (select all that apply)": I have not yet completed a degree · Associate ·
    // Bachelor's · … (Shield AI): what you have finished, never the degree you are studying for
    { id: 'degrees_completed', q: 'Degrees already completed', kinds: ['select', 'custom-select', 'radio', 'buttons', 'checkbox'], when: f => (f.options || []).some(o => /\b(not (yet )?completed|no degree|none)\b/i.test(String((o && o.text) || o || ''))), patterns: [/\b(which|what) degrees? (have you|you have) (already )?(completed|earned|obtained|received|finished)\b/, /\bdegrees? (already )?(completed|earned|obtained)\b/], answer: (p, f) => {
      const done = String(p.educationCompleted || '').toLowerCase();
      if (!done || /\b(some college|high school|secondary|ged|currently enrolled|some university)\b/.test(done)) return (f.options || []).map(o => String((o && o.text) || o || '').trim()).filter(t => /\b(not (yet )?completed|no degree)\b|^none\b/i.test(t));
      return null;   // (a degree you have finished: yours to tick)
    } },
    { id: 'hs_diploma', q: 'High school diploma or equivalent?', kinds: ['select', 'custom-select', 'radio', 'buttons', 'checkbox'], exclude: /\b(what|which|when|in what) (year|date|month)\b|\byear\b|\bwhen (did|do|will|were) you\b/, patterns: [/\bhigh school diploma\b/, /\bdiploma\b.*\b(or|\/) ?(a )?(ged|equivalent)\b/, /\bgraduated? (from )?high school\b/, /\bcompleted (high|secondary) school\b/], answer: Y },
    { id: 'meets_education_req', q: 'Meet the education / age requirement (diploma, full-time bachelor\'s)?', patterns: [/\b(high school|secondary school|diploma|ged)\b.*\b(meet|have|hold|completed?)\b/, /\b(meet|meets)\b.*\b(educational|education|academic) requirement\b/, /\benrolled in (a )?full[- ]time (bachelor|undergraduate|degree)/], answer: ['Yes, I meet this requirement', 'Yes'] },
    { id: 'gov_banking', q: 'Employed (or family employed) by a government banking agency / public accounting firm?', patterns: [/\b(government|federal|state) banking agenc/, /\bpublic accounting firm\b/, /\bbank(ing)? regulator\b/], answer: ['No'] },
    { id: 'coi_relationships', q: 'Conflict of interest: relationships with employees, board members, competitors or clients?', patterns: [/\b(relative|family member)\b.*\b(close relationship|employee|board member)\b/, /\bclose relationship with\b/, /\bshare a (remote )?workspace\b/, /\b(competitor|counterparty|other financial institution)\b/, /\baffiliated\b.*\b(board|company|non-?profit|entity)\b/, /\boutside (business )?(activit|interest)/], answer: ['No'], confirm: true },
    { id: 'considering_masters', q: 'Considering a Master\'s degree?', patterns: [/\b(considering|planning|intend\w*)\b.*\bmaster/], answer: p => p.considerMasters || 'No' },
    { id: 'previous_universities', q: 'Add previous universities / degrees?', patterns: [/\b(include|add)\b.*\b(previous|other|additional)\b.*\b(universit|degree|school|college)/], answer: 'No' },
    { id: 'has_experience', q: 'Do you have employment experience?', patterns: [/\b(do you have|have you had) (any )?(employment|work) experience\b/, /\b(do you have|have you had) (any )?(?:(?:prior|previous|relevant|professional|paid) )*(?:employment|work|internship|job|professional)(?:(?: ?(?:\/|or|and|&) ?| )(?:employment|work|internship|job|professional))+ experience\b/], answer: p => (Array.isArray(p.experiences) && p.experiences.length ? 'Yes' : 'No') },
    { id: 'major_category', q: 'Major category (STEM / Business / Liberal Arts)', patterns: [/\b(categori[sz]e|category of|type of) (your )?major\b/, /\bmajor (category|type|area)\b/], answer: p => p.majorCategory || (/(computer|engineer|math|statistic|physics|data|chemi|biolog)/i.test(p.major || '') ? ['STEM'] : /(business|finance|accounting|management|marketing)/i.test(p.major || '') ? ['Business'] : ['Liberal Arts', 'Social Science', 'Humanities']) },
    // "Will you be graduating before September 2027?" / "Do you graduate by May 2027?" / "...after December 2027?"
    { id: 'grad_before', q: 'Graduating before / after the stated date?', kinds: ['select', 'custom-select', 'radio', 'buttons'], patterns: [/\bgraduat\w*\b.*\b(before|by|prior to|after|no later than|no earlier than)\b.*\b(19|20)\d\d\b/], answer: (p, f) => {
      const gy = parseInt(p.gradYear, 10); if (!gy) return null;
      const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
      const mOf = s => { const i = MONTHS.indexOf(String(s || '').slice(0, 3).toLowerCase()); return i < 0 ? null : i + 1; };
      const text = String((f && (f.question || f.label)) || '');
      const r = text.match(/\b(before|by|prior to|after|no later than|no earlier than)\b\s+(?:(?:the\s+)?(?:end of\s+)?([A-Za-z]{3,9})\.?\s+)?((?:19|20)\d\d)/i); if (!r) return null;
      const gm = mOf(p.gradMonth) || 5, key = (y, m) => y * 12 + m, g = key(gy, gm);
      const op = r[1].toLowerCase(), y = +r[3], m = mOf(r[2]);
      if (op === 'after' || op === 'no earlier than') return g > key(y, m || 12) ? Y : N;
      if (op === 'before' || op === 'prior to') return g < key(y, m || 1) ? Y : N;
      return g <= key(y, m || 12) ? Y : N;   // by / no later than
    } },
    { id: 'seeking_internship', q: 'Looking for a summer internship?', kinds: ['select', 'custom-select', 'radio', 'buttons'], patterns: [/\b(are you|you are)\b.*\b(looking|seeking|applying) for (an? |the )?(summer |20\d\d )?(internship|intern|co-?op)\b/], answer: Y },
    // "Are you projected to graduate between May 2026 and December 2029?" -> compare with the profile's graduation date
    { id: 'grad_window', q: 'Graduating within the stated window?', patterns: [/\bgraduat\w*\b.*\bbetween\b.*\b(19|20)\d\d\b.*\b(19|20)\d\d\b/, /\bgraduat\w*\b.*\b(from|in)\b.*\b(19|20)\d\d\b.*\b(to|through|-)\b.*\b(19|20)\d\d\b/], answer: (p, f) => {
      const gy = parseInt(p.gradYear, 10); if (!gy) return null;
      const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
      const mOf = s => { const i = MONTHS.indexOf(String(s || '').slice(0, 3).toLowerCase()); return i < 0 ? null : i + 1; };
      const text = String((f && (f.question || f.label)) || '');
      const parts = [...text.matchAll(/(?:([A-Za-z]{3,9})\.?\s+)?((?:19|20)\d\d)/g)].map(m => ({ y: +m[2], m: mOf(m[1]) }));
      if (parts.length < 2) return null;
      const gm = mOf(p.gradMonth) || 5;
      const key = (y, m) => y * 12 + m;
      const lo = key(parts[0].y, parts[0].m || 1), hi = key(parts[parts.length - 1].y, parts[parts.length - 1].m || 12);
      return key(gy, gm) >= lo && key(gy, gm) <= hi ? Y : N;
    } },
    // "Will this be your final internship before graduating?" (Palantir): the internship's summer against the last summer
    // before you graduate (May 2029 → summer 2028 is the last; a December graduate also has that year's summer)
    { id: 'final_internship', q: 'Will this be your final internship before graduating?', kinds: ['select', 'custom-select', 'radio', 'buttons'], patterns: [/\b(final|last)\b.{0,30}\binternship\b.{0,40}\b(before|prior to|until)\b.{0,20}\bgraduat/, /\binternship\b.{0,30}\b(the )?(final|last) (one )?(before|prior to) (you |your )?graduat/], answer: p => {
      const gy = parseInt(p.gradYear, 10); if (!gy) return null;
      const t = String(p.targetTerm || p.availableStart || '').match(/\b(20\d\d)\b/); if (!t) return null;
      const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
      const gm = MONTHS.indexOf(String(p.gradMonth || '').slice(0, 3).toLowerCase()) + 1 || 5;
      const last = gm >= 9 ? gy : gy - 1, y = +t[1];
      return y === last ? Y : y < last ? N : null;   // (an internship after graduating: not this question's case)
    } },
    // "Are you graduating within the next 12 months?" / "...within the next year?": months from today to your graduation
    // "The start date for this role falls in 2027. Are you able to start between January 2027 and September 2027?" (Pinterest)
    { id: 'start_between', q: 'Able to start between two dates?', kinds: ['select', 'custom-select', 'radio', 'buttons'], when: f => (f.options || []).some(o => /^\s*(yes|no)\b/i.test(String((o && o.text) || o || ''))), patterns: [/\b(able|available|can you|could you)\b.{0,25}\bstart\b.{0,25}\bbetween\b.*\b(19|20)\d\d\b/], answer: (p, f) => {
      const m = String(p.availableStart || '').match(/([a-z]+)\.?\s+((?:19|20)\d\d)/i), sm = m && U.monthNumber(m[1]); if (!sm) return null;
      const text = U.normalizeLabel(String((f && (f.question || f.label)) || ''));
      const d = [...text.matchAll(/\b(january|february|march|april|may|june|july|august|september|october|november|december) ((?:19|20)\d\d)\b/g)].map(x => Number(x[2]) * 12 + U.monthNumber(x[1]));
      if (d.length < 2) return null;
      const at = Number(m[2]) * 12 + sm;
      return at >= Math.min(d[0], d[1]) && at <= Math.max(d[0], d[1]) ? Y : N;
    }, confirm: true },
    // "By June 2029, will you obtain a Bachelor's Degree in Computer Science or a related field…?" (Pinterest): from your
    // graduation date, and your major when the question names a field
    { id: 'grad_by', q: 'Degree completed by a date?', kinds: ['select', 'custom-select', 'radio', 'buttons'], when: f => (f.options || []).some(o => /^\s*(yes|no)\b/i.test(String((o && o.text) || o || ''))), patterns: [/\bby (january|february|march|april|may|june|july|august|september|october|november|december) (19|20)\d\d\b.*\b(obtain|complete|earn|receive|finish|graduate|have|hold)\b.*\b(degree|bachelor|master|diploma)\b/, /\b(obtain|complete|earn|receive|finish)\b.*\b(degree|bachelor|master)\b.*\bby (january|february|march|april|may|june|july|august|september|october|november|december) (19|20)\d\d\b/], answer: (p, f) => {
      const gy = parseInt(p.gradYear, 10), gm = U.monthNumber(p.gradMonth) || 5; if (!gy) return null;
      const text = U.normalizeLabel(String((f && (f.question || f.label)) || ''));
      const by = text.match(/\bby (january|february|march|april|may|june|july|august|september|october|november|december) ((?:19|20)\d\d)\b/); if (!by) return null;
      if (/\bmaster|\bph ?d|\bdoctor/.test(text) && !/\bbachelor/.test(text) && !/master|ph ?d|doctor/i.test(String(p.educationLevel || p.degree || ''))) return null;
      // "…in Computer Science or a related field": only when your major is one
      if (/\b(computer science|computer engineering|software|related (technical )?field|engineering|mathematics|statistics|data science)\b/.test(text)) { const major = String(p.major || p.majorOptions || '').toLowerCase(); if (!/\b(computer|software|data|math\w*|statistic\w*|engineering|physics|informatics|information)\b/.test(major)) return null; }
      return gy * 12 + gm <= Number(by[2]) * 12 + U.monthNumber(by[1]) ? Y : N;
    }, confirm: true },
    // "Have you completed your junior year of study … or are you a graduate student?" (Hermeus): from your graduation year
    { id: 'completed_year', q: 'Completed your freshman / sophomore / junior year?', kinds: ['select', 'custom-select', 'radio', 'buttons'], when: f => (f.options || []).some(o => /^\s*(yes|no)\b/i.test(String((o && o.text) || o || '').trim())), patterns: [/\bcompleted (your |the )?(freshman|first|sophomore|second|junior|third) year\b/], answer: (p, f) => {
      const gy = Number(p.gradYear); if (!gy) return null;
      const now = new Date(), ayEnd = now.getMonth() >= 6 ? now.getFullYear() + 1 : now.getFullYear(), standing = 4 - (gy - ayEnd);   // 1 freshman … 4 senior, this academic year
      const L = U.normalizeLabel(String((f && f.label) || '')), need = /\b(freshman|first)\b/.test(L) ? 1 : /\b(sophomore|second)\b/.test(L) ? 2 : 3;
      if (/\bgraduate student\b/.test(L) && /master|ph ?d|doctor/i.test(String(p.educationLevel || ''))) return Y;
      return standing > need ? Y : N;   // ("completed your junior year": a senior now)
    }, confirm: true },
    // "Will you be enrolled as a student at a Canadian post-secondary institution for the duration of your internship?" (Kepler)
    { id: 'enrolled_country', q: 'Enrolled at a school in a given country?', kinds: ['select', 'custom-select', 'radio', 'buttons'], when: f => (f.options || []).some(o => /^\s*(yes|no)\b/i.test(String((o && o.text) || o || '').trim())), patterns: [/\b(enrolled|student|studying)\b.*\b(canadian|american|u ?s|british|uk|australian|indian|irish|german|french|singaporean)\b.*\b(institution|university|college|school|post[- ]?secondary)\b/], answer: (p, f) => {
      const home = String(p.schoolCountry || p.country || '').toLowerCase(); if (!home) return null;
      const ADJ = { canadian: 'canada', american: 'united states', 'u s': 'united states', us: 'united states', british: 'united kingdom', uk: 'united kingdom', australian: 'australia', indian: 'india', irish: 'ireland', german: 'germany', french: 'france', singaporean: 'singapore' };
      const L = U.normalizeLabel(String((f && f.label) || '')), m = L.match(/\b(canadian|american|u ?s|british|uk|australian|indian|irish|german|french|singaporean)\b/); if (!m) return null;
      const named = ADJ[m[1]], mine = /^(us|usa|united states( of america)?)$/.test(home) ? 'united states' : /^(uk|united kingdom|england)$/.test(home) ? 'united kingdom' : home;
      return named === mine ? Y : N;
    }, confirm: true },
    // "Please confirm your availability for a 4-month internship." over "I am available …" / "I am NOT available …" (Kepler)
    { id: 'n_month_availability', q: 'Available for an internship of N months?', kinds: ['select', 'custom-select', 'radio', 'buttons'], when: f => (f.options || []).some(o => /\bnot available\b/i.test(String((o && o.text) || o || '').trim())), patterns: [/\b(availab\w*)\b.*\b(\d+|two|three|four|five|six|eight|twelve)[- ](month|week)s?\b/], answer: (p, f) => {
      const w = parseFloat(p.weeksAvailable); if (!w) return null;
      const L = U.normalizeLabel(String((f && f.label) || '')), m = L.match(/\b(\d+|two|three|four|five|six|eight|twelve)[- ](month|week)s?\b/); if (!m) return null;
      const NUM = { two: 2, three: 3, four: 4, five: 5, six: 6, eight: 8, twelve: 12 }, k = NUM[m[1]] || Number(m[1]), need = /^month/.test(m[2]) ? k * 4 : k;   // (12 weeks is a 3-month internship)
      const o = ((f && f.options) || []).map(o => String((o && o.text) || o || '').trim()), yes = o.find(t => /\bavailable\b/i.test(t) && !/\bnot available\b/i.test(t)), no = o.find(t => /\bnot available\b/i.test(t));
      return w + 0.5 >= need ? (yes ? [yes] : null) : (no ? [no] : null);
    }, confirm: true },
    // "I'm a current student aiming to complete my degree in either Fall 2027 or Spring 2028." over Yes / No (Scale AI): Yes
    // only when your graduation is one of the terms it names
    { id: 'grad_terms', q: 'Graduating in the term(s) named (Fall 2027 or Spring 2028)?', kinds: ['select', 'custom-select', 'radio', 'buttons'], when: f => (f.options || []).some(o => /^\s*(yes|no)\b/i.test(String((o && o.text) || o || ''))), patterns: [/\b(complete|completing|finish|finishing|graduat\w*|earn|earning|receive|receiving)\b.{0,50}\b(spring|summer|fall|autumn|winter|january|february|march|april|may|june|july|august|september|october|november|december) (?:of )?(19|20)\d\d\b/], exclude: /\bwithin (the )?(next|coming)\b|\b(before|after|by|prior to|no later than|or (earlier|later|before|after))\b|\boffers?\b/, answer: (p, f) => {
      const gy = parseInt(p.gradYear, 10); if (!gy) return null;
      const M = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
      const gm = M.findIndex(m => m.startsWith(String(p.gradMonth || '').slice(0, 3).toLowerCase())) + 1 || 5;
      const text = U.normalizeLabel(String((f && (f.question || f.label)) || ''));
      const named = [...text.matchAll(/\b(spring|summer|fall|autumn|winter|january|february|march|april|may|june|july|august|september|october|november|december) (?:of )?((?:19|20)\d\d)\b/g)];
      if (!named.length) return null;
      // each term as months (a December graduate is "Fall" or "Winter"); "between December 2027 and June 2028" is a range
      const SEASON = { spring: [1, 5], summer: [6, 8], fall: [9, 12], autumn: [9, 12], winter: [12, 14] };
      const span = (t, y) => { const mi = M.indexOf(t) + 1, s = mi ? [mi, mi] : SEASON[t]; return [Number(y) * 12 + s[0], Number(y) * 12 + s[1]]; };
      const at = gy * 12 + gm, rs = named.map(([, t, y]) => span(t, y));
      const mine = /\bbetween\b/.test(text) && rs.length === 2 ? rs[0][0] <= at && at <= rs[1][1] : rs.some(([a, b]) => a <= at && at <= b);
      return mine ? Y : N;
    } },
    // "I confirm my availability for a Summer 2027 (May/June start) Internship" over Yes / No (Scale AI): from your start date
    { id: 'summer_confirm', q: 'Available for the internship term named (Summer 2027)?', kinds: ['select', 'custom-select', 'radio', 'buttons'], when: f => (f.options || []).some(o => /^\s*(yes|no)\b/i.test(String((o && o.text) || o || ''))), patterns: [/\b(confirm|am|are you|will you be)\b.{0,25}\bavailab\w*\b.{0,25}\b(summer|fall|autumn|winter|spring) (19|20)\d\d\b/], answer: (p, f) => {
      const m = String(p.availableStart || '').match(/([a-z]+)\.?\s+((?:19|20)\d\d)/i), sm = m && U.monthNumber(m[1]); if (!sm) return null;
      const text = U.normalizeLabel(String((f && (f.question || f.label)) || ''));
      const t = text.match(/\b(summer|fall|autumn|winter|spring) ((?:19|20)\d\d)\b/); if (!t) return null;
      // the latest start month the posting names ("May/June start"), else the term's own: June for a summer internship
      const said = [...text.matchAll(/\b(january|february|march|april|may|june|july|august|september|october|november|december)\b/g)].map(x => U.monthNumber(x[1])).filter(Boolean);
      const latest = said.length ? Math.max(...said) : { spring: 2, summer: 6, fall: 9, autumn: 9, winter: 1 }[t[1]];
      return Number(m[2]) === Number(t[2]) && sm <= latest ? Y : Number(m[2]) > Number(t[2]) || (Number(m[2]) === Number(t[2]) && sm > latest + 1) ? N : null;
    }, confirm: true },
    { id: 'grad_within', q: 'Graduating within the next N months?', kinds: ['select', 'custom-select', 'radio', 'buttons'], patterns: [/\bgraduat\w*\b.{0,30}\bwithin (the )?(next |coming )?(\d{1,2}|one|two|three|six|nine|twelve|eighteen) (months?|years?)\b/, /\bgraduat\w*\b.{0,30}\bwithin (the )?(next|coming) year\b/], answer: (p, f) => {
      const gy = parseInt(p.gradYear, 10); if (!gy) return null;
      const text = U.normalizeLabel(String((f && (f.question || f.label)) || ''));
      const W = { one: 1, two: 2, three: 3, six: 6, nine: 9, twelve: 12, eighteen: 18 };
      const r = text.match(/\bwithin (?:the )?(?:next |coming )?(\d{1,2}|one|two|three|six|nine|twelve|eighteen)? ?(months?|years?|year)\b/); if (!r) return null;
      const n = (r[1] ? (W[r[1]] || +r[1]) : 1) * (/^year/.test(r[2]) ? 12 : 1);
      const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
      const gm = MONTHS.indexOf(String(p.gradMonth || '').slice(0, 3).toLowerCase()) + 1 || 5;
      const now = new Date(), left = (gy * 12 + gm) - (now.getFullYear() * 12 + now.getMonth() + 1);
      return left <= n ? Y : N;
    } },
    // "When will you be available to work as a full-time, permanent employee?" (Roblox): the season after you graduate
    { id: 'fulltime_start', q: 'When could you start full-time (after graduating)?', kinds: ['select', 'custom-select', 'radio', 'buttons'], patterns: [/\bavailable to (work|start) as a full[- ]time\b/, /\bwhen (will|would|could|can) you (be available to )?(start|begin|work) (working )?(as a )?full[- ]time\b/, /\bfull[- ]time (start|availability|start date)\b/, /\bfull[- ]time (offer|role|position|opportunity)\b.*\bwhen (would|will|could|can) you (be available to )?(start|begin)\b/, /\b(earliest|soonest)\b.*\b(start|begin|commence)\b.*\bfull[- ]time\b/, /\b(start|begin|commence) full[- ]time (employment|work)\b/], answer: (p, f) => {
      const gy = parseInt(p.gradYear, 10); if (!gy) return null;
      const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
      const gm = MONTHS.indexOf(String(p.gradMonth || '').slice(0, 3).toLowerCase()) + 1 || 5;
      const back = ['Need to return to school and available upon graduation', 'Return to school and available upon graduation', 'Available upon graduation', 'Upon graduation', 'After graduation', 'After I graduate'];   // (still in school after the internship)
      // "August 2029 · February 2030 · …" (HRT's "earliest you are eligible to begin full-time employment"): the first one after you graduate
      const after = ((f && f.options) || []).map(o => String((o && o.text) || o || '').trim()).map(t => { const m = t.match(/^([a-z]{3,9})\.?\s+((?:19|20)\d\d)$/i), k = m && MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1; return k ? { t, at: Number(m[2]) * 12 + k } : null; }).filter(x => x && x.at > gy * 12 + gm).sort((a, b) => a.at - b.at);
      if (after.length) return [after[0].t].concat(back);
      if (gm <= 6) return [`Summer ${gy}`, `June ${gy}`, `July ${gy}`, `Fall ${gy}`, String(gy)].concat(back);
      if (gm <= 9) return [`Fall ${gy}`, `September ${gy}`, `October ${gy}`, String(gy)].concat(back);
      return [`Winter ${gy}`, `January ${gy + 1}`, `Spring ${gy + 1}`, String(gy + 1)].concat(back);
    }, confirm: true },
    // "Confirm the degree you are pursuing and your expected graduation." (Airbnb): "Bachelors - Sophomore (December 2028 - June 2029)"
    { id: 'degree_and_class', q: 'Degree and year (Bachelors - Sophomore …)', kinds: ['select', 'custom-select', 'radio', 'buttons'], patterns: [/\bdegree\b.*\b(expected )?graduation\b/, /\b(year|class) (in|of) (school|university|college)\b.*\bdegree\b/], when: (f) => (f.options || []).some(o => /\b(freshm[ae]n|sophomore|junior|senior)\b/i.test(String(o.text || o))), answer: (p, f) => {
      const cy = p.classYear || academicStanding(p), k = String(Array.isArray(cy) ? cy[0] : cy || '').toLowerCase(); if (!k) return null;
      const master = /master|mba|\bms\b|m\.s\./i.test(String(p.degree || ''));
      // the exact option, found by both words ("Bachelors - Senior (…)" would win a fuzzy match on "Bachelors - Sophomore")
      const yr = new RegExp('\\b' + (k === 'freshman' ? 'freshm[ae]n|first[- ]year' : k) + '\\b', 'i'), lv = master ? /^\s*master/i : /^\s*bachelor/i;
      const hit = ((f && f.options) || []).map(o => String((o && o.text) || o)).find(t => yr.test(t) && lv.test(t));
      return hit ? [hit] : null;
    }, confirm: true },
    // "Can you start on June 1, 2027?" / "Are you available to start by June 2027?": your available start against it
    { id: 'start_by', q: 'Can you start on / by the stated date?', kinds: ['select', 'custom-select', 'radio', 'buttons'], patterns: [/\b(can|could) you (start|begin)\b.*\b(on|by|in)\b.*\b20\d\d\b/, /\bavailable to (start|begin)\b.*\b(on|by)\b.*\b20\d\d\b/], answer: (p, f) => {
      const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
      const mOf = s => MONTHS.indexOf(String(s || '').slice(0, 3).toLowerCase()) + 1;
      const a = String(p.availableStart || '').match(/\b([A-Za-z]{3,9})\.?\s+(20\d\d)\b/); if (!a || !mOf(a[1])) return null;
      const q = String((f && (f.question || f.label)) || '').match(/\b([A-Za-z]{3,9})\.?\s+(?:\d{1,2}(?:st|nd|rd|th)?,?\s+)?(20\d\d)\b/); if (!q || !mOf(q[1])) return null;
      return (+a[2]) * 12 + mOf(a[1]) <= (+q[2]) * 12 + mOf(q[1]) ? Y : N;
    }, confirm: true },
    // "Which department are you most interested in?" (Five Rings: Quantitative Trading · Research · Software Development):
    // the one this posting is for
    { id: 'department', q: 'Which department / desk interests you most?', kinds: ['select', 'custom-select', 'radio', 'buttons'], fallthrough: true, exclude: /\b(first|second|third|1st|2nd|3rd|top) (choice|preference)\b|\brank/, patterns: [/\bwhich (department|division|desk|business area|group)\b[^?]{0,40}\b(interested|interest|apply|applying|prefer)\b/], answer: (p, f, ctx) => {
      const t = String((ctx && (ctx.jobTitle || ctx.title)) || '').toLowerCase(); if (!t) return null;
      const opts = ((f && f.options) || []).map(o => String((o && o.text) || o));
      const stem = w => w.toLowerCase().replace(/(ing|er|ers|ment|al)$/, '');
      const hit = opts.map(o => ({ o, n: o.toLowerCase().split(/[^a-z]+/).filter(w => w.length > 3 && t.includes(stem(w))).length })).sort((a, b) => b.n - a.n)[0];
      return hit && hit.n ? [hit.o] : null;
    }, confirm: true },
    // "Have you completed any internships? If yes, were any of them at a hedge fund or a proprietary trading firm?" (Aquatic)
    { id: 'internships_hf', q: 'Internships, and any at a hedge fund / prop trading firm?', kinds: ['select', 'custom-select', 'radio', 'buttons'], patterns: [/\binternships?\b.*\b(hedge fund|proprietary trading|prop trading|trading firm)\b/, /\binternship experience at (a )?(hedge fund|proprietary trading firm|prop trading firm|trading firm)\b/], answer: (p, f) => {
      const ex = Array.isArray(p.experiences) ? p.experiences : null; if (!ex) return null;
      const ins = ex.filter(e => /\bintern(ship)?\b|\bco-?op\b/i.test(String((e && e.title) || '')));
      const HF = /\b(hedge fund|prop(rietary)? trading|trading firm|citadel|jane street|two sigma|d\. ?e\. shaw|hudson river|jump trading|susquehanna|sig\b|optiver|imc\b|drw\b|five rings|akuna|virtu|tower research|millennium|point72|bridgewater|renaissance|aqr\b|balyasny|de shaw|old mission|flow traders|wolverine|ctc\b|chicago trading)/i;
      const hf = ins.some(e => HF.test(`${e.company || ''} ${e.title || ''}`));
      const opts = ((f && f.options) || []).map(o => String((o && o.text) || o));
      // a plain Yes / No ("Do you have relevant internship experience at a proprietary trading firm?", DV Trading): from your
      // experience (not the two-part "Have you completed any internships? If yes, were any at…", Aquatic)
      if (opts.length && opts.every(o => /^\s*(yes|no)\b/i.test(o)) && !/\bif (yes|so)\b/i.test(String((f && f.label) || ''))) { const o = opts.find(x => (hf ? /^\s*yes\b/i : /^\s*no\b/i).test(x)); return o ? [o] : null; }
      const want = !ins.length ? /^\s*no\b/i : hf ? /\bwithin (a )?(hedge fund|proprietary)|\bat (a )?(hedge fund|proprietary)/i : /\bnot (within|at)\b/i;
      const hit = opts.find(o => want.test(o) && (ins.length ? /^\s*yes\b/i.test(o) : true));
      return hit ? [hit] : null;
    }, confirm: true },
    // ---------------- eligibility & immigration
    { id: 'cpt_opt', q: 'Does your work authorization involve CPT / OPT?', exclude: /\b(when|expire|expires|expiration|expiry|end date|start date)\b|\b(what|which) (type|kind)\b/, patterns: [/\b(cpt|opt|curricular practical|optional practical|practical training)\b/], answer: (p, f) => {
      if (!/f-?1|cpt|opt/i.test(p.visaType || '')) return p.visaType ? N : null;
      const L = `${(f && f.label) || ''} ${(f && f.question) || ''}`;
      const stillStudent = !p.gradYear || parseInt(p.gradYear, 10) * 12 + 6 > new Date().getFullYear() * 12 + new Date().getMonth() + 1;
      if (/\b(have you|did you|how (many|much))\b[^?]{0,30}\b(used|use|utili[sz]ed|participated|been on|months)\b/i.test(L)) return /\bcpt\b|curricular/i.test(L) ? null : (stillStudent ? N : null);   // what you have used, not what you may use
      if (/\bopt\b/i.test(L) && !/\bcpt\b|curricular/i.test(L) && /\b(currently|now|at (this|present) time|presently|already)\b/i.test(L) && !/\bfuture\b|\bwill\b/i.test(L)) return stillStudent ? N : Y;   // "currently on OPT?" — a student on F-1 is not (yet)
      return Y; }, confirm: true },
    // "Are you eligible for any treaty-based visa (E-3, TN, H-1B1)?" — only Australian (E-3), Canadian / Mexican (TN), Chilean
    // and Singaporean (H-1B1) citizens are; "…conditions requiring you to depart the U.S. (e.g., J visa two-year home
    // residency)?" — not on an F-1 (Bridgewater)
    // "Is your major classified as STEM eligible by your university?" (Bridgewater, for the STEM OPT extension): Yes for a
    // computing, engineering, maths, statistics or science major — to check with your international office
    { id: 'stem_major', q: 'Is your major STEM-designated (STEM OPT extension)?', kinds: ['select', 'custom-select', 'radio', 'buttons'], patterns: [/\bstem\b.{0,40}\b(eligible|designated|classified|degree|major|field|program|extension)\b/, /\b(major|degree|field of study|program)\b.{0,40}\bstem\b/], exclude: /\b(women|girls|clubs?|organi[sz]ations?|outreach|interest(ed)? in stem|why)\b/, answer: p => (/\b(comput\w+|software|engineering|mathematic\w*|maths?|statistic\w*|physics|chemistry|biolog\w*|data science|informatics|information (science|systems|technology)|econometrics|neuroscience|biochem\w*|astronomy|astrophysics|operations research|actuarial)\b/i.test(`${p.major || ''} ${p.secondMajor || ''} ${p.minor || ''}`) ? Y : null), confirm: true, note: 'Check with your international office that your major carries a STEM code.' },
    { id: 'treaty_visa', q: 'Eligible for a treaty visa (E-3, TN, H-1B1)?', patterns: [/\btreaty\b.{0,30}\bvisa/, /\b(e-?3|h-?1b1)\b.{0,20}\b(tn|e-?3|h-?1b1)\b/, /\bvisa classification\b.{0,80}\b(agreement|treaty)\b/], answer: (p, f) => {
      const c = String(p.citizenshipCountry || p.citizenship || p.nationality || '').toLowerCase(); if (!c) return null;
      return /australia|canad|mexic|chile|singapore/.test(c) ? null : (writeNA(f) ? 'N/A' : N);
    }, confirm: true },
    { id: 'home_residency', q: 'Subject to a J-1 two-year home-residency (or other departure) requirement?', patterns: [/\b(two|2)[- ]year home (country )?(residency|residence|physical presence)\b/, /\b212 ?\(e\)/, /\b(conditions?|requirements?)\b.{0,30}\b(depart|leave)\b.{0,30}\b(united states|u\.?s\.?|country)\b/, /\b(require|requires|requiring)\b.{0,12}\byou to (depart|leave)\b/, /\b(foreign|home) residency requirement\b/], answer: (p, f) => (/\bf-?1\b/i.test(String(p.visaType || '')) ? (writeNA(f) ? 'N/A' : N) : null), confirm: true },   // ("…If no, write N/A", Bridgewater: N/A — it got your visa sentence)
    { id: 'auth_other_country', q: 'Authorized to work in another country (UK, Canada, etc.)?', exclude: STATUS_ASK, patterns: AUTH_PATTERNS.concat([/\b(eligible|right|able|permission|permitted|allowed) to work\b/]), when: (f, ctx, p) => !!E().away(p, f, ctx) && E().about(f) !== 'sponsor', answer: N, confirm: true, note: ABROAD_NOTE },
    { id: 'sponsor_other_country', q: 'Need sponsorship to work in another country (UK, Canada, etc.)?', exclude: STATUS_ASK, patterns: [/\bsponsor/], when: (f, ctx, p) => !!E().away(p, f, ctx) && E().about(f) !== 'auth', answer: (p, f) => { const w = E().way(f); if (w === 'both') return null; const o = E().sponsorOption((f && f.options) || [], { needSponsorship: 'yes' }, w === 'inverse'); return o ? [o] : (w === 'inverse' ? N : Y); }, confirm: true, note: ABROAD_NOTE },
    { id: 'auth_us', q: 'Legally authorized to work in the United States?', exclude: new RegExp(STATUS_ASK.source + '|' + NEED_AUTH.source + '|\\b(provide|give|share|describe|explain|tell us)\\b[^?]{0,40}\\b(details?|information|more)\\b'), patterns: AUTH_PATTERNS, answer: (p, f, ctx) => ynList(E().auth(p, f, ctx)), confirm: true, note: 'Answered from Settings → Profile (left for you while that is empty). F-1 students usually answer Yes (CPT/OPT).' },
    { id: 'completed_year', q: 'Completed at least N year(s) of college by the internship?', kinds: ['select', 'custom-select', 'radio', 'buttons', 'checkbox'], patterns: [/\b(completed|finished)\b.*\b(at least|minimum of)\b.*\b(one|two|1|2) (full )?years?\b.*\b(college|university|undergraduate|coursework|study|studies)\b/, /\b(at least|minimum of) (one|1|two|2) years? of (college|university|undergraduate)\b/], answer: (p, f) => { const gy = parseInt(p.gradYear, 10); const want = /\b(two|2)\b/i.test(String((f && (f.question || f.label)) || '')) ? 2 : 1; if (!gy) return Y; const now = new Date(); const start = now.getMonth() >= 6 ? now.getFullYear() : now.getFullYear() - 1; const done = 4 - (gy - start) + 1; return done >= want ? Y : N; } },
    { id: 'prev_contractor', q: 'Been a contractor / consultant / temp for this company (now or before)?', patterns: [/\b(contractor|consultant|temp(orary)? (worker|employee)|vendor|agency worker|contingent worker)\b.*\b(for|with|at|to)\b/, /\b(been|worked as|currently|presently) (an? )?[\w&.'-]{0,25} ?(contractor|consultant|contingent worker)\b/, /\b(contractor|contingent worker|consultant)\b.*\?$/], answer: N, confirm: true },
    { id: 'sponsor_now', q: 'Currently require employer sponsorship (F-1 CPT/OPT, etc.)?', exclude: STATUS_ASK, patterns: [/\b(currently|now|presently|at this time)\b.*\bsponsor/, /\bsponsor.*\b(currently|now|presently)\b/, /\brequire (employer )?sponsorship\b/, /\b(do|will|would) you (now |currently |ever )?(require|need)\b[^?]{0,20}\bwork authori[sz]ation\b/], answer: (p, f, ctx) => {
      const v = E().sponsor(p, f, ctx), free = f && (f.kind === 'text' || f.kind === 'textarea') && !(f.options && f.options.length);
      // "…require sponsorship…? If yes, please explain." in a box (DRW): "Yes. F-1 student visa — …"
      if (free && v === 'yes' && /\bif (yes|so)\b.{0,20}\b(explain|describe|elaborate|specify|provide details)\b/i.test(String((f && f.label) || '')) && visaSentence(p)) return `Yes. ${visaSentence(p)}`;
      return ynList(v);
    }, confirm: true, note: 'Forms that list F-1 CPT/OPT as sponsorship expect Yes from international students.' },
    { id: 'sponsor_future', q: 'Will you require sponsorship in the future?', exclude: STATUS_ASK, patterns: [/\b(employment|work) eligibility status\b/, /\bfuture\b.*\bsponsor/, /\bsponsor.*\bfuture\b/, /\bnow or in the future\b/, /\bvisa\b.*\b(sponsor|support)/], answer: (p, f, ctx) => {
      if (f && /\b(which|what) (type|kind)\b|\btype of (work )?(visa|authori[sz]ation|sponsorship)\b/i.test(`${f.label} ${f.question || ''}`)) return null;   // "what type of visa" → visa_type below
      return ynList(E().sponsor(p, f, ctx)); }, confirm: true, fallthrough: true },
    // "Do you currently hold a student visa which will allow you to work in the country you are applying for?" (Squarepoint)
    { id: 'student_visa_work', q: 'Hold a student visa that allows you to work there?', kinds: ['select', 'custom-select', 'radio', 'buttons', 'checkbox'], patterns: [/\b(hold|have)\b.{0,20}\bstudent visa\b/], answer: p => {
      if (/\b(f-?1|j-?1|m-?1|student)\b/i.test(String(p.visaType || ''))) return Y;
      if (U.yesNo(p.usCitizen) === 'yes' || /citizen|permanent resid|green card/i.test(String(p.citizenshipStatus || '')) && !/non/i.test(String(p.citizenshipStatus || ''))) return ['N/A', 'Not applicable', 'No'];
      return null;
    }, confirm: true },
    // "Please select the region you are currently located in": AMER · APAC · EMEA, from your country
    { id: 'world_region', q: 'Which region (AMER / EMEA / APAC) are you in?', kinds: ['select', 'custom-select', 'radio', 'buttons'], when: f => (f.options || []).filter(o => /^(amer|americas|amrs|namer|na|north america|latam|emea|europe|apac|asia[- ]pacific|asia)\b/i.test(String((o && o.text) || o || '').trim())).length >= 2, patterns: [/\bregion\b.*\b(located|based|living|live|reside|residing|currently in)\b/, /\b(located|based|living|live|reside|residing)\b.*\bregion\b/], answer: (p, f) => {   // ("Which region are you from?" is where you come from: yours to answer)
      const c = String(p.country || '').toLowerCase().trim(); if (!c) return null;
      // "New York · Illinois · Another State in the US · APAC · EMEA · Other" (Waymo): your state, else "Another State in the US"
      const o = ((f && f.options) || []).map(o => String((o && o.text) || o || '').trim()), st = String(p.state || '').toLowerCase().trim();
      if (st && o.some(t => t.toLowerCase() === st)) return [o.find(t => t.toLowerCase() === st)];
      const other = o.find(t => /\b(another|other|different) (state|u\.?s\.? state)\b.*\b(us|u\.?s\.?|united states)\b|\b(another|other) (us|u\.?s\.?) state\b/i.test(t));
      if (other && /^(united states|usa|us)$/.test(c)) return [other];
      if (/^(united states|usa|us|canada|mexico|puerto rico)$/.test(c)) return ['AMER', 'Americas', 'AMRS', 'NAMER', 'North America', 'NA'];
      if (/^(brazil|argentina|chile|colombia|peru|venezuela|ecuador|uruguay|paraguay|bolivia|guatemala|costa rica|panama|dominican republic|jamaica|trinidad and tobago|honduras|el salvador|nicaragua|haiti|bahamas|barbados|cuba)$/.test(c)) return ['LATAM', 'AMER', 'Americas', 'South America', 'Latin America'];
      if (/^(china|japan|india|singapore|hong kong|south korea|korea|taiwan|australia|new zealand|indonesia|malaysia|thailand|vietnam|philippines|pakistan|bangladesh|sri lanka|nepal|macau|mongolia|cambodia|myanmar|laos)$/.test(c)) return ['APAC', 'Asia Pacific', 'Asia-Pacific', 'Asia'];
      return ['EMEA', 'Europe, Middle East and Africa', 'Europe', 'Middle East', 'Africa'];
    } },
    // "This position is based in New York, New York. Do you currently reside in commutable proximity to a Lyft Office…" over
    // "I am willing to relocate…" · "I am not willing to relocate…" · "I already reside near a Lyft office…" (Lyft)
    { id: 'commute_relocate', q: 'Near the office, or willing to relocate?', kinds: ['select', 'custom-select', 'radio', 'buttons'], when: f => (f.options || []).some(o => /\bwilling to relocate\b/i.test(String((o && o.text) || o || '').trim())), patterns: [/\b(commut\w*|reside|residing|live|living|located)\b.{0,80}\b(office|proximity|distance)\b/, /\b(work out of|based in|required to work)\b.{0,60}\boffice\b/], answer: (p, f) => {
      const o = ((f && f.options) || []).map(o => String((o && o.text) || o || '').trim()), L = String((f && f.label) || '');
      const reside = o.find(t => /\balready (reside|live)\b|\b(reside|live) (near|within|close)\b/i.test(t)), willing = o.find(t => /\bwilling to relocate\b/i.test(t) && !/\bnot willing\b/i.test(t)), notWilling = o.find(t => /\bnot willing to relocate\b/i.test(t));
      const city = String(p.city || '').toLowerCase().trim(), office = ((L.match(/\b(?:based in|office in|located in|work out of a [^.]{0,30}? in)\s+([A-Z][A-Za-z.'-]+(?:\s+[A-Z][A-Za-z.'-]+){0,2})/) || [])[1] || '').toLowerCase();
      if (city && office && (office.includes(city) || city.includes(office)) && reside) return [reside];
      const r = U.yesNo(p.relocate);
      return r === 'yes' && willing ? [willing] : r === 'no' && notWilling ? [notWilling] : null;
    }, confirm: true },
    { id: 'visa_type', q: 'Current visa / immigration status', patterns: [/\bvisa (type|status|category)\b/, /\btype of (work )?visa\b/, /\b(which|what) (type|kind) of (work )?(visa|authori[sz]ation)\b/, /\bimmigration status\b/, /\bcurrent (visa|immigration)\b/, /\bwork (permit|visa) type\b/, /\b(visa|work authori[sz]ation|sponsorship) (would|will|do) you (need|require)\b/, /\b(list|describe|explain|specify|state)\b.{0,30}\b(type|kind)s? of (support|sponsorship|assistance)\b/, /\b(type|kind) of (support|sponsorship|assistance) you\b/, /\b(what|which) (type|kind) of (support|sponsorship|assistance)\b/, /\b(details?|information|more) (about|on|regarding) (the |your |any )?(sponsorship|work authori[sz]ation|visa|immigration)\b/, /\b(sponsorship|work authori[sz]ation|immigration) support you (may |will |would )?(need|require)\b/], answer: (p, f) => {
      const free = f && (f.kind === 'text' || f.kind === 'textarea') && !(f.options && f.options.length);
      if (free && visaSentence(p)) return visaSentence(p);
      // "what type of sponsorship you will require" over H-1B · STEM-OPT · TN · Other (Neighbor): CPT now, OPT and H-1B
      // later — not one of them alone; yours to pick
      if (!free && /\b(type|kind)s? of (support|sponsorship|assistance)\b/i.test(String((f && f.label) || ''))) return null;
      const own = !free && f && f.options && f.options.length ? E().statusOption(f.options, p) : null;   // "Visa Holder" · "F-1 (OPT/CPT)" · "Non-U.S. Citizen"
      return own ? [own] : p.visaType ? [p.visaType] : null; }, confirm: true },
    { id: 'us_citizen', q: 'Are you a U.S. citizen?', patterns: [/\bu\.?s\.? citizen/, /\bunited states citizen/, /\bare you a citizen\b/, /\bcitizen of the (united states|us)\b/, /\bus person\b|\bu\.s\. national\b/], answer: p => (U.yesNo(p.usCitizen) ? (U.yesNo(p.usCitizen) === 'yes' ? Y : N) : null), confirm: true },
    { id: 'perm_resident', q: 'Permanent resident / green card holder?', patterns: [/\bpermanent resident/, /\bgreen card/, /\blawful permanent/], answer: p => (U.yesNo(p.permanentResident) ? (U.yesNo(p.permanentResident) === 'yes' ? Y : N) : null), confirm: true },
    { id: 'citizenship_status', q: 'Citizenship status (select)', patterns: [/\bcitizenship status\b/, /\bresidency status\b/, /\bwork status\b/], answer: (p, f) => f && f.options && f.options.length && E().statusOption(f.options, p) ? [E().statusOption(f.options, p)] : p.citizenshipStatus ? [p.citizenshipStatus] : U.yesNo(p.usCitizen) === 'yes' ? ['U.S. Citizen', 'US Citizen', 'Citizen'] : U.yesNo(p.permanentResident) === 'yes' ? ['Permanent Resident', 'Green Card', 'Lawful Permanent Resident'] : U.yesNo(p.usCitizen) === 'no' ? ['Non-U.S. Citizen', 'Non-US citizen', 'Foreign national', 'Student visa', 'F-1', 'Other', 'Non-resident'] : null, confirm: true },
    { id: 'clearance', q: 'Security clearance', patterns: [/\bsecurity clearance\b/, /\bclearance (level|status)\b/, /\bhold (a |an )?(active )?clearance\b/], answer: ['No', 'None', 'N/A', 'I do not have'], confirm: false },
    { id: 'proof_eligibility', q: 'Can you provide proof of eligibility / complete I-9 on hire?', patterns: [/\bproof of (eligibility|identity|authori[sz]ation|employment)/, /\bi-?9\b/, /\bdocumentation (to|that) (prove|verif)/], answer: Y },
    { id: 'export_control', q: 'Export control / licence questions', when: f => !(f.options || []).some(o => /\b(citizen|permanent resid|green card|u\.?\s?s\.? person|foreign person)\b/i.test(String((o && o.text) || o || ''))), patterns: [/\bexport (control|licen[cs]e)\b/, /\bitar\b|\bear\b.*\bexport/], answer: null, note: 'Left for you: depends on citizenship.' },   // (a list of statuses is export_status's)

    // ---------------- choices and facts only you have (left for you, with a note — never guessed)
    // "Program Preference - First Choice", "Please rank the divisions…", "Group preference (max 2)": your call, not Prism's
    { id: 'division_pref', q: 'Division / program / group preferences and rankings', leave: true, patterns: [/\b(division|divisions|program|programs|programme|programmes|group|groups|business (area|unit|line)s?|desk|desks|sub-?divisions?|practice|practices|coverage (group|area)s?|industry (group|coverage)|product (group|area)s?)\b.*\b(choice|preference|preferences|rank|ranking|ranked|priority|priorities)\b/, /\b(choice|preference|rank|ranking|priority)\b.*\b(division|program|programme|group|business (area|unit|line)|desk|sub-?division|practice)s?\b/, /\brank (your|the following|these|them|in order)\b|\bin (order of|rank order of) (preference|interest)\b/, /\b(groups?|divisions?|desks?|practices?|business (areas?|units?))\b.*\binterest(ed|s)?\b|\binterest(ed|s)?\b.*\b(groups?|divisions?|desks?|practices?)\b/, /^(division|sub[- ]?division|business (area|unit|division|line)|desk|practice|coverage group|industry group|product group)$/], exclude: /\b(office|location|city|cities|region|regions|campus|site)s?\b/, answer: null, note: 'Division, program and group choices are yours to make — Prism leaves preferences and rankings for you.' },
    // SAT / ACT / GMAT scores ("Examination results"): not in your profile
    // "I prefer to share my test scores": Yes when Settings → Education has your SAT or ACT
    { id: 'share_test_scores', q: 'Share your test scores?', kinds: ['select', 'custom-select', 'radio', 'buttons'], patterns: [/\b(prefer|like|want|wish|choose|agree) to (share|submit|report|provide|include) (my |your )?(standardi[sz]ed )?(test )?scores\b/], answer: p => (p.satScore || p.actScore) ? Y : null, note: 'Yes when Settings → Education has your SAT or ACT; otherwise yours to decide.' },
    // a test-scores entry: "Test name" over SAT Total · SAT Math · ACT Total…, and the "Test score" box beside it
    { id: 'test_name', q: 'Which test (SAT / ACT)', kinds: ['select', 'custom-select'], patterns: [/^(standardi[sz]ed )?test( name| type)?$/, /^(name|type) of (the )?test$/], answer: (p, f) => {
      const opts = ((f && f.options) || []).map(o => String((o && o.text) || o || '').trim()), part = /\b(math|reading|writing|verbal|science|english|subject|essay)\b/i;
      if (p.satScore) { const o = opts.find(t => /^sat( (total|composite))?$/i.test(t)) || opts.find(t => /^sat\b/i.test(t) && !part.test(t)); if (o) return [o]; }
      if (p.actScore) { const o = opts.find(t => /^act( (total|composite))?$/i.test(t)) || opts.find(t => /^act\b/i.test(t) && !part.test(t)); if (o) return [o]; }
      return null;
    } },
    { id: 'test_score_row', q: 'Test score (beside the test name)', kinds: ['text', 'number'], patterns: [/^test (score|result)s?$/], answer: p => p.satScore || p.actScore || null, note: 'Your SAT total from Settings → Education (your ACT when there is no SAT), to go with the test chosen beside it.' },
    { id: 'test_scores', q: 'Standardized test scores (SAT / ACT / GMAT / GRE)', leave: true, kinds: ['text', 'number', 'select', 'custom-select'], patterns: [/\b(sat|act|gmat|gre|lsat|ib diploma|a-?levels?)\b.*\b(scores?|results?|composite|total|math|maths|verbal|reading|writing|percentile)\b/, /\b(scores?|results?)\b.*\b(sat|act|gmat|gre)\b/, /\bstandardi[sz]ed tests?\b/, /\b(test|exam|examination) (scores?|results?)\b/], exclude: /\b(drug|background|covid|medical)\b/, answer: (p, f) => testScore(p, f), note: 'That score isn\'t in your profile (Settings → Education has SAT and ACT) — add it yourself if you want to share it (usually optional).' },
    { id: 'interviewed_before', q: 'Interviewed with this company before?', leave: true, kinds: ['select', 'custom-select', 'radio', 'buttons'], patterns: [/\binterviewed (with|at|for)\b/, /\b(previously|ever|before|already) interviewed\b/, /\bprior interviews?\b/, /\binterview(ed)? with us\b/], answer: null, note: 'Prism doesn\'t know your interview history with this firm — answer it yourself.' },

    // ---------------- prior relationship with the employer
    // "Have you completed at least one previous internship? Please provide details." (Hermeus): from your experience — the
    // internships that have ended, in a sentence (a Yes / No list gets Yes or No)
    // "If you completed an internship this summer, please indicate whether you received a return offer" (Discover Citadel):
    // No when no internship on your resume ended this summer (it got Yes — as "have you completed an internship?"). An
    // internship that did end this summer: whether it led to an offer is yours to say.
    { id: 'return_offer', q: 'Received a return offer from this summer\'s internship?', kinds: ['select', 'custom-select', 'radio', 'buttons'], patterns: [/\breturn(ing)? offers?\b/, /\boffer to return\b/, /\binvited (you )?(back|to return)\b/], exclude: /\b(will be specific to|specific to the office|deadline)\b/, answer: (p, f) => {
      const now = new Date(), ex = Array.isArray(p.experiences) ? p.experiences : [], y = now.getMonth() < 5 ? now.getFullYear() - 1 : now.getFullYear();   // (the last summer: before June, last year's)
      // only about THIS summer's internship ("…your most recent internship?" — maybe one of years ago: yours to say)
      const L = `${(f && f.label) || ''} ${(f && f.question) || ''}`;
      if (!new RegExp(`\\b(this|this past|last|past) summer\\b|\\bsummer\\D{0,4}${y}\\b`, 'i').test(L)) return null;
      const summerEnd = e => { const m = String((e && e.end) || '').match(/([a-z]+)\.?\s+((?:19|20)\d\d)/i), mi = m && U.monthNumber(m[1]); return !!(mi && Number(m[2]) === y && mi >= 6 && mi <= 9); };
      const intern = e => /\bintern(ship)?\b|\bsummer (analyst|associate|engineer|fellow)\b/i.test(`${(e && e.title) || ''} ${(e && e.role) || ''}`);
      return ex.some(e => intern(e) && summerEnd(e)) ? null : N.concat(['No return offer', 'Not applicable', 'N/A']);
    }, confirm: true, note: 'An internship that ended this summer: say whether it led to an offer.' },
    { id: 'had_internship', q: 'Completed an internship before?', patterns: [/\b(completed|done|had|held) (at least (one|1) |any |an? )?(previous |prior |past )?internships?\b/, /\b(at least (one|1)|any) (previous |prior |past )?internships?\b/], exclude: /\b(hedge fund|proprietary|prop trading|trading firm|at (this|our) (company|firm))\b|\breturn(ing)? offers?\b|\boffer to return\b/, answer: (p, f) => {
      const ex = Array.isArray(p.experiences) ? p.experiences : []; const now = new Date(), cur = now.getFullYear() * 12 + now.getMonth() + 1;
      const endOf = e => { const m = String((e && e.end) || '').match(/([a-z]+)\.?\s+((?:19|20)\d\d)/i), mi = m && U.monthNumber(m[1]); return mi ? Number(m[2]) * 12 + mi : (/present|current|now/i.test(String((e && e.end) || '')) ? Infinity : null); };
      const done = ex.filter(e => /\bintern(ship)?\b|\bco-?op\b/i.test(String((e && e.title) || '')) && endOf(e) != null && endOf(e) < cur);
      const opts = ((f && f.options) || []).map(o => String((o && o.text) || o || '').trim());
      if (opts.length) return done.length ? Y : N;
      if (!done.length) return ex.length ? 'No' : null;
      return 'Yes. ' + done.map(e => `${e.title} at ${e.company}${e.start && e.end ? ` (${e.start} – ${e.end})` : ''}`).join('; ') + '.';
    }, confirm: true },
    // "Are you a current or former Alphabet employee…?" over "… · Never worked at Alphabet" (Waymo): the never option
    { id: 'never_employed', q: 'Never worked here (from a list of current / former / never)?', kinds: ['select', 'custom-select', 'radio', 'buttons'], when: f => (f.options || []).some(o => /\b(never|have not|haven't|not)( previously| ever)? (worked|been employed|been an? (employee|intern))\b/i.test(String((o && o.text) || o || '').trim())) && (f.options || []).some(o => /\b(current|former|previous)(ly)?\b/i.test(String((o && o.text) || o || '').trim())), patterns: [/\b(current|former)\b.*\b(employee|intern|contractor|worker|vendor)\b/, /\bhave you (ever )?worked (at|for)\b/, /\bhave you (ever |previously )?(been )?(employed|worked) (at|for|by)\b/], answer: (p, f) => (f.options || []).map(o => String((o && o.text) || o || '').trim()).filter(t => /\b(never|have not|haven't|not)( previously| ever)? (worked|been employed|been an? (employee|intern))\b/i.test(t)), confirm: true, note: 'Change it on forms from a past employer.' },
    { id: 'prev_employed', q: 'Previously employed by this company?', patterns: [/\b(previously|ever|before|formerly|in the past)\b.*\b(employed|worked|work|interned|intern)\b/, /\bformer [\w&.' -]{0,30}(employee|intern|contractor)\b/, /\bare you a former\b/, /\bworked (here|for us|at (the )?(company|firm))\b/, /\bhave you (ever )?(been )?(employed|worked)\b/, /\b(interned|intern(ship)?) (with|at|for) (us|the (company|firm)|this company)\b/, /\breturning intern\b/, /\bprevious(ly)? (interned|intern(ship)?)\b/], exclude: /\b(which|what) of (these|the following)\b|\bwhen would you like\b|\b(at least one|any|an?) (previous |prior |past )?internships?\b|\bcompleted (an? |any |at least one )?(previous |prior )?internship|\bgovernment official|\bpublic official|\bfinancial regulator|\bpolitically exposed|\bappl(y|ied|ication)\b/, answer: (p, f) => {
      const opts = ((f && f.options) || []).map(o => String((o && o.text) || o || '').trim()).filter(Boolean);
      const none = opts.find(t => /^none\b/i.test(t));
      if (!none || opts.some(t => /^\s*(yes|no)\b/i.test(t))) return N;
      const mine = (Array.isArray(p.experiences) ? p.experiences : []).map(e => U.normalizeLabel(String((e && e.company) || ''))).filter(c => c.length > 2);
      return opts.some(t => !/^none\b/i.test(t) && mine.some(c => c.includes(U.normalizeLabel(t)) || U.normalizeLabel(t).includes(c))) ? null : [none];
    }, confirm: true, note: 'Change to Yes on forms from a past employer.' },   // ("Which of these have you worked with?" lists tools — tech_checklist below)
    { id: 'know_employee', q: 'Know anyone who works at the company?', patterns: [/\bknow (anyone|someone|any (current )?employees?|of anyone)\b.*\b(works?|working|employed|company|firm|team)\b/, /\b(friends?|acquaintances?|connections?) (who )?(work|employed) (here|at|for)\b/], answer: N, confirm: true, note: 'Change to Yes if you have a contact there — they may count as a referral.' },
    { id: 'current_employee', q: 'Currently employed by this company?', patterns: [/\bcurrently (employed|work|working|an employee)\b.*\b(by|at|for|with)\b/, /\bcurrent (employee|contractor)\b/, /\bare you (a |an )?(current )?[\w&.' -]{0,30}employee\b/, /\bemployee id\b/, /\bare you an employee\b/], answer: N },
    // "We will only consider you for one program/location at a time…" over "I am NOT currently in process for another
    // Optiver program · I am currently in process…": from your tracker (it said NOT while you were in its Quants process)
    { id: 'other_program_in_process', q: 'Already in process for another program at this firm?', kinds: ['select', 'custom-select', 'radio', 'buttons'], patterns: [/\b(currently|already) in (the )?process for another\b/, /\bin process for another\b/, /\bone (program|programme|role|position|location)s?( ?\/ ?(program|programme|role|position|location))? at a time\b/], answer: (p, f, ctx) => {
      if (!ctx || typeof ctx.appliedBefore !== 'boolean') return null;
      const opts = ((f && f.options) || []).map(o => String((o && o.text) || o || '').trim());
      const notIn = opts.find(t => /\bnot (currently |already )?in (the )?process\b/i.test(t)), inP = opts.find(t => /\b(currently|already) in (the )?process\b/i.test(t) && !/\bnot\b/i.test(t));
      return ctx.appliedBefore ? (inP ? [inP] : Y) : (notIn ? [notIn] : N);
    }, confirm: true, note: 'From your tracker: an application at this company counts as in process.' },
    // "I have acquired professional work experience" (a recruits portal: "If you are applying to an internship or do not have
    // professional work experience, please answer 'No'"): internships, student jobs and fellowships are not professional
    // (full-time) experience
    { id: 'professional_experience', q: 'Professional (full-time) work experience?', kinds: ['select', 'custom-select', 'radio', 'buttons'], patterns: [/\b(acquired|gained|have|has|do you have)\b.{0,20}\bprofessional (work )?experience\b/], exclude: /\bwith\b|\byears?\b|\bhow (many|much)\b|\b(in|using) [a-z]+$/, answer: p => {
      const ex = Array.isArray(p.experiences) ? p.experiences : [];
      return ex.some(e => e && (e.company || e.title) && !/\b(intern(ship)?|co-?op|fellow(ship)?|assistant|tutor|ambassador|participant|student|volunteer|part[- ]time|trainee|extern(ship)?)\b/i.test(String(e.title || ''))) ? Y : N;
    }, confirm: true, note: 'Internships, student jobs and fellowships count as No here; say Yes if you have worked full time.' },
    { id: 'applied_before', q: 'Applied to this company before?', patterns: [/\b(applied|application)\b.*\b(before|previously|in the past|prior|earlier)\b/, /\b(previously|ever|before) applied\b/, /\bprior application\b/], answer: (p, f, ctx) => (ctx && typeof ctx.appliedBefore === 'boolean') ? (ctx.appliedBefore ? Y : N) : null, note: 'Says Yes when this company is in your tracker as applied.', confirm: true },
    { id: 'prev_applied', q: 'Previously applied to this company?', exclude: /\b(select|check|tick|choose|mark) all that apply\b/, patterns: [/\b(previously|before|ever|already|in the past)\b.*\bappl(ied|y|ication)\b/, /\bprior application\b/, /\bapplied (to|with) (us|this)\b/], answer: N, confirm: true },
    { id: 'relatives', q: 'Relatives / family employed at the company?', kinds: ['select', 'custom-select', 'radio', 'buttons', 'checkbox'], exclude: /\bpartner with (you|us|candidates|applicants)\b|\banchor days?\b|\breasonable (options|accommodations?)\b/, patterns: [/\b(relatives?|family members?|immediate family|spouse|partner|household members?|related to)\b.*\b(employ\w*|work\w*|company|firm|organi[sz]ation|affiliates?|here)\b/, /\bfamily (ties|connections)\b/, /\b(related to|close personal relationship)\b.*\b(anyone|someone|employee|currently works?|works? (for|at))\b/, /\b(relative|family member)s?\b.*\bworks?\b/], answer: N },
    { id: 'referred_by_employee', q: 'Referred by an employee?', kinds: ['select', 'custom-select', 'radio', 'buttons', 'checkbox'], patterns: [/\breferred by\b.*\b(employee|someone|anyone|current)\b/, /\bemployee referral\b/, /\bwere you referred\b/, /\bdo you have a referral\b/], answer: N, confirm: true },
    { id: 'alumni_program', q: 'Participated in a prior program / attended an event at this company?', kinds: ['select', 'custom-select', 'radio', 'buttons', 'checkbox'], patterns: [/\b(participated?|attend(ed)?|alumn\w*)\b.*\b(program|programme|event|summit|insight|bootcamp|info(rmation)? session|webinar|workshop|open day|superday)s?\b/], answer: N, confirm: true },
    { id: 'contact_employer', q: 'May we contact your current employer?', patterns: [/\bcontact your (current|present) employer\b/, /\bmay we contact\b/], answer: N },

    // ---------------- compliance / conduct
    { id: 'noncompete', q: 'Subject to a non-compete / restrictive covenant?', patterns: [/\bnon-?compet/, /\bnon-?solicit/, /\brestrictive covenant/, /\bcontractual (obligation|restriction|agreement)\b.*\b(prevent|restrict|prohibit)/, /\b(agreement|contract|obligation)s?\b.*\b(restrict|prevent|prohibit|limit)\b.*\b(work|employ|join)/, /\b(agreements?|contracts?|obligations?|restrictions?)\b.{0,80}\b(prevent|prohibit|limit|restrict)\w*\b.{0,60}\bperform\w*\b.{0,30}\b(duties|role|job|work|responsibilities)\b/], inverse: /\bfree (of|from)\b|\bno (non-?compete|restrictive|restrictions?|obligations?)\b/, answer: N },
    // "EXPORT CONTROLS … to determine your eligibility under U.S. law": U.S. citizen or national · permanent resident ·
    // refugee · asylee · None of the above (Anduril) — from your citizenship status
    { id: 'export_status', q: 'U.S. person for export controls (citizen, permanent resident, refugee, asylee)?', kinds: ['select', 'custom-select', 'radio', 'buttons'], when: f => ((f.options || []).some(o => /\bnone of (the above|these)\b|^\s*other\b/i.test(String((o && o.text) || o || ''))) && (f.options || []).some(o => /\b(citizen|permanent resid|green card)\b/i.test(String((o && o.text) || o || '')))) || ((f.options || []).some(o => /\bu\.?\s?s\.? person\b/i.test(String((o && o.text) || o || ''))) && (f.options || []).some(o => /\bforeign person\b/i.test(String((o && o.text) || o || '')))), patterns: [/\bexport[- ]control/, /\b(itar|ear)\b.*\b(eligib|u s person|us person)\b/, /\bu ?s person\b/], answer: p => {
      const s = String(p.citizenshipStatus || '').toLowerCase();
      if (U.yesNo(p.usCitizen) === 'yes' || /^(u ?s|united states) (citizen|national)/.test(s)) return ['A United States citizen or national', 'U.S. citizen', 'United States citizen', 'Citizen', 'U.S. person'];
      if (/permanent resid|green card|lpr/.test(s) || U.yesNo(p.permanentResident) === 'yes') return ['lawfully admitted for permanent residence', 'Green Card holder', 'Permanent resident', 'U.S. person'];
      if (/\brefugee\b/.test(s)) return ['admitted as a refugee', 'Refugee', 'U.S. person'];
      if (/\basyl/.test(s)) return ['admitted as an asylee', 'Asylee', 'U.S. person'];
      return s || U.yesNo(p.usCitizen) === 'no' ? ['None of the above', 'None of these apply to me', 'None', 'Other', 'Foreign person'] : null;   // ("A protected individual · Other", Shield AI: Other)
    }, confirm: true },
    // "Are you an immediate family member of someone holding such a position?" right after the question above (Tower)
    { id: 'pep_family', q: 'Family member / close associate of a government official?', kinds: ['select', 'custom-select', 'radio', 'buttons'], patterns: [/\b(immediate )?family member\b.*\b(such a (position|function|role)|government (official|position|function)|public official|politically exposed|senior (political|government))\b/, /\bclose (associate|relative)\b.*\b(such a (position|function|role)|politically exposed|government official|public official)\b/], answer: N, confirm: true },
    { id: 'gov_official', q: 'Government official / politically exposed?', patterns: [/\bgovernment (official|employee|position)\b/, /\bpublic official\b/, /\bpolitically exposed\b/, /\bpep\b/, /\bsovereign wealth\b/, /\bstate-?owned\b/], answer: N, confirm: true },
    { id: 'regulatory', q: 'Regulatory actions, licences, FINRA registration', patterns: [/\bregulatory (action|investigation|sanction|body)\b/, /\bdisciplinary action\b/, /\bbarred\b|\bsuspended\b|\bdebarred\b/, /\bfinra\b/, /\bseries (7|63|65|66|79|86|87)\b/, /\bregistered representative\b/, /\bprofessional licen[cs]e/], answer: ['No', 'None', 'N/A', 'Not applicable'], confirm: true },
    { id: 'conflict', q: 'Conflicts of interest / outside business activities?', patterns: [/\bconflict of interest\b/, /\boutside business\b/, /\boutside (activities|employment|interests)\b/], answer: N, confirm: true },
    { id: 'criminal', q: 'Criminal history', leave: true, patterns: [/\bconvicted\b/, /\bconvictions?\b/, /\bfelony\b/, /\bmisdemeanor\b/, /\bcriminal\b/, /\bpending charges\b/, /\bcharges?\b.{0,40}\b(pending|surface|against you|filed)\b/, /\barrested\b/], answer: null, note: 'Left for you to answer.' },   // ("Are you aware of any convictions or charges that may surface during the background check?", Solomon)
    { id: 'background_check', q: 'Consent to background check / drug screening?', patterns: [/\bbackground (check|screening|investigation)\b/, /\bdrug (test|screen)/, /\bconsent to .*(check|screen|verif)/], exclude: /\bconvict|\bcriminal\b|\barrest|\bcharges?\b.{0,40}\b(pending|surface|against|filed)\b/, answer: Y, confirm: true },
    // "Are you able to perform the essential functions of this job with or without reasonable accommodation?" is Yes (the
    // accommodation answer below said No: that you cannot do the job)
    { id: 'essential_functions', q: 'Able to perform the essential functions (with or without accommodation)?', kinds: ['select', 'custom-select', 'radio', 'buttons', 'checkbox'], patterns: [/\b(able|capable) to perform\b.*\bessential (job )?(functions|duties|requirements)\b/, /\bperform (the |these |all |those )?(essential|core) (job )?(functions|duties|requirements)\b/], answer: Y },
    { id: 'accommodation', q: 'Need an accommodation for the process?', exclude: /\bessential (job )?(functions|duties)\b|\b(able|willing|available) to (work|come|commute|report)\b|\banchor days?\b/, patterns: [/\baccommodations?\b/, /\breasonable adjustment/], answer: (p, f) => (f && (f.kind === 'text' || f.kind === 'textarea') && /\b(describe|explain|list|detail|specify|tell us)\b/i.test(String(f.label || ''))) ? 'None' : N },   // ("Please describe any need for…" in a box is answered "None", not "No")
    { id: 'sms_consent', q: 'Text message / SMS consent (left off — opt in yourself if you want recruiter texts)', patterns: [/\b(text messages?|sms|whatsapp|text me|texting|via text)\b/, /\bopt-? ?in to (text|sms)/, /\bcommunications? .*\b(sms|text)\b/], answer: N, confirm: true },
    // "What types of updates would you like to receive? *" on a talent community's sign-up (HRT): New Blog Posts · Company
    // Updates · DEI Student Programs · Early Student Programs · Events · Internship / Job Openings. The ones about roles,
    // programs and events you could apply to are ticked; blog posts and company news are not. (The question is required
    // there, and every box was left for you.)
    { id: 'updates_wanted', q: 'Which updates would you like to receive? (a talent community: openings, programs and events, not news)', kinds: ['checkbox'],
      patterns: [/\b(what|which) (types?|kinds?|sorts?) of (updates|communications?|e-?mails?|news|information|content|alerts)\b.*\b(receive|like|want|interested|hear|get)\b/, /\b(updates|communications?|alerts)\b.*\bwould you like to (receive|hear|get)\b/, /\bwhat would you like to (hear|receive)( from us| about)?\b/, /\bi(?: am|'m)? interested in (hearing|receiving)( updates)? about\b/],
      answer: (p, f) => {
        const own = String((f && f.label) || '');
        if (!own.trim() || !(f && (f.question || f.groupLabel))) return null;                       // the question itself in one box: yours
        if (/\b(blogs?|newsletters?|company (news|updates)|press|product (news|updates)|marketing|promotion\w*|research papers?|podcasts?)\b/i.test(own)) return N;
        if (/\b(ph\.?d|mba|experienced|lateral|alumni|post-?docs?)\b/i.test(own) && !/\b(undergrad\w*|students?|intern\w*)\b/i.test(own)) return N;
        // programs for a group ("DEI Student Programs", "Women in Trading"): only when your own profile says you are in it —
        // otherwise that box stays yours
        if (/\b(dei|diversity|inclusion|underrepresented|urm|women|female|lgbtq?\+?|veterans?|first[- ]gen\w*)\b/i.test(own)) {
          const g = String(p.gender || '').toLowerCase(), eth = String(p.ethnicity || '').toLowerCase(), fg = /^(yes|y|true)$/i.test(String(p.firstGen || ''));
          const woman = /^(female|woman)/.test(g), urm = /black|african|hispanic|latin|american indian|alaska native|native hawaiian|pacific islander|two or more|multiracial/.test(eth) && !/^(no|none|decline)/.test(eth);
          if (/\b(lgbtq?\+?|veterans?)\b/i.test(own) && !/\b(dei|diversity|inclusion|underrepresented)\b/i.test(own)) return null;
          if (/\b(women|female)\b/i.test(own) && !/\b(dei|diversity|inclusion|underrepresented|urm)\b/i.test(own)) return woman ? Y : null;
          if (/\bfirst[- ]gen\w*\b/i.test(own) && !/\b(dei|diversity|inclusion|underrepresented|urm)\b/i.test(own)) return fg ? Y : null;
          return woman || urm || fg || /non-?binary/.test(g) ? Y : null;
        }
        return /\b(intern\w*|jobs?|openings?|opportunit\w*|roles?|positions?|careers?|recruit\w*|early (student|careers?|talent|insight)|student programs?|programs?|events?|campus|insight|discovery|fellowships?|competitions?)\b/i.test(own) ? Y : null;
      }, confirm: true },
    { id: 'job_alerts', q: 'Job alerts / marketing emails', patterns: [/\bjob alerts\b/, /\bmarketing (emails|communications)\b/, /\bnewsletter\b/, /\bfuture opportunities\b/, /\btalent (community|network)\b/, /\bkeep me informed\b/], answer: N },
    { id: 'acknowledge_read', q: 'I have read / acknowledge the requirements stated above', patterns: [/\bi have read\b/, /\bread and (acknowledg\w*|understood|agree\w*|accept\w*)\b/, /\bi acknowledge\b/, /\bi understand\b/], answer: ['Yes', 'I acknowledge', 'I agree', 'Agree', 'Accept', 'I have read'] },
    { id: 'employer_client', q: 'Is your current employer a client / customer / partner of ours?', patterns: [/\b(current|your|present) employer\b.*\b(client|customer|partner|vendor|supplier|using|uses)\b/], answer: N, confirm: true },
    { id: 'office_ok', q: 'Able to work from our office / headquarters (in person)?', patterns: [/\b(able|willing|available|open) to (work|commute|report|come)\b.*\b(from|to|at|in) (our|the|this)\b.*\b(office|headquarters|hq|location|campus|site)\b/, /\bwork (on-?site|in[- ]person|in the office)\b.*\?/, /\bwork (in|from|at) (our|the) [a-z ]{0,30}(office|headquarters|hq|campus)\b.*\bconfirm (that )?this works\b/], exclude: /\bwhen will you be available\b|\bfull[- ]time,? permanent\b/, answer: Y, confirm: true },
    { id: 'pay_ok', q: 'Is the stated pay acceptable?', patterns: [/\b(pay|salary|compensation|rate|stipend|wage)\b.*\b(work for you|acceptable|okay with|ok with|comfortable|agreeable|fine with)\b/, /\bdoes this (pay|rate|salary|compensation)? ?work for you\b/, /\bis this (pay|rate|salary|compensation) (acceptable|okay|ok)\b/], answer: Y, confirm: true },
    { id: 'work_city', q: 'Which city will you work from (in-person role)?', patterns: [/\b(what|which) city\b.*\b(work(ing)? from|be (based|located|working)|commute)\b/, /\bcity\b.*\byou (will|would) (be )?work(ing)? from\b/], answer: (p, f, ctx) => { const loc = ctx && (ctx.location || ctx.jobLocation); return loc ? String(loc).split(/[;·|]/)[0].trim() : null; }, note: 'Enter the office city for this role.', confirm: true },
    { id: 'privacy_consent', q: 'Privacy policy / terms consent', kinds: ['select', 'custom-select', 'radio'], patterns: [/\bprivacy\b/, /\bconsent\b/, /\backnowledg/, /\bterms\b/, /\bgdpr\b/, /\bdata (protection|processing|retention)\b/, /\bcandidate (notice|agreement)\b/, /\bi (accept|agree|consent)\b/], answer: ['I consent', 'I accept', 'I agree', 'Yes', 'Accept', 'Agree', 'I acknowledge', 'Consent'] },
    { id: 'certify_truth', q: 'Certify application is accurate', kinds: ['select', 'custom-select', 'radio'], patterns: [/\bcertify\b/, /\btrue and (correct|complete|accurate)\b/, /\battest\b/], answer: ['Yes', 'I certify', 'I agree', 'Agree', 'Accept'] },

    // ---------------- education
    { id: 'rising_check', q: 'Are you a rising junior / senior…?', kinds: ['select', 'custom-select', 'radio', 'buttons', 'checkbox'], patterns: [/\b(are you|you are|must be|be) an? (current )?rising (freshman|sophomore|junior|senior)/, /\brising (freshman|sophomore|junior|senior)s? (or|and|,)/], answer: (p, f) => { const cur = academicStanding(p) || []; const next = (risingFor(p) || '').toLowerCase() || { Freshman: 'sophomore', Sophomore: 'junior', Junior: 'senior', Senior: 'senior' }[cur[0]]; if (!next) return null; const q = String((f && (f.question || f.label)) || '').toLowerCase(); return q.includes('rising ' + next) || new RegExp('rising (\\w+ (or|and|/|,) ?)*' + next).test(q) ? Y : N; }, confirm: true, note: 'Worked out from your graduation year.' },
    { id: 'standing_during', q: 'Class year during / at the time of the internship', patterns: [/\b(year|standing|class)\b.*\b(during|at the time of|at the start of|by) the (internship|summer|program)\b/, /\b(during|at the time of|at the start of) the (internship|summer|program)\b.*\b(year|standing|class)\b/, /\brising\b.*\b(year|standing|class)/], answer: p => { const cur = academicStanding(p) || []; const next = risingFor(p) || { Freshman: 'Sophomore', Sophomore: 'Junior', Junior: 'Senior', Senior: 'Senior' }[cur[0]]; return next ? [next, 'Rising ' + next, 'Undergraduate'].concat(cur) : cur; }, confirm: true, note: 'Your standing during the internship, worked out from your graduation year.' },
    { id: 'study_level', q: 'Undergraduate or graduate student?', patterns: [/\b(undergraduate|undergrad)\b.*\bor\b.*\bgraduate\b/, /\bgraduate or undergraduate\b/, /\bprogram(me)? level\b/, /\bstudent level\b/, /\blevel of (program|programme)\b/], answer: () => ['Undergraduate', 'Undergraduate student', 'Undergrad', "Bachelor's", 'Bachelor'] },
    { id: 'standing', q: 'Class standing / year of study', patterns: [/\b(class|academic|current|school|university) (standing|level|year)\b/, /\byear (in|of) (school|study|college|university|program)\b/, /\bstudent status\b/, /\blevel of study\b/, /\bwhat year are you\b/, /\bcurrent (grade|year)\b/, /\bcurrent level\b/, /\bstudent (type|level)\b/], answer: p => (academicStanding(p) || []).concat(['Undergraduate', 'Bachelor']) },
    { id: 'degree_level', q: 'Degree level / type being pursued', patterns: [/\bdegree (level|type|sought|pursuing|expected)\b/, /\blevel of degree\b/, /\btype of degree\b/, /\bhighest degree\b(?!.*\b(obtained|earned|completed|received|held|achieved|attained|awarded|conferred)\b)/, /\b(expected|anticipated|pursuing) degree\b/, /\beducation (level|type)\b/], answer: p => p.degree ? [p.degree] : ["Bachelor's", 'Bachelor', 'Undergraduate'] },   // (the degree matcher knows BA = A.B. = "4 Year Degree", and never picks BS for a BA)
    { id: 'edu_completed', q: 'Highest level of education COMPLETED', exclude: /\bonce you('?ve| have)? graduated\b|\bupon (your )?graduation\b|\bafter (you )?graduat\w*\b|\bwhen you graduate\b|\bwill (have )?(complete|completed|earn|earned|obtain|obtained|hold)\b/, patterns: [/\bhighest (level of )?education (completed|attained|achieved|obtained)\b/, /\beducation (level )?completed\b/, /\bcompleted (level of )?education\b/, /\bhighest (degree|diploma|qualification|level of (education|schooling|study))\b.*\b(obtained|earned|completed|received|held|achieved|attained|awarded|conferred)\b/, /\b(obtained|earned|completed|received|attained|achieved)\b.*\bhighest (degree|diploma|qualification)\b/, /\bhighest (completed|earned|obtained) (degree|diploma|qualification|level of education|education)\b/], answer: p => eduCompleted(p), confirm: true },
    { id: 'gpa_scale', q: 'GPA / grading scale', patterns: [/\bgpa scale\b/, /\bgrading scale\b/, /\bscale used\b/, /\bgpa (out of|basis)\b/], exclude: /\b(out of|scale of) \d|\b\d+( \d+)?[- ]?(point|scale)\b/, answer: p => { const sc = String((p && p.gpaScale) || '4.0').replace(/\.0+$/, ''); return sc === '4' ? ['4.0', '4', '4.0 scale', 'Out of 4.0', '4.0 Scale (US)', 'US 4.0'] : [sc + '.0', sc, sc + '.0 scale', 'Out of ' + sc + '.0', 'Out of ' + sc]; } },
    { id: 'major_gpa', q: 'Major / semester GPA (only your cumulative GPA is in your profile)', leave: true, patterns: [/\b(major|in[- ]major|concentration|departmental|semester|term|quarter|upper[- ]division|last (two|2|three|3) years)\b.*\bgpa\b/, /\bgpa\b.*\b(in|for) (your |the )?(major|concentration)\b/], exclude: /\b(cumulative|overall)\b/, answer: null, note: 'Your profile has your cumulative GPA only — enter this one yourself if you know it.' },
    // "Is your GPA at least 3.0?" / "Do you have a cumulative GPA of 3.5 or higher?": your GPA against the number asked
    { id: 'gpa_min', college: true, q: 'GPA at least N?', kinds: ['select', 'custom-select', 'radio', 'buttons', 'checkbox'], patterns: [/\bgpa\b.*\b(at least|above|over|minimum|min|of|greater than( or equal to)?|or (higher|above|better|greater))\b.*\b[0-4][. ]\d/, /\b[0-4][. ]\d\d?\b.*\b(or (higher|above|better|greater)|minimum)\b.*\bgpa\b/]   /* (labels are normalized: "3.0" reads "3 0") */, when: f => (f.options || []).some(o => /^\s*(yes|no)\b/i.test(String(o.text || o))), answer: (p, f) => {
      const g = parseFloat(p.gpa); if (isNaN(g)) return null;
      const m = String((f && (f.question || f.label)) || '').match(/\b([0-4]\.\d\d?)\b/); if (!m) return null;
      return g + 1e-9 >= parseFloat(m[1]) ? Y : N;
    } },
    { id: 'gpa_bucket', college: true, q: 'Overall GPA (range dropdown)', kinds: ['select', 'custom-select', 'radio'], patterns: [/\bgpa\b/, /\bgrade point\b/], answer: p => p.gpa ? [String(p.gpa), String(p.gpaExact || '')] : null, note: 'Set your GPA in Settings → Profile.' },
    { id: 'edu_start_year', college: true, q: 'Education start date (year)', patterns: [/^start (date )?year$/, /\bstart (date )?year\b/, /\bstart date\b/, /\bfrom\b.*\byear\b/, /\bdate entered\b|\byear entered\b/], sections: [/education|school|academic|university|degree/], answer: p => p.startYear ? String(p.startYear) : null },
    { id: 'edu_start_month', college: true, q: 'Education start date (month)', patterns: [/^start (date )?month$/, /\bstart (date )?month\b/, /\bfrom\b.*\bmonth\b/], sections: [/education|school|academic|university|degree/], answer: p => p.startMonth ? [U.monthName(p.startMonth)] : ['August', 'September'] },
    { id: 'edu_end_year', college: true, q: 'Education end date (year)', patterns: [/^end (date )?year$/, /\bend (date )?year\b/, /\bend date\b/, /\bto\b.*\byear\b/, /\bcompletion year\b/, /\bgraduation year\b/], sections: [/education|school|academic|university|degree|graduation/], answer: p => p.gradYear ? String(p.gradYear) : null },
    { id: 'edu_end_month', college: true, q: 'Education end date (month)', patterns: [/^end (date )?month$/, /\bend (date )?month\b/, /\bgraduation month\b/, /\bto\b.*\bmonth\b/], sections: [/education|school|academic|university|degree|graduation/], answer: p => p.gradMonth ? [U.monthName(p.gradMonth)] : null },
    { id: 'currently_enrolled', q: 'Currently enrolled / will return to school after internship?', patterns: [/\b(currently|actively) (enrolled|attending|a student|studying|pursuing)\b/, /\breturn(ing)? to (your )?(school|university|college|coursework|studies)\b/, /\benrolled (during|for|in) (the )?(internship|summer|fall)\b/, /\benrolled\b.*\b(during|throughout|for the duration of) (the )?(internship|summer|program)\b/, /\bfull-?time student\b/, /\b(are you|you are) (a )?(current|currently) (a )?student\b/, /\bcurrent student\b/, /\bstudent status\b.*\b(enrolled|current)\b/, /\benrolled\b.*\b(fall|autumn|semester|term|school year) (following|after)\b.*\binternship\b/], answer: Y },
    { id: 'has_degree', q: 'Already hold a bachelor\'s degree?', kinds: ['select', 'custom-select', 'radio', 'buttons', 'checkbox'], patterns: [/\b(do you (currently )?(have|hold|possess)|have you (earned|obtained|received|been awarded))\b.*\b(bachelor('s|s)?|undergraduate|university|college) degree\b/, /\bhold(s)? a (bachelor|degree)\b/], answer: N, note: 'You are still completing your bachelor\'s.' },
    { id: 'consider_other_roles', q: 'Open to being considered for other roles / teams?', patterns: [/\b(considered|consider you) for (other|additional|similar|different) (roles?|positions?|teams?|opportunit)/, /\bopen to (other|additional|similar) (roles?|positions?|teams?|opportunit)/], answer: Y },
    { id: 'english_fluent', q: 'Fluent / proficient in English?', patterns: [/\b(fluent|proficient|proficiency|fluency) in english\b/, /\benglish (fluency|proficiency|language (skills?|level|proficiency))\b/, /\b(speak|read|write) english\b/], answer: (p, f) => { const opts = (f && f.options || []).map(o => String(o.text || o)); const w = ['Native', 'Bilingual', 'Fluent', 'Full professional', 'Professional working', 'Advanced', 'Yes'].find(x => opts.some(o => o.toLowerCase().includes(x.toLowerCase()))); const pick = w && opts.find(o => o.toLowerCase().includes(w.toLowerCase())); return pick ? [pick, 'Yes'] : Y; } },   // the option's own words: "Native or bilingual"
    { id: 'on_f1', q: 'Currently on an F-1 (student) visa?', patterns: [/\b(on|hold|have|under) (an? )?f-?1\b/, /\bf-?1 (visa|status|student)\b/], answer: p => (/f-?1/i.test(p.visaType || '') ? Y : p.visaType ? N : null), confirm: true },
    { id: 'further_education', q: 'Planning further education right after current degree?', patterns: [/\bfurther education\b/, /\bgraduate (school|studies|degree)\b.*\b(plan|intend|consider|pursu)/, /\b(plan|intend|consider|committed)\b.*\b(graduate|further|additional|advanced) (school|education|degree|studies)\b/, /\bpursu(e|ing) (a |further |additional )?(degree|education|studies)\b/], answer: N, confirm: true },
    { id: 'degree_done', q: 'Have you completed / obtained your degree?', exclude: /\b(high school|secondary school|senior high|sixth form|ged)\b|\b(what|which|when|in what) (year|date|month)\b/, patterns: [/\b(completed|earned|obtained|received|hold)\b.*\bdegree\b/, /\bdid you graduate\b/, /\bhave you graduated\b/, /\bhold a bachelor/], answer: p => (p.gradYear && Number(p.gradYear) > new Date().getFullYear()) ? N : null },
    // "Are you available to work full-time for 12 weeks in Summer 2027?" is about THE INTERNSHIP — Yes (it used to hit the
    // full-time-employment rule below and answer No on MongoDB)
    { id: 'available_internship', q: 'Available full-time for the internship (summer / N weeks)?', kinds: ['select', 'custom-select', 'radio', 'buttons', 'checkbox'], patterns: [/\b(available|availability|able|commit)\b.*\b(full-?time|40 hours)\b.*\b(\d+ weeks?|summer|internship|program)\b/, /\b(full-?time|40 hours)\b.*\b(\d+[- ]weeks?|for the (entire|full) (summer|internship|program))\b/, /\bavailable\b.*\b(entire|full|whole) (summer|internship|program)\b/, /\b(commit|committed|commitment|able|available)\b.*\b\d+\s*(-|–|to)\s*\d+\s*weeks?\b/, /\b(commit|committed|commitment)\b.*\b\d+[- ]weeks?\b/, /\b(can|able to) (you )?(work|be available)\b.*\b(40|full[- ]time)\b.*\b(hours|week|summer)\b/], answer: Y },
    { id: 'ready_fulltime_year', q: 'Ready for full-time employment in a given year?', patterns: [/\b(ready|available|eligible)\b.*\bfull-?time\b.*\b(20\d\d)\b/, /\bfull-?time\b.*\b(start|begin|employment)\b.*\b(20\d\d)\b/], answer: (p, f) => { const m = `${f.label} ${f.question || ''}`.match(/\b(20\d\d)\b/); const gy = parseInt(p.gradYear, 10); if (!m || !gy) return null; return parseInt(m[1], 10) >= gy ? Y : N; } },
    { id: 'transcript_scale', q: 'Transcript / grading questions', patterns: [/\bunofficial transcript\b/, /\bofficial transcript\b/], kinds: ['select', 'custom-select', 'radio'], answer: ['Yes', 'I will provide', 'Attached'] },
    { id: 'hbcu', q: 'Attend an HBCU / HSI?', patterns: [/\bhbcu\b/, /\bhistorically black\b/, /\bhispanic-?serving\b/, /\bminority-?serving\b/], answer: N },
    { id: 'first_gen', q: 'First-generation college student?', patterns: [/\bfirst[- ]generation\b/], answer: p => p.firstGen ? [U.yesNo(p.firstGen) === 'yes' ? 'Yes' : 'No'] : null, note: 'Set firstGen in Settings if you want this answered.' },
    { id: 'student_orgs', q: 'Student organizations / activities (text)', kinds: ['text', 'textarea', 'contenteditable'], patterns: [/\bstudent organi[sz]ations?\b/, /\bclubs?\s*(\/|or|and|&)\s*organi[sz]ations?\b/, /\bclubs? or organi[sz]ations you\b/, /\bextracurricular/, /\bclubs? (and|&) (activities|organi[sz]ations)\b/, /\bcampus involvement\b/, /\bleadership (roles|positions|experience)\b/, /^(?:(?:student|campus|school|college|university|other)\s+)*activities(?:\s*(?:and|&|\/)\s*(?:societies|clubs|organi[sz]ations|leadership|involvement))?$/, /^(?:clubs|societies)(?:\s*(?:and|&|\/)\s*(?:activities|societies|clubs))?$/], answer: p => p.activitiesText || null },
    // "I have a secondary major" (Jane Street's tick box that opens a second major list): yes when your major is two fields
    // — "Economics and Computer Science" — like the "Second major" box, which gets Computer Science. ("Do you have a DOUBLE
    // major?" stays yours: a joint concentration is not strictly a double major.)
    { id: 'second_major_yn', q: 'Do you have a secondary major?', kinds: ['checkbox', 'select', 'custom-select', 'radio', 'buttons'], patterns: [/\b(second|secondary|additional|2nd) (major|concentration|field of study)\b/], exclude: /\b(minor|double|dual)\b/, answer: p => (p.major ? (/\s(and|&)\s|\s*\/\s*/.test(String(p.major)) ? Y : N) : null), confirm: true },
    { id: 'org_member', q: 'Member of the following organizations? (only the ones in your activities)', kinds: ['checkbox'], patterns: [/\b(member|part|involved|affiliated|participant|participated)\b.*\b(of|in|with) (any of )?(the following|these|any of these)\b/, /\b(organi[sz]ations?|societies|clubs?|associations?)\b.*\b(member|affiliated|involved|belong)\b/, /\b(member|affiliated|involved|belong)\w*\b.*\b(organi[sz]ations?|societies|clubs?|associations?)\b/, /\baffiliations?\b/], answer: (p, f) => orgMember(p, f && f.label), confirm: true },
    { id: 'coursework', q: 'Relevant coursework (text)', kinds: ['text', 'textarea', 'contenteditable'], patterns: [/\brelevant course(s|work)\b/, /\bcourses? (taken|completed)\b/], answer: p => p.coursework || null },

    // ---------------- availability & logistics
    { id: 'term', q: 'Internship term / season', patterns: [/\b(internship|intern|program|co-?op) (term|season|period|cycle|session|semester)\b/, /\brecruit(ing|ment) (year|season|cycle)\b/, /\bwhich (term|summer|season|semester)\b/, /\bterm (preference|availability)\b/, /\bpreferred (term|season|start term|semester)\b/, /\bseason\b/, /^(semester|term|session|cycle)$/], answer: p => p.targetTerm ? [p.targetTerm, 'Summer', String(p.targetTerm).replace(/\D/g, '')] : null },
    // "What is your notice period? (if you are still in education, please write when you are available to start a full-time
    // role)" (Wintermute) while you are studying: the month after you graduate, not your internship start
    { id: 'notice_student', q: 'Notice period, or (in education) when you can start full time', kinds: ['text', 'textarea'], patterns: [/\b(still in (education|school|university|college)|still (a )?student|currently (a )?student|if you are (a )?student)\b.*\bfull[- ]time\b/, /\bfull[- ]time\b.*\b(still in (education|school|university|college)|still (a )?student)\b/], answer: p => {
      const gy = Number(p.gradYear); if (!gy || gy < new Date().getFullYear()) return null;
      const gm = U.monthNumber(p.gradMonth) || 5, nm = gm === 12 ? 1 : gm + 1, ny = gm === 12 ? gy + 1 : gy;
      return `${U.monthName(nm)} ${ny}, after I graduate in ${U.monthName(gm)} ${gy}`;
    }, confirm: true },
    { id: 'availability_window', q: 'Notice / availability period (Immediately, 1-3 months, …)', patterns: [/\b(available|availability|start|notice)\b/], exclude: /\bfull[- ]time (offer|role|position|job|opportunity|employee)\b/, kinds: ['select', 'radio', 'custom-select'], answer: (p, f) => {
      const opts = (f.options || []).map(o => String(o.text || o));
      if (!opts.some(t => /\bimmediate|\b\d+\s*(-|to|–)\s*\d+\s*(month|week)|\bmonths?\b/i.test(t))) return null;   // not a period list
      const m = String(p.availableStart || '').match(/([A-Za-z]+)\s+(\d{4})/); if (!m) return null;
      const start = new Date(+m[2], (U.monthNumber(m[1]) || 6) - 1, 1), now = new Date();
      const months = (start.getFullYear() - now.getFullYear()) * 12 + start.getMonth() - now.getMonth();
      let best = null, bestGap = 1e9;
      for (const t of opts) {
        let lo, hi; const r = t.match(/(\d+)\s*(?:-|to|–)\s*(\d+)\s*(month|week)/i), plus = t.match(/(\d+)\s*\+?\s*(month|week)s?\s*(\+|or more|and above)?/i);
        if (/immediate/i.test(t)) { lo = 0; hi = 0; } else if (r) { const k = /week/i.test(r[3]) ? 0.25 : 1; lo = +r[1] * k; hi = +r[2] * k; } else if (plus) { const k = /week/i.test(plus[2]) ? 0.25 : 1; lo = +plus[1] * k; hi = /\+|more|above/i.test(t) ? 999 : lo; } else continue;
        const gap = months < lo ? lo - months : months > hi ? months - hi : 0;
        if (gap < bestGap) { bestGap = gap; best = t; }
      }
      return best;
    }, confirm: true, fallthrough: true },
    { id: 'start_date', q: 'Earliest start date / availability', patterns: [/\b(available|availability|earliest|soonest)\b.*\b(start|date|begin)\b/, /\bstart date\b/, /\bdate available\b/, /\bwhen (can|could|are) you (start|available)\b/, /\bavailable (to start|from|on)\b/], sections: [/^(?!.*(education|school|academic|degree|employment|experience|work history)).*$/], answer: (p, f) => { const v = p.availableStart; if (!v) return null; if (f.kind === 'date') { const m = String(v).match(/([a-zA-Z]+)\s+(\d{4})/); if (m) { const mn = U.monthNumber(m[1]); if (mn) return `${m[2]}-${String(mn).padStart(2, '0')}-01`; } return null; } return v; }, confirm: true },
    { id: 'weeks', q: 'Weeks available / internship length', patterns: [/\bhow many weeks\b/, /\bweeks (available|of availability)\b/, /\binternship (length|duration)\b/, /\bduration\b/], exclude: /\b(enrolled|student at)\b/, answer: (p, f) => {
      // "3 months · 4 months · … · 6+ months" (Squarepoint): the nearest to your weeks (12 weeks → 3 months)
      const w = parseFloat(p.weeksAvailable), o = ((f && f.options) || []).map(o => String((o && o.text) || o || '').trim());
      if (w && o.some(t => /\bmonths?\b/i.test(t)) && !o.some(t => /\bweeks?\b/i.test(t))) { const m = w / 4.345, best = o.map(t => ({ t, n: parseFloat(t) })).filter(x => !isNaN(x.n)).sort((a, b) => Math.abs(a.n - m) - Math.abs(b.n - m))[0]; if (best) return [best.t]; }
      return p.weeksAvailable || ['10-12 weeks', '12 weeks', '10 weeks', '12'];
    }, confirm: true },
    { id: 'hours', q: 'Hours per week available', patterns: [/\bhours (per|a|each) week\b/, /\bweekly hours\b/], answer: (p, f) => { const opts = (f && f.options || []).map(o => String(o.text || o).toLowerCase()); if (opts.length && opts.length <= 4 && opts.some(o => /^yes\b/.test(o))) return Y; return p.hoursPerWeek || ['40', '40+', 'Full-time']; }, confirm: true },
    // a Goldman-style preference screen: "Position: New Analyst / Summer Internship", "Role: Summer Analyst / Summer
    // Associate" — the summer internship, at the undergraduate (analyst) level, when the list offers one
    { id: 'program_type', q: 'Position / role type (summer internship, analyst level)', fallthrough: true, kinds: ['select', 'custom-select', 'radio', 'buttons'], patterns: [/^(position|role|position type|role type|program type|programme type|opportunity type)$/], answer: (p, f) => { const opts = ((f && f.options) || []).map(o => String(o.text || o)); if (!opts.some(o => /\b(summer|intern|internship)\b/i.test(o))) return null; return ['Summer Internship', 'Summer Analyst', 'Summer Intern', 'Internship', 'Intern']; } },
    { id: 'job_type', q: 'Employment / job type wanted', patterns: [/\b(employment|job|position|role|work) type\b/, /\btype of (employment|position|role)\b/, /\bfull-?time or (part-?time|internship)\b/, /\bopportunity type\b/], answer: ['Internship', 'Intern', 'Summer Analyst', 'Summer', 'Student', 'Temporary'] },
    { id: 'candidate_type', q: 'Candidate type (student / experienced)', patterns: [/\bcandidate type\b/, /\bapplicant type\b/, /\bcareer (level|stage)\b/, /\bexperience level\b/, /\bentry level\b/, /\bwhich (best |of the following )?describes you\b/, /\bi am an?\b.*\b(student|professional)\b/], answer: ['Undergraduate student', 'Undergraduate', 'Current student', 'Student', 'Intern', 'Campus', 'University', 'Early Career', 'Entry Level'] },
    { id: 'portfolio_url', q: 'Portfolio / personal website (asked as a question)', kinds: ['text', 'url'], patterns: [/\b(have|share|provide|link to) (a |your )?(portfolio|personal (website|site)|website)\b/], answer: p => p.website || p.github || null },
    // (one box of "Which office(s) would you be willing to work from or relocate to?" over four cities, Shield AI, is not a
    // yes/no: a Yes there ticked every city)
    { id: 'relocate', q: 'Willing to relocate?', when: f => !(f && f.kind === 'checkbox' && f.question && !/^\s*(yes|no|y|n)\b/i.test(String(f.label || ''))), patterns: [/\brelocat/], answer: p => U.yesNo(p.relocate) === 'no' ? N : Y },
    { id: 'onsite', q: 'Willing/able to work on-site, hybrid or in person?', patterns: [/\b(in-?person|on-?site|hybrid|in the office|office-?based)\b.*\b(willing|able|comfortable|ok|okay|agree|available)\b/, /\b(willing|able|comfortable)\b.*\b(in-?person|on-?site|hybrid|commut\w*|office)\b/, /\bwork from (the )?office\b/], answer: Y },
    { id: 'remote_pref', q: 'Work arrangement preference', patterns: [/\bwork (arrangement|setting|style|location) preference\b/, /\b(remote|hybrid|on-?site)\b.*\bprefer/, /\bprefer(red)? (work )?(arrangement|setting)\b/], answer: p => p.remotePreference ? [p.remotePreference] : ['Hybrid', 'In office', 'On-site', 'Flexible', 'No preference'] },
    { id: 'office_pref', q: 'Office / location preference', when: f => !/%|\bpercent(age)?\b|\bpoints\b/i.test(String((f && f.label) || '')) && !/\b(what factors|factors?|influenc\w*|why|reasons?|explain|describe)\b/i.test(String((f && f.label) || '')), patterns: [/\boffice (location )?(preference|choice)\b/, /\bpreferred (office|location|city)\b/, /\bpreferred\b.{0,30}\b(office|location|city)\b/, /\bwhich (office|location|city)\b/, /\blocation (preference|interest)\b/, /\bdesired location\b/, /\bwhere would you (like|prefer) to work\b/, /\b(which|what) (us |u s )?(hub|office|city|location) (do|would) you prefer\b/, /\bfrom which (us |u s )?(hub|office|city|location)\b.*\bprefer\b/, /\b(locations?|offices?|cities|sites)\b.{0,30}\b(open to|willing to|interested in|like to|prefer to) (live|living|work|working|relocat\w*|be based|be located)\b/], answer: (p, f) => (globalThis.APMapper && globalThis.APMapper.rankOf && f && globalThis.APMapper.rankOf(globalThis.APMapper.ctx(f)) >= 2) ? null : (Array.isArray(p.preferredLocations) && p.preferredLocations.length ? p.preferredLocations : (p.preferredLocations && !Array.isArray(p.preferredLocations) ? [p.preferredLocations] : ['No preference', 'No Preference', 'Any location', 'Any office', 'Open to any location', 'Flexible'])), confirm: true },   // nothing in your profile: only a no-preference choice, never a guessed city
    // "Region: Americas / EMEA / APAC" (Oleeo, Goldman): the posting's region when it names a city abroad, else the
    // Americas — where you live and study
    { id: 'world_region', q: 'Region (Americas / EMEA / APAC)', kinds: ['select', 'custom-select', 'radio', 'buttons'], patterns: [/\bregions?\b/, /\bgeograph(y|ic (area|region))\b/], exclude: /\b(from|origin|born|birth|citizenship|nationality|heritage|ethnic\w*|descent|grew up|home|raised|reside|residence|live|living|located)\b/, answer: (p, f, ctx) => {
      const opts = ((f && f.options) || []).map(o => String(o.text || o));
      if (!opts.some(o => /\b(americas|emea|apac|asia[- ]pacific|europe|north america)\b/i.test(o))) return null;
      const loc = String((ctx && (ctx.location || ctx.jobLocation)) || '');
      if (/\b(london|united kingdom|uk|england|paris|frankfurt|dublin|zurich|geneva|milan|madrid|amsterdam|stockholm|dubai|riyadh|europe)\b/i.test(loc)) return ['EMEA', 'Europe, Middle East & Africa', 'Europe', 'Europe, Middle East and Africa'];
      if (/\b(hong kong|singapore|tokyo|sydney|melbourne|mumbai|bangalore|bengaluru|shanghai|beijing|seoul|asia)\b/i.test(loc)) return ['APAC', 'Asia Pacific', 'Asia-Pacific', 'Asia'];
      return /united states|usa|^us$/i.test(String(p.country || '')) ? ['Americas', 'North America', 'US', 'United States', 'AMRS'] : null;
    }, fallthrough: true },
    { id: 'timezone', q: 'Time zone', patterns: [/\btime ?zone\b/], answer: p => p.timezone ? [p.timezone] : ['Eastern Time (US & Canada)', 'Eastern', 'EST', 'ET', 'America/New_York', 'UTC-05:00'] },
    { id: 'residence_country', q: 'Country of residence', patterns: [/\bcountry of residence\b/, /\bcountry (where )?you (live|reside)\b/, /\bresiding in\b/, /\bcurrent country\b/], answer: p => p.country ? [p.country] : ['United States'] },
    { id: 'in_us_now', q: 'Currently located in the US?', patterns: [/\b(located|reside|residing|live|living|based)\b.*\b(united states|us|u s|usa)\b/], answer: p => /united states|usa|^us$/i.test(String(p.country || 'United States')) ? Y : N },
    { id: 'notice', q: 'Notice period', patterns: [/\bnotice period\b/], answer: ['None', 'Immediately', '0 weeks', 'N/A'] },
    { id: 'salary', q: 'Salary / compensation expectations (text)', kinds: ['text', 'number', 'textarea'], patterns: [/\b(salary|compensation|pay|wage|rate)\b.*\b(expect|desired|requirement|range|target)\b/, /\b(expected|desired|target) (salary|compensation|pay|hourly)\b/, /\bhourly rate\b/], answer: p => p.salary || 'Negotiable', confirm: true },
    // "Have you tutored or TA'd for any classes?" (PDT): Yes when a job on your resume teaches a course (Course Assistant,
    // Teaching Assistant / Fellow, tutor, grader), else left for you; "If yes, please list what courses or subject areas
    // you tutored/TA'd for" gets those courses
    { id: 'tutored_ta', q: 'Tutored or been a teaching / course assistant?', kinds: ['select', 'custom-select', 'radio', 'buttons'], patterns: [/\b(tutor(ed|ing)?|ta'?d|teaching assistant|course assistant|teaching fellow|grader)\b/], exclude: /^\s*if\b|\b(list|which|what) (courses|classes|subjects)\b/, answer: p => (taJobs(p).length ? Y : null), confirm: true },
    { id: 'ta_courses', q: 'Courses you tutored / TA\'d for', kinds: ['text', 'textarea'], patterns: [/\b(courses?|classes|subjects?|subject areas?)\b.{0,60}\b(tutor(ed|ing)?|ta'?d|taught|teach|assisted)\b/, /\b(tutor(ed|ing)?|ta'?d|taught)\b.{0,40}\b(courses?|classes|subjects?)\b/], answer: p => { const j = taJobs(p); return j.length ? j.map(taLine).join('; ') : null; }, confirm: true },
    // "Have you accepted an internship offer for summer 2027 or full-time offer post graduation?" (Point72), "What are your
    // plans for summer 2027?", "If you answered yes, what firm and division have you accepted an offer with?": the
    // internship you accepted for the summer before your term (an offer for summer 2027) — a summer you are not applying for
    { id: 'summer_offer', q: 'The internship you accepted for the coming summer', patterns: [/\b(have you|did you|you have)\b.{0,25}\baccepted\b.{0,60}\b(internship|summer|offer)\b/, /\b(what|which) (firm|company|organi[sz]ation|employer|bank)\b.{0,60}\baccepted\b/, /\baccepted\b.{0,40}\b(offer|internship)\b.{0,20}\b(with|at)\b.{0,10}$/, /\b(plans?|doing|working|interning)\b.{0,30}\b(this|next|the coming|the upcoming|coming|upcoming) summer\b/, /\b(secured|landed|lined up)\b.{0,30}\binternship\b/, /\b(plans?|doing|working|interning|internship)\b.{0,30}\bsummer\b\D{0,4}20\d\d\b/, /\bsummer\b\D{0,4}20\d\d\b.{0,30}\b(plans?|internship)\b/], exclude: /\b(would you (like|prefer)|prefer(red|ence)?|interested in|want to|willing)\b/, when: (f, ctx, p) => { const L = String((f && (f.question || f.label)) || ''); return comingSummer(L, p) || laterSummer(L, p) || /\b(what|which) (firm|company|organi[sz]ation|employer|bank)\b/i.test(L) || !/\b20\d\d\b/.test(L); }, answer: (p, f) => {
      const offer = String(p.summerOffer || '').trim(), L = String((f && (f.question || f.label)) || '');
      if (!offer) return null;
      // "Have you accepted an internship offer for the summer of 2028?" while yours is for 2027: No (it was left empty)
      const later = laterSummer(L, p);
      if (later) return new RegExp('\\b' + later + '\\b').test(offer) ? (f && ['text', 'textarea'].includes(f.kind) ? offer : Y) : (f && ['text', 'textarea'].includes(f.kind) ? null : N);
      if (!comingSummer(L, p) && !/\b(what|which) (firm|company|organi[sz]ation|employer|bank)\b/i.test(L) && /\baccepted\b/i.test(L)) return null;   // "Have you accepted another offer?" — for which summer? yours to say
      if (f && ['text', 'textarea'].includes(f.kind)) return offer;
      const opts = (f.options || []).map(o => String((o && o.text) || o || '').trim());
      const intern = opts.find(t => /^\s*yes\b/i.test(t) && /\b(internship|summer)\b/i.test(t) && !/\bfull[- ]time\b/i.test(t));
      return intern ? [intern] : Y;
    }, confirm: true, note: 'From Settings → Profile → the internship you accepted for the coming summer.' },
    // "Are you currently participating in any other recruiting or interview processes that may impact your decision
    // timeline?" (Point72): you are recruiting now — yours to answer (it was No)
    // ("Are you in any late stage processes with competing companies, including offer stage?" (Discover Citadel) is the same
    // question: it was left to the AI, which answered No)
    { id: 'other_processes', q: 'In other recruiting / interview processes?', leave: true, patterns: [/\b(other|any other|additional)\b.{0,30}\b(recruiting|recruitment|interview(ing)?|hiring) process(es)?\b/, /\bparticipating in\b.{0,40}\b(recruiting|recruitment|interview)/, /\b(late|final|advanced|later)[- ]stages?\b.{0,30}\b(process(es)?|interviews?)\b/, /\bprocess(es)?\b.{0,20}\b(with|at)\b.{0,10}\b(other|competing|another)\b.{0,10}\b(compan(y|ies)|firms?|employers?|organi[sz]ations?)\b/, /\binterviewing\b.{0,15}\b(with|at)\b.{0,10}\b(other|competing|another)\b/], exclude: /\boffers?\b(?!\s+stage)/, answer: null, note: 'You are recruiting now: say whether you have other processes going.' },
    { id: 'outstanding_offers', q: 'Outstanding / competing offers (or recruiting deadlines)?', patterns: [/\boutstanding offer/, /\bcompeting offer/, /\boffer deadline/, /\bexploding offer/, /\bholding (any |an )?offer/, /\baccepted (another|an) offer\b/, /\bother offers\b/, /\b(do|did) you (currently )?have (any |an )?(other |current |outstanding |pending |competing |active |expected |job |internship |full[- ]time |or )*offers?\b/, /\b(recruiting|interview|offer|decision) (timelines?|deadlines?)\b/, /\btimelines? (we|that we) should (know|be aware)/], answer: (p, f) => {
      const L = String((f && f.label) || ''), box = f && ['text', 'textarea'].includes(f.kind);
      // "If you answered yes to the above, please provide details on competing offers" (Five Rings): only for a Yes above —
      // it got "None at this time." under a No
      if (box && /^\s*(?:optional\s*[:\-–—]\s*)?if\s+(?:["'“‘]?(?:so|yes)\b|you\s+(?:answered|selected|said|chose|checked)\s+["'“]?yes\b)/i.test(L)) return null;
      return box && !/^\s*(do|does|did|are|is|have|has|will|would|were|was)\b/i.test(L) ? 'None at this time.' : N.concat(['Not right now', 'Not at this time', 'None at this time', 'None']);
    }, confirm: true },   // ("…competing offer deadlines…, please list them here" in a box: a sentence)
    { id: 'other_applications', q: 'Applying to other roles here?', patterns: [/\bother (roles|positions|programs|tracks)\b.*\b(appl|interest)/, /\bapplied to (any )?other\b/], answer: null },
    // "Which programming languages / tools have you used? (select all)": tick the ones on this mode's resume
    { id: 'tech_checklist', q: 'Programming languages / tools you have used (check all that apply) — the ones on your resume', kinds: ['checkbox'], patterns: [/\b(programming|coding|scripting) languages?\b/, /\b(technolog(y|ies)|tools?|frameworks?|software|languages?|skills?|tech stack|engines?|librar(y|ies)|databases?|platforms?|packages?)\b.*\b(used|use|proficient|experience|experienced|familiar|comfortable|know|worked)\b/, /\b(which|what) of (these|the following)\b.*\b(used|use|worked with|work with|experience with|familiar with|proficient in|know)\b/, /\b(proficient|experienced?|familiar|comfortable)\b.*\b(following|these)\b/], exclude: /\b(speak|spoken|fluent|fluency|native|written|verbal)\b/, answer: (p, f) => {
      const M = globalThis.APMapper; if (!M) return 'No';
      // "None of these": ticked when none of the list's other tools is yours (it was never ticked) — only when your
      // profile lists skills at all, and only when the page told us what the other choices are
      if (NONE_OF_THESE.test(String(f.label || ''))) { const others = (f.groupOptions || []).filter(o => !NONE_OF_THESE.test(o)); const has = (Array.isArray(p.skills) ? p.skills : String(p.skills || '').split(/,/)).some(x => String(x).trim()); return has && others.length >= 2 && !others.some(o => M.hasSkill(p, o)) ? 'Yes' : 'No'; }
      return M.hasSkill(p, f.label) ? 'Yes' : 'No';
    }, confirm: true },
    { id: 'languages_spoken', q: 'Languages you speak (check all that apply)', kinds: ['checkbox'], patterns: [/\blanguages?\b/], exclude: /\b(programming|coding|scripting|computer|query|software|frameworks?)\b/, answer: p => ['English'].concat(String(p.otherLanguages || '').split(/[,;]/).map(x => x.trim()).filter(Boolean)) },
    { id: 'languages_known', q: 'Languages you speak', patterns: [/\b(what |which )?languages? (do )?you (speak|know)\b/, /\blanguages? (spoken|you speak)\b/], exclude: /\b(other than|besides|apart from|aside from|in addition to|except)\s+english\b|\b(other|additional|foreign|second|secondary|non-?english) languages?\b/, answer: p => ['English'].concat(String(p.otherLanguages || '').split(/[,;]/).map(x => x.trim()).filter(Boolean)).join(', ') },
    { id: 'programming_languages', q: 'Programming languages you know', patterns: [/\bprogramming languages?\b/, /\bcoding languages?\b/, /\blanguages?\b.*\b(code|program)\b/], answer: (p, f) => { const KNOWN = /^(python|java|javascript|typescript|c|c\+\+|c#|r|sql|go|rust|scala|kotlin|swift|matlab|ocaml|haskell|ruby|php|julia|bash)$/i; const out = []; const skip = new Set((p.skillsSkip || []).map(x => String(x).toLowerCase())); for (const sk of (Array.isArray(p.skills) ? p.skills : String(p.skills || '').split(/,\s*/))) for (const part of String(sk).split('/')) { const t = part.trim().replace(/\s*\(.*\)$/, ''); if (KNOWN.test(t) && !skip.has(t.toLowerCase()) && !out.some(x => x.toLowerCase() === t.toLowerCase())) out.push(t); } return out.length ? ((f && f.options && f.options.length) ? out : out.join(', ')) : null; } },   // (a list to pick from — Roblox's "preferred coding language": your first language it offers)
    // the same question as a multi-choice dropdown ("Which of these tools have you used?" → Python, SQL): your resume's skills
    { id: 'tech_multiselect', q: 'Tools / technologies you have used (a multi-choice dropdown) — the ones on your resume', kinds: ['custom-select'], patterns: [/\b(technolog(y|ies)|tools?|frameworks?|software|languages?|skills?|tech stack)\b.*\b(used|use|proficient|experience|experienced|familiar|comfortable|know|worked)\b/, /\b(proficient|experienced?|familiar|comfortable)\b.*\b(following|these)\b/], exclude: /\b(speak|spoken|fluent|fluency|native|written|verbal)\b/, answer: p => { const out = []; const skip = new Set((p.skillsSkip || []).map(x => String(x).toLowerCase())); for (const sk of (Array.isArray(p.skills) ? p.skills : String(p.skills || '').split(/,\s*/))) for (const part of String(sk).split('/')) { const t = part.trim().replace(/\s*\(.*\)$/, ''); if (t && !skip.has(t.toLowerCase()) && !out.some(x => x.toLowerCase() === t.toLowerCase())) out.push(t); } return out.length ? out.join(', ') : null; }, confirm: true },
    { id: 'languages_other', q: 'Languages fluent in other than English', patterns: [/\blanguages?\b.*\b(fluent|speak|spoken|written|proficien|other than english)\b/, /\bfluent in\b/, /\b(spoken|written) languages?\b/, /\b(other|additional|foreign|second|secondary|non-?english) languages?\b/], answer: (p, f) => p.otherLanguages ? [p.otherLanguages] : (/\b(additional|other|second|secondary|foreign|non-?english)\b/i.test(String((f && (f.label || f.question)) || '')) ? ['None', 'N/A', 'No other languages'] : ['None', 'N/A', 'No other languages', 'English only', 'English']), confirm: true },   // ("Additional language name" got English)
    { id: 'womens_program', q: "Interested in a women's program?", patterns: [/\bwomen'?s\b/, /\bfemale\b/, /\bgirls who\b/, /\bwinternship\b/], answer: N },
    { id: 'military_service', q: 'Have you served in the military?', patterns: [/\bserved in the (military|armed forces)\b/, /\bmilitary service\b/, /\bactive (duty|member)\b/], answer: p => p.veteran ? [p.veteran] : ['No', 'I have not served', 'I am not a protected veteran', 'Not a veteran', DECLINE], confirm: true },
    { id: 'signature', q: 'Electronic signature / type your name', patterns: [/\b(e-?|electronic |digital )?signature\b/, /\be-?sign\b/, /\btype your (full |legal )?name\b/, /\bsign(ed)? by\b/], answer: p => [p.firstName, p.lastName].filter(Boolean).join(' ') || null },
    { id: 'initials', q: 'Initials', patterns: [/^(?!.*\bmiddle\b).*\binitials?\b/], answer: p => initials(p) || null },
    { id: 'today', q: "Today's date (signature date)", patterns: [/^date$/, /\bdate signed\b/, /\btoday'?s date\b/, /\bsignature date\b/, /\bdate of (application|submission)\b/], answer: (p, f) => todayFor(f) },
    { id: 'eng_area', q: 'Which type of engineering work / team / track interests you most (first / second choice)?', patterns: [/\b(type|kind|area|field)s? of (engineering |technical )?(work|role|position)\b.*\b(excited|interested|interest|prefer|like)\b/, /\bwhich (engineering |technical )?(team|area|track|discipline|focus|domain|specialt(y|ies))s?\b.*\b(interest|prefer|excite|most|like|apply|join)/, /\b(first|second|1st|2nd|top) (choice|preference)\b/, /\bareas? of interest\b/], exclude: /\b(offices?|locations?|city|cities)\b/, kinds: ['select', 'custom-select', 'radio', 'checkbox'], answer: (p, f) => {
      const L = `${(f && f.label) || ''} ${(f && f.question) || ''}`;
      // a bank's divisions or desks ("Investment Banking", "Global Markets", "Research"): not an engineering team list —
      // yours to choose ("Data" used to pick "Data & Analytics" as an IB applicant's second choice)
      const opts = ((f && f.options) || []).map(o => String(o.text || o));
      if (opts.length && !opts.some(o => /\b(back-?end|front-?end|full[- ]?stack|infrastructure|platform|distributed|machine learning|ml|ai|artificial intelligence|data (engineering|science|infrastructure|platform)|mobile|ios|android|security|devops|sre|reliability|systems|embedded|graphics|web|software|developer|engineering|product)\b/i.test(o))) return null;
      const mine = String(p.engAreas || p.targetRoles || '').split(/[,;/]+/).map(x => x.trim()).filter(Boolean);
      const base = ['Backend/Infrastructure', 'Backend', 'Back-end', 'Infrastructure', 'Full Stack', 'Full-Stack', 'Software Engineering', 'Platform', 'Distributed Systems', 'Machine Learning', 'AI', 'Artificial Intelligence', 'Data', 'Product', 'Frontend', 'Front-end', 'Web', 'Open', 'No preference', 'Any'];
      const list = mine.concat(base);
      if (/\b(second|2nd|next|another|alternate|other)\b/i.test(L)) return ['Product', 'Full Stack', 'Full-Stack', 'Machine Learning', 'AI', 'Frontend', 'Front-end', 'Data', 'Open', 'No preference', 'Any'].concat(list.slice(1));
      // "Software Engineering - C++ · Software Engineering - Python" (HRT): the one in the language your resume lists first
      // (it took the first in the list — or, with the list unread, "Systems & Site Reliability Engineering")
      const LANG = /(c\+\+|python|javascript|typescript|java|golang|go|rust|c#|ocaml|kotlin|swift|scala)(?![\w+#])/i;
      const byLang = opts.filter(o => /\b(software|engineer\w*|developer|development)\b/i.test(o) && LANG.test(o));
      if (byLang.length >= 2 && !/\b(bank\w*|trad(ing|er)|markets?|financ\w*|invest\w*)\b/i.test(String(p.targetRoles || '')) ) {
        const skills = (Array.isArray(p.skills) ? p.skills : String(p.skills || '').split(/,\s*/)).flatMap(x => String(x).split('/')).map(x => x.trim().toLowerCase());
        const rank = o => { const m = o.match(LANG), i = m ? skills.indexOf(m[1].toLowerCase()) : -1; return i < 0 ? 999 : i; };
        const best = byLang.slice().sort((a, b) => rank(a) - rank(b));
        if (rank(best[0]) < 999) return best.filter(o => rank(o) < 999).concat(list);
      }
      return list; }, confirm: true },
    { id: 'position_applied', q: 'Position / program applying for', patterns: [/\b(position|role|job|program|opportunity|track|department|division|desk)s?\b.*\b(applying|apply|interested|desired)\b/, /\bdesired (position|role|job)\b/, /\bwhich (position|role|program|track|department|division)s?\b/], answer: (p, f, ctx) => {
      const roles = String(p.targetRoles || '').split(/[,;/]+/).map(x => x.trim()).filter(Boolean);
      // the usual names of your kind of role, after your own words: a finance resume's are markets and banking ones —
      // Discover Citadel's "What role are you most interested in?" got Software Engineering on the finance resume
      const tr = String(p.targetRoles || ''), fin = /\b(bank\w*|trad(ing|er)|markets?|financ\w*|invest\w*|asset|equit(y|ies)|capital)\b/i.test(tr) && !/\b(software|engineer\w*|developer|machine learning|ml|ai|data science)\b/i.test(tr);
      const TECH = ['Software Engineering', 'Software Engineer', 'Software', 'Engineering', 'Technology', 'Data Science', 'Data', 'AI', 'Product'];
      const extra = !(f && f.options && f.options.length) ? [] : fin ? ['Investment & Trading', 'Trading', 'Sales & Trading', 'Sales and Trading', 'Markets', 'Global Markets', 'Investment Banking', 'Finance'].concat(TECH) : TECH;   // (a list with no markets role at all: the engineering one, as before)
      const first = (ctx && ctx.jobTitle) ? [ctx.jobTitle] : [];
      // "Which department are you most interested in?" on "LINK 2027: Software Development Intensive Program" (Five Rings):
      // the one choice the posting's own title names, whatever your resume's usual roles are
      { const jt = String((ctx && ctx.jobTitle) || ''), named = jt ? ((f && f.options) || []).map(o => String((o && o.text) || o || '').trim()).filter(t => t.length >= 4 && new RegExp('(?<![a-z])' + t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![a-z])', 'i').test(jt)) : [];
        if (named.length === 1) first.unshift(named[0]); }
      // "Job Applying For: 2028 Summer Analyst - Restructuring · 2028 Summer Associate · 2027 Full Time Associate" (Ensis): a
      // student's is the internship / analyst program of the summer you are applying for — never the associate or full-time one
      const yr = (String(p.targetTerm || '').match(/\b(20\d\d)\b/) || [])[1], opts = ((f && f.options) || []).map(o => String((o && o.text) || o || '').trim()).filter(Boolean);
      const mine = yr && opts.length >= 2 && opts.length <= 12 ? opts.filter(t => new RegExp('\\b' + yr + '\\b').test(t) && /\b(intern(ship)?|summer analyst|summer intern|analyst program)\b/i.test(t) && !/\b(associate|full[- ]time|mba|experienced|lateral|phd)\b/i.test(t)) : [];
      if (mine.length === 1 && !first.some(t => opts.some(o => o.toLowerCase() === String(t).toLowerCase()))) first.unshift(mine[0]);
      return first.concat(roles, extra).length ? first.concat(roles, extra) : null;
    } },
    { id: 'how_hear', q: 'How did you hear about us?', exclude: /\bwhen (did|have) you (first )?(hear|heard|learn)\b/, patterns: [/\bhear(d)?\b.*\b(about|of)\b/, /\bhow did you (find|learn|discover)\b/, /\b(referral|application|lead|recruiting|candidate|recruitment) source\b/, /\bsource\b.*\b(applic|hear|job|referral)\b/, /\bwhere did you (see|find)\b/], answer: p => p.hearAbout ? [p.hearAbout, 'LinkedIn', 'Other'] : ['LinkedIn', 'University Career Fair / Networking Event', 'Career fair', 'Handshake', 'Company website', 'Careers site', 'Job board', 'Online', 'Internet', 'Other'], confirm: true },
    { id: 'years_exp', q: 'Years of experience (overall, or with a skill on your resume)', patterns: [/\byears? of (relevant |work |professional |related |total |industry |)experience\b/, /\bexperience \(?years\)?\b/, /\bhow many years\b/, /\byears? of\b.*\bexperience\b/], answer: (p, f) => {
      const M = globalThis.APMapper, c = M && M.ctx ? M.ctx(f || {}) : null;
      const sk = c && M.skillAsked ? M.skillAsked(c) : '';
      if (sk) { if (!M.hasSkill(p, sk)) return null; const y = M.skillYears(p, sk); return [y, '0-1', 'Less than 1', '< 1', '1-2', '0-2']; }   // a skill that isn't on your resume: you answer
      return p.yearsExperience ? [String(p.yearsExperience), '0-1', 'Less than 1', '< 1', '0-2'] : ['1', '0-1', 'Less than 1 year', '< 1 year', '0-2 years', '0']; },
      note: 'Skills that are not on your resume are left for you (enter 0 if you have none).' },
    { id: 'skill_experience', q: 'Do you have experience with <skill>?', kinds: ['radio', 'select', 'custom-select', 'buttons', 'checkbox'], patterns: [/\b(do you have|have you (had|got|used|worked)|any)\b.*\b(experience|familiarity)\b.*\b(with|in|using|on)\b/, /\b(are you|how) (familiar|proficient|comfortable|experienced)\b.*\b(with|in|using)\b/], answer: (p, f) => {
      const M = globalThis.APMapper, c = M && M.ctx ? M.ctx(f || {}) : null;
      const sk = c && M.skillAsked ? M.skillAsked(c) : '';
      if (!sk) return null;
      return M.hasSkill(p, sk) ? Y : null; }, note: 'Answered Yes only for skills on your resume; the others are left for you.', confirm: true },
    { id: 'currently_employed', q: 'Currently employed?', patterns: [/\bcurrently employed\b/, /\bare you (currently )?working\b/, /\bemployment status\b/], answer: p => p.currentlyEmployed ? [U.yesNo(p.currentlyEmployed) === 'yes' ? 'Yes' : 'No', 'Student'] : ['Student', 'Yes'], confirm: true },
    { id: 'driver', q: "Driver's licence", patterns: [/\bdriver'?s? licen[cs]e\b/, /\bdriving licen[cs]e\b/], answer: p => p.driversLicense ? [U.yesNo(p.driversLicense) === 'yes' ? 'Yes' : 'No'] : null },
    { id: 'age_range', q: 'Age range', patterns: [/\bage (range|group|bracket)\b/, /\bhow old\b/], answer: DECLINE },
    { id: 'pronouns', q: 'Pronouns', patterns: [/\bpronouns?\b/], answer: p => p.pronouns ? [p.pronouns] : null },
    { id: 'sexual_orientation', q: 'Sexual orientation (voluntary)', patterns: [/\bsexual orientation\b/, /\blgbtq?\b/], answer: p => p.sexualOrientation ? [p.sexualOrientation] : DECLINE },
    { id: 'transgender', q: 'Transgender identity (voluntary)', patterns: [/\btransgender\b/, /\bgender identity\b.*\bassigned\b/], answer: p => p.transgender ? [p.transgender] : DECLINE },
    { id: 'gender_identity', q: 'Gender identity (voluntary)', patterns: [/\bgender\b/, /\bi identify as\b/], answer: p => p.gender ? [p.gender] : DECLINE },
    { id: 'ethnicity', q: 'Race / ethnicity (voluntary)', patterns: [/\b(race|ethnic)/, /\bracial\b/], answer: p => p.ethnicity ? [p.ethnicity] : DECLINE },
    { id: 'hispanic', q: 'Hispanic / Latino (voluntary)', patterns: [/\bhispanic\b/, /\blatin/], answer: (p, f) => polar(p.hispanic, f, /\bnot hispanic|\bnon-?hispanic/) },
    { id: 'disability', q: 'Disability status (voluntary)', patterns: [/\bdisabilit/, /\bdisabled\b/, /\bchronic condition\b/, /\bimpairment\b/], answer: (p, f) => polar(p.disability, f, /\b(do not|don't|no) (have )?(a |any )?disabilit/) },
    { id: 'veteran_status', q: 'Protected veteran status (voluntary)', exclude: /\bcontribute\b|\bin support of\b|\bsupport (of|for) the\b/, patterns: [/\bveteran\b/, /\bmilitary\b/, /\barmed forces\b/], answer: (p, f) => (p.veteran && E().stanceOf(p.veteran) === 'no' && !/veteran/i.test(`${(f && f.label) || ''} ${(f && f.question) || ''}`) ? null : polar(p.veteran, f, /\bnot an? (protected )?veteran|\bnon-?veteran/, /\bprotected veteran\b|\bone or more\b/)) }
  ];

  const HS_RE = /\b(high school|secondary school|senior high|sixth form)\b/;
  function matches(entry, f) {
    const U2 = globalThis.APUtil;
    const label = U2.normalizeLabel(f.label);
    const question = U2.normalizeLabel(f.question || f.groupLabel || '');
    const section = U2.normalizeLabel(f.section || '');
    const ph = U2.normalizeLabel(f.placeholder || '');
    if (entry.kinds && !entry.kinds.includes(f.kind === 'buttons' ? 'radio' : f.kind)) return false;
    if (entry.sections && !entry.sections.some(re => re.test(section))) return false;
    if (entry.college && [label, question, section].some(h => HS_RE.test(h))) return false;    // your university's dates and GPA are not your high school's
    const hay = [label, question, ph];
    if (entry.exclude && hay.some(h => h && entry.exclude.test(h))) return false;
    return entry.patterns.some(re => hay.some(h => h && re.test(h)));
  }

  // Returns {id, q, value, confirm, note} | null. overrides: {id: {enabled:false} | {answer:'...'}}
  function decide(f, profile, ctx, overrides) {
    // a multi-part essay prompt, not a one-line answer — unless it asks only about your visa ("…further details about the
    // sponsorship or work authorization support you may need…", Immuta)
    if (f && f.kind === 'textarea' && String(f.label || '').length > 140 && !(/\b(sponsorship|visa|work authori[sz]ation|immigration)\b/i.test(String(f.label)) && /\b(details?|type|kind|support|explain|describe|information)\b/i.test(String(f.label)) && !/\b(why|tell us about|yourself|interest)\b/i.test(String(f.label)))) return null;
    for (const e of BANK) {
      const ov = overrides && overrides[e.id];
      if (ov && ov.enabled === false) continue;
      if (!matches(e, f)) continue;
      if (e.when) { let ok = false; try { ok = !!e.when(f, ctx || {}, profile || {}); } catch (err) { ok = false; } if (!ok) continue; }
      let value = ov && ov.answer != null && ov.answer !== '' ? ov.answer : e.answer;
      if (typeof value === 'function') { try { value = value(profile || {}, f, ctx || {}); } catch (err) { value = null; } }
      if ((value == null || value === '') && e.fallthrough) continue;
      if (value == null || value === '') return { id: e.id, q: e.q, value: null, note: e.note || '', leave: !!e.leave };
      // a box that asks for details ("If you will require sponsorship, please provide details") is not answered with a
      // bare Yes or No (it got "Yes")
      if (f && ['text', 'textarea', 'contenteditable'].includes(f.kind) && /\b(provide|give|share|include|add)\b[^.?]{0,25}\b(details?|explanation|information|context)\b|\b(explain|describe|elaborate)\b|\bdetails\b/i.test(String(f.label || '')) && [].concat(value).every(v => /^(yes|no|y|n|true|false)$/i.test(String(v).trim()))) continue;
      // "I do not have any relatives employed here" · "Can you confirm that you are not subject to a non-compete?" ·
      // "Are you unable to work on site?": the question the other way round gets the answer turned round
      const yn = OWN_WORDING.has(e.id) ? '' : value === Y || /^(yes|y|true)$/i.test(String(value)) ? 'yes' : value === N || /^(no|n|false)$/i.test(String(value)) ? 'no' : '';
      // (only when the question is this field's own label — not for one tick box of a group asked about above it)
      if (yn && f && e.patterns.some(re => re.test(U.normalizeLabel(f.label)))) { const w = E().inverse(f.label); if (w.top || (w.clause && !CONSENT_IDS.has(e.id)) || (e.inverse && e.inverse.test(U.normalizeLabel(f.label)))) value = yn === 'yes' ? N : Y; }
      return { id: e.id, q: e.q, value, confirm: !!e.confirm, note: e.note || '' };
    }
    return null;
  }

  function list() { return BANK.map(e => ({ id: e.id, q: e.q, confirm: !!e.confirm, note: e.note || '', kinds: e.kinds || null, defaultAnswer: typeof e.answer === 'function' ? '(computed from profile)' : (Array.isArray(e.answer) ? e.answer.join(' / ') : (e.answer == null ? '(left for you)' : String(e.answer))) })); }

  globalThis.APStandard = { BANK, decide, list, academicStanding };
})();
