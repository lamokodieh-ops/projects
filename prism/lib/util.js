/* ApplyPilot shared utilities. Classic script: attaches to globalThis.APUtil so it
   works both as an injected content-script file and via <script src> in the popup/options. */
(function () {
  const STOP = new Set(['the', 'a', 'an', 'of', 'to', 'your', 'you', 'please', 'enter', 'in', 'on', 'for', 'and', 'or', 'is', 'are', 'do', 'does', 'this', 'that', 'with', 'what', 'which', 'if', 'any', 'optional', 'required', 'select', 'choose', 'one', 'type', 'here', 'field']);

  function normalizeLabel(text) {
    return String(text || '')
      .replace(/\s+/g, ' ')
      .replace(/\(\s*(required|optional)\s*\)/gi, ' ')
      .replace(/\b(required|optional)\b/gi, ' ')
      .replace(/[*:•·]+/g, ' ')
      .replace(/[^\p{L}\p{N}\s/&'-]/gu, ' ')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();
  }

  function tokens(text) {
    return normalizeLabel(text).split(/[\s/&-]+/).map(t => t.replace(/'s$/, '').replace(/'/g, '')).filter(t => t && !STOP.has(t));
  }

  // Similarity in [0,1]: blend of Jaccard and containment on token sets.
  function similarity(a, b) {
    const ta = new Set(tokens(a)), tb = new Set(tokens(b));
    if (!ta.size || !tb.size) return 0;
    let inter = 0;
    for (const t of ta) if (tb.has(t)) inter++;
    const jaccard = inter / (ta.size + tb.size - inter);
    const containment = inter / Math.min(ta.size, tb.size);
    return 0.6 * jaccard + 0.4 * containment;
  }

  function humanize(name) {
    return String(name || '')
      .replace(/\[[^\]]*\]/g, ' ')
      .replace(/[_\-.]+/g, ' ')
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/\s+/g, ' ')
      .trim();
  }

  const YES = /^(yes|y|true|i am|i do|i have|agree|accept|authorized|eligible)\b/i;
  const NO = /^(no|n|false|not|i am not|i do not|disagree)\b/i;

  function yesNo(v) {
    if (v === true) return 'yes';
    if (v === false) return 'no';
    const s = String(v || '').trim().toLowerCase();
    if (!s) return '';
    if (NO.test(s)) return 'no';                            // before YES: "I do not…" and "I am not…" begin like "I do" / "I am"
    if (YES.test(s)) return 'yes';
    return s;
  }

  const COUNTRY_SYNONYMS = {
    'united states': ['united states', 'united states of america', 'usa', 'us', 'u.s.', 'u.s.a.', 'america'],
    'united kingdom': ['united kingdom', 'uk', 'u.k.', 'great britain', 'britain', 'england'],
    'ghana': ['ghana', 'gh']
  };

  const US_STATES = {
    AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming', DC: 'District of Columbia'
  };

  const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

  // Is this answer just a Yes or a No? "Yes", "No, I do not", "I am" are; a sentence that merely begins like one is
  // not: "Not now, but I will in the future" and "I do not require sponsorship right now, but will later" were read as
  // "No" and matched to a plain "No" in the same list.
  function plainYesNo(v) {
    const s = String(v == null ? '' : v).trim();
    if (!s) return '';
    const yn = yesNo(s);
    if (yn !== 'yes' && yn !== 'no') return '';
    if (s.split(/\s+/).length <= 3) return yn;
    return /^(yes|no|true|false)\b/i.test(s) && !/\b(but|however|although|though|except|unless)\b/i.test(s) ? yn : '';
  }

  // Expand a value into a list of candidate strings to match against option text.
  function valueCandidates(value, { expandYesNo = true } = {}) {
    const s = String(value == null ? '' : value).trim();
    if (!s) return [];
    const out = new Set([s]);
    const low = s.toLowerCase();
    for (const [canon, syns] of Object.entries(COUNTRY_SYNONYMS)) {
      if (syns.includes(low)) syns.forEach(x => out.add(x));
    }
    const up = s.toUpperCase();
    if (US_STATES[up]) out.add(US_STATES[up]);
    for (const [abbr, name] of Object.entries(US_STATES)) if (name.toLowerCase() === low) out.add(abbr);
    const yn = expandYesNo ? plainYesNo(s) : '';
    if (yn === 'yes') ['yes', 'y', 'true'].forEach(x => out.add(x));
    if (yn === 'no') ['no', 'n', 'false'].forEach(x => out.add(x));
    const mi = MONTHS.indexOf(low);
    if (mi >= 0) { out.add(MONTHS[mi].slice(0, 3)); out.add(String(mi + 1)); out.add(String(mi + 1).padStart(2, '0')); }
    if (/^\d{1,2}$/.test(s) && +s >= 1 && +s <= 12) { out.add(MONTHS[+s - 1]); out.add(MONTHS[+s - 1].slice(0, 3)); }
    if (/\bbachelor/i.test(s) || /^(b\.?[as]\.?|a\.?b\.?|s\.?b\.?)$/i.test(s)) {
      // a Bachelor of ARTS is never matched to "BS" / "B.S." (and the reverse); "Bachelor's" alone takes either
      const arts = /\barts?\b|^(b\.?a\.?|a\.?b\.?)$/i.test(s) && !/\bfine arts?\b/i.test(s), sci = /\bscience|^(b\.?s\.?|s\.?b\.?)$/i.test(s);
      ["bachelor's", 'bachelors', "bachelor's degree", 'bachelor', 'bachelor degree', 'undergraduate'].forEach(x => out.add(x));
      if (arts || !sci) ['bachelor of arts', 'ba', 'b.a.'].forEach(x => out.add(x));
      if (sci || !arts) ['bachelor of science', 'bs', 'b.s.'].forEach(x => out.add(x));
    }
    if (/\bmaster/i.test(s) || /^m\.?[as]\.?$/i.test(s)) ["master's", 'masters', "master's degree", 'master', 'graduate', 'ma', 'ms'].forEach(x => out.add(x));
    if (/ph\.?d|doctor/i.test(s)) ['phd', 'ph.d.', 'doctorate', 'doctoral'].forEach(x => out.add(x));
    if (/^(mobile|cell)$/i.test(s)) ['mobile', 'cell', 'cellular', 'mobile phone', 'cell phone'].forEach(x => out.add(x));
    return [...out];
  }

  // Two answers that differ by a "not" are opposites, however many words they share: "Not a veteran" / "Veteran",
  // "Non-U.S. Citizen" / "U.S. Citizen", "I do not have a disability" / "I have a disability". A near match is only
  // looked for between answers that agree on that (a list without your "Not…" option used to get its opposite).
  const NEGATION = /\b(no|not|non|never|none|without|neither|nor|cannot)\b|\bnon-?[a-z]|n't\b|\b(dont|doesnt|wont|unable|unemployed|unauthori[sz]ed|unwilling|unavailable)\b/i;
  // (a race with "(Not Hispanic or Latino)" behind it is that race — the note is not the answer)
  const QUALIFIER_SRC = '\\(?\\bnot hispanic(?: or latino| \\/ latino|\\/latino)?\\)?|\\(?\\bnon-?hispanic\\)?';
  const QUALIFIER = new RegExp(QUALIFIER_SRC, 'ig'), HAS_QUALIFIER = new RegExp(QUALIFIER_SRC, 'i');
  const negated = s => { const t = String(s || '').replace(/[’‘`´]/g, "'"), bare = t.replace(QUALIFIER, ' '); return NEGATION.test(/[a-z]{3}/i.test(bare) ? bare : t); };
  // "male" is not in "female", nor "man" in "woman": one answer contains another only as whole words
  function wholeWords(text, c) {
    let i = -1;
    while ((i = text.indexOf(c, i + 1)) >= 0) {
      const before = i === 0 ? '' : text[i - 1], after = text[i + c.length] || '';
      if (!/[a-z0-9]/i.test(before) && !/[a-z0-9]/i.test(after)) return true;
    }
    return false;
  }

  // Pick the best option {value, text} for a desired value. Returns option or null.
  function pickOption(options, value, { minScore = 0.55, expandYesNo = true } = {}) {
    if (!options || !options.length) return null;
    const cands = valueCandidates(value, { expandYesNo }).map(c => c.toLowerCase());
    if (!cands.length) return null;
    // the very option, word for word, before anything that only resembles it
    const raw = String(value == null ? '' : value).trim().toLowerCase();
    const exact = options.find(o => String(o.text || '').trim().toLowerCase() === raw) || options.find(o => String(o.value || '').trim().toLowerCase() === raw);
    if (exact) return exact;
    let best = null, bestScore = 0;
    const words = raw.split(/[^a-z0-9]+/).filter(w => w.length >= 3), cover = t => words.filter(w => new RegExp('\\b' + w + '\\b').test(t)).length;
    for (const opt of options) {
      const text = String(opt.text || '').trim().toLowerCase();
      const val = String(opt.value || '').trim().toLowerCase();
      if (!text && !val) continue;
      const bare0 = HAS_QUALIFIER.test(text) ? text.replace(QUALIFIER, ' ').replace(/^[\s\-–—:,;/()]+|[\s\-–—:,;/()]+$/g, '').replace(/\s+/g, ' ') : '';
      const bare = /[a-z]{3}/.test(bare0) ? bare0 : '';
      let score = 0;
      for (const c of cands) {
        if (text === c || val === c) score = Math.max(score, 1);
        else if (bare && bare === c) score = Math.max(score, 0.95);              // "White (Not Hispanic or Latino)" · "Not Hispanic or Latino - White"
        else if (text.startsWith(c + ' ') || text.startsWith(c + ',') || text.startsWith(c + ' (')) score = Math.max(score, 0.9);
        else if (negated(text) !== negated(c)) score = Math.max(score, 0);       // "Non-U.S. Citizen" is never "close to" "U.S. Citizen"
        else if (c.length >= 3 && wholeWords(text, c)) score = Math.max(score, 0.7 * Math.min(1, c.length / text.length + 0.5));
        else if (/\d/.test(c) && /\d/.test(text) && (c.match(/\d+/g) || []).join('|') !== (text.match(/\d+/g) || []).join('|') && /^[\d\s\/.,+-]+$/.test(c)) score = Math.max(score, 0);   // 2029 is never "close to" 2027
        else score = Math.max(score, similarity(text, c) * 0.85);
      }
      // a tie goes to the option that has more of your words: "Bachelors - Sophomore" is "Bachelors - Sophomore (Dec 2028 -
      // June 2029)", not the first option that also begins "Bachelors -" (Airbnb's list: it got "Bachelors - Senior")
      if (score > bestScore || (score > 0 && score === bestScore && best && cover(text) > cover(String(best.text || '').trim().toLowerCase()))) { bestScore = score; best = opt; }
    }
    if (bestScore < minScore) return null;
    // "Yes" among "Yes, now" · "Yes, in the future" · "No": two different answers begin with your Yes and nothing says
    // which is yours — it is left for you (the first one in the list used to be taken)
    const yn = expandYesNo && bestScore < 1 ? plainYesNo(value) : '';
    if (yn === 'yes' || yn === 'no') {
      const lead = new RegExp(`^${yn}(?![a-z])`, 'i');
      if (options.filter(o => lead.test(String(o.text || '').trim())).length > 1 && lead.test(String(best.text || '').trim())) return null;
    }
    return best;
  }

  // Try candidates in priority order: strong matches first, then the best fuzzy match overall.
  function pickOptionAny(options, values, opts = {}) {
    const list = (Array.isArray(values) ? values : [values]).filter(v => v != null && v !== '');
    for (const v of list) { const o = pickOption(options, v, { minScore: 0.9 }); if (o) return o; }
    let best = null, bestScore = 0;
    for (const v of list) {
      const o = pickOption(options, v, { minScore: opts.minScore || 0.55 });
      if (!o) continue;
      const s = similarity(o.text, String(v));
      if (s > bestScore) { bestScore = s; best = o; }
    }
    return best;
  }

  // ---------------------------------------------------------------- schools
  // A school list is matched by NAME, never by "looks similar": Harvard Business School, Harvard Extension School,
  // Harvard-Westlake School and Howard University are not Harvard University. The same school written another way is
  // fine — "HARVARD UNIVERSITY", "Harvard Univ.", "Harvard University - Cambridge, MA", "Harvard University (Cambridge,
  // MA, US)" — and so is another name of it: "Harvard College" (Settings → Other names for your university, plus a few
  // well-known ones).
  const SCHOOL_ABBR = [[/\buniv\b/g, 'university'], [/\bu of\b/g, 'university of'], [/\bcoll\b/g, 'college'], [/\binst\b/g, 'institute'], [/\bsch\b/g, 'school'], [/\bbus\b/g, 'business'], [/\bext\b/g, 'extension'], [/\bgrad\b/g, 'graduate'], [/\bmed\b/g, 'medical'], [/\bmass\b/g, 'massachusetts'], [/\btech\b/g, 'technology'], [/\bintl\b/g, 'international']];
  const SCHOOLISH = /\b(university|college|school|institute|academy|extension|business|law|medical|medicine|dental|graduate|summer|division|continuing|online|executive|program|programme|faculty|department|center|centre|seminary|polytechnic|conservatory|divinity|kennedy|public health|design)\b/;
  const KNOWN_SCHOOL_NAMES = { 'harvard university': ['Harvard College'], 'harvard college': ['Harvard University'], 'yale university': ['Yale College'], 'yale college': ['Yale University'] };
  function schoolNorm(s) {
    let t = String(s == null ? '' : s).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();
    t = t.replace(/&/g, ' and ').replace(/[’'`"“”]/g, '').replace(/\./g, ' ').replace(/[^a-z0-9,()\-–—|/ ]+/g, ' ');
    for (const [re, rep] of SCHOOL_ABBR) t = t.replace(re, rep);
    return t.replace(/\s+/g, ' ').replace(/\s+([,)])/g, '$1').replace(/\(\s+/g, '(').replace(/^the /, '').trim();
  }
  function placeLike(rest) {                      // ", Cambridge, MA" / " - Boston, MA" / "(Main Campus)" — a place, not another school
    const r = String(rest || '').replace(/[()\-–—|,/]/g, ' ').replace(/\s+/g, ' ').trim();
    return !!r && r.length <= 48 && !SCHOOLISH.test(r);
  }
  function schoolBase(t) {
    let m;
    if ((m = t.match(/^(.*?)\s*\(([^)]*)\)\s*$/)) && placeLike(m[2])) return schoolBase(m[1].trim());
    if ((m = t.match(/^(.*?)\s+[-–—|/]\s+(.*)$/)) && placeLike(m[2])) return m[1].trim();
    if ((m = t.match(/^(.*?(?:university|college|institute|school)),\s*(.*)$/)) && placeLike(m[2]) && !/^university of [a-z ]+$/.test(m[1])) return m[1].trim();
    return t;
  }
  function schoolCore(t) { return schoolNorm(t).replace(/\b(university|college|institute|school|of|the|at|in|and)\b/g, ' ').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim(); }
  // Your school's names, yours first: the profile's school, well-known other names, then the ones you added.
  function schoolNames(school, extra) {
    const out = [];
    const add = x => { const s = String(x == null ? '' : x).trim(); if (s && !out.some(y => schoolNorm(y) === schoolNorm(s))) out.push(s); };
    add(school);
    if (!out.length) return out;
    (KNOWN_SCHOOL_NAMES[schoolNorm(school)] || []).forEach(add);
    (Array.isArray(extra) ? extra : String(extra || '').split(/\s*[;|\n]\s*/)).forEach(add);
    return out;
  }
  function matchSchool(options, school, aliases) {
    const names = schoolNames(school, aliases).map(schoolNorm).filter(Boolean);
    if (!names.length || !options || !options.length) return null;
    const core = schoolCore(names[0]);
    let best = null, bestScore = 0;
    for (const o of options) {
      const t = schoolNorm(o && (o.text != null && o.text !== '' ? o.text : o.value));
      if (!t || /^(other|none|not listed)\b/.test(t)) continue;
      const b = schoolBase(t), outside = t.replace(/\s*\([^)]*\)\s*$/, '').trim();
      let s = 0;
      names.forEach((n, i) => {
        const top = i === 0 ? 1 : 0.92;
        if (t === n || b === n) s = Math.max(s, top);
        else if (outside === n) s = Math.max(s, top - 0.03);                                   // "Harvard University (Harvard College)"
        else if ((t.startsWith(n + ',') || t.startsWith(n + ' -')) && placeLike(t.slice(n.length))) s = Math.max(s, top - 0.04);
      });
      if (!s && core.length >= 4 && (b === core || t === core)) s = 0.86;                      // a list that says just "Harvard"
      if (s > bestScore) { bestScore = s; best = o; }
    }
    return bestScore >= 0.85 ? best : null;
  }
  // What to type into a school search box, best first: "Harvard University", "Harvard College", then "Harvard" (a
  // search that only knows "Harvard Univ" still finds it).
  function schoolQueries(school, aliases) {
    const names = schoolNames(school, aliases);
    if (!names.length) return [];
    const core = String(names[0]).replace(/\b(University|College|Institute|School|of|the|at|in|and)\b/gi, ' ').replace(/[^\p{L}\p{N}&' -]/gu, ' ').replace(/\s+/g, ' ').trim();
    const out = names.slice(0, 3);
    if (core.length >= 4 && !out.some(x => x.toLowerCase() === core.toLowerCase())) out.push(core);
    return out;
  }

  // ---------------------------------------------------------------- degrees
  // A degree list is matched by level and kind: a Bachelor of Arts takes "BA", "B.A.", "A.B.", "Bachelor of Arts (BA)",
  // "BA/BS" or a plain "Bachelor's Degree" / "Undergraduate" / "4 Year Degree" — never "BS", "S.B." or "Bachelor of
  // Science", never another level; and while you are still studying, "in progress" beats "completed" (which is never
  // claimed).
  const DEG_ABBR = { ba: 'bachelor arts', ab: 'bachelor arts', bs: 'bachelor science', sb: 'bachelor science', bsc: 'bachelor science', bse: 'bachelor engineering', beng: 'bachelor engineering', bba: 'bachelor business', bcom: 'bachelor business', bfa: 'bachelor finearts', barch: 'bachelor architecture', bmus: 'bachelor music', bsn: 'bachelor nursing', llb: 'bachelor law',
    ma: 'master arts', am: 'master arts', ms: 'master science', sm: 'master science', msc: 'master science', meng: 'master engineering', mba: 'master business', mfa: 'master finearts', mpp: 'master policy', mpa: 'master policy', mph: 'master health', med: 'master education', llm: 'master law', mphil: 'master philosophy', mres: 'master research',
    phd: 'doctor philosophy', dphil: 'doctor philosophy', edd: 'doctor education', md: 'doctor medicine', jd: 'doctor law', dds: 'doctor dentistry', dvm: 'doctor veterinary',
    aa: 'associate arts', as: 'associate science', aas: 'associate science', ged: 'highschool', hs: 'highschool' };
  const DEG_AMBIG = new Set(['as', 'am', 'ma', 'ms', 'md', 'sm', 'aa', 'hs', 'med', 'ab', 'sb']);   // words or state codes too: only as a whole option, "(BA)" or "BA/BS"
  const LEVEL_WORD = { bachelor: 'Bachelor', master: 'Master', doctor: 'Doctor', associate: 'Associate', highschool: 'High School' };
  function degreeInfo(s) {
    const low = String(s == null ? '' : s).toLowerCase().replace(/[’`]/g, "'");
    const flat = low.replace(/\./g, '').replace(/[^a-z0-9'/ (),&-]+/g, ' ').replace(/\s+/g, ' ').trim();     // "B.A." → "ba", "Ph.D." → "phd"
    const W = ' ' + flat.replace(/[()/,&-]/g, ' ').replace(/'s\b/g, 's').replace(/'/g, '').replace(/\s+/g, ' ') + ' ';
    const words = W.trim().split(' ').filter(Boolean);
    const shortList = words.length <= 3 || /^[a-z ]{1,8}(\s*\/\s*[a-z ]{1,8})+$/.test(flat) || /^[a-z]{2,5}(\s*,\s*[a-z]{2,5})+$/.test(flat);
    const paren = ' ' + ((flat.match(/\(([^)]*)\)/g) || []).join(' ').replace(/[()/,]/g, ' ')) + ' ';
    const levels = new Set(), fields = new Set();
    const hs = /\b(high school|secondary (school|education)|ged|hs diploma|a levels?|gcse|wassce|waec|ib diploma|matric)\b/.test(W);
    if (hs) levels.add('highschool');
    if (/\b(bachelor|bachelors|baccalaureate|undergraduate|undergrad|college degree|university degree|first degree|college graduate)\b/.test(W) || /\b(4|four) ?year\b/.test(W)) levels.add('bachelor');
    if (/\b(master|masters|postgraduate|postgrad)\b/.test(W) || (!hs && !/\bcollege graduate\b/.test(W) && /(^| )graduate( degree| school| program| student| studies)?( |$)/.test(W))) levels.add('master');
    if (/\b(doctor|doctorate|doctoral)\b/.test(W)) levels.add('doctor');
    if (/\b(associate|associates)\b/.test(W) || /\b(2|two) ?year\b/.test(W) || /\bcommunity college\b/.test(W)) levels.add('associate');
    for (const tok of words) {
      const a = DEG_ABBR[tok];
      if (!a || (DEG_AMBIG.has(tok) && !shortList && !paren.includes(' ' + tok + ' '))) continue;
      const [lv, fd] = a.split(' ');
      levels.add(lv); if (fd) fields.add(fd);
    }
    if (/\bfine arts?\b/.test(W)) fields.add('finearts');
    else if (/\b(arts?|liberal arts)\b/.test(W)) fields.add('arts');
    if (/\bsciences?\b/.test(W)) fields.add('science');
    if (/\bengineering\b/.test(W)) fields.add('engineering');
    if (/\b(business|commerce)\b/.test(W)) fields.add('business');
    if (/\b(laws?|juris)\b/.test(W)) fields.add('law');
    if (/\bmedicine\b/.test(W)) fields.add('medicine');
    if (/\bnursing\b/.test(W)) fields.add('nursing');
    if (/\bmusic\b/.test(W)) fields.add('music');
    if (/\barchitecture\b/.test(W)) fields.add('architecture');
    if (/\bphilosophy\b/.test(W) && levels.has('doctor')) fields.add('philosophy');
    let status = '';
    if (/\b(in progress|pursuing|currently (enrolled|pursuing|attending|studying|working)|expected|anticipated|ongoing|current student|candidate|working toward|incomplete|not yet (completed|graduated|finished))\b/.test(W)) status = 'progress';
    else if (/\b(completed|complete|graduated|conferred|awarded|obtained|earned|finished|received|holder)\b/.test(W)) status = 'done';
    return { levels, fields, status };
  }
  // The degree to look for: the first answer that names a level. A plain "Bachelor's Degree" (an answer you gave on
  // another site) takes its kind from a later, specific one — your profile's "Bachelor of Arts".
  function degreeTarget(values) {
    const list = Array.isArray(values) ? values : [values];
    for (const [i, v] of list.entries()) {
      const d = degreeInfo(v);
      if (!d.levels.size) continue;
      const level = [...d.levels][0];
      if (!d.fields.size) { const more = list.slice(i + 1).map(degreeInfo).find(x => x.levels.has(level) && x.fields.size); if (more) more.fields.forEach(f => d.fields.add(f)); }
      return { ...d, level, text: String(v) };
    }
    return null;
  }
  function matchDegree(options, values, { studying = true } = {}) {
    const list = (Array.isArray(values) ? values : [values]).map(v => String(v == null ? '' : v).trim()).filter(v => v && !/^__/.test(v));
    const want = degreeTarget(list);
    if (!list.length || !options || !options.length) return null;
    const eq = x => String(x == null ? '' : x).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const fits = d => !want || (d.levels.has(want.level) && (!d.fields.size || !want.fields.size || [...want.fields].every(f => d.fields.has(f))));
    // an option written exactly like one of the answers ("Undergraduate (currently pursuing a Bachelor's)", "Some College" —
    // read off this list by the rules)
    for (const v of list) {
      const hit = options.find(o => eq(o.text) === eq(v)); if (!hit) continue;
      const hi = degreeInfo(hit.text);
      if ((!hi.levels.size || fits(hi)) && hi.status !== (studying ? 'done' : 'progress')) return hit;
    }
    if (!want) return null;
    const same = options.filter(o => degreeInfo(o.text).levels.has(want.level));
    let best = null, bestScore = 0;
    for (const o of options) {
      const d = degreeInfo(o.text);
      if (!d.levels.has(want.level)) continue;
      let s = 0;
      if (!d.fields.size) s = 0.9;                                                             // "Bachelor's Degree", "Undergraduate", "4 Year Degree"
      else if (!want.fields.size) s = same.length === 1 ? 0.86 : 0;                          // you said only "Bachelor's": BA vs BS is not ours to guess
      else if ([...want.fields].every(f => d.fields.has(f))) s = d.fields.size === want.fields.size ? 1 : 0.95;   // BA · "BA/BS"
      if (!s) continue;
      if (d.levels.size > 1) s -= 0.03;
      if (d.status === 'progress') s += studying ? 0.04 : -0.5;
      else if (d.status === 'done') s += studying ? -0.5 : 0.04;
      if (eq(o.text) === eq(want.text)) s += 0.02;
      if (s > bestScore) { bestScore = s; best = o; }
    }
    return bestScore >= 0.85 ? best : null;
  }
  // What to type into a degree search box: "Bachelor of Arts", then "Bachelor", "Undergraduate", "BA".
  function degreeQueries(values) {
    const want = degreeTarget(values);
    if (!want) return [];
    const out = [want.text];
    const add = x => { if (x && !out.some(y => y.toLowerCase() === String(x).toLowerCase())) out.push(String(x)); };
    add(LEVEL_WORD[want.level]);
    if (want.level === 'bachelor') add('Undergraduate');
    const ab = Object.entries(DEG_ABBR).find(([k, v]) => v === want.level + ' ' + [...want.fields][0] && !['ab', 'sb', 'am', 'sm'].includes(k));
    if (ab && want.fields.size === 1) add(ab[0].toUpperCase());
    return out.slice(0, 4);
  }

  // Pick the dropdown bucket that contains a numeric GPA ("3.5 - 3.69", "3.5+", "Above 3.5", "Below 3.0", "3.7 or higher").
  function gpaBucket(options, gpa, o = {}) {   // o.round: the form says to round ("Rounded to the closest decimal")
    const g = parseFloat(gpa);
    if (!options || !options.length || isNaN(g)) return null;
    const exact = options.find(o => parseFloat(o.text) === g && !/[-–]|\bto\b|\+|above|below|or/i.test(o.text));
    if (exact) return exact;
    for (const o of options) {
      // "3.6 or above (out of 4.0)" (Databricks): the scale is not a bound; "80% or above (Canadian Institutions)" is another scale
      const t = String(o.text).toLowerCase().replace(/,/g, '').replace(/\(?\s*\b(?:out of|on a)\s+\d(?:\.\d+)?(?:\s*(?:point\s*)?scale)?\s*\)?/g, ' ');
      if (/%/.test(t)) continue;
      const nums = (t.match(/\d\.\d+|\d/g) || []).map(Number);
      let m;
      if ((m = t.match(/(\d\.?\d*)\s*(?:-|–|to)\s*(\d\.?\d*)/))) { const a = +m[1], b = +m[2]; if (g >= Math.min(a, b) - 1e-9 && g <= Math.max(a, b) + 1e-9) return o; continue; }
      if (nums.length === 1) {
        const n = nums[0];
        if (/\+|or (higher|above|greater|more)|above|at least|and up|>=|greater/.test(t) && g >= n) return o;
        if (/below|under|less than|<|or lower|and below/.test(t) && g < n) return o;
      }
    }
    // ranges with a gap between them ("2.9-3.2 · 3.3-3.6", Bridgewater) are written to one decimal: a GPA that falls in the
    // gap (3.26) is read at the ranges' own precision (3.3), and the range that holds that is yours
    if (!o.noGap) {
      const dec = Math.max(0, ...options.map(x => { const m = String(x.text || '').match(/\d\.(\d+)\s*(?:-|–|to)\s*\d\.(\d+)/); return m ? Math.max(m[1].length, m[2].length) : 0; }));
      if (dec >= 1) { const r = Number(g.toFixed(dec)); if (r !== g) { const hit = gpaBucket(options, r, { ...o, noGap: true }); if (hit) return hit; } }
    }
    // a list of plain values in steps ("3.5 · 3.6 · 3.7 …", Akuna): the highest one that is not above your GPA (3.86 → 3.8),
    // never one that claims more than you have
    // ("GPA 3.6 /4 · GPA 3.7 /4 …" on tal.net is the same list, with its scale written in)
    const bare = t => String(t || '').trim().replace(/^gpa\s*:?\s*/i, '').replace(/\s*(?:\/|out of|of)\s*4(?:\.0+)?\s*$/i, '').trim();
    const steps = options.map(o => ({ o, t: bare(o.text) })).filter(x => /^\d(\.\d{1,2})?$/.test(x.t)).map(x => ({ o: x.o, n: parseFloat(x.t) }));
    if (steps.length >= 4 && o.round) { const near = steps.slice().sort((a, b) => Math.abs(a.n - g) - Math.abs(b.n - g) || b.n - a.n)[0]; if (near && Math.abs(near.n - g) <= 0.05 + 1e-9) return near.o; }
    if (steps.length >= 4) { const down = steps.filter(x => x.n <= g + 1e-9).sort((a, b) => b.n - a.n)[0]; if (down && g - down.n < 0.1 + 1e-9) return down.o; }
    return null;
  }

  const DECLINE = ['decline to self identify', 'decline to self-identify', 'prefer not to say', 'prefer not to answer', 'i do not wish to answer', "i don't wish to answer", 'do not wish to disclose', 'choose not to disclose', 'decline', 'prefer not to disclose', 'not specified'];

  const DECLINE_RE = /\b(decline|prefer not|rather not|do not wish|don'?t wish|do not want|don'?t want|not (to )?(disclose|answer|say|specify|identify|self[- ]identify)|choose not|wish not|no answer|undisclosed|not specified|i do not want to answer)\b/i;
  function pickDecline(options) {
    const direct = (options || []).find(o => DECLINE_RE.test(String(o.text || '')));
    if (direct) return direct;
    for (const d of DECLINE) {
      const o = pickOption(options, d, { minScore: 0.7, expandYesNo: false });
      if (o) return o;
    }
    return null;
  }

  function monthName(m) {
    const i = parseInt(m, 10);
    if (i >= 1 && i <= 12) return MONTHS[i - 1][0].toUpperCase() + MONTHS[i - 1].slice(1);
    const low = String(m || '').toLowerCase();
    const j = MONTHS.findIndex(x => x.startsWith(low.slice(0, 3)) && low.length >= 3);
    return j >= 0 ? MONTHS[j][0].toUpperCase() + MONTHS[j].slice(1) : '';
  }

  function monthNumber(m) {
    const i = parseInt(m, 10);
    if (i >= 1 && i <= 12) return i;
    const low = String(m || '').toLowerCase();
    const j = MONTHS.findIndex(x => low.length >= 3 && x.startsWith(low.slice(0, 3)));
    return j >= 0 ? j + 1 : 0;
  }

  function uid(prefix = 'ap') {
    return prefix + '_' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
  }

  // A calendar day in YOUR time zone, as YYYY-MM-DD (toISOString() is UTC: after 7 pm in New York it is already
  // tomorrow there — "Today's date" on a signature line was filled with tomorrow's date every evening)
  function localDay(d) { d = d instanceof Date ? d : new Date(d == null ? Date.now() : d); if (isNaN(d)) return ''; return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
  function clamp(s, n) { s = String(s || ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; }

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  // Common profile + the mode's overrides. A blank mode field ('' / [] / null) never hides the common value
  // (a blank "School" in the Tech profile used to wipe "Harvard University" and leave School/Degree unfilled).
  function mergeProfile(profiles, mode) {
    const out = { ...((profiles && profiles.common) || {}) };
    const over = (profiles && profiles[mode]) || {};
    for (const [k, v] of Object.entries(over)) {
      if (v == null || v === '' || (Array.isArray(v) && !v.length)) { if (!(k in out)) out[k] = v; continue; }
      out[k] = v;
    }
    return out;
  }

  // "Job Application for X at Acme", "Application: X", "Apply for X", "X - Application" -> "X"
  function cleanRole(t) {
    let r = String(t || '').replace(/\s+/g, ' ').trim();
    for (let i = 0; i < 3; i++) {
      const before = r;
      r = r.replace(/^(job\s+|online\s+)?application(\s+form)?\s*(\s(for|to)\b|[:–—|-])\s*[:–—|-]?\s*/i, '')
        .replace(/^job\s+application\s+/i, '')
        .replace(/^apply(ing)?(\s+now)?\s*(\s(for|to)\b|[:–—|-])\s*[:–—|-]?\s*/i, '')
        .replace(/^(job\s+)?(posting|details|opening|position|role|title)\s*[:–—-]\s*/i, '')
        .replace(/\s*[-–—|:]\s*(job\s+|online\s+)?(application|apply( now)?|job details|careers?)(\s+form)?\s*$/i, '')
        .replace(/\s+(job\s+)?application(\s+form)?$/i, '')
        .replace(/\s*[-–—|]\s*[^-–—|]*\bcareers?\b[^-–—|]*$/i, '')
        .replace(/\s+\|\s+.*$/, '')
        .replace(/\s+at\s+[A-Z][^|]*$/, '')
        .trim();
      if (r === before) break;
    }
    return r || String(t || '').trim();
  }

  // Background churn: parts of a page that never stop changing on their own — a live-chat clock, a rotating quote
  // banner, a countdown, an ad slot. "Wait until the page is quiet" never ends on such pages (the card never showed,
  // every wait ran to its limit), so waits ignore them. An element is churn once it has changed in 3+ separate seconds
  // and started changing well before the wait began; anything that holds or adds form fields never is.
  const CHURN = typeof WeakMap === 'function' ? new WeakMap() : null;
  const CHURN_FIELDS = 'input:not([type=hidden]),select,textarea,[role="combobox"],[contenteditable="true"]';
  const churnAnchor = m => (m.target && m.target.nodeType === 1 ? m.target : m.target && m.target.parentElement) || null;
  function churnNote(muts) {
    if (!CHURN) return;
    const now = Date.now(), sec = Math.floor(now / 1000);
    for (const m of muts) {
      const a = churnAnchor(m); if (!a) continue;
      let c = CHURN.get(a);
      if (!c) CHURN.set(a, c = { first: now, sec, n: 1 });
      else if (c.sec !== sec) { c.sec = sec; c.n++; }
    }
  }
  const hasFields = n => n && n.nodeType === 1 && ((n.matches && n.matches(CHURN_FIELDS)) || (n.querySelector && n.querySelector(CHURN_FIELDS)));
  function isChurn(m, before = Date.now()) {
    if (!CHURN) return false;
    const a = churnAnchor(m); const c = a && CHURN.get(a);
    if (!c || c.n < 3 || c.first > before - 2500) return false;
    if (hasFields(a)) return false;
    for (const list of [m.addedNodes, m.removedNodes]) if (list) for (const n of list) if (hasFields(n)) return false;
    return true;
  }

  // "Resume File name: Firstname Lastname – Resume" (Ardea) · "Please name your file LastName_FirstName_Resume": the name a
  // form asks an upload to have, made from yours with the file's own extension — '' when it asks for none, or in words
  // this cannot read ("the file name should include your first and last name" is a sentence, not a name)
  function requestedFileName(text, p, original) {
    const first = String((p && p.firstName) || '').trim(), last = String((p && p.lastName) || '').trim();
    if (!first || !last) return '';
    const m = String(text || '').replace(/\s+/g, ' ').match(/(?<![a-z])(?:file\s*name(?:d)?|name (?:your|the) (?:file|resume|cv|document|attachment)|(?:save|saved|title|titled|label|labell?ed) (?:your |the |it )?(?:file|resume|cv|document)?)\s*(?:should be|must be|is|as|format(?:ted)?(?: as)?|convention)?\s*[:\-–—]?\s*["“'‘(\[]?\s*(.{6,90})/i);
    if (!m) return '';
    let t = m[1].split(/\s+[—|]\s+|[;!?]|\.(?:\s|$)|\s+(?:upload|or drag|drag|choose|browse|attach|click|max(?:imum)?|accepted|allowed|supported|please|only)(?![a-z])/i)[0];
    t = t.replace(/\.(pdf|docx?|rtf|txt)(?![a-z]).*$/i, '').replace(/["”'’)\]]+\s*$/, '').trim();
    const B = '(?<![A-Za-z])', E = '(?![A-Za-z])', O = '[\\[<{(]?', C = '[\\]>})]?';
    const F = new RegExp(`${O}${B}(?:first[\\s_-]?name|given[\\s_-]?name|first)${E}${C}`, 'i'), L = new RegExp(`${O}${B}(?:last[\\s_-]?name|surname|family[\\s_-]?name|last)${E}${C}`, 'i'), N = new RegExp(`${O}${B}(?:your[\\s_-]?name|full[\\s_-]?name)${E}${C}`, 'i');
    let out;
    if (F.test(t) && L.test(t)) out = t.replace(F, '\u0001').replace(L, '\u0002');
    else if (N.test(t)) out = t.replace(N, /\s/.test(t.replace(N, 'x')) || !/_/.test(t) ? '\u0001 \u0002' : '\u0001_\u0002');
    else return '';
    const rest = out.replace(/[\u0001\u0002]/g, ' ').match(/[A-Za-zÀ-ÿ]+/g) || [];
    if (rest.some(w => !/^(resume|résumé|cv|cover|letter|coverletter|transcript|application|document|doc)$/i.test(w))) return '';
    out = out.replace('\u0001', first).replace('\u0002', last).replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').replace(/^[\s_.,\-–—]+|[\s_.,\-–—]+$/g, '');
    const ext = (String(original || '').match(/\.[A-Za-z0-9]{2,5}$/) || ['.pdf'])[0];
    return out && out.length <= 100 ? out + ext : '';
  }

  globalThis.APUtil = { requestedFileName, cleanRole, mergeProfile, normalizeLabel, tokens, similarity, humanize, yesNo, plainYesNo, negated, valueCandidates, pickOption, pickOptionAny, pickDecline, gpaBucket,
    schoolNorm, schoolNames, matchSchool, schoolQueries, degreeInfo, matchDegree, degreeQueries, monthName, monthNumber, uid, localDay, clamp, escapeHtml, churnNote, isChurn, US_STATES, MONTHS };
})();
