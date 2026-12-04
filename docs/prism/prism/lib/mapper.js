/* ApplyPilot field mapper: decides what a form field should receive from the candidate profile.
   Classic script: attaches to globalThis.APMapper. Requires lib/util.js (APUtil). */
(function () {
  const U = globalThis.APUtil;

  const SENSITIVE = /\b(password|passcode|ssn|social security|national id|passport number|date of birth|birth ?date|\bdob\b|credit card|card number|bank account|routing number|cvv|security code|mother'?s maiden)\b/i;

  const ESSAY_HINT = /\b(why|describe|tell us|tell me|explain|cover letter|essay|motivation|motivated|what interests|interest in|interested in|statement|what makes|how would|how do you|how have you|in what ways|anything else|additional (information|comments|details|context)|elaborate|share (a|an|your)|walk us|example of|experience with|what do you|which of the|comments?|thoughts|about yourself|about you|your background|biggest|proudest|challenge|accomplishment|goal|impact|contribute|value|fit|reason)\b/i;

  const MARKETING = /\b(newsletter|marketing|promotional|promotions|subscribe|text me|text messages?|texting|via text|whatsapp|sms|updates about|job alerts|future opportunities|keep me informed|contact me about|(?:for|allow|permit) [\w&.' -]{1,40}? to contact (?:you|me)(?!\s+(?:about|regarding|on|for) (?:your|my|this) (?:application|candidacy)))\b/i;   // "Do you agree for G-Research to contact you?" (a HubSpot opt-in)   // "I agree to receive text messages…" is an SMS opt-in, not a consent box
  // ---------------------------------------------------------------- work authorization & sponsorship
  // The answers on a form that must not be wrong. Three things are read before answering:
  //   1. WHERE the question is about — your saved answers (authorized, sponsorship, visa) are about the United States;
  //   2. which WAY it asks — "will you require sponsorship?" and "can you work without sponsorship?" are opposites;
  //   3. what each written-out option SAYS — "I do not require sponsorship" is not "…require sponsorship".
  const UNRESTRICTED_AUTH = /\bwithout\b[^.?]{0,60}\bsponsor|\b(not|never|no) (need|needing|require|requiring|required)\b[^.?]{0,30}\bsponsor|\bno sponsorship\b|\bunrestricted\b|\bunconditional(ly)?\b|\bpermanent(ly)?\b|\bindefinite(ly)?\b|\bfor any employer\b|\bfor (all|every) (u ?s )?employers\b|\bwithout (any )?(restrictions?|limitations?|time limits?|conditions?)\b|\bwithout\b[^.?]{0,30}\bvisa\b/;
  // places outside the United States → the country they are in (labels are normalized: "U.K." reads "u k")
  const PLACES = {
    'united kingdom': 'united kingdom', 'uk': 'united kingdom', 'u k': 'united kingdom', 'great britain': 'united kingdom', 'britain': 'united kingdom', 'england': 'united kingdom', 'scotland': 'united kingdom', 'wales': 'united kingdom', 'northern ireland': 'united kingdom',
    'london': 'united kingdom', 'edinburgh': 'united kingdom', 'manchester': 'united kingdom', 'glasgow': 'united kingdom', 'ireland': 'ireland', 'dublin': 'ireland',
    'canada': 'canada', 'toronto': 'canada', 'vancouver': 'canada', 'montreal': 'canada', 'calgary': 'canada', 'ottawa': 'canada', 'waterloo': 'canada',
    'mexico': 'mexico', 'mexico city': 'mexico', 'brazil': 'brazil', 'sao paulo': 'brazil', 'argentina': 'argentina', 'buenos aires': 'argentina', 'chile': 'chile', 'colombia': 'colombia', 'bogota': 'colombia', 'peru': 'peru',
    'germany': 'germany', 'berlin': 'germany', 'frankfurt': 'germany', 'munich': 'germany', 'france': 'france', 'paris': 'france', 'spain': 'spain', 'madrid': 'spain', 'barcelona': 'spain', 'italy': 'italy', 'milan': 'italy', 'portugal': 'portugal', 'lisbon': 'portugal',
    'netherlands': 'netherlands', 'amsterdam': 'netherlands', 'belgium': 'belgium', 'brussels': 'belgium', 'luxembourg': 'luxembourg', 'switzerland': 'switzerland', 'zurich': 'switzerland', 'geneva': 'switzerland', 'austria': 'austria', 'vienna': 'austria',
    'sweden': 'sweden', 'stockholm': 'sweden', 'norway': 'norway', 'oslo': 'norway', 'denmark': 'denmark', 'copenhagen': 'denmark', 'finland': 'finland', 'helsinki': 'finland', 'poland': 'poland', 'warsaw': 'poland', 'czech republic': 'czechia', 'czechia': 'czechia', 'prague': 'czechia',
    'hungary': 'hungary', 'budapest': 'hungary', 'romania': 'romania', 'greece': 'greece', 'turkey': 'turkey', 'istanbul': 'turkey', 'israel': 'israel', 'tel aviv': 'israel',
    'european union': 'eu', 'eu': 'eu', 'e u': 'eu', 'europe': 'eu', 'eea': 'eu', 'european economic area': 'eu', 'schengen': 'eu',
    'united arab emirates': 'uae', 'uae': 'uae', 'u a e': 'uae', 'dubai': 'uae', 'abu dhabi': 'uae', 'saudi arabia': 'saudi arabia', 'riyadh': 'saudi arabia', 'qatar': 'qatar', 'doha': 'qatar', 'bahrain': 'bahrain', 'kuwait': 'kuwait',
    'egypt': 'egypt', 'cairo': 'egypt', 'morocco': 'morocco', 'casablanca': 'morocco', 'south africa': 'south africa', 'johannesburg': 'south africa', 'cape town': 'south africa', 'nigeria': 'nigeria', 'lagos': 'nigeria', 'kenya': 'kenya', 'nairobi': 'kenya',
    'ghana': 'ghana', 'accra': 'ghana', 'kumasi': 'ghana', 'rwanda': 'rwanda', 'kigali': 'rwanda', 'ethiopia': 'ethiopia', 'addis ababa': 'ethiopia', 'tanzania': 'tanzania', 'uganda': 'uganda', 'senegal': 'senegal', 'dakar': 'senegal', 'ivory coast': 'ivory coast',
    'india': 'india', 'mumbai': 'india', 'bangalore': 'india', 'bengaluru': 'india', 'hyderabad': 'india', 'gurgaon': 'india', 'gurugram': 'india', 'new delhi': 'india', 'delhi': 'india', 'pune': 'india', 'chennai': 'india', 'pakistan': 'pakistan', 'bangladesh': 'bangladesh', 'sri lanka': 'sri lanka',
    'china': 'china', 'shanghai': 'china', 'beijing': 'china', 'shenzhen': 'china', 'hong kong': 'hong kong', 'taiwan': 'taiwan', 'taipei': 'taiwan', 'japan': 'japan', 'tokyo': 'japan', 'south korea': 'south korea', 'korea': 'south korea', 'seoul': 'south korea',
    'singapore': 'singapore', 'malaysia': 'malaysia', 'kuala lumpur': 'malaysia', 'indonesia': 'indonesia', 'jakarta': 'indonesia', 'thailand': 'thailand', 'bangkok': 'thailand', 'vietnam': 'vietnam', 'philippines': 'philippines', 'manila': 'philippines',
    'australia': 'australia', 'sydney': 'australia', 'melbourne': 'australia', 'new zealand': 'new zealand', 'auckland': 'new zealand'
  };
  const CITY_ONLY = new Set(['london', 'edinburgh', 'manchester', 'glasgow', 'dublin', 'toronto', 'vancouver', 'montreal', 'calgary', 'ottawa', 'waterloo', 'mexico city', 'sao paulo', 'buenos aires', 'bogota', 'berlin', 'frankfurt', 'munich', 'paris', 'madrid', 'barcelona', 'milan', 'lisbon', 'amsterdam', 'brussels', 'zurich', 'geneva', 'vienna', 'stockholm', 'oslo', 'copenhagen', 'helsinki', 'warsaw', 'prague', 'budapest', 'istanbul', 'tel aviv', 'dubai', 'abu dhabi', 'riyadh', 'doha', 'cairo', 'casablanca', 'johannesburg', 'cape town', 'lagos', 'nairobi', 'accra', 'kumasi', 'kigali', 'addis ababa', 'dakar', 'mumbai', 'bangalore', 'bengaluru', 'hyderabad', 'gurgaon', 'gurugram', 'new delhi', 'delhi', 'pune', 'chennai', 'shanghai', 'beijing', 'shenzhen', 'taipei', 'tokyo', 'seoul', 'kuala lumpur', 'jakarta', 'bangkok', 'manila', 'sydney', 'melbourne', 'auckland']);
  const ISO_COUNTRY = { US: 'United States', USA: 'United States', GB: 'United Kingdom', GBR: 'United Kingdom', UK: 'United Kingdom', IE: 'Ireland', CA: 'Canada', CAN: 'Canada', MX: 'Mexico', BR: 'Brazil', AR: 'Argentina', CL: 'Chile', CO: 'Colombia', DE: 'Germany', DEU: 'Germany', FR: 'France', FRA: 'France', ES: 'Spain', IT: 'Italy', PT: 'Portugal',
    NL: 'Netherlands', BE: 'Belgium', LU: 'Luxembourg', CH: 'Switzerland', AT: 'Austria', SE: 'Sweden', NO: 'Norway', DK: 'Denmark', FI: 'Finland', PL: 'Poland', CZ: 'Czech Republic', HU: 'Hungary', RO: 'Romania', GR: 'Greece', TR: 'Turkey', IL: 'Israel', AE: 'United Arab Emirates', SA: 'Saudi Arabia', QA: 'Qatar',
    EG: 'Egypt', MA: 'Morocco', ZA: 'South Africa', NG: 'Nigeria', KE: 'Kenya', GH: 'Ghana', RW: 'Rwanda', IN: 'India', IND: 'India', CN: 'China', HK: 'Hong Kong', TW: 'Taiwan', JP: 'Japan', JPN: 'Japan', KR: 'South Korea', SG: 'Singapore', SGP: 'Singapore', MY: 'Malaysia', ID: 'Indonesia', TH: 'Thailand', VN: 'Vietnam', PH: 'Philippines', AU: 'Australia', AUS: 'Australia', NZ: 'New Zealand' };
  const placeAlt = names => names.sort((a, b) => b.length - a.length).map(n => n.replace(/ /g, '\\s')).join('|');
  const PLACE_ANY = new RegExp('(?<![a-z])(?<!new )(' + placeAlt(Object.keys(PLACES)) + ')(?![a-z])');
  // in a question the place has to be where the work is ("…to work IN the UK", "UK right to work") — not part of a
  // name ("…to work for Royal Bank of Canada")
  const PLACE_ASKED = new RegExp('\\b(?:in|within|inside|across|throughout)\\s(?:the\\s)?(?<!new\\s)(' + placeAlt(Object.keys(PLACES)) + ')(?![a-z])|(?<![a-z])(?<!new\\s)(' + placeAlt(Object.keys(PLACES).filter(n => !CITY_ONLY.has(n))) + ')\\s(?:right to work|work\\s(?:authori[sz]ation|permit|visa|eligibility|rights?)|citizen|resident|residency|passport|national)'
    + '|\\b(?:in|within)\\s(?:(?!of\\b|for\\b|at\\b|by\\b|the\\b|a\\b|an\\b|our\\b|your\\b|any\\b|bank\\b)[a-z]+\\s){1,3}(?<!new\\s)(' + placeAlt(Object.keys(PLACES).filter(n => !CITY_ONLY.has(n))) + ')(?![a-z])');   // "in Leeds, United Kingdom"
  const USA = /\b(united states|u s a|usa|u s)\b|(?<!south |latin |central )\bamerican?\b|\b(in|within|for|of|to) the us\b|\bus (citizen|work|employment|employer|based|person)\b|\b(in|within) us\b/;
  const US_CITY = /\b(new york|nyc|boston|chicago|san francisco|los angeles|seattle|austin|houston|dallas|atlanta|miami|denver|philadelphia|washington|charlotte|stamford|greenwich|jersey city|menlo park|palo alto|mountain view|sunnyvale|san jose|san diego|pittsburgh|minneapolis|salt lake city|nashville|phoenix|detroit|st louis|baltimore|raleigh|arlington|bellevue|redmond|cupertino|santa clara|irvine|boulder|new jersey)\b/;
  const US_STATE = new RegExp('(^|[\\s,(/-])(' + Object.keys(U.US_STATES).join('|') + ')(?=$|[\\s,;)/-])|\\b(' + Object.values(U.US_STATES).join('|') + ')\\b');
  // The country an eligibility question is about, when it is not the United States: named in the question ("…right to
  // work in the UK?"), else the posting's own office (a London job's "are you legally authorized to work?").
  function placeAbroad(f, c) {
    const said = t => U.normalizeLabel(String(t || '').replace(/\([^)]*\)/g, ' '));      // (an aside in brackets names no place of work)
    const text = `${said(f && f.label) || c.L} ${said(f && (f.question || f.groupLabel))}`;
    if (USA.test(`${c.L} ${text}`)) return '';
    const m = text.match(PLACE_ASKED);
    if (m) return PLACES[(m[1] || m[2] || m[3]).replace(/\s/g, ' ')] || '';
    const jc = c.job && c.job.country ? String(c.job.country).trim() : '';   // the posting's own country, when it says so
    if (jc) { const name = U.normalizeLabel(ISO_COUNTRY[jc.toUpperCase()] || jc); return !name || USA.test(name) || /^(us|usa)$/.test(name) ? '' : (PLACES[name] || name); }
    const raw = c.job && c.job.location ? String(c.job.location) : '';
    if (!raw || US_STATE.test(raw)) return '';
    const loc = U.normalizeLabel(raw.normalize('NFD').replace(/[̀-ͯ]/g, ''));
    if (USA.test(loc) || US_CITY.test(loc) || /\b(usa?|remote)\b/.test(loc)) return '';
    const j = loc.match(PLACE_ANY);
    return j ? PLACES[j[1].replace(/\s/g, ' ')] || '' : '';
  }
  // …and whether that country is your own (a citizen needs no one's permission to work at home)
  function homeCountry(p, place) {
    if (!place || place === 'eu') return false;
    const norm = v => { const t = U.normalizeLabel(v); return PLACES[t] || t; };
    const mine = [p.citizenshipCountry, p.citizenship].map(norm).filter(Boolean);
    if (mine.includes(place)) return true;
    const nat = U.normalizeLabel(p.nationality);
    return !!nat && place.length >= 5 && nat.startsWith(place.slice(0, 5));       // "Ghanaian" · "Nigerian" · "Canadian"
  }
  // "Can you work in the US without sponsorship?" · "I confirm I do not require sponsorship" — the opposite question
  const NO_SPONSOR_Q = [/\b(work|working|employ\w*|authori[sz]\w*|eligible|able|right|permitted|live)\b.{0,70}?\bwithout\b.{0,45}?\bsponsor/,
    /\b(you|i)\b(?: \w+){0,3}? (?:not|never)\b.{0,30}?\b(?:need|require)\w*\b.{0,45}?\bsponsor/, /\b(?:you|i) (?:don't|won't|wouldn't|dont|wont)\b.{0,20}?\b(?:need|require)\w*\b.{0,45}?\bsponsor/,
    /\b(authori[sz]ation|status|visa|permit|eligibility)\b.{0,40}?\b(?:not|doesn't|never) (?:need|require)\w*\b.{0,35}?\bsponsor/];
  const SPONSOR_Q = /\b(?:need|require)\w*\b.{0,45}?\bsponsor|\bsponsor\w*\b.{0,25}?\b(?:needed|necessary)\b/;
  // "Are you authorized to work…? Will you require sponsorship?" under one Yes/No: a second question, not the clause
  // "…require sponsorship to be legally authorized to work"
  const AUTH_TOO = /\b(are|am|is) (you |i )?(currently |legally |lawfully |presently )*(authori[sz]ed|eligible|permitted|entitled|allowed|able) to (work|be employed)\b|\bdo you (currently )?have (the |a |an )?(legal |valid |current )*(right|authori[sz]ation|permission|permit) to work\b/;
  // 'direct' ("will you require sponsorship?") · 'inverse' ("can you work without it?") · 'both' (two questions in one
  // label — left for you)
  function sponsorWay(L) {
    let rest = L, inv = false;
    for (const re of NO_SPONSOR_Q) { const m = rest.match(re); if (m) { inv = true; rest = rest.replace(m[0], ' '); } }
    if (!inv) return 'direct';
    return SPONSOR_Q.test(rest) ? 'both' : 'inverse';
  }
  // What a written-out answer says about sponsorship: 'never' needs it · needs it 'now' · will need it 'later' · needs
  // it, no time given ('yes') · '' says nothing about it. Read clause by clause, a "not" counting only for the words
  // that follow it in its own clause: "I am not a citizen and require sponsorship" needs it; "I do not now, and will
  // not in the future, require sponsorship" does not. (A list of three used to get the opposite of your answer.)
  const S_NEG = /\b(no|not|never|none|without|neither|nor)\b|n't\b|\b(dont|doesnt|wont|wouldnt|cannot|unnecessary|exempt)\b/;
  const S_FUT = /\b(future|later|eventually|afterwards?|after|upon|once|down the (road|line)|at some point|long[- ]term)\b/;
  const S_NOW = /\b(now|currently|current|presently|at this time|at present|right away|today|immediately|to (begin|start|commence))\b/;
  const S_UNSURE = /\b(not sure|unsure|uncertain|don't know|do not know|unknown|prefer not|decline|rather not|n\/a|not applicable|maybe|possibly|depends)\b|^other\b/;
  const S_CUT = /\b(?:but|however|though|although|and|so|because|since|as|therefore|thus|hence|while|whereas|if|unless|except)\b|[;.()]| - | – | — |: /;
  const S_MENTION = /\b(?:require|need)\w*|\bsponsor\w*|\bnecessary\b/;
  function sponsorKind(text, inverse) {
    const t = String(text || '').toLowerCase().replace(/[’‘`´]/g, "'").replace(/\s+/g, ' ').trim();
    if (!t || S_UNSURE.test(t)) return '';
    // a leading Yes / No is set aside: what follows says what it means ("No, I require sponsorship")
    const lm = t.match(/^(yes|no)\b(?:\s*[,.:;!–—-]+\s*|\s*$|\s+(?=i\b|i'|but\b|not\b|now\b|in the\b|at\b|after\b|currently\b))|^(y|n)$/);
    const lead = lm ? (lm[1] || (lm[2] === 'y' ? 'yes' : 'no')) : '';
    const rest = lm ? t.slice(lm[0].length) : t;
    let never = false, now = false, later = false, yes = false;
    for (const seg of rest.split(S_CUT).map(x => (x || '').trim()).filter(Boolean)) {
      const m = /\bwith or without\b|\bwhether or not\b|\bregardless of\b/.test(seg) ? -2 : seg.search(S_MENTION);
      if (m === -2) continue;                                                    // "…(with or without sponsorship)" goes neither way
      const tense = () => { if (S_FUT.test(seg)) later = true; else if (S_NOW.test(seg)) now = true; else yes = true; };
      if (m < 0) { if (/\b(will|may|might|would|shall)\b|^(i )?(do|does)\b/.test(seg) && !S_NEG.test(seg) && (S_FUT.test(seg) || S_NOW.test(seg))) tense(); continue; }   // "…but will in the future"
      const neg = S_NEG.test(seg.slice(0, m)) || /\bsponsor\w*\b[\w\s']{0,25}?(?:\b(?:not|no|never)\b|n't\b)[\w\s]{0,15}?\b(?:required|needed|necessary|applicable)\b|\bsponsor\w*\b[\w\s]{0,15}\b(?:unnecessary|unneeded)\b/.test(seg);
      if (neg) never = true; else tense();
    }
    if (later) return 'later';
    if (now) return 'now';
    if (yes) return 'yes';
    if (never) return 'never';
    if (!lead) return '';
    // a bare "Yes" / "No" (or "Yes, in the future") answers the question as asked
    if ((lead === 'yes') === !!inverse) return 'never';
    return lead === 'no' ? 'yes' : S_FUT.test(rest) && !S_NOW.test(rest) ? 'later' : S_NOW.test(rest) && !S_FUT.test(rest) ? 'now' : 'yes';
  }
  // the options that name your own status ("F-1 student", "U.S. citizen", "Green card holder")
  function statusRe(p) {
    const v = String(p.visaType || '').toLowerCase();
    if (U.yesNo(p.usCitizen) === 'yes') return /\bcitizen\b/;
    if (U.yesNo(p.permanentResident) === 'yes') return /\bpermanent resident|\bgreen card|\blawful permanent/;
    if (/f-?1|\bcpt\b|\bopt\b/.test(v)) return /\bf-?1\b|\bstudent visa\b|\bcpt\b|\bopt\b(?! (out|in)\b)/;
    const m = v.match(/\b([a-z])-?(\d)([a-z])?\b/);                                // H-1B · J-1 · O-1 · L-1 · E-3
    return m ? new RegExp(`\\b${m[1]}-?${m[2]}${m[3] || ''}\\b`) : (/^[a-z]{2,4}$/.test(v) ? new RegExp(`\\b${v}\\b`) : null);
  }
  const optTexts = options => (options || []).map(o => String((o && (o.text || o.label || o.value)) || (typeof o === 'string' ? o : '') || '').trim()).filter(Boolean);
  // a list that only says Yes / No (and "not sure"): nothing to read in it
  const PLAIN_OPT = /^(yes|no|y|n|true|false|not sure|unsure|n\/a|not applicable|i don'?t know|prefer not to (say|answer|disclose)|decline to (answer|state)|select( one)?\.*|please select\.*|choose( one)?\.*|-+)$/i;
  const spelledOut = options => optTexts(options).some(t => !PLAIN_OPT.test(t));
  // Your sponsorship answer among written-out options, or null when none says it — or when two say it and nothing
  // tells them apart (two different "Yes, …" answers are yours to choose between).
  // an option that names a status which is not yours ("I have a green card and do not need sponsorship", for a citizen)
  function notMine(text, p) {
    const t = text.toLowerCase(), cit = U.yesNo(p.usCitizen), pr = U.yesNo(p.permanentResident), v = String(p.visaType || '').toLowerCase();
    const saysCit = /\bcitizen/.test(t) && !/\b(not|non)[- ]?(an? )?(u\.?s\.? ?)?citizen/.test(t), saysPr = /\bpermanent resident|\bgreen card|\blawful permanent/.test(t);
    if (saysCit || saysPr) {
      if (saysCit && cit === 'yes') return false;
      if (saysPr && pr === 'yes') return false;
      return (saysCit && cit === 'no' && (!saysPr || pr === 'no' || cit === 'yes')) || (saysPr && !saysCit && (pr === 'no' || cit === 'yes')) || (saysCit && saysPr && cit === 'no' && pr === 'no');
    }
    // "I am on an H-1B" names a status; "require sponsorship (H-1B, etc.)" names what would be sponsored
    const VISA = '(?:[a-z]-?\\d[a-z]?|tn|opt|cpt|student visa|work visa)';
    const holds = new RegExp(`\\b(?:i am|i'm|currently|hold|holding|have|on)\\b[^.;,]{0,25}?\\b${VISA}\\b|\\b${VISA}\\b[^.;,]{0,12}?\\b(?:holder|status)\\b`).test(t);
    if (!holds) return false;
    const mine = statusRe(p);
    return cit === 'yes' || pr === 'yes' || (!!v && !!mine && !mine.test(t));
  }
  function sponsorOption(options, p, inverse) {
    const texts = optTexts(options), kinds = texts.map(t => sponsorKind(t, inverse)), mine = statusRe(p);
    const need = needOf(p), student = /f-?1|cpt|opt|j-?1/i.test(p.visaType || '');
    if (!need) return null;                                                      // unknown: left for you, never guessed
    // a student visa: not sponsored for the internship itself, sponsored later — "in the future" first
    for (const kind of need === 'no' ? ['never'] : student ? ['later', 'yes', 'now'] : ['now', 'yes', 'later']) {
      const hits = texts.filter((t, i) => kinds[i] === kind && !notMine(t, p));
      if (!hits.length) continue;
      if (hits.length === 1) return hits[0];
      const own = mine ? hits.filter(t => mine.test(t.toLowerCase())) : [];
      return own.length === 1 ? own[0] : null;
    }
    // no option says "no sponsorship": a citizen's or permanent resident's own status says it
    return need === 'no' && (U.yesNo(p.usCitizen) === 'yes' || U.yesNo(p.permanentResident) === 'yes') ? statusOption(options, p) : null;
  }
  // Your status in a list of statuses ("U.S. Citizen | Permanent Resident | F-1 (OPT/CPT) | H-1B | Other"): the one
  // option that names it, else the one general option that fits a visa holder; anything less clear is left for you.
  function statusOption(options, p) {
    const texts = optTexts(options), low = texts.map(t => t.toLowerCase().replace(/[’‘`´]/g, "'")), mine = statusRe(p);
    const only = re => { const hits = texts.filter((t, i) => re.test(low[i])); return hits.length === 1 ? hits[0] : null; };
    const NOT_CIT = /\bnon[- ]?(u\.?s\.? ?)?citizen|\bnot an? (u\.?s\.? )?citizen|\bforeign national\b|\binternational (student|applicant|candidate)\b|\bnon[- ]?resident\b/;
    if (U.yesNo(p.usCitizen) === 'yes') { const hits = texts.filter((t, i) => /\bcitizen\b/.test(low[i]) && !NOT_CIT.test(low[i]) && !/\bnon|\bnot\b/.test(low[i])); return hits.length === 1 ? hits[0] : null; }
    if (U.yesNo(p.permanentResident) === 'yes') { const hits = texts.filter((t, i) => mine.test(low[i]) && !/\bnon|\bnot\b/.test(low[i])); return hits.length === 1 ? hits[0] : null; }
    if (U.yesNo(p.usCitizen) !== 'no' && !p.visaType) return null;                 // nothing known about your status
    if (!p.visaType) return only(NOT_CIT);                                         // not a citizen; which status is not known
    return (mine && only(mine)) || only(/\bvisa holder\b|\b(on|have|hold) an? (\w+ )?visa\b|\b(work|temporary|student|non-?immigrant) visa\b|\b(alien|non-?citizen) authori[sz]ed to work\b|\bauthori[sz]ed to work\b.{0,30}\b(temporar|visa|until)/) || only(NOT_CIT);
  }
  // "Are you legally authorized to work…?" → 'yes' / 'no' / an option's own text / null (left for you; abroad → the
  // question bank answers, flagged to check)
  // sponsorship from your profile (an F-1 / CPT / OPT / H-1B visa implies yes); unknown → '' (left for you, never guessed)
  const needOf = p => { const n = U.yesNo(p.needSponsorship); return n === 'yes' || n === 'no' ? n : (/f-?1|\bcpt\b|\bopt\b|h-?1b/i.test(p.visaType || '') ? 'yes' : ''); };
  function authAnswer(p, f, c) {
    const auth = U.yesNo(p.workAuthorized), spons = needOf(p);
    const place = placeAbroad(f, c);
    if (place) return homeCountry(p, place) ? 'yes' : null;
    const strict = UNRESTRICTED_AUTH.test(c.L);
    if (strict && sponsorWay(c.L) === 'both') return null;                       // "…without sponsorship? Will you require sponsorship…?" under one Yes/No
    // "…authorized to work WITHOUT sponsorship", "unrestricted work authorization", "on a permanent basis", "for any
    // employer": authorized and never needing sponsorship. On a student visa that is a No — it used to get the plain
    // "Yes" of "are you authorized to work?".
    const yn = strict ? ((auth === 'no' || spons === 'yes') ? 'no' : (auth === 'yes' && spons === 'no' ? 'yes' : null)) : (auth === 'yes' || auth === 'no' ? auth : null);
    const opts = (f && f.options) || [];
    if (!spelledOut(opts)) return yn;
    // "Yes; I am authorized to work in this country for any employer" · "No; I am not authorized … for any employer" · "…for
    // my present employer only" (DV Trading): on a student visa (or needing sponsorship) the "any employer" Yes is not yours
    const anyYes = optTexts(opts).find(t => /^\s*yes\b/i.test(t) && /\b(any|all) employers?\b/i.test(t));
    if (anyYes && (auth === 'no' || spons === 'yes')) { const no = optTexts(opts).find(t => /^\s*no\b/i.test(t)); if (no) return no; }
    // your own status by name first ("I am on a student visa (F-1)"), then what the options say about sponsorship
    const mine = statusRe(p), named = mine ? optTexts(opts).filter(t => mine.test(t.toLowerCase()) && !/\bnon\b|\bnot\b/i.test(t)) : [];
    if (named.length === 1) return named[0];
    if (optTexts(opts).some(t => /\bsponsor/i.test(t))) return sponsorOption(opts, p, false) || statusOption(opts, p) || null;
    return statusOption(opts, p) || yn;
  }
  // "Will you now or in the future require sponsorship?" (and its opposite)
  function sponsorAnswer(p, f, c) {
    const need = needOf(p), way = sponsorWay(c.L);
    if (way === 'both') return null;
    if (way === 'direct' && AUTH_TOO.test(c.L)) {                                // two questions, one answer: only when both are the same
      const auth = U.yesNo(p.workAuthorized);
      if (!need || auth !== need || placeAbroad(f, c)) return null;
    }
    const flip = v => (way === 'inverse' ? (v === 'yes' ? 'no' : v === 'no' ? 'yes' : v) : v);
    const place = placeAbroad(f, c);
    if (place) return homeCountry(p, place) ? flip('no') : null;
    const opts = (f && f.options) || [];
    if (spelledOut(opts)) return sponsorOption(opts, p, way === 'inverse') || (optTexts(opts).some(t => /^(yes|no)\b/i.test(t)) ? flip(need) || null : null);
    return flip(need) || null;
  }
  // "Will you require sponsorship to be legally authorized to work…?" asks about sponsorship, not authorization
  const authQ = (f, c) => !c.has(/\b(do|will|would) you (now |currently |ever )?(require|need)\b[^?]{0,20}\bwork authori[sz]ation\b/) && (c.has(/\b(authori[sz]ed|authori[sz]ation|eligible|eligibility|legally|lawfully|permitted|right)\b.*\b(work|employ)/) || c.has(/\bwork authori[sz]ation\b|\bright to work\b/)) && !c.has(/\b(cpt|opt|curricular practical|optional practical)\b/) && !c.has(/\bwhat is your (current |present )?(immigration|visa)( or work authori[sz]ation)? status\b|\b(current|present) immigration status\b|\bwhen does it expire\b|\bextension options\b|\bwhen (is|are|would|will|could|can)\b.*\b(earliest|soonest)\b|\b(earliest|soonest)\b.*\b(start|begin|commence)\b/) && !c.has(/\b(will|would|do|does|did)\b[^?]{0,50}\b(require|need)s?\b[^?]{0,40}\bsponsor/);
  const sponsorQ = (f, c) => c.has(/\bsponsor/) && !c.has(/educational opportunity|\bseo\b|sponsored (by|events?)|corporate sponsor|sponsor(ing)? (organi[sz]ation|company|club)/) && !(f.kind === 'checkbox' && !/\?|visa|immigration|employment|h-?1b|work/i.test(c.L)) && !c.has(/\b(which|what) (type|kind)\b|\btype of (work )?(visa|authori[sz]ation|sponsorship)\b/) && !((f.kind === 'text' || f.kind === 'textarea') && c.has(/\b(please )?(list|specify|describe|explain|provide details)\b|\b(details?|notes?|comments?|explanation)\b/));
  // for the question bank, which answers the same questions when a rule had nothing (and flags a guess to be checked)
  const withJob = (f, page) => { const c = ctx(f); c.job = page || null; return c; };
  // one tick box of a group ("Yes" · "No" · "I do not wish to answer" under a question): the question is the group's
  const asked = f => (f && (f.question || f.groupLabel) && f.kind === 'checkbox' && (PLAIN_OPT.test(String(f.label || '').trim()) || NO_ANSWER.test(String(f.label || ''))) ? { ...f, label: f.question || f.groupLabel, kind: 'radio', options: [] } : f);
  const eligibility = {
    auth: (p, f, page) => { const g = asked(f); return authAnswer(p || {}, g, withJob(g, page)); },
    sponsor: (p, f, page) => { const g = asked(f); return sponsorAnswer(p || {}, g, withJob(g, page)); },
    // the country asked about, when it is neither the United States nor your own
    away: (p, f, page) => { const g = asked(f), place = placeAbroad(g, withJob(g, page)); return place && !homeCountry(p || {}, place) ? place : ''; },
    way: f => sponsorWay(ctx(asked(f)).L),
    about: f => { const g = asked(f), c = ctx(g); return authQ(g, c) ? 'auth' : sponsorQ(g, c) ? 'sponsor' : ''; },
    sponsorKind, sponsorOption, statusOption, stanceOf, polar: polarAnswer, inverse: inverseWording
  };
  // ---------------------------------------------------------------- answers that are a Yes or a No in sentence form
  // Settings keeps "I am not a protected veteran" / "No, I do not have a disability"; a form words its own options
  // ("Yes | No | Decline", "Veteran | Not a Veteran", "I have a disability | I don't have a disability"). The option
  // is chosen by which WAY it goes, never by how many words it shares with yours — "Yes, I am a veteran" shares most
  // of them with "I am not a protected veteran".
  const DECLINE_OPT = /\b(decline|prefer not|rather not|choose not|wish not|do(?:es)? not (?:wish|want|care)|don't (?:wish|want)|not (?:to )?(?:say|answer|disclose|identify|specify|respond|self[- ]identify)|no (?:answer|response)|not specified|undisclosed)\b/i;
  function stanceOf(text) {                              // 'yes' | 'no' | 'decline' | '' (says both, or neither)
    const t = String(text || '').toLowerCase().replace(/[’‘`´]/g, "'").trim();
    if (!t || /^(n\/a|not applicable|none of the above|unknown|other)\b/.test(t)) return '';
    if (DECLINE_OPT.test(t)) return 'decline';
    const ways = new Set(t.split(/\bbut\b|\bhowever\b|\balthough\b|\bthough\b|;/).map(x => x.trim()).filter(Boolean).map(x => (U.negated(x) ? 'no' : 'yes')));
    return ways.size === 1 ? [...ways][0] : '';
  }
  function polarAnswer(stored, f, c, inverseQ, prefer) {
    if (!stored) return '__DECLINE__';
    const st = stanceOf(stored);
    if (st !== 'yes' && st !== 'no') return stored;                // your own words: matched as they are
    const texts = optTexts(f && f.options);
    if (f && f.kind === 'checkbox' && !texts.length) {             // one tick box: its own label says what a tick means
      const own = stanceOf(f.label);
      return own === 'yes' || own === 'no' ? (own === st ? 'yes' : 'no') : own === 'decline' ? 'no' : null;
    }
    if (!texts.length) return stored;
    const plain = texts.every(t => PLAIN_OPT.test(t) || DECLINE_OPT.test(t));
    if (plain && inverseQ && inverseQ.test(c ? c.L : U.normalizeLabel(`${f.label || ''} ${f.question || ''}`))) return null;      // "I am not a protected veteran: Yes / No" — a Yes there means No
    const hits = texts.filter(t => stanceOf(t) === st);
    if (hits.length === 1) return hits[0];
    const best = prefer ? hits.filter(t => prefer.test(t.toLowerCase())) : [];
    return best.length === 1 ? best[0] : null;                      // none, or several that go your way: yours to choose
  }
  // ---------------------------------------------------------------- a question worded the other way round
  // "I am not willing to relocate" · "Are you not…?" · "Have you never…?" · "Can you confirm that you have no relatives
  // here?" · "Are you unable to work on site?" — the answer to the plain question has to be turned round for these
  // (a tick box "I am not currently enrolled" was ticked for a student; "Are you under 18?" got Yes). Read sentence by
  // sentence, at the start of each, so help text further on ("…if you do not, leave this blank") is not taken for it;
  // "You are not required to answer" is an instruction, not the question.
  const AUX = '(?:am|are|is|was|were|have|has|had|do|does|did|will|would|can|could|shall|should)';
  const NEG_TOP = new RegExp(`^i ${AUX} (?:currently |presently |also )?(?:not|never|no longer|no)\\b|^i (?:don't|haven't|won't|can't|cannot|aren't|didn't|wasn't)\\b|^i'm not\\b|^${AUX} (?:you|i) (?:currently |presently )?(?:not|never|no longer)\\b|^(?:don't|haven't|won't|can't|aren't|didn't|isn't) you\\b`);
  const NEG_CLAUSE = new RegExp(`^(?:please )?(?:(?:can|could|do|will|would) you )?(?:i )?(?:hereby )?(?:confirm|certify|attest|declare|affirm|represent|acknowledge|verify)s?(?: and \\w+)?(?: that)? (?:you|i) ${AUX} (?:currently |presently )?(?:not|never|no longer|no)\\b`);
  const ANTONYM = new RegExp(`^(?:i ${AUX}|${AUX} (?:you|i)|i'm) (?:currently |presently )?(?:unwilling|unable|unavailable|ineligible)\\b`);
  const NO_ANSWER = /\b(wish|want|prefer|choose|care|decline)\b[^.]{0,14}\bto (answer|say|disclose|respond|specify|identify|self[- ]identify|provide|share|state)\b|\bprefer not\b|\bno (answer|response)\b|\bnot specified\b|\b(do not|don't) know\b|\bnot sure\b|^\s*decline\b/i;
  function inverseWording(label) {
    if (NO_ANSWER.test(String(label || ''))) return { top: false, clause: false };   // "I do not wish to answer" answers nothing
    const parts = String(label || '').toLowerCase().replace(/[’‘`´]/g, "'").split(/(?<=[.?!;:])\s+|\s[-–—]\s|[()]/).map(x => x.replace(/^[^a-z]+/, '').trim()).filter(Boolean);
    return { top: parts.some(x => NEG_TOP.test(x) || ANTONYM.test(x)), clause: parts.some(x => NEG_CLAUSE.test(x)) };
  }
  const turned = v => (/^yes$/i.test(v) ? 'no' : /^no$/i.test(v) ? 'yes' : v);
  // rules whose Yes / No is the answer to the plain question (sponsorship and the voluntary questions read their own wording)
  const INVERTIBLE = new Set(['relocate', 'currentlyEnrolled', 'inUS', 'degreeCompleted', 'over18', 'workAuthorized']);
  // the same answer under the names forms give it
  const GENDER_WORDS = [['Male', 'Man', 'M', 'Cisgender Male', 'Cisgender Man', 'Cis Male', 'Cis Man'], ['Female', 'Woman', 'F', 'Cisgender Female', 'Cisgender Woman', 'Cis Female', 'Cis Woman'], ['Non-binary', 'Nonbinary', 'Non binary', 'Non-binary / non-conforming', 'Gender non-conforming', 'Genderqueer']];
  const RACE_WORDS = [['Black or African American', 'Black', 'African American', 'Black / African American', 'African-American', 'Black or of African descent', 'Black or African descent', 'Of African descent'], ['White', 'Caucasian', 'White / Caucasian'], ['Hispanic or Latino', 'Hispanic', 'Latino', 'Hispanic / Latino', 'Latinx', 'Hispanic or Latinx'],
    ['Two or More Races', 'Two or more', 'Multiracial', 'Multi-racial', 'Mixed race'], ['American Indian or Alaska Native', 'American Indian', 'Native American', 'Alaska Native'], ['Native Hawaiian or Other Pacific Islander', 'Native Hawaiian', 'Pacific Islander']];
  const sameAs = (table, v) => { const low = String(v).trim().toLowerCase(), row = table.find(r => r.some(x => x.toLowerCase() === low)); return row ? [String(v), ...row.filter(x => x.toLowerCase() !== low)] : v; };
  // Your race as you wrote it, then the same without "(Not Hispanic or Latino)" and its other names: "Black or African
  // American (Not Hispanic or Latino)" found none of "Black or of African descent" (Five Rings) or "Black - African" (G-Research)
  const raceNames = v => {
    const s = String(v).trim(), bare = s.replace(/[(\[]?\s*\b(?:not|non)[- ]?hispanic(?:\s*(?:or|\/)\s*latin[oax]\w*)?\s*[)\]]?/i, ' ').replace(/^[\s\-–—,;:/]+|[\s\-–—,;:/]+$/g, '').replace(/\s+/g, ' ').trim();
    if (!bare || bare.toLowerCase() === s.toLowerCase()) return sameAs(RACE_WORDS, s);
    const r = sameAs(RACE_WORDS, bare);
    return [s].concat(Array.isArray(r) ? r : [r]);
  };
  const CONSENT = /\b(agree|certify|acknowledg\w*|consent|confirm|accept|attest|understand|understood|declare|affirm|authorize|i have read)\b|\bterms\b|\bprivacy\b|\btrue and (correct|complete|accurate)\b|\baccurate\b/i;

  // A US number split into area code + local number: 617-555-0147 → 617 | 555-0147
  function usPhoneParts(p) {
    let d = String(p.phone || '').replace(/\D/g, '');
    if (d.length === 11 && d[0] === '1') d = d.slice(1);
    if (d.length !== 10 || !/\+?1\b|united states|^$/i.test(String(p.phoneCountryCode || ''))) return null;
    return { area: d.slice(0, 3), local: d.slice(3, 6) + '-' + d.slice(6) };
  }

  // "4 → When do you graduate?", "1. Full name", "Q3: …": the question's number is not part of it (with it, "When do you
  // graduate?" no longer started with "when" and was taken for a yes/no question)
  const NUMBERED = /^\s*(?:(?:q|question)\s*\d{1,3}\s*[.):\-–—→]?|\d{1,3}\s*[.):\-–—→]+)\s*/i;
  function ctx(f) {
    const L = U.normalizeLabel(String(f.label || '').replace(NUMBERED, ''));
    const N = U.normalizeLabel(U.humanize(f.name || f.idAttr || ''));
    const PH = U.normalizeLabel(f.placeholder);
    const AC = String(f.autocomplete || '').toLowerCase().trim().split(/\s+/).pop() || '';   // "section-input_6 address-line1" → "address-line1"
    const SEC = U.normalizeLabel(f.section || '');
    // the line the page puts under the question, and the instructions its section gives under its heading
    const H = U.normalizeLabel(f.hint || ''), SN = U.normalizeLabel(f.sectionNote || '');
    const all = [L, N, PH].filter(Boolean).join(' | ');
    const has = re => re.test(L) || re.test(N) || re.test(PH);
    const hasL = re => re.test(L);
    const hasH = re => re.test(H);
    const inSection = re => re.test(SEC);
    const inNote = re => re.test(SN);
    const numeric = f.kind === 'number' || /^(decimal|numeric)$/i.test(String(f.inputmode || '').trim());   // a box that takes a number
    return { L, N, PH, AC, SEC, H, SN, all, has, hasL, hasH, inSection, inNote, numeric };
  }

  function fullName(p) {
    return [p.firstName, p.lastName].filter(Boolean).join(' ').trim() || p.fullName || null;
  }

  // a term among options ("Fall 2027", "Spring 2028", "Earlier than Fall 2027", "Later than Summer 2028", "May 2029 or
  // later"): the one your graduation (year × 12 + month) is in, else the open end it falls in; null unless two parse
  const TERM_MONTHS = { spring: [1, 5], summer: [6, 8], fall: [9, 12], autumn: [9, 12], winter: [12, 14] };
  function termOption(opts, at) {
    const parse = t => {
      const m = String(t || '').toLowerCase().match(/^\s*(earlier than|before|prior to|later than|after)?\s*(spring|summer|fall|autumn|winter|january|february|march|april|may|june|july|august|september|october|november|december)\s+((?:19|20)\d\d)\s*(?:or (earlier|later|before|after))?\s*$/);
      if (!m) return null;
      const mi = U.monthNumber(m[2]), r = mi ? [mi, mi] : TERM_MONTHS[m[2]], y = Number(m[3]);
      return { pre: m[1] || '', post: m[4] || '', a: y * 12 + r[0], b: y * 12 + r[1] };
    };
    const P = (opts || []).map(t => ({ t, r: parse(t) })).filter(x => x.r);
    if (P.length < 2) return null;
    const hit = P.find(({ r }) => !r.pre && !r.post && r.a <= at && at <= r.b)
      || P.find(({ r }) => (/^(earlier than|before|prior to)$/.test(r.pre) && at < r.a) || (/^(earlier|before)$/.test(r.post) && at <= r.b))
      || P.find(({ r }) => (/^(later than|after)$/.test(r.pre) && at > r.b) || (/^(later|after)$/.test(r.post) && at >= r.a));
    return hit ? hit.t : null;
  }
  // one option alone: does it hold your graduation (year × 12 + month)? "September 2028 or later", "December 2027 - August 2028"
  function termFits(t, at) {
    const r = monthRange(t); if (r) return r[0] <= at && at <= r[1];
    const m = String(t || '').toLowerCase().match(/^\s*(earlier than|before|prior to|later than|after)?\s*(spring|summer|fall|autumn|winter|january|february|march|april|may|june|july|august|september|october|november|december)\s+((?:19|20)\d\d)\s*(?:or (earlier|later|before|after))?\s*$/);
    if (!m) return false;
    const mi = U.monthNumber(m[2]), rr = mi ? [mi, mi] : TERM_MONTHS[m[2]], a = Number(m[3]) * 12 + rr[0], b = Number(m[3]) * 12 + rr[1];
    if (/^(earlier than|before|prior to)$/.test(m[1] || '')) return at < a;
    if (/^(later than|after)$/.test(m[1] || '')) return at > b;
    if (/^(earlier|before)$/.test(m[4] || '')) return at <= b;
    if (/^(later|after)$/.test(m[4] || '')) return at >= a;
    return a <= at && at <= b;
  }
  // "January 2029 - July 2029", "Jan 2029 – Jul 2029", "May 2029 to August 2029": [from, to] as year × 12 + month
  function monthRange(t) {
    const m = String(t || '').match(/^\s*([a-z]{3,9})\.?\s+((?:19|20)\d\d)\s*(?:-|–|—|to|through|thru)\s*([a-z]{3,9})\.?\s+((?:19|20)\d\d)\s*$/i);
    const a = m && U.monthNumber(m[1]), b = m && U.monthNumber(m[3]);
    return a && b ? [Number(m[2]) * 12 + a, Number(m[4]) * 12 + b] : null;
  }
  // a year among "Before 2021 · 2021 · … · 2026" (IMC's "When did you graduate from High School?"): the year itself, or
  // the open end it falls in ("Before 2021", "2018 or earlier", "2027+")
  function yearOption(options, y) {
    const n = Number(y), texts = (options || []).map(o => String((o && o.text) || o || '').trim());
    const yr = t => { const m = t.match(/\b((?:19|20)\d\d)\b/); return m ? Number(m[1]) : null; };
    const LO = /\b(before|prior to|earlier than|pre|or (earlier|before|prior|older))\b/i, HI = /\b(after|later than|post|or (later|after|newer))\b|\d\s*\+/i;
    return texts.find(t => yr(t) === n && !LO.test(t) && !HI.test(t))
      || texts.find(t => yr(t) && LO.test(t) && (n < yr(t) || (n === yr(t) && /\bor (earlier|before|prior|older)\b/i.test(t))))
      || texts.find(t => yr(t) && HI.test(t) && (n > yr(t) || (n === yr(t) && /\bor (later|after|newer)\b|\d\s*\+/i.test(t)))) || null;
  }
  // [Month ▾] [Year ▾] labelled only "Month" and "Year" under "Please enter your graduation date." (tal.net): the line
  // under the question, its section's note or the group's question says what they are (a model put December 2026)
  // a bare "Month" / "Year" can reach the rules with its section in front ("Current/Most Recent University/School Month",
  // the way a label too short to stand alone is shown): what is left once the section is taken off
  function datePartOf(c) { return c.SEC && c.L.startsWith(c.SEC + ' ') ? c.L.slice(c.SEC.length + 1) : c.L; }
  function gradPart(f, c) {
    if (!/^(month|year|mm|yyyy|yy|month of graduation|year of graduation)$/.test(datePartOf(c))) return false;
    const around = [c.H, c.SN, U.normalizeLabel(f.question || ''), U.normalizeLabel(f.groupLabel || '')].join(' | ');
    return /\bgraduat(e|es|ed|ion|ing)\b|\bcompletion date\b|\bdegree (end|completion)\b/.test(around) && !/\b(start|started|began|begin|enrol\w*|matriculat\w*|birth)\b/.test(around);
  }
  function gradString(p, f, c) {
    const month = U.monthName(p.gradMonth) || '';
    const year = p.gradYear ? String(p.gradYear) : '';
    if (!year && !month) return null;
    const mNum = U.monthNumber(p.gradMonth);
    // "When do you expect to complete your current degree program? (MM/YYYY)" (Shield AI): in that form
    const lf = String(f.label || '').match(/\b(mm)\s*([\/.\-])\s*(yyyy|yy)\b/i);
    if (lf && mNum && year && ['text', 'textarea'].includes(f.kind)) return `${String(mNum).padStart(2, '0')}${lf[2]}${lf[3].length === 2 ? year.slice(-2) : year}`;
    if (f.kind === 'month') return year && mNum ? `${year}-${String(mNum).padStart(2, '0')}` : null;
    if (f.kind === 'date') return year && mNum ? `${year}-${String(mNum).padStart(2, '0')}-01` : null;
    // "Expected graduation date" with a "Select month" placeholder (a month picker) wants the whole date, not "May"
    const wholeDate = c.hasL(/\bdate\b/) && !c.hasL(/\b(month|year|day)\b/) && !/^(yyyy|yy|year|mm|month|dd|day)$/.test(c.PH);
    if (!wholeDate && f.kind !== 'select' && f.kind !== 'custom-select') {                                  // boxes told apart only by their placeholder: [MM] [YYYY]
      if (/^(mm|m)$/.test(c.PH)) return mNum ? String(mNum).padStart(2, '0') : null;
      if (/^(yyyy|yy)$/.test(c.PH)) return year ? (c.PH === 'yy' ? year.slice(-2) : year) : null;
      if (/^(dd|d)$/.test(c.PH)) return mNum ? '01' : null;
    }
    if (!wholeDate && c.has(/\bday\b/) && !c.has(/\b(month|year)\b/)) return mNum ? ['01', '1'] : null;   // [Month][Day][Year]: the 1st, as a typed date gets
    if (!wholeDate && c.has(/\bmonth\b/) && !c.has(/\byear\b/)) return month || null;
    if (!wholeDate && c.has(/\byear\b/) && !c.has(/\bmonth\b/)) return year || null;
    if (f.kind === 'select' || f.kind === 'custom-select' || f.kind === 'radio' || f.kind === 'buttons') {
      // Option lists are usually years or "Month YYYY"; some use seasons ("Winter/Spring 2029").
      const opts = (f.options || []).map(o => String(o.text || o));
      // a month list or a year list beside it (Taleo's Graduation Date: [Month ▾] [Year ▾] under one label): go by the options
      if (opts.filter(t => U.monthNumber(t) && /^[a-z]{3,9}\.?$/i.test(t.trim())).length >= 10) return month || null;
      if (opts.length >= 3 && opts.filter(t => /^\s*(19|20)\d\d\s*$/.test(t)).length >= opts.length - 1 && !opts.some(t => /[a-z]{3}/i.test(t) && /\d{4}/.test(t))) return year || null;
      // "Earlier than Fall 2027 · Fall 2027 · Spring 2028 · Later than Summer 2028" (Databricks): the term, or the open end
      if (year && mNum) { const hit = termOption(opts, Number(year) * 12 + mNum); if (hit) return hit; }
      if (year && opts.some(t => /\b(spring|summer|fall|autumn|winter)\b/i.test(t))) {
        const season = !mNum ? '' : mNum <= 5 ? 'Spring' : mNum <= 8 ? 'Summer' : mNum <= 11 ? 'Fall' : 'Winter';
        const hit = opts.find(t => t.includes(year) && season && new RegExp('\\b' + season + '\\b', 'i').test(t)) || opts.find(t => t.includes(year));
        if (hit) return hit;
      }
      // "January 2029 - July 2029" · "August 2029 - December 2029" (IMC): the range your graduation falls in
      if (year && mNum) { const at = Number(year) * 12 + mNum, hit = opts.find(t => { const r = monthRange(t); return r && r[0] <= at && at <= r[1]; }); if (hit) return hit; }
      if (month && year && opts.some(t => t.includes(month) && t.includes(year))) return `${month} ${year}`;
      // "December 2027 · Summer 2028 · Other" (Lyft) when you graduate in none of them: "Other"
      const other = opts.find(t => /^\s*other\b/i.test(t));
      if (other && year && opts.some(t => /\b(19|20)\d\d\b/.test(t)) && !opts.some(t => t.includes(year))) return other;
      return year;
    }
    if (f.kind === 'number') return year || null;
    return [month, year].filter(Boolean).join(' ');
  }

  // "How did you hear about us?": your answer first, then the category a list may file it under (Jane Street's list has
  // "Online job board" and "Social media", not LinkedIn) — a list with neither still gets "Other: LinkedIn"
  const HEAR_CATEGORIES = [
    [/^linked ?in\b/i, ['LinkedIn Jobs', 'Online job board', 'Job board', 'Job posting', 'Job site', 'Social media', 'Social network']],
    [/^handshake\b/i, ['Online job board', 'Job board', 'University career site', 'Career services', 'Campus']],
    [/\b(indeed|glassdoor|ziprecruiter|wayup|simplify)\b/i, ['Online job board', 'Job board', 'Job posting']],
    [/\b(career|job) fair\b/i, ['Career fair', 'Campus', 'Campus event', 'University event', 'Career services']],
    [/\breferr|\b(friend|employee|family)\b/i, ['Employee referral', 'Referral', 'Personal connection', 'Friend or family']],
    [/\b(company|firm|corporate) (web)?site\b|\bcareers? (site|page)\b/i, ['Company website', 'Firm website', 'Careers site', 'Website']]
  ];
  // a list of places a posting is seen ("Handshake · Website · Referral · Other"): "What prompted you to apply?" over one
  // asks where you heard of it (Ardea) — in a box you type into, the same words ask for an essay
  const SOURCE_OPT = /\b(linked ?in|handshake|referr\w*|website|web site|job boards?|career (fair|services|cent(er|re))|info(rmation)? sessions?|campus|recruiters?|social media|indeed|glassdoor|societ(y|ies)|clubs?|advertis\w*|search engines?|google|word of mouth|friends?|newsletter|events?)\b/i;
  const sourceList = f => !!f && ['select', 'custom-select', 'radio', 'buttons'].includes(f.kind) && ((f.options) || []).filter(o => SOURCE_OPT.test(String((o && o.text) || o || ''))).length >= 2;
  function hearCandidates(p, f) {
    const h = String(p.hearAbout || '').trim();
    if (!h) return null;
    const cat = HEAR_CATEGORIES.find(([re]) => re.test(h));
    const list = cat ? [h, ...cat[1].filter(x => x.toLowerCase() !== h.toLowerCase())] : [h];
    // "LinkedIn Direct Message · LinkedIn Job Posting" (CTC): a bare "LinkedIn" is where you saw the posting, not a message
    const same = ((f && f.options) || []).map(o => String((o && o.text) || o || '').trim()).filter(t => t.toLowerCase().startsWith(h.toLowerCase() + ' '));
    const posting = same.length > 1 && same.find(t => /\b(jobs?|postings?|listings?|ads?|adverts?|advertisements?|job boards?)\b/i.test(t.slice(h.length)));
    if (posting) list.unshift(posting);
    else {
      const named = ((f && f.options) || []).map(o => String((o && o.text) || o || '').trim()).filter(t => t.toLowerCase() !== h.toLowerCase() && new RegExp('\\b' + h.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i').test(t));
      if (named.length === 1) list.unshift(named[0]);
    }
    // "From an employee · Other" (Bridgewater): none of your sources is offered — "Other", and the "If Other, how?" box
    // under it gets your source (the question used to be left for you)
    const all = ((f && f.options) || []).map(o => String((o && o.text) || o || '').trim()).filter(Boolean);
    if (all.length >= 2 && all.length <= 60) {
      const U = globalThis.APUtil, opts = all.map(t => ({ text: t, value: t }));
      const other = all.find(t => /^\s*other\b/i.test(t));
      if (other && U && U.pickOptionAny && !U.pickOptionAny(opts.filter(o => o.text !== other), list, { minScore: 0.7 })) return [other].concat(list);
    }
    return list.length > 1 ? list : list[0];
  }
  // A list of world regions (Americas / EMEA / APAC): not a US state
  function worldRegions(f) {
    return (f.options || []).some(o => /\b(americas|emea|apac|asia[- ]pacific|europe|middle east|north america|latin america|latam)\b/i.test(String(o.text || o)));
  }
  // A list of class standings (Freshman, Sophomore… / First year, Second year…): "current class year" asks where you
  // are now, not when you graduate
  function standingList(f) {
    const opts = (f.options || []).map(o => String(o.text || o));
    return opts.filter(t => /\b(freshman|freshmen|sophomore|junior|senior|first[- ]year|second[- ]year|third[- ]year|fourth[- ]year|final[- ]year|[1-4](st|nd|rd|th) year|graduate student)\b/i.test(t)).length >= 2;
  }
  // "Location" / "Office" as a list inside a "Preference 1" / "Position Preference" block (Goldman-style): the office you
  // would like to work in, not where you live
  const GPA_WITH_SCALE = /\b(write|enter|type|fill|provide|list|give|include|state|indicate)( in| down)? (your|the) (gpa|grade point average)\b.*\bscale\b|\bgpa\b.*\b(highest possible|maximum possible|max(imum)?)\b.*\bscale\b|\bgpa\b.{0,60}\b(along with|together with|and|as well as|plus|including) (the |your |its )?(corresponding |grading |gpa )?scale\b/;
  // your class this academic year from your graduation year (Settings → Current year: Auto): a May 2029 graduate is a
  // Sophomore in 2026–27 and a Junior from July 2027
  function classNow(p) {
    const gy = parseInt(p.gradYear, 10); if (!gy) return '';
    const now = new Date(), ayEnd = now.getMonth() >= 6 ? now.getFullYear() + 1 : now.getFullYear();
    return ['Senior', 'Junior', 'Sophomore', 'Freshman'][gy - ayEnd] || '';
  }
  function officeChoice(f, c) {
    return /^(location|office|office location|city)$/.test(c.L) && c.inSection(/\b(preferences?|choices?)\b/) && !['text', 'textarea'].includes(f.kind);
  }
  // A field inside a work-history block ("Employment", "Work Experience"): its end date is a job's, not graduation.
  // Oracle Recruiting puts every screening question under "Job Application Questions" — that is no job.
  function inEmployment(c) {
    if (c.inSection(/\b(questions?|questionnaire|screening|eligibility|prescreen\w*)\b/)) return false;
    // "Apply for this job" (Greenhouse's heading over the whole form), "About the job", "Job application": the page's
    // own heading, not a job you held — "Expected graduation" under it was thrown out as a job's end date
    if (c.inSection(/\b(apply|applying|application|about|description|details|posting|opening|overview|summary|alerts?|search)\b/) && !c.inSection(/employment|work history|work experience/)) return false;
    return c.inSection(/employment|experience|work history|\bjobs?\b/);
  }

  // Someone else's details — an emergency contact, a reference, a supervisor, a parent, a recruiter — or the employer's
  // or school's own phone, address and website: never yours. (They used to get your own name, phone, e-mail and
  // street address.) The question is left for you; what you answer is remembered like any other answer.
  const PERSONAL_KEYS = new Set(['salutation', 'preferredName', 'firstName', 'lastName', 'middleName', 'fullName', 'pronouns', 'email', 'phoneType', 'phoneCountry', 'phoneExt', 'phoneArea', 'phoneLocal', 'phone',
    'linkedin', 'github', 'website', 'address1', 'address2', 'location', 'city', 'state', 'zip', 'country', 'currentCompany', 'currentTitle']);
  const ORG_KEYS = new Set(['email', 'phoneType', 'phoneCountry', 'phoneExt', 'phoneArea', 'phoneLocal', 'phone', 'website', 'address1', 'address2', 'location', 'city', 'state', 'zip', 'country']);
  const OTHERS = /\b(emergency|next of kin|referees?|supervisors?|managers?|parents?|guardians?|spouse|relatives?|family members?|recruiters?|referrers?|referring|referred by|friends?|advis[eo]rs?|professors?|counsell?ors?|teachers?|contact person)\b|\b(?<!for )(?<!for your )references?\b(?! (only|number|code|id|no)\b)/;
  const OTHERS_SEC = /\b(emergency|next of kin|references?|referees?|parents?|guardians?|supervisors?)\b/;
  const ORG = /\b(company|employer|organi[sz]ation|school|university|college|institution)('s)?\b/;
  const JOB_SEC = /^((work|employment|professional|job|previous|prior|past|relevant) )?(experience|history|employment|employers?|positions?|jobs?)( (history|details|information))?( #?\d+)?$/;
  // A section about someone or something else — an emergency contact, references, a job you held. A bare "Name" or
  // "City" in it is read together with the section ("Emergency contact — Name"), so that it is shown, answered and
  // remembered as that question and never as your own name or city.
  const PLACE_KEYS = new Set(['address1', 'address2', 'location', 'city', 'state', 'zip', 'country']);
  const PLACE_WORD = /\b(city|town|state|province|region|county|country|zip|postal|postcode|post code|location|address)\b/;
  function foreignSection(sec, label) {
    const t = U.normalizeLabel(sec || '');
    return !!t && (OTHERS_SEC.test(t) || (JOB_SEC.test(t) && PLACE_WORD.test(U.normalizeLabel(label || ''))));
  }
  function someoneElses(key, f, c) {
    if (!PERSONAL_KEYS.has(key)) return false;
    if (c.AC && /^(given-name|family-name|name|email|tel|tel-national|street-address|address-line1|address-line2|address-level1|address-level2|postal-code|country|country-name|url)$/.test(c.AC)) return false;   // the page itself says it is yours
    // (…unless the other person is only mentioned: "Phone number our recruiters can reach you at" is yours)
    const mine = /\b(reach|contact|call|e-?mail|text|message|notify|get hold of) you\b|\byou can be (reached|contacted)\b/.test(c.L);
    if ((OTHERS.test(c.L) && !mine) || c.inSection(OTHERS_SEC)) return true;
    if (key === 'currentCompany' || key === 'currentTitle') return false;
    // a job's own city / phone inside a work-history block ("City" under "Work Experience") is the employer's, not your home
    // (only the places: a bare "Phone" after a job block with no heading of its own is far more often yours)
    if (PLACE_KEYS.has(key) && c.inSection(JOB_SEC) && !/\b(your|my|home|personal|permanent|mailing|current) /.test(c.L)) return true;
    // "Company phone", "Employer address", "School website" — but "School e-mail" is your own school address, and
    // "Company" / "School" boxes themselves have their own rules
    if (ORG_KEYS.has(key) && ORG.test(c.L) && !(key === 'email' && /\b(school|university|college|institution)\b/.test(c.L)) && !/\b(your|my|home|personal|permanent|mailing|current) (phone|mobile|address|city|state|zip|country|location|e-?mail)\b/.test(c.L)) return true;
    return false;
  }
  // When you started at your university: a year box gets 2025, a month box August, and a box that takes a whole date
  // (mm/yyyy, mm/dd/yyyy, a date or month input) August 2025 — a bare year was thrown away there
  function startString(p, f, c) {
    // "Start Date at Current School": Spring 2025 · Fall 2025 · … (Belvedere): the term you started in (August → Fall)
    const sOpts = (f.options || []).map(o => String((o && o.text) || o || '').trim());
    if (p.startYear && sOpts.some(t => /\b(spring|summer|fall|autumn|winter)\b/i.test(t))) {
      const m0 = U.monthNumber(p.startMonth) || 9, y0 = String(p.startYear), seasons = m0 >= 8 ? ['fall', 'autumn'] : m0 >= 6 ? ['summer'] : m0 >= 2 ? ['spring'] : ['winter', 'spring'];
      const hit = sOpts.find(t => t.includes(y0) && seasons.some(x => new RegExp('\\b' + x + '\\b', 'i').test(t)));
      if (hit) return hit;
    }
    // "When did you begin your current degree program? (MM/YYYY)" (Shield AI): in that form
    const lf = String(f.label || '').match(/\b(mm)\s*([\/.\-])\s*(yyyy|yy)\b/i), m1 = U.monthNumber(p.startMonth);
    if (lf && m1 && p.startYear && ['text', 'textarea'].includes(f.kind)) return `${String(m1).padStart(2, '0')}${lf[2]}${lf[3].length === 2 ? String(p.startYear).slice(-2) : p.startYear}`;
    if (f.kind !== 'select' && f.kind !== 'custom-select') {      // [MM] [YYYY] boxes
      const m0 = U.monthNumber(p.startMonth);
      if (/^(mm|m)$/.test(c.PH)) return m0 ? String(m0).padStart(2, '0') : null;
      if (/^(yyyy|yy)$/.test(c.PH)) return p.startYear ? (c.PH === 'yy' ? String(p.startYear).slice(-2) : String(p.startYear)) : null;
    }
    if (c.has(/\bmonth\b/) && !c.has(/\byear\b/)) return p.startMonth ? U.monthName(p.startMonth) : null;
    const y = p.startYear ? String(p.startYear) : '', mNum = U.monthNumber(p.startMonth);
    if (!y) return null;
    const pad = n => String(n).padStart(2, '0');
    const mask = /\bm{1,2}\s*[\/.\-]\s*(d{1,2}\s*[\/.\-]\s*)?y{2,4}\b|\by{4}\s*[\/.\-]\s*m{1,2}\b/i.test(`${f.placeholder || ''} ${f.hint || ''}`);
    if (mNum && (f.kind === 'date' || f.kind === 'month' || (mask && !c.has(/\byear\b/)))) {
      if (f.kind === 'month') return `${y}-${pad(mNum)}`;
      if (f.kind === 'date') return `${y}-${pad(mNum)}-01`;
      return `${U.monthName(p.startMonth)} ${y}`;
    }
    return y;
  }
  // "Office preference — second choice": the n-th of YOUR preferred locations that this list has (New York, then Boston),
  // never the first one again and never an office you didn't name. Without a list to look at, only the first choice.
  const ORDINAL = [/\b(first|1st|top|primary)\b|\b(choice|preference|option|priority) (#\s*)?1\b|#\s*1\b/, /\b(second|2nd|secondary)\b|\b(choice|preference|option|priority) (#\s*)?2\b|#\s*2\b/, /\b(third|3rd)\b|\b(choice|preference|option|priority) (#\s*)?3\b|#\s*3\b/, /\b(fourth|4th)\b|\b(choice|preference|option|priority) (#\s*)?4\b/, /\b(fifth|5th)\b|\b(choice|preference|option|priority) (#\s*)?5\b/];
  function rankOf(c) {
    for (const t of [c.L, c.SEC]) {                       // "Office - 2nd choice", or "Location" under a "Preference 2" heading
      if (!/\b(choice|preference|priority|rank\w*|option)\b/.test(t)) continue;
      const i = ORDINAL.findIndex(re => re.test(t));
      if (i >= 0) return i + 1;
    }
    return 0;
  }

  function dateForField(value, f) {
    if (!value) return null;
    const s = String(value).trim();
    if (f.kind === 'date') {
      // Accept YYYY-MM-DD; try to coerce "Month YYYY" / "MM/DD/YYYY".
      if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
      const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
      if (m) return `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
      const my = s.match(/^([a-zA-Z]+)\s+(\d{4})$/);
      if (my) { const mn = U.monthNumber(my[1]); if (mn) return `${my[2]}-${String(mn).padStart(2, '0')}-01`; }
      const d = new Date(s);
      return isNaN(d) ? null : U.localDay(d);
    }
    if (f.kind === 'month') {
      const my = s.match(/^([a-zA-Z]+)\s+(\d{4})$/);
      if (my) { const mn = U.monthNumber(my[1]); if (mn) return `${my[2]}-${String(mn).padStart(2, '0')}`; }
      if (/^\d{4}-\d{2}/.test(s)) return s.slice(0, 7);
      return null;
    }
    return s;
  }

  // "Degree type (i.e., BA, BS, MA, MS, PhD)" over a box you type into (Ardea): the short form, written the way the
  // question writes it — "Bachelor of Arts" is "BA" there ("B.A." where it lists "B.A., B.S.")
  const DEG_SHORT = [
    [/^bachelor of arts\b|^b\.?a\.?$|^a\.?b\.?$/i, ['BA', 'AB']], [/^bachelor of science\b|^b\.?sc?\.?$|^s\.?b\.?$/i, ['BS', 'BSC', 'SB']],
    [/^bachelor of business administration\b|^b\.?b\.?a\.?$/i, ['BBA']], [/^bachelor of engineering\b|^b\.?eng?\.?$/i, ['BE', 'BENG']], [/^bachelor of fine arts\b|^b\.?f\.?a\.?$/i, ['BFA']],
    [/^master of arts\b|^m\.?a\.?$|^a\.?m\.?$/i, ['MA', 'AM']], [/^master of science\b|^m\.?sc?\.?$|^s\.?m\.?$/i, ['MS', 'MSC', 'SM']],
    [/^master of business administration\b|^m\.?b\.?a\.?$/i, ['MBA']], [/^master of engineering\b|^m\.?eng\.?$/i, ['MENG']],
    [/^doctor of philosophy\b|^ph\.?\s?d\.?$|^d\.?phil\.?$/i, ['PHD', 'DPHIL']], [/^juris doctor\b|^j\.?d\.?$/i, ['JD']],
    [/^associate of arts\b|^a\.?a\.?$/i, ['AA']], [/^associate of science\b|^a\.?s\.?$/i, ['AS']]
  ];
  const DEG_KNOWN = new Set(DEG_SHORT.flatMap(r => r[1]));
  function degreeShort(degree, text) {
    const row = DEG_SHORT.find(([re]) => re.test(String(degree || '').trim()));
    if (!row) return null;
    const listed = (String(text || '').match(/(?<![A-Za-z.])(?:Ph\.?\s?D|D\.?Phil|[ABJMS]\.?[ABDFMS]\.?[A-Za-z]{0,3})\.?(?![A-Za-z])/g) || []).map(t => ({ t: t.replace(/\.$/, m => (/\w\.\w/.test(t) ? m : '')), bare: t.replace(/[.\s]/g, '').toUpperCase() })).filter(x => DEG_KNOWN.has(x.bare));
    if (new Set(listed.map(x => x.bare)).size < 2) return null;                 // one "BA" in a label is not a list of short forms
    for (const mine of row[1]) { const hit = listed.find(x => x.bare === mine); if (hit) return hit.t; }
    return null;
  }

  function degreeCandidates(p, f, c) {
    const d = String(p.degree || '').trim();
    if (!d) return null;
    if (f && ['text', 'textarea'].includes(f.kind)) { const short = degreeShort(d, `${f.label || ''} ${f.hint || ''} ${f.placeholder || ''}`); if (short) return short; }
    // "current level of education" for someone still studying: an "in progress / pursuing" option when the list has one
    const studying = !p.gradYear || Number(p.gradYear) >= new Date().getFullYear();
    const highest = c && c.has(/\bhighest\b/) && !c.has(/\b(pursuing|pursue|working toward|expected|anticipated|will (have|receive|earn))\b/);
    if (studying && c && (highest || c.has(/\b(current|present) (level of )?(education|degree|academic level)\b|\blevel of education\b/)) && f && f.options && f.options.length) {
      const prog = f.options.filter(o => /\b(pursuing|in progress|currently enrolled|current student|some college|undergraduate student)\b/i.test(String(o.text || '')) && /bachelor|undergrad|college|b\.?[as]\b/i.test(String(o.text || '')));
      if (prog.length) return [prog[0].text, d];
      // "Highest level of education" is what you have so far: "Some College" where the list has it, not the degree in progress
      const some = highest && f.options.find(o => /\bsome (college|university)\b|\bcollege coursework\b/i.test(String(o.text || '')));
      if (some) return [some.text];
    }
    return d; // the filler matches it by meaning (APUtil.matchDegree): BA = A.B. = "Bachelor's Degree", never BS
  }

  // Where your school is ("Cambridge, MA"): the city, the state or the country when that is all the box asks for
  function schoolPlace(p, c) {
    const loc = String(p.schoolLocation || '').trim();
    if (!loc) return null;
    const parts = loc.split(/\s*,\s*/).filter(Boolean);
    const isState = x => !!(U.US_STATES[String(x).toUpperCase()] || Object.values(U.US_STATES).some(n => n.toLowerCase() === String(x).toLowerCase()));
    const st = parts.slice(1).find(isState);
    if (c.has(/\bcountry\b/)) return st ? 'United States' : (parts.length > 1 ? parts[parts.length - 1] : null);
    if (c.has(/\b(state|province)\b/)) return st ? (U.US_STATES[st.toUpperCase()] || st) : null;
    if (c.has(/\b(city|town)\b/)) return parts[0] || null;
    return loc;
  }
  // Your high school from the education history (a resume import fills it): "High school graduation year / city" come
  // from there — never from your university (they used to get 2029 and Cambridge)
  const HS = /\b(high school|secondary school|senior high|sixth form)\b/;
  function hsEntry(p) {
    const ed = Array.isArray(p.education) ? p.education.filter(e => e && (e.school || e.degree)) : [];
    const e = ed.find(e => e.level === 'secondary' || /high school|secondary|seminary|academy|college of education/i.test(String(e.school || '')) && !/universit/i.test(String(e.school || ''))) || null;
    // what you typed in Settings → Profile → Education comes first (a resume rarely lists a high school's dates)
    const y = String(p.highSchoolGradYear || '').trim(), loc = String(p.highSchoolLocation || '').trim();
    if (!y && !loc) return e;
    return { ...(e || {}), school: p.highSchool || (e && e.school) || '', end: y || (e && e.end) || '', location: loc || (e && e.location) || '' };
  }
  function hsValue(p, f, c) {
    if (/^(did|have|are|do|has)\b/.test(c.L) || (f.options || []).some(o => /^(yes|no)$/i.test(String(o.text || '').trim()))) return 'yes';   // "Did you graduate from high school?"
    const e = hsEntry(p);
    if (!e) return null;
    if (c.has(/\b(location|city|town|state|province|country|address)\b/)) {
      const loc = String(e.location || '').trim(); if (!loc) return null;
      const parts = loc.split(/\s*,\s*/).filter(Boolean);
      if (c.has(/\bcountry\b/)) return parts.length > 1 ? parts[parts.length - 1] : null;
      if (c.has(/\b(city|town)\b/)) return parts[0] || null;
      return loc;
    }
    const m = String(e.end || '').match(/(\d{4})/); if (!m) return null;
    const yearOnly = c.has(/\byear\b/) || (f.options && f.options.length && f.options.every(o => /^\D*\d{4}\D*$|^(select|choose|year)/i.test(String(o.text || '').trim())));
    return !yearOnly ? String(e.end).trim() : (f.options && f.options.length && yearOption(f.options, m[1])) || m[1];
  }

  // Do you live in / are you located in <states or a region>? Your state and country from the profile: yes when one of
  // the places named is yours, no when the places are all elsewhere, nothing (left for you) when none can be read
  const EU = /\b(european union|the eu|eu member|europe|european economic area|eea)\b/;
  function livesIn(p, L) {
    const state = String(p.state || '').toLowerCase(), country = String(p.country || '').toLowerCase(), abbr = Object.keys(U.US_STATES || {}).find(k => String(U.US_STATES[k]).toLowerCase() === state) || '';
    const place = String(L || '').replace(/^.*?\b(live|living|reside|residing|located|based) in\b/i, ' ');
    const names = Object.values(U.US_STATES || {}).map(n => String(n).toLowerCase()).filter(n => new RegExp('\\b' + n + '\\b').test(place));
    if (names.length) return state ? (names.includes(state) || (state === 'new york' && /\bnew york\b/.test(place)) ? 'yes' : 'no') : null;
    if (abbr && new RegExp('\\b' + abbr.toLowerCase() + '\\b').test(place.toLowerCase()) && place.length < 60) return 'yes';
    if (EU.test(place)) return country ? (/^(austria|belgium|bulgaria|croatia|cyprus|czech|denmark|estonia|finland|france|germany|greece|hungary|ireland|italy|latvia|lithuania|luxembourg|malta|netherlands|poland|portugal|romania|slovakia|slovenia|spain|sweden)/.test(country) ? 'yes' : 'no') : null;
    if (/\b(united kingdom|the uk|canada|india|australia|singapore|japan|china|hong kong|switzerland|ireland|germany|france|israel|mexico|brazil)\b/.test(place)) { const m = place.match(/\b(united kingdom|the uk|canada|india|australia|singapore|japan|china|hong kong|switzerland|ireland|germany|france|israel|mexico|brazil)\b/); return country ? (country.includes(m[1].replace(/^the /, '')) || (m[1] === 'the uk' && /united kingdom/.test(country)) ? 'yes' : 'no') : null; }
    return null;
  }
  // "Second major": the other half of a joint concentration ("Economics and Computer Science" → Computer Science)
  function majorValue(p, c, f) {
    const opts = Array.isArray(p.majorOptions) && p.majorOptions.length ? p.majorOptions : (p.major ? [p.major] : []);
    if (!opts.length) return null;
    if (c.has(/\b(second|secondary|double|additional|2nd) (major|field|concentration|subject)\b|\bsecond field of study\b/)) {
      if (/\?\s*$/.test(c.L) || (f && f.options && f.options.some(o => /^(yes|no)$/i.test(String(o.text || '').trim())))) return null;   // "Do you have a double major?" is a yes/no
      const parts = String(p.major || opts[0]).split(/\s+(?:and|&)\s+|\s*\/\s*/).map(x => x.trim()).filter(Boolean);
      return parts.length >= 2 ? parts[1] : null;
    }
    // numbered boxes, "Subject / Major 1" and "Subject / Major 2" (tal.net): a double major goes one in each (both got
    // "Economics" for "Economics and Computer Science")
    const nth = c.L.match(/\b(?:major|subject|concentration|field of study|area of study|discipline)\b[^0-9]{0,14}\b([12])\b/);
    if (nth) {
      const parts = String(p.major || opts[0]).split(/\s+(?:and|&)\s+|\s*\/\s*/).map(x => x.trim()).filter(Boolean);
      if (nth[1] === '2') return parts.length >= 2 ? parts[1] : null;
      if (parts.length >= 2) return parts[0];
    }
    // A list of fields rather than majors: "Economics / Finance" · "Computer Science / Engineering" · "Quantitative (Math,
    // Statistics, Physics, CS)" · "STEM" — each of your majors in turn, then STEM (both Discipline lists on Citadel's
    // form were left empty, or got "Other"; a double major used to match whichever option looked closest)
    const os = ((f && f.options) || []).map(o => String((o && o.text) || o || '').trim()).filter(t => t && !/^(select|choose|please select)\b/i.test(t));
    if (!os.length) return opts;
    const parts = String(p.major || opts[0]).split(/\s+(?:and|&)\s+|\s*\/\s*/).map(x => x.trim()).filter(Boolean);
    const ALIAS = { 'computer science': ['cs', 'comp sci', 'computing'], 'mathematics': ['math', 'maths', 'applied math', 'applied mathematics'], 'statistics': ['stats', 'statistics'], 'economics': ['econ', 'economics'], 'physics': ['physics'], 'engineering': ['engineering'], 'data science': ['data science'] };
    const names = part => { const k = part.toLowerCase(); return [k].concat(ALIAS[k] || []); };
    const pieces = t => t.replace(/\(([^)]*)\)/g, ', $1').split(/\s*\/\s*|\s*,\s*|\s+or\s+|\s+&\s+|\s+and\s+/i).map(s => s.trim().toLowerCase()).filter(Boolean);
    const extra = [];
    // (in the order your profile gives: its own list of majors for this mode first, when it has one)
    const order = Array.isArray(p.majorOptions) && p.majorOptions.length ? p.majorOptions.flatMap(m => String(m).split(/\s+(?:and|&)\s+|\s*\/\s*/)).map(x => x.trim()).filter(Boolean) : parts;
    for (const part of order.length ? order : [String(p.major || '')]) {
      if (!part) continue;
      const exact = os.find(t => t.toLowerCase() === part.toLowerCase());
      if (exact) { extra.push(exact); continue; }
      const grouped = os.find(t => pieces(t).some(s => names(part).includes(s)));
      if (grouped) extra.push(grouped);
    }
    if (!extra.length && (parts.length ? parts : [String(p.major || '')]).some(x => /\b(computer science|computing|mathematics|math|statistics|data science|physics|engineering|chemistry|biology)\b/i.test(x))) { const stem = os.find(t => /^stem\b/i.test(t)); if (stem) extra.push(stem); }
    return extra.length ? [...new Set(extra.concat(opts))] : opts;
  }

  // "Degree Obtained" / "Degree Earned" inside an education entry (School · Degree · Graduation date, expected) is the
  // degree you are earning at that school; on its own, "Highest degree obtained" asks what you have already completed.
  const ENTRY_DEGREE = /^(degree|degree type|type of degree|degree level|qualification)( (obtained|earned|received|awarded|achieved|attained|conferred|held|completed))?( (or|\/) (expected|pursuing|in progress)| \(?or expected\)?| expected)?$/;
  function entryDegree(f, c) {
    return ENTRY_DEGREE.test(c.L) && !c.has(/\bhighest\b/) && (f.groupType === 'education' || c.inSection(/\b(education|school|academic|universit\w*|college)\b/));
  }

  function latestExperience(p) {
    const ex = Array.isArray(p.experiences) ? p.experiences : [];
    return ex[0] || null;
  }

  // ---- skill questions: "How many years of work experience do you have with Python?" / "Do you have experience with React?"
  // Answered only for skills on your resume (this mode's skills list, resume text, coursework); the rest are left for you.
  const GENERIC_EXP = /^(relevant|work|professional|related|total|industry|full[- ]time|internship|prior|previous|any|overall|paid|hands[- ]on|the|this|similar|a|an)$/i;
  function skillAsked(c) {
    const L = String(c.L || '').replace(/\s+/g, ' ').trim();
    let m = L.match(/\bexperience (?:do you have |have you had )?(?:with|in|using|working with|of|on)\s+(?:the |a |an )?(.+?)(?:\s+(?:programming|language|framework|technolog(?:y|ies)|tools?|platform|software|development))?\s*\??$/i)
      || L.match(/\byears? of (.+?) (?:work |professional |hands[- ]on )?experience\b/i)
      || L.match(/\b(?:familiar|proficient|experienced|comfortable|skilled) (?:with|in|using)\s+(.+?)\s*\??$/i);
    if (!m) return '';
    const sk = m[1].trim().replace(/[?.!]+$/, '');
    if (!sk || sk.split(/\s+/).length > 6 || sk.split(/\s+/).every(w => GENERIC_EXP.test(w)) || /\b(this|our|the) (role|position|job|field|industry)\b|^(it|this|that)$/i.test(sk)) return '';
    return sk;
  }
  const SKILL_ALIASES = { 'react.js': 'react', reactjs: 'react', 'node.js': 'node', nodejs: 'node', 'next.js': 'next', nextjs: 'next', 'vue.js': 'vue', golang: 'go', 'c sharp': 'c#', 'c plus plus': 'c++', cpp: 'c++', postgres: 'postgresql', 'ms excel': 'excel', 'microsoft excel': 'excel', 'power bi': 'powerbi', 'amazon web services': 'aws', 'google cloud': 'gcp', js: 'javascript', ts: 'typescript', 'machine learning': 'ml', 'artificial intelligence': 'ai' };
  const skNorm = x => { let t = String(x || '').toLowerCase().trim().replace(/\s+/g, ' '); t = SKILL_ALIASES[t] || t; return t.replace(/\.js$|js$/, m => (t.length > 4 ? '' : m)); };
  const AMBIG_SKILLS = new Set(['go', 'spring', 'express', 'excel', 'react', 'swift', 'rust', 'spark', 'access', 'word', 'outlook', 'teams', 'sheets', 'ruby', 'julia', 'dart', 'elm', 'scheme', 'chef', 'puppet', 'salt', 'hive', 'pig', 'rails', 'unity', 'meteor', 'ember', 'backbone', 'lean', 'agile', 'notion', 'shell', 'bash', 'sage', 'oracle', 'flow', 'storm', 'beam', 'arrow', 'pulse', 'vault']);
  function hasSkill(p, skill) {
    const want = skNorm(skill); if (!want) return false;
    const list = (Array.isArray(p.skills) ? p.skills : String(p.skills || '').split(/[,;]+/)).flatMap(x => String(x).split(/\s*\/\s*/)).map(skNorm).filter(Boolean);
    if (list.some(x => x === want || (want.length >= 4 && (x.includes(want) || want.includes(x) && x.length >= 4)))) return true;
    // skill names that are also ordinary words ("to go", "Spring 2026", "express interest", "excel at", "react to") or
    // one letter: only the skills list counts for those, never the resume's prose
    if (want.length <= 2 || AMBIG_SKILLS.has(want)) return false;
    const esc = want.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp('(^|[^a-z0-9+#])' + esc + '(\\.js|js)?([^a-z0-9+#]|$)', 'i');
    return re.test(String(p.resumeText || '')) || re.test(String(p.coursework || ''));
  }
  function skillYears(p, skill) {
    const sy = p.skillYears && (p.skillYears[skill] || p.skillYears[skNorm(skill)]);
    return sy != null && sy !== '' ? String(sy) : (p.yearsExperience ? String(p.yearsExperience) : '1');
  }

  // Each rule: key, test(f, c) -> bool, value(p, f, c) -> string | '__DECLINE__' | null
  const JOIN_FT = /\b(anticipate|expect\w*|plan\w*) (on )?joining (us |the firm )?full[- ]?time\b|\bjoin(ing)? (us |the firm )?full[- ]?time\b|\bfull[- ]?time start date\b/;
  const UPCOMING = /\b(upcoming plans|recruiting timelines?|other (offers?|interviews?) (or|and) (deadlines?|timelines?)|offer deadlines? (or|and) (timelines?|plans?))\b/;
  const FOLLOWUP_DETAILS = /^if (you )?((selected|answered|chose|said|checked|responded) )?(yes|so)\b|\b(provide|give|share|include) (any |some )?(additional |more |further )?details\b/;
  const RULES = [
    // ("Degree: BS / BA / MS / MBA" is not a title list because it has an "MS")
    { key: 'salutation', test: (f, c) => c.has(/\b(salutation|honorific|name prefix)\b/) || (f.options && f.options.length && f.options.length <= 12 && f.options.some(o => /^(mr|mrs|ms|mx|dr|miss)\.?$/i.test(String(o.text).trim())) && !c.has(/\b(degree|education|qualification|diploma|school|university|college|major|program|level)\b/) && !f.options.some(o => /^(b\.?a|b\.?s|b\.?sc|m\.?a|m\.?b\.?a|ph\.?\s?d|m\.?sc|a\.?b|s\.?b)\.?$/i.test(String(o.text).trim()))), value: p => p.salutation || null },
    // "Name Pronunciation" (Palantir), "please write out how your name is pronounced phonetically" (Akuna)
    { key: 'namePronunciation', test: (f, c) => c.has(/\bpronounc(e|ed|iation)\b/) && c.has(/\bname\b/), value: p => p.namePronunciation || null },
    { key: 'preferredName', test: (f, c) => !c.has(/\blegal\b/) && c.has(/\b(preferred|nick|chosen)( first)? ?name\b|\bname you (go by|prefer)\b|\bwhat (would|should|do) you (like|want|prefer) (us |people |others )?to call you\b|\bwhat (should|can) we call you\b|\bwhat do you go by\b|\bdo you have a preferred name\b/), value: (p, f, c) => { const pref = p.preferredName || (f && f.required ? p.firstName : null) || null;   // (an optional box with no preferred name in your profile is left empty: the name you go by is yours to give)
return pref && c && c.has(/\b(and|&) last name\b|\bfirst (and|&) last\b/) && p.lastName ? `${pref} ${p.lastName}` : pref; } },
    { key: 'firstName', test: (f, c) => c.AC === 'given-name' || (c.has(/\b(first|given|legal first) ?name\b/) || /^(first|fname|firstname|given)$/.test(c.N)) && !BOTH_NAMES.test(c.L), value: p => p.firstName || null },
    { key: 'lastName', test: (f, c) => c.AC === 'family-name' || (c.has(/\b(last|family|legal last) ?name\b|\bsurname\b/) || /^(last|lname|lastname|surname|family)$/.test(c.N)) && !BOTH_NAMES.test(c.L), value: p => p.lastName || null },   // ("What is your Legal First and Last Name?" asks for both: the full name)
    { key: 'middleName', test: (f, c) => c.has(/\bmiddle ?(name|initial)\b/), value: p => p.middleName || null },
    { key: 'fullName', test: (f, c) => c.AC === 'name' || /^(your |full |legal |candidate |applicant )?name$/.test(c.L) || c.has(/\b(full|legal|candidate|applicant|complete) name\b|\bname as it appears\b/) || (c.has(/\bfirst (name )?(and|&) last names?\b|\bfirst (name )?(and|&) (surname|family name)\b/) && !c.has(/\b(preferred|nick|chosen)\b/)), value: p => fullName(p) },
    { key: 'pronouns', test: (f, c) => c.has(/\bpronouns?\b/), value: p => p.pronouns || null },   // not "How do you pronounce your name?"
    { key: 'email', test: (f, c) => f.kind === 'email' || c.AC === 'email' || c.has(/\be-?mail\b/), value: (p, f, c) => {
      // "Please list a non-school (.edu) e-mail address" / "personal email" (Holthouse): an address that isn't a school's, else left for you
      if (c && c.has(/\bnon[- ]?(school|edu|university|student)\b|\b(personal|permanent|non[- ]?\.?edu) e-?mail\b/)) { const alt = [p.personalEmail, p.altEmail, p.email].find(e => e && !/\.edu\b/i.test(String(e))); return alt || null; }
      // "Secondary email address": another address of yours — never your first one again (it was copied there)
      if (c && c.has(/\b(secondary|alternate|alternative|second|backup|additional|other) e-?mail\b|\be-?mail (address )?(2|two)\b/)) { const alt = [p.personalEmail, p.altEmail].find(e => e && String(e).toLowerCase() !== String(p.email || '').toLowerCase()); return alt || null; }
      return p.email || null;
    } },
    { key: 'phoneType', test: (f, c) => c.has(/\bphone\b.*\b(type|device)\b|\bdevice type\b/), value: p => p.phoneType || 'Mobile' },
    { key: 'phoneCountry', test: (f, c) => !(f.kind === 'tel' && /\b(phone|mobile|cell|telephone)( number)?\b/.test(c.L) && !/^(phone |dial(ing)? )?country( phone)? code$/.test(c.L)) && c.has(/\b(phone|dial(ing)?) ?(country )?code\b|\bcountry (phone )?code\b|\bcountry dial\b|\bphone( number)? country\b/), value: p => p.phoneCountryCode || p.country || null },
    { key: 'phoneExt', test: (f, c) => c.has(/\b(extension|ext)\b/) && !c.has(/\bextension options?\b|\bauthori[sz]ation\b|\bvisa\b|\bdeadline\b/), value: () => null },
    { key: 'phoneArea', test: (f, c) => c.AC === 'tel-area-code' || (c.hasL(/\barea code\b/) && !c.hasL(/\bcountry\b/) && !c.hasL(/\b(includ\w*|incl|with|and|plus|w)\b[^a-z]{0,3}(the |your |an? )?area code\b|\b(number|phone|mobile|cell)\b.{0,24}\barea code\b.*\b(first|included)\b/) && ['text', 'tel', 'number'].includes(f.kind)), value: p => usPhoneParts(p) ? usPhoneParts(p).area : null },   // ("Phone number, including area code" is the whole number)
    { key: 'phoneLocal', test: (f, c) => c.AC === 'tel-local', value: p => usPhoneParts(p) ? usPhoneParts(p).local : null },
    { key: 'phone', test: (f, c) => f.kind === 'tel' || /tel/.test(c.AC) || (c.has(/\b(phone|mobile|cell|telephone|contact number)\b/) && !['checkbox', 'radio', 'select', 'custom-select', 'buttons', 'file', 'textarea'].includes(f.kind) && !c.has(/\bt-?mobile\b|\backnowledg|\bconsent\b|\bagree\b/)), value: p => p.phone || null },   // "T-Mobile participates in E-Verify. I acknowledge…" is not a phone box
    { key: 'linkedin', test: (f, c) => c.has(/linked ?in/), value: p => p.linkedin || null },
    { key: 'github', test: (f, c) => c.has(/git ?hub/), value: (p, f, c) => { const u = p.github || null; if (u && c && c.has(/\b(user ?name|handle|account name)\b/) && !c.has(/\b(url|link|profile)\b/)) { const m = String(u).match(/github\.com\/([A-Za-z0-9-]+)/i); return m ? m[1] : u; } return u; } },   // ("What is your GitHub username?": the name, not the address)
    // social profiles you don't have: leave blank (Lever's "Twitter URL" used to get your website)
    { key: 'socialOther', test: (f, c) => c.has(/\b(twitter|x\.com|x profile|x handle|instagram|facebook|tiktok|youtube|threads|mastodon|bluesky|dribbble|behance|medium|stack ?overflow|kaggle|leetcode|hacker ?rank)\b/) && !c.has(/linked ?in|git ?hub/) && !(f.kind === 'select' || f.kind === 'radio' || f.kind === 'custom-select' || f.kind === 'checkbox'), value: (p, f, c) => { const m = c.all.match(/twitter|instagram|facebook|tiktok|youtube|threads|mastodon|bluesky|dribbble|behance|medium|stackoverflow|kaggle|leetcode|hackerrank/); const k = m ? m[0].replace(/\s+/g, '') : ''; return (k && p[k]) || null; } },
    { key: 'website', test: (f, c) => c.AC === 'url' || !['select', 'custom-select', 'radio', 'buttons', 'checkbox'].includes(f.kind) && c.has(/\b(portfolio|website|web site|personal site|homepage|blog|url|links?)\b/) && !c.has(/linked ?in|git ?hub|job|posting|quiz|submission|assessment|challenge|assignment|take[- ]home|loom|video|demo|case study|writing sample|reference|recommend|transcript|calendly|referr|\blinks? (sessions?|program(me)?s?|events?|cohorts?|weeks?|dates?)\b|\b(sessions?|dates?|weeks?)\b.{0,40}\b(available|attend)\b|\b(using|click|clicking|via|follow|following) (the|this)\b.{0,40}\blink\b|\badd another\b/), value: p => p.website || p.portfolio || p.github || null },
    // "What is your permanent address? Please list your full address including apartment number, city, state, and zip code."
    // (Holthouse): your address is where you live now (a dorm, for a student), not your permanent one — left for you; "your
    // full address including city, state and zip" in one box gets all of it
    { key: 'fullAddress', test: (f, c) => ['text', 'textarea'].includes(f.kind) && c.has(/\b(permanent|home|mailing|full|complete|current) (street |mailing |home )?address\b|\baddress including\b/) && c.has(/\b(city|zip|postal|state|apartment|full|permanent|including)\b/) && !c.has(/\be-?mail\b|\bweb\b/), value: (p, f, c) => {
      if (c.has(/\bpermanent\b/)) return String(p.permanentAddress || '').trim() || null;   // (Settings → Profile → Permanent address)
      const line = [p.address1, p.address2].filter(Boolean).join(', '), tail = [p.city, [p.state, p.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ');
      return line && tail ? `${line}, ${tail}` : null;
    } },
    { key: 'address2', test: (f, c) => c.AC === 'address-line2' || c.has(/\b(address|street).*(line ?2|2|two)\b|\b(apt|apartment|suite|unit)\b/) && !c.has(/\bbusiness units?\b|\bunits? of\b|\b(have|has|are|were|did|do|will) you\b/), value: p => p.address2 || null },
    { key: 'address1', test: (f, c) => c.AC === 'address-line1' || c.AC === 'street-address' || c.has(/\b(street|address)\b/) && !c.has(/\b(e-?mail|city|state|zip|postal|country|type|web)\b/) && c.L.length <= 60 && !/\b[a-z]+ street\b.*\b(why|how|tell|interest)/.test(c.L) && !(/\b(jane|wall|state|main) street\b/.test(c.L) && /\b(interview\w*|appl(y|ied|ying)|employ\w*|work(ed|ing)?|intern\w*|hear|heard|before|previously|ever)\b/.test(c.L)), value: p => p.address1 || null },   // ("Have you interviewed with Jane Street before?" got your street address)
    // "High school graduation year", "High school city": your high school's, from the education history — else left for you
    { key: 'hsDetail', test: (f, c) => (c.has(HS) || c.inSection(HS)) && !c.has(/\b(write|enter|type|list|name|provide|fill)( in| down)?( the name of)? your (high|secondary) school\b/) && c.has(/\b(graduat\w*|completion|completed|finish\w*|leaving|location|city|town|state|province|country|address)\b/) && (!c.has(/\b(gpa|grade|diploma or|or ged|ged or)\b/) || c.has(/\b(month|year|date)\b[^?]{0,60}\bgraduation\b|\bgraduation (month|year|date)\b/)), value: (p, f, c) => hsValue(p, f, c) },   // (Akuna: "you must have earned a high school diploma (or an equivalent degree). Please confirm the month and year … of your high school graduation")
    // "School location", "City of your university", "Where is your school located?" — the school's place, not its name
    // ("Campus address" is your mailing address at school, not where the school is)
    { key: 'schoolLocation', test: (f, c) => !/^(address|street|postal|country)/.test(c.AC) && c.has(/\b(school|university|college|institution)('?s)? (location|city|town|state|province|country)\b|\b(location|city|town|state|province|country) of (your |the )?(school|university|college|institution)\b|\bwhere is (your |the )?(school|university|college|institution)\b/) && !c.has(/\bhigh school\b|\b(campus|zip|postal|street|address|mailing)\b/), value: (p, f, c) => schoolPlace(p, c) },
    { key: 'location', test: (f, c) => !officeChoice(f, c) && c.has(/\blocation \(?city\)?|\bcurrent location\b|^location$|\bwhere are you (currently )?(located|based|living)\b|\bwhere do you (currently )?live\b|\bcity,? state\b|\bcity (and|&) state\b|\bcity\/state\b|\bhome (location|address city)\b|^what is your (current |present )?location$/), value: (p, f) => {
      // over a list of countries ("What is your location?", WisdomTree): your country
      const opts = ((f && f.options) || []).map(o => String((o && o.text) || o || '').trim());
      if (opts.length > 3 && p.country && opts.some(t => t.toLowerCase() === String(p.country).toLowerCase())) return p.country;
      return p.location || [p.city, p.state].filter(Boolean).join(', ') || null;
    } },
    { key: 'city', test: (f, c) => c.AC === 'address-level2' || c.has(/\b(city|town|municipality)\b/) && !c.has(/\bwill you be (working|based|located|interning)\b|\bwork(ing)? (from|out of)\b|\bcompany (and|&) city\b|\binterning\b/), value: p => p.city || null },   // ("Where will you be interning during the summer of 2027? (Company & City)", Old Mission: your plans, left for you)   // ("what city will you be working from?" is the posting's office: the question bank's work_city)
    { key: 'state', test: (f, c) => c.AC === 'address-level1' || c.has(/\b(state|province|region)\b/) && !c.has(/\b(united states|statement|estate|real estate|country)\b|\bstate (the |your |any )?(names?|reasons?|relationships?|details?|which|why|how|what|whether|age|date|number|amount)\b/) && !worldRegions(f), value: p => p.state || null },   // "Country/Region" is the country
    { key: 'zip', test: (f, c) => c.AC === 'postal-code' || c.has(/\b(zip|postal|postcode)\b/), value: p => p.zip || null },
    { key: 'citizenship', test: (f, c) => c.has(/\bcitizen/) && !c.has(/\bauthori|\bsponsor|\b(permission|permitted|eligible|allowed|right) to work\b|\bwork (permit|permission)\b/), value: (p, f, c) => {   // ("permission to work in Portugal (eg. EU citizen)?" is not your citizenship: Cloudflare got "Ghana")
      if (c.has(/\b(are you|is your)\b.*\b(u\.?\s?s\.?|united states|american) citizen|\bu\.?\s?s\.? citizen\b/) && p.usCitizen) return /^y/i.test(p.usCitizen) ? 'Yes' : 'No';
      // "Are you a citizen of a country in the EU/EFTA?" over Yes / No (QuantCo): from your country of citizenship
      const ynOpts = ((f && f.options) || []).length && ((f && f.options) || []).every(o => /^(yes|no)\b/i.test(String((o && o.text) || o || '').trim()));
      const mine = String(p.citizenshipCountry || p.citizenship || '').toLowerCase().trim();
      if (ynOpts && mine && c.has(/\bcitizen of\b/) && c.has(/\b(eu|european union|efta|eea|european economic area)\b/)) {
        const EU = ['austria', 'belgium', 'bulgaria', 'croatia', 'cyprus', 'czech republic', 'czechia', 'denmark', 'estonia', 'finland', 'france', 'germany', 'greece', 'hungary', 'ireland', 'italy', 'latvia', 'lithuania', 'luxembourg', 'malta', 'netherlands', 'poland', 'portugal', 'romania', 'slovakia', 'slovenia', 'spain', 'sweden'];
        const set = EU.concat(c.has(/\befta\b/) ? ['iceland', 'liechtenstein', 'norway', 'switzerland'] : []).concat(c.has(/\b(eea|european economic area)\b/) ? ['iceland', 'liechtenstein', 'norway'] : []);
        return set.includes(mine) ? 'Yes' : 'No';
      }
      // "Citizenship status: U.S. Citizen | Permanent Resident | Visa Holder" is a list of statuses, not of countries
      const opts = (f && f.options) || [];
      if (opts.length && (c.has(/\bstatus\b/) || optTexts(opts).some(t => /\bcitizen\b|\bresident\b|\bvisa\b/i.test(t)))) return statusOption(opts, p) || null;
      return p.citizenship || p.citizenshipCountry || null; } },
    { key: 'nationality', test: (f, c) => c.has(/\bnationality\b|\bcitizenship\b|\bcountry of (citizenship|nationality)\b|\bcitizen of\b/) && !c.has(/\b(are you|status|u\.?s\.? citizen)\b/), value: (p, f, c) => {
      if (c.has(/\b(additional|second|other|dual|another)\b/)) return null;     // only your one nationality
      const opts = (f.options || []).map(o => String(o.text || o));
      const demonym = p.nationality || null, land = p.citizenshipCountry || p.citizenship || null;   // ("Country of citizenship" on the Profile page is p.citizenship)
      if (opts.length && demonym && opts.some(t => t.toLowerCase() === demonym.toLowerCase())) return demonym;
      return [demonym, land].filter(Boolean).length ? [demonym, land].filter(Boolean) : null;
    } },
    { key: 'country', test: (f, c) => c.AC === 'country' || c.AC === 'country-name' || c.has(/\bcountry\b|\bnationality\b|\b(based|located|live|living|reside|residing) in (any of )?(these|the following) countries\b/) && !c.has(/\bphone|\bcode\b|\bcommut\w*|\brelocat\w*/), value: p => p.country || null },
    // "Do you live in New York or California?" (pay-transparency questions), "Are you currently located in the European Union?"
    { key: 'livesIn', test: (f, c) => !c.has(/\b(united states|us|u s|usa)\b/) && c.has(/^(do|are) you (currently )?(live|living|reside|residing|located|based) in\b/), value: (p, f, c) => {
      const opts = (f.options || []).map(o => String((o && o.text) || o));
      // "Are you currently based in any of these countries? United States · Germany · …" (Vercel): your country, from the list
      if (opts.length && !opts.some(o => /^\s*(yes|no)\b/i.test(o))) return p.country && opts.some(o => o.toLowerCase().includes(String(p.country).toLowerCase())) ? p.country : null;
      return livesIn(p, c.L); } },
    { key: 'inUS', test: (f, c) => c.has(/\b(located|reside|residing|live|living|based)\b.*\b(united states|us|u s)\b/) && !c.has(/\bvisa classification\b|\bhome country and the united states\b/), value: (p, f) => {
      if (!p.country) return null;
      const us = /united states|usa|^us$/i.test(String(p.country || ''));
      // "…is your first-choice office located in the United States or Canada?" over United States · Canada: the country
      const opts = ((f && f.options) || []).map(o => String((o && o.text) || o || '').trim()), US = /^(the )?united states( of america)?$|^usa?$|^u\.?s\.?a?\.?$/i;
      if (opts.some(t => US.test(t)) && !opts.some(t => /^(yes|no)\b/i.test(t))) return us ? [opts.find(t => US.test(t))] : null;
      return us ? 'yes' : 'no';
    } },
    // "Honors and awards" · "Please list any academic honors, awards or scholarships": yours from Settings, in a box you
    // type into — one line each in a big box, "; " between them in a one-line box. Never an essay for AI to write.
    // (before School: "University honors and awards" is not your university)
    { key: 'honors', test: (f, c) => ['text', 'textarea', 'contenteditable'].includes(f.kind) && honorsAsked(c), value: (p, f) => honorsValue(p, f) },
    // "Certifications" · "Certifications and licenses" · "List any professional certifications you hold": yours from
    // Settings (they had no rule: a big box was handed to AI as an essay). Not a certificate's number, date or upload,
    // and not "I certify that…".
    { key: 'certifications', test: (f, c) => ['text', 'textarea', 'contenteditable'].includes(f.kind) && listAsked(c, CERT_LABEL, CERT_SENT, CERT_NOT), value: (p, f) => listValue(p.certifications, f) },
    // "Interests" · "Hobbies and interests": the line from your resume (Settings → the mode's Interests)
    { key: 'interests', test: (f, c) => ['text', 'textarea', 'contenteditable'].includes(f.kind) && listAsked(c, INTEREST_LABEL, null, INTEREST_NOT), value: (p, f) => listValue(p.interests, f, ', ') },
    { key: 'school', test: (f, c) => c.has(/\b(school|university|college|institution|alma mater|uni)\b/) && !/\b(month|year|day|mm|yyyy|dd)$/.test(datePartOf(c)) && !c.has(/\bgpa\b|\bgrade point\b|\bgrading (scale|system)\b/) && !c.has(/\bwhen (will you|you will|do you|did you|would you|you)\b.{0,15}\b(complete|finish|graduate)\b/) && !c.has(/\b(major|minor|concentration)s?\b|\bstart(ed)? (date|year|month|term)\b|\bwhen did you (start|begin)\b/) && !c.has(/\bhigh school\b|\be-?mail\b|\bgraduate school\b|\blaw school\b|\bfirst[- ]?gen|\byear in school\b|\byear (of|at) (school|college|university)\b|\b(what|which) year\b|\byear are you\b|\bstudent\b\?*$|\b(graduation|graduate|grad) (date|year|month|term)\b|\bexpected (graduation|completion)\b/) && !(c.has(/\benrolled\b/) && !c.has(/\b(which|what|name of( the| your)?|list|enter|provide|specify|state)\b[^?]{0,30}\b(school|university|college|institution)\b/)), value: p => p.school || null },   // "Are you enrolled at a university?" is a yes/no; "Which university are you enrolled in?" is the school
    { key: 'highSchool', test: (f, c) => c.has(/\bhigh school\b/) && !c.has(/\b(location|city|town|state|province|country|address|graduat\w*|diploma|gpa|grade|year)\b/), value: p => p.highSchool || null },   // ("High school location / graduation year" ask something else)
    // "Degree & major" in one box: "Bachelor of Arts in Economics and Computer Science" (a dropdown still takes the degree)
    { key: 'degreeMajor', test: (f, c) => !['select', 'custom-select', 'radio', 'buttons', 'checkbox'].includes(f.kind) && c.has(/\bdegree\b/) && c.has(/\b(major|field of study|concentration|discipline|subject|area of study|course of study|program of study)\b/) && !c.has(/\b(completed|earned|obtained|minor|graduation|graduate)\b/), value: p => p.degree && p.major ? `${p.degree} in ${p.major}` : (p.degree || null) },
    { key: 'degree', test: (f, c) => c.has(/\bdegree\b|\b(level|type) of (education|degree)\b|\bhighest (level of )?education\b|\beducation level\b|\bqualification\b/) && (!c.has(/\b(completed|earned|graduated|achieved|obtained|attained|received|held|hold)\b/) || entryDegree(f, c) || c.has(/\bcurrently pursuing\b|\bonce you('?ve| have)? graduated\b|\bupon (your )?graduation\b|\bafter (you )?graduat\w*\b|\bwhen you graduate\b|\bwill (have )?(complete|completed|earn|earned|obtain|obtained|hold)\b/)) && !c.has(/\b(graduation|graduating|graduate) (date|year|month)\b|\bexpected (graduation|completion)\b|\bwhen (do|will|did) you (expect to |plan to )?(graduate|finish|complete|begin|start)\b|\b(what|which) (year|month|term|semester)\b.{0,25}\b(start|begin|began|enter|entered|enroll\w*|matriculat\w*)\b/) && !c.has(/\b(plan|plans|planning|intend|intending|hope|hoping|wish|would like|expect|expecting) to pursue\b|\bfurther (education|study|studies)\b|\b(future|next|additional|another|advanced|second) degree\b/), value: (p, f, c) => degreeCandidates(p, f, c) },   // ("…the type of degree you plan to pursue" under "Are you considering further education?" is a degree you don't have yet — Five Rings)   // "…degree program? If so, what is your expected graduation date?" is the date
    { key: 'degreeCompleted', test: (f, c) => c.has(/\b(completed|earned|obtained|received)\b.*\bdegree\b|\bdid you graduate\b|\bhave you graduated\b/) && !c.has(HS), value: p => (p.gradYear && Number(p.gradYear) > new Date().getFullYear()) ? 'no' : null },
    // "Major(s) and minor(s)" in one box: your major, and your minor when you have one (it was taken for the minor
    // alone, which is empty, and left for you)
    { key: 'majorMinor', test: (f, c) => ['text', 'textarea', 'contenteditable'].includes(f.kind) && c.hasL(/\bmajor(?:\s?s)?\s*(?:and|&|\/|or)?\s*(?:your\s+)?minor(?:\s?s)?\b/) && !c.hasL(/\bgpa\b|\bgrade point\b/), value: p => { const m = String(p.major || (Array.isArray(p.majorOptions) && p.majorOptions[0]) || '').trim(); if (!m) return null; return p.minor ? `${m}; minor in ${p.minor}` : m; } },
    { key: 'major', test: (f, c) => !c.has(/\bgpa\b|\bgrade point\b/) && (c.has(/\b(major|majoring|field of study|fields of study|concentration|area of study|discipline|course of study|program of study|programme of study|study area|subject(?! to\b))\b|\bwhat (are|do) you (study|studying)\b/) || (/^(program|programme|course|course name|course title|degree course)$/.test(c.L) && c.inSection(/education|school|academic|degree|universit/))) && !c.has(/\bminor\b/) && !c.has(/\btutor|\bta'?d\b|\btaught\b|\b(teaching|course) assistant\b/), value: (p, f, c) => majorValue(p, c, f) },
    { key: 'minor', test: (f, c) => c.has(/\bminor\b/), value: p => p.minor || null },
    { key: 'gpaScale', test: (f, c) => c.has(/\b(gpa|grade|result)\b.*\b(scale|out of|maximum|max|total|system)\b|\b(scale|out of)\b.*\bgpa\b|\b(maximum|max|highest) (possible )?(score\/gpa|score|gpa|grade)\b|^out of$|^result scale|^grading (scale|system)/) && !c.has(/\b\d+( \d+)?[- ]?(point|scale)\b|\bout of \d|\bscale of \d/) && !GPA_WITH_SCALE.test(c.L), value: (p, f, c) => {   // "GPA (on a 4.0 scale)" asks for the GPA
      const sc = String(p.gpaScale || '4.0').replace(/\.0$/, '');
      const opts = (f.options || []).map(o => String(o.text || o));
      if (opts.length) {
        const hit = opts.find(t => new RegExp('(out of|/)\\s*' + sc.replace('.', '\\.') + '(\\.0)?\\b', 'i').test(t)) || opts.find(t => /^gpa$/i.test(t.trim())) || opts.find(t => t.trim() === sc || t.trim() === sc + '.0');
        if (hit) return hit;
        return null;
      }
      return f.kind === 'number' ? sc : (sc.includes('.') ? sc : sc + '.0');
    } },
    // a GPA out of 10 (or 5) is not typed into a box that asks for the 4.0 scale — that one is left for you
    // "Current grade" / "Grade" beside a scale (a recruits portal): a box that takes a number, or whose own line asks for
    // your GPA, wants your GPA — never your class year ("Current grade" got "Sophomore"; the education entry's "Grade",
    // under "please review or share your GPA or grades for each degree", was left empty)
    { key: 'gpa', test: (f, c) => ['text', 'number'].includes(f.kind) && /^(current |cumulative |overall |final |your |average )?(grade|grades)( average)?$/.test(c.L) && (c.numeric || c.hasH(/\bgpa\b|\bgrade point\b|\bgrades? for each degree\b|\bdecimal\b/)) && !c.has(HS) && !c.inSection(HS), value: p => p.gpa || null },
    // …and the "Scale" / "Current scale" box beside it: your GPA's scale
    { key: 'gpaScale', test: (f, c) => ['text', 'number'].includes(f.kind) && /^(current |gpa |grade |grading )?scale$/.test(c.L) && (c.numeric || c.inSection(/\b(education|academic|grades?|school|degree|universit\w*)\b/) || c.hasH(/\bgpa\b|\bgrade/)), value: p => String(p.gpaScale || '4.0') },
    { key: 'gpa', test: (f, c) => c.has(/\bgpa\b|\bgrade point\b|\bcumulative (grade|average)\b/) && !c.has(HS) && !c.inSection(HS) && !c.has(/\b(comments?|notes?|remarks?) (on|about|regarding) (your |the )?gpa\b/) && (!c.has(/\b(maximum|max|highest) (possible )?(score\/gpa|score|gpa|grade)\b/) || GPA_WITH_SCALE.test(c.L)), value: (p, f, c) => {
      if (!p.gpa) return null;
      // your profile has your cumulative GPA: a major / in-major / semester / last-two-years GPA is yours to give
      if (c.has(/\b(major|in[- ]major|concentration|departmental|semester|term|quarter|upper[- ]division|last (two|2|three|3) years|recent)\b.*\bgpa\b|\bgpa\b.*\b(in|for) (your |the )?(major|concentration)\b/) && !c.has(/\b(cumulative|overall)\b/)) return null;
      const sc = parseFloat(p.gpaScale || '4');
      if (sc && Math.abs(sc - 4) > 0.01 && c.has(/\b4( 0+)?[- ]?(point|scale)\b|\bout of 4( 0+)?\b|\bscale of 4\b|\bfour[- ]point\b|\b4 0\b/)) return null;   // labels are normalized: "4.0" reads "4 0"
      // "GPA (format X.XX/X.XX)", placeholder "3.50/4.00": your GPA over your scale, in the same form
      // "write in your GPA …, along with the corresponding scale" (HRT): "3.86/4.0" — never the scale alone, which reads as a GPA
      if (GPA_WITH_SCALE.test(c.L) && sc && !['select', 'custom-select', 'radio', 'buttons', 'checkbox'].includes(f.kind)) return `${p.gpa}/${sc.toFixed(1)}`;
      const fmt = `${f.label || ''} ${f.placeholder || ''} ${f.hint || ''}`.match(/\b[\dx]\.([\dx]{1,2})\s*\/\s*[\dx]\.([\dx]{1,2})\b/i);
      if (fmt && sc && !['select', 'custom-select', 'radio', 'buttons', 'checkbox'].includes(f.kind)) return `${p.gpa}/${sc.toFixed(fmt[2].length)}`;
      return p.gpa;
    } },
    // "Result" over "GPA 3.5 /4 · GPA 3.6 /4 · GPA 3.7 /4 …" (tal.net, once the scale is chosen): your GPA, in its step
    { key: 'gpa', test: (f, c) => ['select', 'custom-select', 'radio', 'buttons'].includes(f.kind) && /^(result|results|academic results?|overall result|final result|grade|grades|score)$/.test(c.L) && !c.has(HS) && !c.inSection(HS)
      && (f.options || []).filter(o => /\bgpa\b\s*:?\s*\d\.\d/i.test(String((o && o.text) || o || ''))).length >= 3, value: p => p.gpa || null },
    // "Please list specific dates of internship availability - Include start date and end date." (CFS): from your start
    // and your weeks ("June 2027 - August 2027"); it got your graduation date
    { key: 'availDates', test: (f, c) => ['text', 'textarea', 'contenteditable'].includes(f.kind) && c.has(/\bdates? of (your )?(internship |co-?op )?availability\b|\bavailability dates\b|\b(internship|availability)\b.*\bstart (date )?(and|&) end (date)?\b|\bstart (date )?(and|&) end date\b.*\b(internship|availab\w*)\b/), value: p => {
      const m = String(p.availableStart || '').match(/([a-z]+)\.?\s+((?:19|20)\d\d)/i), mi = m && U.monthNumber(m[1]); if (!mi) return null;
      const w = parseFloat(p.weeksAvailable) || 12, end = new Date(Number(m[2]), mi - 1, 1 + Math.round(w * 7));
      return `${U.monthName(mi)} ${m[2]} - ${U.monthName(end.getMonth() + 1)} ${end.getFullYear()}`;
    } },
    // "Start month/year of university and end month/year of university" in one box (Tower): both, "August 2025 - May 2029"
    { key: 'eduSpan', test: (f, c) => ['text', 'textarea', 'contenteditable'].includes(f.kind) && !c.has(HS) && !c.inSection(HS) && c.has(/\b(start|from|begin)\w*\b.*\b(and|to|through)\b.*\b(end|graduat\w*|finish\w*|until)\b|\bstart (and|&) end (dates?|months?|years?)\b|\bdates? of attendance\b/) && (c.has(/\b(school|education|degree|attended|university|college|enroll\w*|studies)\b/) || c.inSection(/education|school|academic|degree|university/)), value: p => {
      const a = [U.monthName(p.startMonth) || '', p.startYear || ''].filter(Boolean).join(' '), b = [U.monthName(p.gradMonth) || '', p.gradYear || ''].filter(Boolean).join(' ');
      return p.startYear && p.gradYear ? `${a} - ${b}` : null;
    } },
    { key: 'gradDate', test: (f, c) => !c.has(HS) && !c.inSection(HS) && !c.has(/\b(considering|potential|planned|prospective|future)\b[^?]{0,40}\bmaster'?s?\b|\bmaster'?s?\b[^?]{0,30}\b(potential|planned|prospective|future)\b/) && (gradPart(f, c) || c.has(/\b(graduation|graduating|graduate|grad)\b.*\b(date|year|month)\b|\b(what|which) (year|month|term|semester)\b[^?]{0,30}\b(expected|expect|anticipate|plan|going) to graduate\b|\b(expected|anticipated) (graduation|completion)\b|\b(expected|anticipated|estimated|projected) (date|month|term|semester|year) of (your )?(graduation|completion)\b|\b(date|month|term|semester) of (your )?(expected |anticipated )?graduation\b|\bclass year\b|\bclass of\b|\blast year attended\b|\byear of graduation\b|\bcompletion date\b|\bdegree date\b|\bend (date|year|month)\b|\bwhen (do|will|did) you (expect to )?(graduate|finish|complete)\b|\bwhen you (will|expect to|plan to) (graduate|finish|complete)\b/)) && !c.has(/\bemploy|\bjob\b|\bwork\b|\bposition\b/) && !inEmployment(c) && !standingList(f), value: (p, f, c) => gradString(p, f, c) },   // "Class year: Freshman / Sophomore / …" is your standing (below)
    // Greenhouse education block ids (start-month--0 …): only reached through ATS_IDS
    { key: 'eduStartMonth', test: () => false, value: p => (p.startMonth ? U.monthName(p.startMonth) : null) },
    { key: 'eduStartYear', test: () => false, value: p => (p.startYear ? String(p.startYear) : null) },
    { key: 'eduEndMonth', test: () => false, value: p => (p.gradMonth ? U.monthName(p.gradMonth) : null) },
    { key: 'eduEndYear', test: () => false, value: p => (p.gradYear ? String(p.gradYear) : null) },
    { key: 'eduStart', test: (f, c) => !c.has(HS) && !c.inSection(HS) && c.has(/\b(start|from|begin)\b.*\b(date|year|month|term)\b|\battended from\b|\bfirst year attended\b|\bwhen did you (start|begin)\b|\b(what|which) (year|month|term|semester)\b.{0,25}\b(start|begin|began|enter|entered|enroll\w*|matriculat\w*)\b/) && (c.has(/\b(school|education|degree|attended|university|enroll)\b/) || c.inSection(/education|school|academic|degree|university/) || c.hasH(/\byour (degree|studies|program of study)\b|\bstart(ed)? (at )?(school|university|college)\b/)), value: (p, f, c) => startString(p, f, c) },
    { key: 'currentlyEnrolled', test: (f, c) => !c.has(/\b(graduation|graduate|graduating) (date|year|month|term)\b/) && c.has(/\bcurrently (enrolled|attending|a student|studying|pursuing)\b|\bstill (a )?(enrolled|attending|student|studying)\b|\bare you a student\b|\bi (currently )?(attend|study) here\b|\bare you (currently )?in school\b|\bcurrently in school\b/) && !c.hasL(/\b(which|what|where|name of)\b[^?]*\b(school|university|college|institution|program|degree|major|field)\b|\b(school|university|college|institution) name\b/), value: (p, f) => {
      const opts = ((f && f.options) || []).map(o => String((o && o.text) || o || '').trim());
      if (opts.length && !opts.some(t => /^(yes|no)\b/i.test(t)) && opts.some(t => /\b(bachelor|master|associate|doctor\w*|ph ?d|undergrad\w*|graduate)\b/i.test(t))) {
        // your level when the list has it; else "I am not currently enrolled in a Master's or Doctoral program" (Databricks)
        const lvl = String(p.educationLevel || p.degree || '').toLowerCase(), has = (t, re) => re.test(lvl) && re.test(t.toLowerCase());
        const mine = opts.find(t => has(t, /bachelor|undergrad/) || has(t, /master/) || has(t, /doctor|ph ?d/) || has(t, /associate/));
        if (mine) return [mine];
        const notOne = opts.find(t => /\bnot (currently )?(enrolled|pursuing)\b|\bnone of (the above|these)\b/i.test(t));
        if (notOne && lvl) return [notOne];
        return [p.educationLevel, p.degree, "Bachelor's", 'Bachelor', 'Undergraduate'].filter(Boolean);
      }
      // "Are you currently attending a university in Canada?" (Lyft, Toronto): No when your school is in another country
      const inC = String((f && f.label) || '').match(/\b(?:university|college|school|institution)\s+(?:located\s+|based\s+)?in\s+(?:the\s+)?([A-Z][A-Za-z.]+(?:\s+[A-Z][A-Za-z.]+){0,2})/);
      if (inC) {
        const norm = x => { const t = String(x || '').toLowerCase().replace(/\./g, '').trim(); return /^(us|usa|united states( of america)?|america)$/.test(t) ? 'united states' : /^(uk|united kingdom|england|great britain|britain|scotland|wales)$/.test(t) ? 'united kingdom' : t; };
        const named = norm(inC[1]), home = norm(p.schoolCountry || p.country);
        if (home && named && named !== home && !/^(a|an|the|your|our|this|that)$/.test(named)) return 'no';
      }
      return (Number(p.gradYear) && Number(p.gradYear) < new Date().getFullYear()) ? 'no' : 'yes';
    } },
    { key: 'studentStatus', test: (f, c) => c.has(/\b(class standing|academic standing|current (year|standing)|year in school|school year|year of study|student status|academic year|class level|year (at|in) (college|university)|(what|which) year are you( currently)? in|year are you in|year of (college|university|undergrad\w*)|current class year|class year)\b/) && !c.has(/\b(at least|completed|have you|will you have|during the|by the (start|time)|one year|two years|hours?)\b/), value: p => { const y = String(p.classYear || '') || classNow(p); if (!y) return null; const n = { freshman: 1, sophomore: 2, junior: 3, senior: 4 }[y.toLowerCase()]; return n ? [y, ['First', 'Second', 'Third', 'Fourth'][n - 1] + ' year', ['1st', '2nd', '3rd', '4th'][n - 1] + ' year', String(n)] : y; } },
    // "Will you require sponsorship to be legally authorized to work…?" asks about sponsorship (the next rule), not this
    // "Based on the office preferences you selected above, please indicate which office(s) you will need work authorization
    // assistance" (a list of the offices you chose): all of them when you need sponsorship (it got "yes")
    { key: 'sponsorOffices', test: (f, c) => ['select', 'custom-select', 'checkbox'].includes(f.kind) && c.has(/\b(which|indicate|select|list)\b.{0,40}\b(offices?|locations?|cities)\b.{0,60}\b(work authori[sz]ation|sponsorship|visa)\b/), value: (p, f) => {
      if (!/^y/i.test(String(p.needSponsorship || ''))) return null;
      const opts = ((f && f.options) || []).map(o => String((o && o.text) || o || '').trim()).filter(t => t && !/^(select|choose|please select|none)\b/i.test(t));
      return opts.length ? opts : null;
    } },
    { key: 'workAuthorized', test: authQ, value: authAnswer },   // "does your work authorization involve CPT/OPT?" is the question bank's
    // not "Sponsorship for Educational Opportunity (SEO)" in a list of partner organizations (it got ticked on Insight Partners)
    { key: 'sponsorship', test: sponsorQ, value: sponsorAnswer },   // "which type of visa? list below" is the visa-type question, not yes/no
    { key: 'over18', test: (f, c) => c.has(/\b(18|eighteen)\b.*\b(age|years|older|over)\b|\bat least 18\b|\bover 18\b|\blegal (working )?age\b|\bminimum age\b|\b(under|over|above|below|younger than|older than|reached)\b.{0,20}\b(18|eighteen)\b|\b18 ?\+|\b18 or (older|over|above)\b/), value: (p, f) => (/\b(under|below|younger than|less than)\b.{0,20}\b(18|eighteen)\b|\bnot (yet )?(18|eighteen)\b|\ba minor\b/i.test(String((f && f.label) || '').replace(/\([^)]*\)/g, ' ').split(/(?<=[.?!])\s+/)[0]) ? 'no' : 'yes') },   // "Are you under 18?" is the other question (it got Yes)
    { key: 'gender', test: (f, c) => c.has(/\bgender\b|\bsex\b/) && !c.has(/\bsexual\b/), value: p => (p.gender ? sameAs(GENDER_WORDS, p.gender) : '__DECLINE__') },
    { key: 'hispanic', test: (f, c) => c.has(/\bhispanic|\blatin/), value: (p, f, c) => polarAnswer(p.hispanic, f, c, /\bnot hispanic|\bnon-?hispanic/) },
    { key: 'ethnicity', test: (f, c) => c.has(/\b(race|ethnic)/), value: p => (p.ethnicity ? raceNames(p.ethnicity) : '__DECLINE__') },
    { key: 'veteran', test: (f, c) => c.has(/\bveteran|\bmilitary|\barmed forces\b/) && !c.has(/\bcontribute\b|\bin support of\b|\bsupport (of|for) the\b/), value: (p, f, c) => (p.veteran && stanceOf(p.veteran) === 'no' && !c.has(/\bveteran/) ? null : polarAnswer(p.veteran, f, c, /\bnot an? (protected )?veteran|\bnon-?veteran/, /\bprotected veteran\b|\bone or more\b/)) },   // "have you served in the military?" is not what "not a protected veteran" says
    { key: 'disability', test: (f, c) => c.has(/\bdisabilit|\bdisabled\b|\bimpairment\b/), value: (p, f, c) => polarAnswer(p.disability, f, c, /\b(do not|don't|no) (have )?(a |any )?disabilit/) },
    { key: 'sexualOrientation', test: (f, c) => c.has(/\bsexual orientation\b|\blgbt/), value: p => p.sexualOrientation || '__DECLINE__' },
    { key: 'hearAbout', test: (f, c) => !c.has(/\bwhen (did|have) you (first )?(hear|heard|learn)\b/) && (c.has(/\bhear(d)?\b.*\b(about|of)\b|\bhow did you (first )?(find|learn|discover|connect|come across|get in touch)\b|\bconnect(ed)? with us\b|\b(referral|application|lead|recruiting|candidate) source\b|\bsource\b.*\b(applic|hear|job)\b|\bwhere did you (see|find)\b/) || (c.has(/\bwhat (prompted|led|brought|inspired) you to apply\b|\bhow did you come to apply\b/) && sourceList(f))), value: (p, f) => hearCandidates(p, f) },
    { key: 'referral', test: (f, c) => c.has(/\breferr(ed|al|er)\b.*\b(name|by|who)\b|\bwho referred\b|\bemployee referral\b/), value: p => p.referral || null },
    { key: 'salary', test: (f, c) => c.has(/\b(salary|compensation|pay|wage|rate)\b.*\b(expect|desired|requirement|range|target)\b|\b(expected|desired|target) (salary|compensation|pay|hourly)\b|\b(salary|compensation|pay) expectations?\b|\bhourly rate\b/), value: p => p.salary || null },
    { key: 'availableStart', test: (f, c) => !(f.options || []).some(o => /^\s*(yes|no)\b/i.test(String((o && o.text) || o))) && c.has(/\b(available|availability|earliest|soonest)\b.*\b(start|date|begin)\b|\bstart date\b|\bdate available\b|\bwhen (can|could) you start\b|\bavailable (to start|from)\b/) && !c.has(/\b(school|education|degree|attended)\b/) && !c.has(/\bfull[- ]time (employment|work|role|position|job|offer)\b[^?]{0,40}\b(not|rather than|instead of|as opposed to) (an )?intern|\b(begin|start|commence) full[- ]time (employment|work)\b|\bafter (you )?(graduate|graduating|graduation)\b/) && !c.inSection(/education|school|academic|degree|university|employment|experience|work history/) && !/^(start|from) (date )?(year|month)$/.test(c.L), value: (p, f, c) => {
      // "When will you be available to start a permanent, full-time role?" (Squarepoint) while you are still studying: the
      // month after you graduate, not your internship start (a list goes to the question bank's full-time answer)
      if (c && (c.has(/\bpermanent\b.{0,20}\b(role|position|job|employment|work|offer|basis)\b/) || (c.hasH && (c.hasH(JOIN_FT) || c.inNote(JOIN_FT)))) && Number(p.gradYear) >= new Date().getFullYear()) {   // (only "permanent": "Date available for full-time employment" is the internship's start)
        const gm = U.monthNumber(p.gradMonth) || 5, gy = Number(p.gradYear), nm = gm === 12 ? 1 : gm + 1, ny = gm === 12 ? gy + 1 : gy;
        if (f.kind === 'month') return `${ny}-${String(nm).padStart(2, '0')}`;
        if (f.kind === 'date') return `${ny}-${String(nm).padStart(2, '0')}-01`;
        return ['text', 'textarea', 'contenteditable'].includes(f.kind) ? `${U.monthName(nm)} ${ny}` : null;
      }
      return ((f.options || []).some(o => /\bimmediate|\b\d+\s*(-|to|–)\s*\d+\s*(month|week)/i.test(String(o.text || o))) ? null : dateForField(p.availableStart, f));
    } },
    { key: 'relocate', test: (f, c) => (c.has(/\brelocat/) || c.has(/^(are|would) you (be )?(open|willing) to (work|working) (in|at|from) any (of )?(our|the)\b/)) && !c.has(/\b(which|all (of )?the|indicate|select|choose|list)\b[^?]{0,30}\blocations?\b/), value: p => U.yesNo(p.relocate) || null },
    { key: 'internshipCount', test: (f, c) => c.has(/\bhow many (prior |previous |past )?internships?\b|\bnumber of (prior |previous |past )?internships?\b/), value: (p, f, c) => {
      if (!Array.isArray(p.experiences)) return null;
      const now = new Date(), cur = now.getFullYear() * 12 + now.getMonth() + 1;
      const ended = e => { const m = String((e && e.end) || '').match(/([a-z]+)\.?\s+((?:19|20)\d\d)/i), mi = m && U.monthNumber(m[1]); return mi ? Number(m[2]) * 12 + mi < cur : !/present|current|now/i.test(String((e && e.end) || '')); };
      let ins = p.experiences.filter(e => /\bintern(ship)?\b|\bco-?op\b/i.test(String((e && e.title) || '')));
      if (c && c.has(/\bcompleted\b/)) ins = ins.filter(ended);   // ("completed": not the one you are in now)
      // "…in software engineering, AI, machine learning or related fields": the internships in that field
      if (c && c.has(/\bin (software|engineering|computer|tech\w*|ai\b|machine learning|data|finance|trading|quant\w*)/)) {
        const SW = /\b(software|engineer\w*|developer|data (scien\w*|engineer\w*|analy\w*)|machine learning|ml|ai|research\w*|quant\w*|computer|programm\w*|analytics)\b/i, FIN = /\b(finance|financial|trading|quant\w*|investment|banking|analyst|equity|capital)\b/i;
        const want = c.has(/\b(finance|trading|quant\w*)\b/) && !c.has(/\b(software|engineering|computer|ai|machine learning)\b/) ? FIN : SW;
        ins = ins.filter(e => want.test(String((e && e.title) || '')));
      }
      const k = ins.length;
      return [String(k), k >= 4 ? '4+' : k >= 3 ? '3+' : String(k), k === 0 ? 'None' : String(k), k === 0 ? '0' : String(k)];
    } },
    { key: 'preferredLocation', test: (f, c) => !/%|\bpercent(age)?\b|\bpoints\b/i.test(String(f.label || '')) && !c.has(/\b(what factors|factors?|influenc\w*|why|reasons?|explain|describe)\b/) && (!c.has(/\b(will|would) you be (working|based)\b|\bwork(ing)? from\b|^what is your (current |present )?location$/) && c.has(/\b(preferred|desired|which|what)\b.*\b(location|office|city)/) || c.has(/\blocation preference|\boffice preference\b|\boffice location\b|\blocations? (you are|you're|you would be|you'd be) (applying|interested|open)\b|\b(select|choose|pick|indicate)\b.*\b(locations?|offices?)\b.*\b(considered|interested|like to work|prefer)\b|\b(locations?|offices?)\b.*\b(you would like|you'd like|you wish|you want) to be considered\b/) || officeChoice(f, c)), value: (p, f, c) => {
      // the posting's own office first, then your preferences; for a list of offices anything in the U.S. is fine (you said anywhere)
      const own = (c && c.job && c.job.location) ? [String(c.job.location).split(/[;·|]/)[0].trim()] : [];
      const mine = Array.isArray(p.preferredLocations) ? p.preferredLocations : String(p.preferredLocations || '').split(/[,;]+/).map(x => x.trim()).filter(Boolean);
      const rank = rankOf(c);
      if (rank >= 2) {                                     // a ranking: your own list in order, one office per choice
        const opts = (f.options || []).map(o => (typeof o === 'string' ? { text: o, value: o } : o)).filter(o => o.text);
        if (!opts.length) return null;
        const seen = [];
        for (const want of mine) { const o = U.pickOption(opts, want, { minScore: 0.9 }); if (o && !seen.includes(o.text)) seen.push(o.text); }
        if (seen[rank - 1]) return seen[rank - 1];
        // none of your cities for this choice, and you are open to relocating: the list's own open-to-anywhere choice
        const any = /^y/i.test(String(p.relocate || '')) ? opts.find(o => /\b(open to (working in )?any|any (office|location)|no preference|either|flexible)\b/i.test(o.text)) : null;
        return any ? any.text : null;
      }
      // none of yours offered (Stripe: San Francisco · Seattle · "I am open to working in any office"): when you are open to
      // relocating, the open-to-anywhere choice — a list without one leaves the question to you
      const open = /^y/i.test(String(p.relocate || '')) ? ['I am open to working in any office', 'Open to any office', 'Open to any location', 'Any office', 'Any location', 'No preference', 'Either', 'Flexible'] : [];
      const out = (rank === 1 ? [] : own).concat(mine, (f.options || []).length ? open : []);
      return out.length ? out : null; } },
    { key: 'remote', test: (f, c) => c.has(/\b(remote|hybrid|on-?site|in-?person)\b.*\b(prefer|open|willing|comfortable)\b|\bwork (arrangement|preference)\b/), value: p => p.remotePreference || null },
    { key: 'currentCompany', test: (f, c) => !FOLLOWUP_DETAILS.test(c.L) && c.has(/\b(current|most recent|recent|last|present|previous)\b.*\b(employer|company|organi[sz]ation|firm)\b|\bemployer( name)?\b|\bcompany name\b|\borgani[sz]ation name\b/) && !c.has(/\bschool|\buniversity|\bcollege|\boffers?\b|\b(learn|learned|hear|heard|find|found|discover|discovered)\b.{0,20}\b(about|of)\b/), value: p => p.currentCompany || (latestExperience(p) || {}).company || null },
    { key: 'currentTitle', test: (f, c) => c.has(/\b(current|most recent|recent|last|present|previous)\b.*\b(title|position|role|job)\b|\btitle of (your )?(most recent|current|latest|last)\b|\bjob title\b|\bposition title\b|^title$/), value: p => p.currentTitle || (latestExperience(p) || {}).title || null },
    { key: 'skillYears', test: (f, c) => c.has(/\bhow many years\b|\byears? of\b.*\bexperience\b|\bexperience \(?years\)?\b/) && !!skillAsked(c), value: (p, f, c) => { const sk = skillAsked(c); return hasSkill(p, sk) ? skillYears(p, sk) : null; } },
    { key: 'yearsExperience', test: (f, c) => c.has(/\byears? of (relevant |work |professional |related |total |)experience\b|\bexperience \(?years\)?\b|\bhow many years\b/), value: p => p.yearsExperience || null },
    // "Resume: ( ) Upload ( ) Paste" — how you hand it in, not a question (Prism attaches your file)
    { key: 'uploadMode', test: (f, c) => ['radio', 'select', 'buttons', 'custom-select'].includes(f.kind) && c.has(/\b(resume|résumé|cv|cover letter)\b/) && (f.options || []).length >= 2 && (f.options || []).every(o => /\b(upload|paste|attach|type|write|enter|manually|file|text|link)\b/i.test(String((o && o.text) || o || ''))), value: () => null },
    // "If there is any additional information you would like to share regarding your upcoming plans or recruiting
    // timelines" (Optiver): the offer you accepted for the coming summer — not an AI letter (one invented a clash of dates
    // and promised you could come any week)
    { key: 'upcomingPlans', test: (f, c) => ['text', 'textarea', 'contenteditable'].includes(f.kind) && UPCOMING.test(c.L), value: p => { const o = String(p.summerOffer || '').trim().replace(/[.\s]+$/, ''); return o ? `I have accepted an offer for the coming summer: ${o}.` : null; } },
    { key: 'resumeFile', test: (f, c) => f.kind === 'file' && (c.has(/\b(resume|résumé|cv|curriculum)\b|autofill with resume|upload (your )?resume/) || /pdf|doc/.test(String(f.accept || '')) && !c.has(/\b(cover|transcript|photo|image|portfolio|letter|other|additional|videos?|recordings?|audio|headshot|samples?|certificates?|certifications?|passport|licen[cs]e|identification|proof)\b/)), value: p => (p.resumeFile && p.resumeFile.base64) ? '__RESUME_FILE__' : null },   // (Ashby's upload boxes all take PDFs: "Please submit a one-minute video…" is not where a resume goes)
    { key: 'transcriptFile', test: (f, c) => f.kind === 'file' && c.has(/\btranscript\b/), value: p => (p.transcriptFile && p.transcriptFile.base64) ? '__TRANSCRIPT_FILE__' : null },
    { key: 'coverLetterFile', test: (f, c) => f.kind === 'file' && c.has(/\bcover ?letter\b/), value: () => '__COVER_LETTER_FILE__' },
    { key: 'coverLetterText', test: (f, c) => (f.kind === 'textarea' || f.kind === 'contenteditable') && c.has(/\bcover ?letter\b/), value: () => '__COVER_LETTER_TEXT__' },
    { key: 'resumeText', test: (f, c) => (f.kind === 'textarea' || f.kind === 'contenteditable') && c.has(/\b(resume|résumé|cv)\b/) && c.has(/\b(text|paste|copy|plain|enter)\b/), value: p => p.resumeText || null },
    { key: 'headline', test: (f, c) => c.has(/\bheadline\b|\bprofessional title\b|\btagline\b/), value: p => p.headline || null },
    // (a big box is only your summary when that is all it asks: Workable's "Summary" — not "Summary of your thesis")
    { key: 'summary', test: (f, c) => (f.kind !== 'textarea' || /^(professional |profile |career |personal |short )?(summary|bio|biography)$/.test(c.L)) && c.has(/\b(professional )?summary\b|\bbio\b|\bshort bio\b/), value: p => p.summary || null },
    { key: 'skills', test: (f, c) => c.has(/\bskills?\b|\btechnologies\b|\btechnical (skills|proficienc)/) && f.kind !== 'file' && !c.has(/\brate\b|\bproficien(cy|t) (level|with|in)\b|\blevel of\b/), value: p => { const skip = new Set((p.skillsSkip || []).map(x => String(x).toLowerCase())); const l = (Array.isArray(p.skills) ? p.skills : String(p.skills || '').split(/,\s*/)).filter(x => x && !skip.has(String(x).toLowerCase())); return l.length ? l.join(', ') : null; } },
    // the languages you speak, as one line, for a free-text box ("English, Spanish, French"); lists, checkboxes and "other
    // than English" questions are answered from otherLanguages by the question bank
    { key: 'languages', test: (f, c) => c.has(/\blanguages?\b/) && !c.has(/programming|coding/), value: (p, f, c) => {
      // ("Other languages", "Additional languages", "Foreign languages": the ones besides English — the question bank's)
      if (!/^(text|textarea|contenteditable)$/.test(f.kind) || c.has(/\b(other than|besides|apart from|aside from|in addition to|except)\s+english\b|\b(other|additional|foreign|second|secondary|non-?english)\s+languages?\b/)) return null;
      const own = Array.isArray(p.languages) ? p.languages : String(p.languages || '').split(/\s*[,;]\s*/);
      const list = (own.some(x => String(x).trim()) ? own : String(p.otherLanguages || '').split(/\s*[,;]\s*/)).map(x => String(x).trim()).filter(x => x && !/^(none|n\/?a|english only)$/i.test(x));
      if (!list.length) return 'English';                  // "Languages (and proficiency)": you apply in English — never "None"
      if (!list.some(x => /^english$/i.test(x))) list.unshift('English');
      return list.join(', ');
    } },
    // not "I do not consent…" / "I do not agree…"; and a statement about your record ("I have never been convicted…",
    // "…never been terminated") is yours to make, whatever verb introduces it
    { key: 'consent', test: (f, c) => f.kind === 'checkbox' && !MARKETING.test(c.all) && CONSENT.test(c.all) && !c.has(/\bconfirm (that )?you are available\b|\b(yes )?i am available\b|\bavailable\b.{0,40}\b(20\d\d|january|february|march|april|may|june|july|august|september|october|november|december)\b/), value: (p, f, c) => (c.has(/\b(have|has|had|was|were|been) (never |not |ever )?(been )?(convicted|arrested|terminated|dismissed|discharged|disciplined|sanctioned|fired|charged|indicted)\b|\b(felony|felonies|misdemeanou?rs?|criminal (record|history|convictions?|offen[cs]es?)|bankruptcy)\b/)
      // "…you confirm that your resume and office preferences are updated in your profile" (BCG): a fact about your own
      // account that only you can check, never ticked for you
      || c.has(/\b(updated|up to date|uploaded)\b.{0,80}\b(profile|account|portal)\b|\b(profile|account|portal)\b.{0,80}\b(updated|up to date|uploaded)\b/) ? null : inverseWording(f.label).top ? 'no' : 'yes') },   // ("…my employment can be terminated at any time" is an acknowledgment, and is ticked)
    { key: 'marketingOptOut', test: (f, c) => f.kind === 'checkbox' && MARKETING.test(c.all), value: () => null },
    { key: 'previouslyApplied', test: (f, c) => c.has(/\b(previously|before|ever)\b.*\b(appl|work|employ|intern)/), value: () => null },
    { key: 'universityEmail', test: (f, c) => c.has(/\b(school|university|student|edu) e-?mail\b/), value: p => p.email || null }
  ];

  // A question that asks for the honors you hold, not for a story about one ("What achievement are you most proud of?")
  // and not about an honors program, an honor code or a society
  const HONOR_WORD = '(?:honou?rs?|awards?|scholarships?|distinctions?|prizes?|accolades|recognitions?)';
  const HONORS_LABEL = new RegExp(`^(?:(?:academic|relevant|other|notable|major|key|additional|your|any|list|list of|university|college|school|professional)\\s+)*${HONOR_WORD}(?:\\s*(?:and|&|or|/)?\\s*(?:(?:academic|other)\\s+)?(?:${HONOR_WORD}|achievements?|fellowships?|grants?))*(?:\\s+(?:received|earned|won|if any|if applicable))*$`);
  const HONORS_SENT = new RegExp(`\\b(?:list|describe|indicate|provide|enter|include|share|note|mention|name|specify|tell us)\\b.{0,60}\\b${HONOR_WORD}\\b|\\b(?:any|what|which)\\s+(?:(?:academic|other|relevant|notable|major)\\s+)*${HONOR_WORD}\\b.{0,60}\\b(?:received|earned|won|have you|do you have|hold)\\b|\\b${HONOR_WORD}\\b.{0,30}\\b(?:you have|you've) (?:received|earned|won)\\b`);
  const HONORS_NOT = /\bhonou?rs? (program|programme|college|thesis|code|society|societies|track|degree|classification)\b|\bhonou?r code\b|\baward[- ]winning\b|\b(most )?proud(est)?\b|\bmost (significant|meaningful|important)\b|\b(tell us about|describe) a time\b|\bwhy\b|\bhow (did|do|would|have)\b|\bamount\b|\bfinancial aid\b|\bscholarship (amount|value|provider|name|program|id)\b|\b(gpa|grade|class|degree) (with |and )?honou?rs\b|\bgraduat\w* with honou?rs\b|\b(latin|departmental) honou?rs\b|\bapplied (to|for)\b|\bapplying\b|\b(current|application) status\b|\bstatus (of|for) each\b/;
  function honorsAsked(c) { return !!c.L && c.L.length <= 160 && !HONORS_NOT.test(c.L) && (HONORS_LABEL.test(c.L) || HONORS_SENT.test(c.L)); }
  function honorsValue(p, f) {
    const items = (Array.isArray(p.honors) ? p.honors : String(p.honors || '').split(/\r?\n|\s*;\s*/)).map(x => String(x || '').replace(/^[\s•·*\-–—]+/, '').trim()).filter(Boolean);
    if (!items.length) return null;
    const big = f && (f.kind === 'textarea' || f.kind === 'contenteditable'), sep = big ? '\n' : '; ', max = Number(f && f.maxlength) || 0;
    let out = items.slice();
    while (max && out.length > 1 && out.join(sep).length > max) out.pop();      // a short box: as many whole ones as fit
    const text = out.join(sep);
    return max && text.length > max ? null : text;
  }

  // Short "list of yours" questions that are neither an essay nor a yes/no
  const CERT_WORD = '(?:certifications?|certificates?|licen[cs]es?|licensures?|credentials?)';
  const CERT_LABEL = new RegExp(`^(?:(?:relevant|professional|other|additional|current|your|any|list|list of|industry|technical)\\s+)*${CERT_WORD}(?:\\s*(?:and|&|or|/)?\\s*(?:professional\\s+)?(?:${CERT_WORD}|training|courses|accreditations?|designations?))*(?:\\s+(?:held|earned|obtained|if any|if applicable))*$`);
  const CERT_SENT = new RegExp(`\\b(?:list|describe|indicate|provide|enter|include|name|specify)\\b.{0,50}\\b(?:certifications|certificates|licenses|licences|credentials)\\b|\\b(?:what|which)\\s+(?:(?:professional|relevant|other)\\s+)*(?:certifications|licenses|licences)\\b.{0,40}\\b(?:hold|have|earned|held|obtained)\\b`);
  const CERT_NOT = /\b(number|no|id|date|dates|expir\w*|issued|issuing|state|country|jurisdiction|driver'?s?|driving|type of|upload|attach|copy of|i certify|certify that|birth|marriage|medical|vaccin\w*|series \d+|cpa|cfa|bar)\b|#|\?$/;
  const INTEREST_LABEL = /^(?:(?:personal|other|outside|your|additional)\s+)*(?:interests?|hobbies)(?:\s*(?:and|&|or|\/)?\s*(?:personal\s+)?(?:interests?|hobbies|activities|passions|pastimes))*(?:\s+(?:outside (?:of )?(?:work|school|class)))?$/;
  const INTEREST_NOT = /\b(areas?|fields?|research|career|role|position|team|track|industry|practice|product|why|level of|expression of|conflicts?)\b/;
  function listAsked(c, labelRe, sentRe, notRe) { return !!c.L && c.L.length <= 160 && !(notRe && notRe.test(c.L)) && (labelRe.test(c.L) || !!(sentRe && sentRe.test(c.L))); }
  function listValue(v, f, sepText) {
    const items = (Array.isArray(v) ? v : String(v || '').split(/\r?\n|\s*;\s*/)).map(x => String(x || '').replace(/^[\s•·*\-–—]+/, '').trim()).filter(Boolean);
    if (!items.length) return null;
    const big = f && (f.kind === 'textarea' || f.kind === 'contenteditable'), sep = sepText && items.length === 1 ? sepText : big ? '\n' : '; ', max = Number(f && f.maxlength) || 0;
    const out = items.slice();
    while (max && out.length > 1 && out.join(sep).length > max) out.pop();
    const text = out.join(sep);
    return max && text.length > max ? null : text;
  }

  function isSensitive(f) {
    const c = ctx(f);
    return SENSITIVE.test(c.all) || f.kind === 'password';
  }

  function isEssayField(f) {
    if (f.kind === 'file' || f.kind === 'select' || f.kind === 'custom-select' || f.kind === 'radio' || f.kind === 'buttons' || f.kind === 'checkbox') return false;
    const c = ctx(f);
    const longBox = f.kind === 'textarea' || f.kind === 'contenteditable' || (f.maxlength && f.maxlength >= 300);
    if (c.has(/\bcover letter\b/) && longBox) return true;
    if (honorsAsked(c)) return false;                    // "Honors and awards": a list of yours, never a text for AI to write
    if (listAsked(c, CERT_LABEL, CERT_SENT, CERT_NOT) || listAsked(c, INTEREST_LABEL, null, INTEREST_NOT)) return false;   // …and so are your certifications and interests
    // "References", "Emergency contact": someone else's details, never an essay for AI to write
    if (c.hasL(/\b(references?|referees?|emergency contacts?|next of kin)\b/) && !c.hasL(/\b(why|describe|tell us|explain|how)\b/)) return false;
    // "…further details about the sponsorship or work authorization support you may need" (Immuta): your visa, from your
    // profile — never an essay for AI to write
    if (c.hasL(/\b(sponsorship|visa|work authori[sz]ation|immigration)\b/) && c.hasL(/\b(details|type|kind|support|status|expiration|information)\b/) && !c.hasL(/\b(why|tell us about|yourself|challenges?|a time)\b/)) return false;
    // "Please specify" under a list, "If other, please explain": the detail of a choice above — never an essay for AI (a
    // draft with "[Add the specific source…]" in it went into "Please specify" under "How did you hear about Bain?")
    if (/^(please )?(specify|explain|elaborate|describe|clarify)( (here|below|further|other))?$|^(if )?others?\b.{0,30}\b(specify|explain|describe|elaborate)\b/.test(c.L) && c.L.split(' ').length <= 8) return false;
    if (UPCOMING.test(c.L)) return false;
    // "Please list all programs, fellowships, and scholarships you have applied to and your current status for each":
    // facts only you know — never an essay for AI to invent
    if (/\b(list|name|provide)\b.{0,40}\b(programs?|fellowships?|scholarships?|internships?|companies|firms|positions|roles|offers?)\b.{0,80}\b(applied|applying|interview\w*|status)\b/.test(c.L)) return false;
    // "If you selected Yes, please provide additional details below (i.e., employer & location)": the details of your answer
    if (FOLLOWUP_DETAILS.test(c.L) && c.L.split(' ').length <= 25 && !/\b(why|describe a time|tell us about)\b/.test(c.L)) return false;
    if (longBox && ESSAY_HINT.test(c.L)) return true;
    if (f.kind === 'textarea' && !c.has(/\b(resume|résumé|cv|address|skills|summary|headline|url|link|name|email|phone)\b/)) return true;
    if (!longBox && ESSAY_HINT.test(c.L) && c.L.split(' ').length >= 6 && f.kind === 'text' && !f.maxlength && !c.has(/\b(pronounc|nickname|preferred name|call you|spell)\w*/)) return true;
    return false;
  }

  // the voluntary questions, the boxes you type into, and a field read by its label alone (no machine name, no placeholder)
  const EEO_KEYS = new Set(['gender', 'hispanic', 'ethnicity', 'veteran', 'disability', 'sexualOrientation']);
  const TYPED = new Set(['text', 'textarea', 'contenteditable', 'date', 'month', 'email', 'tel', 'url', 'number']);
  const labelOnly = f => ctx({ label: f.label, section: f.section });
  // Rule-based decision. Returns {key, value} | null. value may be a sentinel ('__DECLINE__', '__RESUME_FILE__').
  // …only when the box itself reads like an answer to that question (a date, a degree, a subject): "Still Student" in an
  // education entry is a yes/no of its own (Ashby)
  const BOTH_NAMES = /\bfirst (name )?(and|&) last names?\b|\bfirst (name )?(and|&) (surname|family name)\b/;
  const GROUP_LABEL_OK = {
    gradDate: t => /\b(19|20)\d\d\b/.test(t),
    eduStart: t => /\b(19|20)\d\d\b/.test(t),
    degree: t => /\b(bachelor\w*|master\w*|associate\w*|doctor\w*|ph\.? ?d|mba|diploma|high school)\b/i.test(t),
    major: t => t.trim().split(/\s+/).length <= 5 && !/\b(student|current|currently|still|present|other|none|not)\b/i.test(t),
    gpa: t => /\d\.\d/.test(t)
  };
  const GROUP_KEYS = new Set(Object.keys(GROUP_LABEL_OK));
  const ENTITY_KEYS = new Set(['socialOther', 'salutation', 'preferredName', 'firstName', 'lastName', 'middleName', 'fullName', 'email', 'phone', 'linkedin', 'github', 'website', 'location', 'city', 'state', 'zip', 'country', 'school', 'highSchool', 'degree', 'major', 'majorMinor', 'minor', 'gpa', 'gradDate', 'eduStart', 'salary', 'preferredLocation', 'currentCompany', 'currentTitle', 'skills', 'languages', 'yearsExperience', 'universityEmail']);
  // ---------------------------------------------------------------- ATS adapters
  // The big applicant-tracking systems name their standard fields the same way on every employer's site:
  // Workday data-automation-id / ids (legalNameSection_firstName, name--legalName--firstName, addressSection_city…),
  // Greenhouse ids (first_name, school--0, degree--0, discipline--0, gender, veteran_status…), Lever names
  // (name, org, urls[LinkedIn], eeo[gender]…), Ashby (_systemfield_name/_email/_resume/_location),
  // SmartRecruiters (first-name-input…), iCIMS (PersonProfileFields.FirstName…). When one of those identifiers is
  // present it beats guessing from the label text.
  const ATS_IDS = [
    [/preferredname(section)?[-_.]+(first)?name|^preferred[-_]?(first[-_]?)?name$|preferred-name/, 'preferredName'],
    [/legalname(section)?[-_.]+firstname|^first[-_]?name$|_systemfield_first_?name|personprofilefields\.firstname|first-name-input|^candidate[-_.]first[-_]?name$/, 'firstName'],
    [/legalname(section)?[-_.]+lastname|^last[-_]?name$|_systemfield_last_?name|personprofilefields\.lastname|last-name-input|^candidate[-_.]last[-_]?name$/, 'lastName'],
    [/legalname(section)?[-_.]+middlename|^middle[-_]?name$/, 'middleName'],
    [/^_systemfield_name$|^full[-_]?name$|^candidate[-_.]name$/, 'fullName'],
    [/^e-?mail(address)?$|^_systemfield_email$|personprofilefields\.email|(confirm-)?email-input|^candidate[-_.]email$/, 'email'],
    [/phone-?device-?type|phone[-_]?type/, 'phoneType'],
    [/country-?phone-?code|phone[-_]?country|countryphonecode/, 'phoneCountry'],
    [/phone[-_]?extension/, 'phoneExt'],
    [/^phone-?number$|^phone$|_systemfield_phone|personprofilefields\.phone|phone-number-input|phonenumber--phonenumber|^candidate[-_.]phone$/, 'phone'],
    [/address(section)?[-_.]+addressline1|^address-?line-?1$|^address1$|personprofilefields\.addr1/, 'address1'],
    [/address(section)?[-_.]+addressline2|^address-?line-?2$|^address2$/, 'address2'],
    [/address(section)?[-_.]+city|^city$|personprofilefields\.city/, 'city'],
    [/address(section)?[-_.]+countryregion|^state$|^province$|personprofilefields\.state/, 'state'],
    [/address(section)?[-_.]+postalcode|^postal-?code$|^zip(code)?$|personprofilefields\.zip/, 'zip'],
    [/address(section)?[-_.]+country$|^country(dropdown)?$/, 'country'],
    [/urls\[linkedin\]|^linkedin|linkedin-?(url|profile|input)?$|_systemfield_linkedin/, 'linkedin'],
    [/urls\[github\]|^github/, 'github'],
    [/urls\[portfolio\]|^portfolio|^website$|personal-?website/, 'website'],
    [/^org$|^current[-_]?company$/, 'currentCompany'],
    [/^location$|_systemfield_location|^candidate-location$|job_application\[location\]/, 'location'],
    [/^school--\d+$|^school[-_]?name(--?\d+)?$|^school$/, 'school'],
    [/^degree--\d+$|^degree$|_systemfield_education_history-degree$/, 'degree'],
    [/_systemfield_education_history-(major|field_?of_?study)$/, 'major'],
    [/_systemfield_education_history-school$/, 'school'],
    [/^start-month--\d+$/, 'eduStartMonth'],
    [/^start-year--\d+$/, 'eduStartYear'],
    [/^end-month--\d+$/, 'eduEndMonth'],
    [/^end-year--\d+$/, 'eduEndYear'],
    [/^discipline--\d+$|^discipline$|fieldofstudy$/, 'major'],
    [/^gpa$|^gradeaverage$|^gpa--\d+$/, 'gpa'],
    [/eeo\[gender\]|^gender$/, 'gender'],
    [/hispanic_ethnicity|eeo\[hispanic/, 'hispanic'],
    [/eeo\[race\]|^race$/, 'ethnicity'],
    [/eeo\[veteran\]|^veteran_?status$/, 'veteran'],
    [/eeo\[disability\]|^disability_?status$/, 'disability'],
    [/^source--source$|^howdidyouhear|^how[-_]did[-_]you[-_]hear/, 'hearAbout'],
    [/^resume$|^_systemfield_resume$|^resume[-_]?(upload|file)$/, 'resumeFile'],
    [/^cover_?letter$|^cover[-_]?letter[-_]?(upload|file)$/, 'coverLetterFile'],
  ];
  function atsKey(f) {
    const ids = [f.aid, f.idAttr, f.name].filter(Boolean).map(x => String(x).toLowerCase());
    if (!ids.length) return null;
    for (const [re, key] of ATS_IDS) if (ids.some(x => re.test(x))) return key;
    return null;
  }
  function valueForKey(key, f, profile) {
    const r = RULES.find(x => x.key === key); if (!r) return undefined;
    const v = r.value(profile || {}, f, ctx(f));
    return v === undefined || v === '' ? null : v;
  }

  function ruleDecision(f, profile, page) {
    if (isSensitive(f)) return { key: 'sensitive', value: null, skip: true };
    // Asked only of minors: "If you are under 18, please state your age" · "If you are under 18 years of age, do you have
    // working papers?" An adult picks the list's "N/A" when it has one and otherwise leaves the question alone (your state
    // went into the age box, and "No" into working papers)
    {
      const L0 = U.normalizeLabel(String(f.label || ''));
      if (/^(if|for)\b.{0,40}\b(under|below|younger than|less than)\s+(the age of\s+)?(18|eighteen)\b/.test(L0) && !/\bare you (under|below|younger than)\b/.test(L0.slice(0, 30))) {
        const na = (f.options || []).map(o => String((o && o.text) || o || '').trim()).find(t => /^(n\s*\/?\s*a|not applicable|does not apply|i am (over|18|at least)|i'?m (over|18|at least)|(18|eighteen) (or|and) (older|over|above)|over (18|eighteen))\b/i.test(t));
        return na ? { key: 'minorOnly', value: na } : { key: 'minorOnly', value: null, skip: true };
      }
    }
    // one option that only acknowledges an instruction ("Please enter your employment and military service above…" over
    // "Thank you", Lyft): the question bank's, never a profile field's (it was read as the veteran question)
    const only = (f.options || []).map(o => String((o && o.text) || o || '').trim()).filter(t => t && !/^(select|choose|please select)\b/i.test(t));
    if (only.length === 1 && /^(thank you|thanks|ok|okay|got it|noted)[.!]?$/i.test(only[0])) return null;
    const c = ctx(f); c.job = page || null;                         // the posting (company, title, office location)
    const ak0 = atsKey(f), ak = ak0 === 'location' && officeChoice(f, c) ? 'preferredLocation' : ak0;
    // (name="org" on a list of organizations is not Lever's current-company box; a <textarea name="cover_letter"> —
    // Workable, Jobvite, Breezy — is the letter's text, not Greenhouse's upload box of that name)
    if (ak && !(f.kind === 'file' && !/resumeFile|coverLetterFile/.test(ak)) && !(f.kind !== 'file' && /^(resumeFile|coverLetterFile)$/.test(ak)) && !(f.kind === 'checkbox' && ENTITY_KEYS.has(ak))) {
      const v = valueForKey(ak, f, profile);
      if (v !== undefined) return { key: ak, value: v, ats: true };
    }
    // ("If there is any additional information you would like to share regarding your upcoming plans or recruiting
    // timelines…" is long, but it asks for your plans, not an essay)
    if (['text', 'textarea', 'contenteditable'].includes(f.kind) && UPCOMING.test(c.L)) { const up = RULES.find(r => r.key === 'upcomingPlans'); const v = up ? up.value(profile || {}, f, c) : null; return { key: 'upcomingPlans', value: (v === undefined || v === '') ? null : v }; }
    if (f.kind === 'textarea' && c.L.length > 140) return null;          // a long multi-part prompt in a big box is an essay
    // "Are you currently enrolled in a university...?" is a yes/no question, not the School field.
    // "If you are currently enrolled…, what is your expected graduation date?" asks for a date, not a yes/no
    const whLater = /\b(if|whether|unless)\b.*\b(what|which|where|when|how (many|much|long))\s+(?:[a-z]+\s+){0,2}?(is|are|was|were|will|would|do|does|did|year|date|'s|time)\b/.test(c.L)   // ("If you are enrolled, what degree are you pursuing?" asks for the degree)
       || /\bif so\b.*\b(what|which|when|where|how)\b/.test(c.L);   // (labels are normalized: no commas or question marks here)
    // "Do you have a preferred name …? If yes, please indicate that name below." in a text box asks for the name itself
    const askFor = TYPED.has(f.kind) && /\bif (yes|so)\b[^?]{0,40}\b(indicate|enter|list|provide|write|share|specify|type)\b/.test(c.L);
    const yesNoQ = !whLater && !askFor && (/^(are|do|does|have|has|had|will|would|is|did|can|could|were|was|shall)\s/.test(c.L) || (/\b(are|do|does|have|has|had|will|would|is|did|can|could|were|was)\s+(you|your|they|anyone|any|there)\b/.test(c.L) && !/^(what|which|where|when|who|how|list|please (list|provide|enter|select|give)|name of|enter)\b/.test(c.L)));   // "How many years … do you have?" asks for a number
    // "Please select your top preferred HRT office location. Return offers will be specific to the office…": a long label
    // over a list whose first sentence is the question — that sentence decides the profile fields it may take
    // ("We have several offices that are open for US Interns. Please select the office(s) you are interested in…", Point72:
    // the question is the second sentence — the first of the opening three that asks is taken)
    const ASKS = t => /\?\s*$/.test(t) || /^(please\s+)?(select|choose|pick|indicate|enter|list|rank|specify|provide|tell us|let us know)\b|^(what|which|where|when|how|who)\b/i.test(t);
    const sents = c.L.length > 140 && (f.options || []).length && ['select', 'custom-select', 'radio', 'buttons'].includes(f.kind) ? String(f.label || '').trim().split(/(?<=[.?!])\s+(?=[A-Z])/) : [];
    const lead = sents.length ? (ASKS(sents[0]) ? sents[0] : (sents.slice(1, 3).find(ASKS) || sents[0])) : '';
    // (only a sentence that asks: "EXPORT CONTROLS - This position requires access to…" is a preamble, not the question)
    const asks = lead && ASKS(lead);
    const cl = asks && lead.length <= 140 && U.normalizeLabel(lead).length < c.L.length ? ctx({ ...f, label: lead, question: '' }) : null;
    if (cl) cl.job = c.job;
    // a statement over Yes / No ("I'm a current student aiming to complete my degree in either Fall 2027 or Spring 2028.",
    // Scale AI) is a yes/no question whatever its wording: never a degree, a name or a date
    const ynOnly = ['select', 'custom-select', 'radio', 'buttons'].includes(f.kind) && (f.options || []).length >= 2 && (f.options || []).map(o => String((o && o.text) || o || '').trim()).filter(t => t && !/^(select|choose|please select|-+|—)/i.test(t)).every(t => /^(yes|no)\b/i.test(t));
    for (const r of RULES) {
      if ((yesNoQ || ynOnly) && ENTITY_KEYS.has(r.key)) continue;
      if (f.kind === 'checkbox' && ENTITY_KEYS.has(r.key)) {             // a tick box never takes a URL / name ("LinkedIn" as a How-did-you-hear option)…
        if (!(f.question && GROUP_KEYS.has(r.key) && GROUP_LABEL_OK[r.key](String(f.label || '')))) continue;
        // …but one box of a group asking for your graduation date, start, major, degree or school is answered by the group's
        // question, never by the box's own label ("May 2029" under "When is your expected graduation date?", Flow Traders)
        const fq = { ...f, label: f.question, name: '', idAttr: '', placeholder: '', autocomplete: '', kind: 'text', options: [] }, cq = ctx(fq);
        let hq = false; try { hq = r.test(fq, cq); } catch (e) { hq = false; }
        if (!hq) continue;
        const box = String(f.label || '').trim(), pr = profile || {};
        if (r.key === 'gradDate' && pr.gradYear && termFits(box, Number(pr.gradYear) * 12 + (U.monthNumber(pr.gradMonth) || 5))) return { key: r.key, value: box };
        if (r.key === 'gpa' && pr.gpa && U.gpaBucket([{ text: box, value: box }], pr.gpa)) return { key: r.key, value: box };
        const gv = r.value(pr, fq, cq);
        return { key: r.key, value: (gv === undefined || gv === '') ? null : gv };
      }
      const cc = c.L.length > 140 && ENTITY_KEYS.has(r.key) ? cl : c;    // a paragraph-long prompt is a question, not a name/address field
      if (!cc) continue;
      let hit = false;
      try { hit = r.test(f, cc); } catch (e) { hit = false; }
      if (!hit) continue;
      // the voluntary questions are lists: a typed box is only one of them when its own label says so — the CC-305
      // form's "Today's date" (name="disabilityDate") is the date, not the disability question (it got "decline")
      if (EEO_KEYS.has(r.key) && TYPED.has(f.kind)) { let own = false; try { own = r.test(f, labelOnly(f)); } catch (e) { own = false; } if (!own) continue; }
      if (someoneElses(r.key, f, c)) return { key: 'someoneElse', value: null, note: 'This asks about someone else (a reference, an emergency contact, a supervisor) or an organisation — not you. Prism leaves it for you; what you answer is remembered.' };
      let v = r.value(profile || {}, f, cc);
      if (typeof v === 'string' && /^(yes|no)$/i.test(v) && INVERTIBLE.has(r.key)) { const w = inverseWording(f.label); if (w.top || w.clause) v = turned(v); }
      return { key: r.key, value: (v === undefined || v === '') ? null : v };
    }
    return null;
  }

  // Learned-answer lookup: learned is {normLabel: {label, value, optionText, kind, mode, ...}}
  // Your answers from earlier applications. Matches the question by its wording (label and the surrounding question),
  // prefers the same site / ATS and the same mode, and only offers an answer the current field can actually take
  // (its option must exist in this dropdown/radio list).
  const STOPW = new Set(['the', 'a', 'an', 'of', 'to', 'you', 'your', 'are', 'do', 'is', 'in', 'for', 'and', 'or', 'with', 'this', 'that', 'please', 'if', 'any', 'have', 'be', 'at', 'on', 'we', 'our', 'us']);
  const toks = s => new Set(String(s || '').split(/[^a-z0-9]+/).filter(t => t.length > 1 && !STOPW.has(t)));
  function jaccard(a, b) { if (!a.size || !b.size) return 0; let n = 0; for (const t of a) if (b.has(t)) n++; return n / (a.size + b.size - n); }
  function questionScore(norm, q, e) {
    const s1 = Math.max(U.similarity(norm, e.normLabel), jaccard(toks(norm), toks(e.normLabel)));
    if (!q && !e.question) return s1;
    const s2 = q && e.question ? Math.max(U.similarity(U.normalizeLabel(q), U.normalizeLabel(e.question)), jaccard(toks(U.normalizeLabel(q)), toks(U.normalizeLabel(e.question)))) : 0;
    return Math.max(s1, (s1 + s2) / 2);
  }
  function fitsOptions(f, e) {
    const opts = (f.options || []).map(o => (typeof o === 'string' ? { text: o, value: o } : o)).filter(o => o.text);
    if (e.blank) return true;
    if (!opts.length || !(f.kind === 'select' || f.kind === 'radio' || f.kind === 'buttons')) return true;
    return !!U.pickOption(opts, e.optionText || e.value, { minScore: 0.8 });
  }
  // An answer you gave on an earlier application, for this question. Entries marked by: 'you' were saved from a field
  // you clicked or typed in yourself (Prism 2.26+), or one you answered in the card or popup; older ones ("verified:
  // false") may be what Prism or the site wrote — the caller lets those fill a question Prism has no answer for, but
  // never replace Prism's own answer. Your own entries are looked at first.
  function learnedDecision(f, learned, mode, where = {}) {
    if (!learned) return null;
    const norm = U.normalizeLabel(f.label);
    if (!norm) return null;
    const q = f.question || f.groupLabel || '';
    const kindOk = e => !e.kind || e.kind === f.kind || ((/select|radio|buttons/.test(e.kind)) && /select|radio|buttons/.test(f.kind)) || (/text|textarea|email|tel|url|number/.test(e.kind) && /text|textarea|email|tel|url|number/.test(f.kind));
    const pick = list => {
      let best = null, bestScore = 0;
      for (const e of list) {
        if (!e || !e.normLabel || !kindOk(e)) continue;
        let sc = e.normLabel === norm ? 1 : questionScore(norm, q, e);
        if (sc < 0.8) continue;
        if (!fitsOptions(f, e)) continue;
        if (where.host && e.host === where.host) sc += 0.03;
        else if (where.ats && e.ats === where.ats) sc += 0.015;
        if (e.mode === mode) sc += 0.01;
        sc += Math.min(0.02, (e.count || 1) * 0.004);                   // answers you gave many times
        sc += Math.min(0.01, Math.max(0, (e.ts || 0) - Date.now() + 90 * 864e5) / (90 * 864e5) * 0.01);   // recent
        if (sc > bestScore) { bestScore = sc; best = e; }
      }
      if (!best || bestScore < 0.82) return null;
      return { key: 'learned', value: best.blank ? '' : (best.optionText || best.value), blank: !!best.blank, source: 'learned', learnedId: best.id, ts: best.ts || 0, score: Math.min(1, bestScore), corrects: best.corrects || '', sameHost: !!(where.host && best.host === where.host), verified: best.by === 'you' };
    };
    const all = Object.values(learned);
    return pick(all.filter(e => e && e.by === 'you')) || pick(all.filter(e => e && e.by !== 'you'));
  }

  // What Prism answers by itself (profile rule, else question bank) to the question a saved answer belongs to: for a
  // list of choices the option it would take. null when it has no answer of its own. Used by Settings → Learned answers
  // to show which older saved answers are no longer used.
  function ownAnswer(e, profile, overrides) {
    const S = globalThis.APStandard;
    const opts = (e.options || []).map((t, i) => ({ text: String(t), value: String(t), index: i })).filter(o => o.text);
    const f = { kind: e.kind || 'text', label: e.label || '', question: e.question || '', groupLabel: e.question || '', name: '', idAttr: '', placeholder: '', options: opts };
    let v = null;
    try { const r = ruleDecision(f, profile || {}); if (r && !r.skip && r.value != null) v = r.value; } catch (err) { /* no rule answer */ }
    if (v == null && S) { try { const sd = S.decide(f, profile || {}, {}, overrides || {}); if (sd && sd.value != null) v = sd.value; } catch (err) { /* no bank answer */ } }
    if (v == null || v === '') return null;
    const list = (Array.isArray(v) ? v : [v]).map(String);
    if (list.some(x => /^__(RESUME|TRANSCRIPT)?_?FILE__$/.test(x))) return null;
    const real = list.filter(x => x !== '__DECLINE__');
    let text = real[0] || '';
    if (f.kind === 'checkbox') { const yn = U.yesNo(real[0]); text = yn || (real.some(x => U.normalizeLabel(x) === U.normalizeLabel(f.label)) ? 'yes' : 'no'); }
    else if (opts.length) { const o = (real.length ? U.pickOptionAny(opts, real) : null) || (list.includes('__DECLINE__') ? U.pickDecline(opts) : null); if (o) text = o.text; }
    else if (!real.length) text = 'Prefer not to say';
    return { value: v, text: String(text) };
  }
  // Is a saved answer the same as that?
  function sameAnswer(e, own) {
    if (!e || !own) return false;
    const mine = String(e.optionText || e.value || ''), n = x => String(x).toLowerCase().replace(/[^a-z0-9+#]+/g, ' ').trim();
    if (e.blank) return false;
    if (n(mine) === n(own.text)) return true;
    const d = x => String(x).replace(/\D/g, '');
    if (/tel|text/.test(e.kind || '') && d(mine).length >= 7 && (d(mine) === d(own.text) || d(mine).endsWith(d(own.text)) || d(own.text).endsWith(d(mine)))) return true;   // a phone number written another way
    return (Array.isArray(own.value) ? own.value : [own.value]).some(x => n(x) === n(mine));
  }

  // Compact profile for prompts (no files, trimmed text).
  function profileForPrompt(p, { resumeChars = 6000 } = {}) {
    const out = {};
    for (const [k, v] of Object.entries(p || {})) {
      if (k === 'resumeFile' || k === 'transcriptFile' || k === 'coverLetterFile' || k === 'transcriptText') continue;
      if (v == null || v === '') continue;
      if (k === 'resumeText') out[k] = String(v).slice(0, resumeChars);
      else out[k] = v;
    }
    return out;
  }

  globalThis.APMapper = { RULES, ATS_IDS, atsKey, valueForKey, ruleDecision, learnedDecision, isEssayField, isSensitive, profileForPrompt, ctx, skillAsked, hasSkill, skillYears, rankOf, ownAnswer, sameAnswer, foreignSection, eligibility };
})();
