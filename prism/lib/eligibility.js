/* ApplyPilot eligibility check: reads a job posting and decides whether YOU can apply, before Autopilot opens it.
   Checks work authorization (you need sponsorship, you are not a U.S. citizen), graduation-year / class-year windows
   (you graduate May 2029: a rising junior in summer 2027), and degree level. Classic script: globalThis.APElig. */
(function () {
  const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12, spring: 5, summer: 8, fall: 12, autumn: 12, winter: 12 };
  function htmlToText(html) {
    return String(html || '')
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
      .replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, ' ').replace(/<br\s*\/?>|<\/(p|li|div|h\d|tr)>/gi, '\n').replace(/<[^>]+>/g, ' ')
      .replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
  }
  const NO_SPONSOR = [
    /\b(not|unable to|cannot|can ?not|can't|won't|will not|do(es)? not|are not able to|is not able to)\s+(be able to\s+)?(offer|provide|support|sponsor|consider)\b[^.\n]{0,80}\b(sponsor\w*|visa|immigration|h-?1b|work authori[sz]ation)/i,
    /\bwithout (the need for |requiring |needing )?(current or future |now or in the future )?(visa |employment |immigration |work )?sponsorship\b/i,
    /\bno (visa |immigration )?sponsorship\b/i,
    /\bauthori[sz]ed to work (for any (u\.?\s?s\.? )?employer,? |in the (united states|u\.?\s?s\.?),? )?(both )?now and in the future\b/i,
    /\bnot (be )?eligible for (employer |company |any )?(visa |immigration |employment )?sponsorship\b/i,
    /\bwithout (the )?need (for|of) (an? )?(employer|company|visa|immigration)?\s*sponsorship\b/i,
    /\brequir\w* (current or )?(future )?(visa |employer |employment |immigration )?sponsorship[^.\n]{0,120}\b(are|is|will be) not eligible\b/i,
    /\b(we|the company|this (role|position)) (do(es)?|will) not (currently )?(offer|provide|sponsor)\b/i,
    /\bsponsorship (is |will )?not (be )?(available|offered|provided)\b/i,
    /\bmust be (a )?u\.?\s?s\.? citizens?\b/i, /\bu\.?\s?s\.? citizenship (is )?(required|needed)\b/i, /\brequires? (u\.?\s?s\.? )?citizenship\b/i,
    /\b(active |current |ability to obtain (a )?)?(security|government) clearance\b/i, /\bclearance eligibility\b/i,
    /\bwork authori[sz]ation:?\s*(u\.?\s?s\.?|united states) citizen/i,
    /\b(u\.?\s?s\.? citizens?|green card holders?|permanent residents?) only\b/i,
    /\bonly (u\.?\s?s\.? citizens|citizens and permanent residents)\b/i,
    /\bitar\b|\bexport control\w*\b.{0,80}\bu\.?\s?s\.? person/i,
    /\bunrestricted (work |employment )?authori[sz]ation\b/i,
    /\b(u\.?\s?s\.? citizenship|permanent residen(cy|t status)|green card)\b[^.\n]{0,40}\b(is |are )?(required|mandatory|necessary)\b/i,
    /\brequire[sd]? (u\.?\s?s\.? )?(citizenship|permanent residen(cy|t))\b/i,
    /\b(must|should|do|does|will|can) not (require|need)\b[^.\n]{0,60}\bsponsorship\b/i,
    /\bnot (require|need)\b[^.\n]{0,80}\b(opt|cpt)\b/i,
    /\bnot (intend|plan|able) to (hire|employ|sponsor)\b[^.\n]{0,160}\bsponsor/i,
    /\bpermanent (work |employment )?authori[sz]ation\b/i,                                            // Citizens: "permanent authorization to work in the United States"
    /(^|\n)\s*[-•*·]?\s*(u\.?\s?s\.? )?citizens?(hip)? (or|and|\/) (u\.?\s?s\.? )?(permanent residents?|green card holders?)( (status|only|required))?\.?\s*(\n|$)/i   // Solomon Partners: a bare "U.S. citizen or permanent resident" bullet
  ];
  // a rule about another visa type (J-1 only, H-1B conversion only) is not about an F-1 student on CPT
  const OTHER_VISA = /\bj-?1\b|\bh-?2b\b|\btn\b|\be-?3\b/i;
  const CPT_OK = /\b(f-?1 (visa )?(students? |holders? )?(are|is|will be) (eligible|welcome|considered|accepted)|cpt (is |will be )?(accepted|welcome|available|supported|sponsored)|(accept|support|welcome)s? (students? (on|using) )?(cpt|curricular practical training)|using curricular practical training)\b/i;
  const SOPH_OK = /\b(sophomores?|second[- ]year (students?|undergrad\w*)|rising juniors?|freshm[ae]n and sophomores?|first[- ] and second[- ]year|(first|1st)[- ](or|and)[- ](second|2nd)[- ]years?|all (class )?years|any (class )?year|underclass(men|students))\b/i;
  const UPPER_ONLY = /\b(rising seniors?|final[- ]year (students?|undergrad\w*)|penultimate[- ]year|graduating seniors?|recent graduates?|new grads?|graduated (in|between)|(current|currently a|be a|must be a|only) (juniors?|third[- ]years?)( students?)? (or|and) (seniors?|fourth[- ]years?)|(third|3rd) (or|and) (fourth|4th)[- ]years?( students?)? only|juniors? (and|or) seniors? only|(third|3rd|final|fourth|4th)[- ]year of (a|an|their) (four|4|five|5)[- ]year|in (their|your) (third|fourth|final|last) year\b|(one|1) year (remaining|left)\b|approximately (one|1) year)\b/i;
  const GRAD_ONLY = /\b(ph\.?\s?d|doctoral|mba|master['’]?s) (students?|candidates?|program)\b.{0,40}\b(only|required)\b|\b(currently )?(enrolled|pursuing) (in )?(a )?(ph\.?\s?d|doctoral|mba|master['’]?s)\b/i;

  function ym(y, mWord) { return +y * 12 + (MONTHS[String(mWord || '').toLowerCase().slice(0, 4).replace(/[^a-z]/g, '')] || MONTHS[String(mWord || '').toLowerCase().slice(0, 3)] || 0); }
  // Sentences about graduation dates → is your graduation inside what they ask for?
  function gradCheck(text, gradYear, gradMonth) {
    const mine = gradYear * 12 + (MONTHS[String(gradMonth || 'may').toLowerCase().slice(0, 3)] || 5);
    const sents = text.split(/(?<=[.;!?\n])\s+/).filter(s => /\b(graduat\w*|class of|degree completion|complet\w* (your|their|a) degree|expected to (graduate|complete))\b/i.test(s) && /\b20\d\d\b/.test(s)).slice(0, 8);
    let ok = false, bad = null; const soft = [];
    for (const s of sents) {
      const parts = [...s.matchAll(/\b(?:(jan\w*|feb\w*|mar\w*|apr\w*|may|jun\w*|jul\w*|aug\w*|sep\w*|oct\w*|nov\w*|dec\w*|spring|summer|fall|autumn|winter)\s+)?(20[2-3]\d)\b/gi)].map(m => ({ y: +m[2], m: m[1] || '' }));
      if (!parts.length) continue;
      const years = parts.map(p => p.y);
      if (years.includes(gradYear)) { ok = true; continue; }
      if (/\b(preferred|preferably|ideally|a plus|is a bonus)\b/i.test(s)) { soft.push(s.trim().slice(0, 120)); continue; }   // a preference, not a rule
      const range = /\b(between|from|through|to|and|–|-|or later|or earlier|no later than|by|before|after)\b/i.test(s);
      if (parts.length >= 2 && range) {
        const lo = Math.min(...parts.map(p => ym(p.y, p.m) || p.y * 12 + 1)), hi = Math.max(...parts.map(p => (p.m ? ym(p.y, p.m) : p.y * 12 + 12)));
        if (mine >= lo && mine <= hi) ok = true; else bad = bad || `They want graduation between ${parts[0].m ? parts[0].m + ' ' : ''}${parts[0].y} and ${parts[parts.length - 1].m ? parts[parts.length - 1].m + ' ' : ''}${parts[parts.length - 1].y}; you graduate ${gradMonth || 'May'} ${gradYear}.`;
      } else if (/\b(or later|or after|after|no earlier than)\b/i.test(s) && Math.max(...years) <= gradYear) ok = true;
      else if (/\b(or earlier|by|before|no later than)\b/i.test(s) && Math.min(...years) >= gradYear) ok = true;
      else if (!years.some(y => y >= gradYear)) bad = bad || `They want graduation in ${[...new Set(years)].join('/')}; you graduate ${gradYear}.`;
      else if (years.every(y => y !== gradYear) && years.every(y => y > gradYear)) bad = bad || `They want graduation in ${[...new Set(years)].join('/')}; you graduate ${gradYear}.`;
    }
    return { ok, bad, soft };
  }

  // "Preferred: currently in your penultimate year" is a wish, not a rule. A sentence is soft when it says so itself
  // or when the nearest heading above it is "Preferred / Nice to have / Bonus" rather than "Minimum / Required".
  const SOFT_WORDS = /\b(preferred|preferably|ideally|nice[- ]to[- ]have|a plus|is a bonus|bonus points|desired|would be great|not required)\b/i;
  function sentenceAt(text, idx, len) {
    const from = Math.max(0, idx - 220), to = Math.min(text.length, idx + len + 220);
    const needle = text.slice(idx, idx + len);
    return text.slice(from, to).split(/(?<=[.;!?\n])\s+/).find(x => x.includes(needle)) || needle;
  }
  function softContext(text, idx) {
    const back = text.slice(Math.max(0, idx - 900), idx);
    const lines = back.split('\n'); lines.pop();                 // the last piece is the sentence itself, not a heading
    for (let i = lines.length - 1; i >= 0; i--) {               // nearest heading-like line wins
      lines[i] = lines[i].trim(); if (!lines[i]) continue;
      const l = lines[i]; if (l.length > 70) continue;
      if (/^(minimum|basic|required|requirements?|must[- ]haves?|qualifications?|what you('ll)? need|you (have|are|bring)|eligibility|who (can|should) apply)\b/i.test(l) || /\b(minimum|basic|required) (qualifications?|requirements?)\b/i.test(l)) return false;
      if (/^(preferred|nice[- ]to[- ]have|bonus|plus(es)?|desired|ideally|it('s| is) a plus|great if|even better)\b/i.test(l) || /\b(preferred|desired|nice[- ]to[- ]have|bonus) (qualifications?|skills?|experience)\b/i.test(l)) return true;
    }
    return false;
  }
  // first match of re that is a real rule; soft matches (preferences) are returned separately
  function hardMatch(re, text) {
    const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
    const soft = []; let m;
    while ((m = g.exec(text))) {
      const sent = sentenceAt(text, m.index, m[0].length);
      if (SOFT_WORDS.test(sent) || softContext(text, m.index)) { soft.push(sent.trim().slice(0, 140)); if (soft.length > 3) break; continue; }
      return { m, sent, soft };
    }
    return { m: null, sent: '', soft };
  }

  // "Summer 2026 Software Engineering Internship" in November 2026 is over. Returns the past term named in the string
  // when every term it names is in the past (a company history line about "our Summer 2026 cohort" next to a 2027
  // role does not count because 2027 is named too).
  const TERM_END = { spring: 6, summer: 9, fall: 12, autumn: 12, winter: 3 };
  function pastTerm(str, now) {
    const d = now || new Date(); const cur = d.getFullYear() * 12 + d.getMonth() + 1;
    const found = [...String(str || '').matchAll(/\b(spring|summer|fall|autumn|winter)[\s_-]*(20\d\d)\b|\b(20\d\d)[\s_-]*(spring|summer|fall|autumn|winter)\b/gi)].map(m => ({ season: (m[1] || m[4]).toLowerCase(), year: +(m[2] || m[3]) }));
    if (!found.length) return '';
    const end = t => t.year * 12 + TERM_END[t.season];
    if (found.some(t => end(t) >= cur)) return '';
    const t = found[0]; return `${t.season[0].toUpperCase() + t.season.slice(1)} ${t.year}`;
  }

  // the summer a role is for: "Summer 2028" / "2028 Summer Analyst" in its title, else in its text, else your term
  function summerYear(title, text, p) {
    const top = s => { const ys = [...String(s || '').matchAll(/\bsummer[\s_-]*(20\d\d)\b|\b(20\d\d)[\s_-]*summer\b/gi)].map(m => +(m[1] || m[2])); return ys.length ? Math.max(...ys) : 0; };
    return top(title) || top(text) || top(p && p.targetTerm) || 0;
  }

  function check(rawText, profile, job) {
    const p = profile || {}, j = job || {};
    const text = htmlToText(rawText).slice(0, 30000);
    const title = String(j.title || '');
    const reasons = [], notes = [];
    // the posting's own term: its header, and sentences that define it ("This Summer 2026 internship…", "Fall 2026 Co-op
    // Program") — not a passing mention of last year's cohort deep in the description
    const termLines = [text.slice(0, 400)].concat(text.match(/[^.\n]{0,60}\b(?:summer|spring|fall|autumn|winter)[\s_-]*20\d\d[\s_-]*(?:intern(?:ship)?s?|co-?op|program(?:me)?|analyst|associate)\b[^.\n]{0,60}|[^.\n]{0,60}\b20\d\d[\s_-]*(?:summer|spring|fall|autumn|winter)[\s_-]*(?:intern(?:ship)?s?|co-?op|program(?:me)?|analyst|associate)\b[^.\n]{0,60}/gi) || []).join(' \n ');
    const stale = pastTerm(`${title} ${String(j.url || '').replace(/[-_]/g, ' ')}`) || pastTerm(termLines);
    if (stale) reasons.push(`Posting is for ${stale} — that term is over.`);
    const needSponsor = /^y/i.test(String(p.needSponsorship || '')) || /f-?1|j-?1|h-?1b|opt|cpt/i.test(String(p.visaType || ''));
    if (needSponsor) {
      if (/does not offer|citizenship/i.test(String(j.sponsorship || ''))) reasons.push(`Posting is marked "${j.sponsorship}".`);
      const onF1 = /f-?1/i.test(String(p.visaType || '')) || !p.visaType;
      for (const re of NO_SPONSOR) {
        const m = text.match(re); if (!m) continue;
        const sent = (text.slice(Math.max(0, m.index - 160), m.index + m[0].length + 160).split(/(?<=[.;!?\n])\s+/).find(x => x.includes(m[0])) || m[0]);
        if (onF1 && OTHER_VISA.test(sent) && !/\bf-?1\b|\bopt\b|\bcpt\b|\bh-?1b\b/i.test(sent)) continue;   // "does not support J-1 visas" does not concern an F-1 student
        reasons.push(`Posting says: "${m[0].trim().slice(0, 120)}".`); break;
      }
      if (!reasons.length && CPT_OK.test(text)) notes.push('Posting accepts F-1 students on CPT.');
    }
    if ((globalThis.APJobs && globalThis.APJobs.gradTitle) ? globalThis.APJobs.gradTitle(title) : (/\b(ph\.?\s?d|doctoral|mba|master['’]?s)\b/i.test(title) && !/\b(bachelor|undergrad)/i.test(title))) reasons.push(`Title is for graduate students (${title}).`);
    else if (!/\b(bachelor['’]?s|undergraduate|b\.?s\.?|b\.?a\.?)\b/i.test(text)) { const gm = hardMatch(GRAD_ONLY, text); if (gm.m) reasons.push('Posting is for graduate students only.'); else if (gm.soft.length) notes.push(`They prefer: "${gm.soft[0]}" — you can still apply.`); }
    const gy = parseInt(p.gradYear, 10);
    let classOk = false;
    if (gy) {
      const g = gradCheck(text, gy, p.gradMonth);
      if (g.bad && !g.ok) reasons.push(g.bad);
      if (g.ok) { classOk = true; notes.push(`Your ${gy} graduation fits their window.`); }
      if (g.soft && g.soft.length) notes.push(`They prefer: "${g.soft[0]}" — you can still apply.`);
    }
    const up = UPPER_ONLY.test(title) ? { m: true, soft: [] } : hardMatch(UPPER_ONLY, text);
    // summer 2028 for a May 2029 graduate is the last summer before graduating: a role for rising seniors fits
    const sy = summerYear(title, text, p), lastSummer = gy ? (MONTHS[String(p.gradMonth || 'may').toLowerCase().slice(0, 3)] || 5) >= 9 ? gy : gy - 1 : 0;
    if (SOPH_OK.test(text) || SOPH_OK.test(title)) { classOk = true; notes.push('Open to sophomores / rising juniors.'); }
    else if (sy && sy === lastSummer && (UPPER_ONLY.test(title) || up.m)) { classOk = true; notes.push(`Open to rising seniors — you are one in summer ${sy}.`); }
    else if (UPPER_ONLY.test(title) || (up.m && !classOk && (!/\bjuniors?\b|\bundergraduate students\b/i.test(text) || /\b(current|currently a|be a|must be a|only) (juniors?|third[- ]years?)( students?)? (or|and) (seniors?|fourth[- ]years?)|(third|3rd) (or|and) (fourth|4th)[- ]years?( students?)? only|juniors? (and|or) seniors? only\b/i.test(text)))) reasons.push('Aimed at juniors and seniors / final-year students.');
    if (!reasons.length && up.soft && up.soft.length) notes.push(`They prefer: "${up.soft[0]}" — you can still apply.`);
    if (/\bnew grad|full[- ]time|entry[- ]level\b/i.test(title) && !/intern|co-?op|summer|program|insight|fellow/i.test(title)) reasons.push('Not an internship (full-time role).');
    const verdict = reasons.length ? 'ineligible' : (classOk ? 'eligible' : 'unclear');
    if (verdict === 'unclear') notes.push('No class-year or graduation rule found — check before submitting.');
    return { verdict, reasons, notes, chars: text.length };
  }
  // Is the job somewhere you can do it (a U.S. location or remote)? Simplify lists "City, ST", "Remote in USA", "London, UK"…
  const US_STATES = /,\s*(AL|AK|AZ|AR|CA|CO|CT|DE|DC|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY)\b/i;   // "Carlsbad, Ca" too
  const US_STATE_NAMES = /^(alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|florida|georgia|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|new hampshire|new jersey|new mexico|new york|north carolina|north dakota|ohio|oklahoma|oregon|pennsylvania|rhode island|south carolina|south dakota|tennessee|texas|utah|vermont|virginia|washington|west virginia|wisconsin|wyoming|puerto rico|district of columbia)(,? (usa?|united states))?$/i;
  const US_AREAS = /\b(south sf|south san francisco|east bay|south bay|north bay|peninsula|tri-?valley|research triangle|rtp|twin cities|dmv area|northern virginia|nova|philly|silicon valley|greater (boston|new york|seattle|chicago|los angeles|philadelphia|atlanta|denver|austin|houston|dallas|phoenix|san diego|washington) area|us remote|remote \(us\)|remote - us|usa remote|anywhere in the us)\b/i;
  function usLocation(locs) {
    const list = (Array.isArray(locs) ? locs : [locs]).map(x => String(x || '')).filter(Boolean);
    if (!list.length) return true;                                              // unknown: let the posting decide
    return list.some(l => US_STATES.test(l) || US_STATE_NAMES.test(l.trim()) || US_AREAS.test(l) || /\b(united states|usa|u\.s\.|remote in (the )?us|new york|nyc|boston|chicago|san francisco|seattle|austin|miami|bay area|silicon valley|washington,? d\.?c\.?|los angeles|san diego|san jose|denver|atlanta|dallas|houston|philadelphia|pittsburgh|detroit|minneapolis|phoenix|portland|raleigh|durham|charlotte|nashville|salt lake|las vegas|st\.? louis|kansas city|columbus|cincinnati|cleveland|baltimore|richmond|orlando|tampa|jacksonville|sunnyvale|mountain view|palo alto|menlo park|redwood city|cupertino|santa clara|fremont|oakland|berkeley|irvine|pasadena|cambridge|somerville|jersey city|hoboken|stamford|greenwich|arlington|reston|mclean|bellevue|redmond|kirkland)\b/i.test(l) || /^(sf|la|dc|nyc|remote)$/i.test(l.trim()) || /^(sf|la|dc|nyc)\s*\//i.test(l.trim()));
  }
  // ---- application deadlines. "Application deadline: November 15, 2026", "apply by 11/15", "Applications close on
  // 15 November", "accepted until Dec. 1st at 11:59 PM ET", "Job Posting End Date: 2026-11-20" → { ts, date, text };
  // "reviewed on a rolling basis" / "until the position is filled" → rolling. Only dates next to deadline words count
  // (never a start date, program dates or a graduation window). A date without a year is the next one to come.
  const MON3 = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
  const MONTH_RE = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?';
  const DL_KEY = /(application deadline|deadline (?:to apply|for applications?|for applying|for submission)|\bdeadline\b(?=\s*(?::|\(|is\b|of\b|for\b|to\b|on\b|by\b|date\b)|\s+[-–—]\s|\s+(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|\d))|apply (?:by|before|no later than)|applications? (?:are |is |must be )?(?:due|submitted by|received by)|applications? (?:will )?(?:close|closes|closing)|application (?:window|period) (?:will )?(?:close|closes|ends?)|applications? (?:will be )?(?:accepted|reviewed|considered|open) (?:until|through|thru|till|up to)|accepting applications (?:until|through|till)|submit (?:[\w’']+ ){0,3}?(?:by|no later than|before|prior to)|(?:expected |anticipated |estimated )?(?:close|closing) date|closes on|(?:job )?posting (?:will )?(?:close|closes|end|ends|expire|expires)|posting end date|end date for (?:this )?posting|no later than|deadline (?:has been |was |is )?extended (?:to|until|through)|last (?:day|date) to (?:apply|submit)|application (?:window|period|dates?)\s*(?::|is\b|runs\b|will run\b|-|–)|applications? (?:will be |are )?(?:accepted|open) from)/gi;
  // "Application window: October 1 – November 15", "applications accepted from Oct 1 through Nov 15": the end of the range
  const ROLLING = /\b(rolling basis|on a rolling|reviewed (?:on a )?rolling|rolling (?:review|admissions?|applications?|deadline)|until (?:the |all )?(?:position|role|positions|roles|spots?|seats?) (?:is |are |has been |have been )?(?:filled|closed)|apply early|encourage(?:d)? (?:you |candidates |applicants |students )?to apply (?:early|as soon as possible|soon)|early applications? (?:are |is )?(?:encouraged|recommended))\b/i;
  function dayEnd(y, m, d) { const t = new Date(y, m, d, 23, 59, 0, 0); return t.getFullYear() === y && t.getMonth() === m && t.getDate() === d ? t : null; }
  function withYear(m, d, y, now) {
    if (y) return dayEnd(y < 100 ? 2000 + y : y, m, d);
    const n = new Date(now); let t = dayEnd(n.getFullYear(), m, d);
    if (t && t.getTime() < now - 45 * 864e5) t = dayEnd(n.getFullYear() + 1, m, d);        // "March 1" in November is next March
    return t;
  }
  function datesIn(s, now) {
    const out = [], M = new RegExp(MONTH_RE, 'i').source;
    const push = (t, i) => { if (t) out.push({ t, i }); };
    let m;
    const reMD = new RegExp(`(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day,?\\s+)?${M}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(20\\d\\d)\\b)?`, 'gi');
    while ((m = reMD.exec(s))) push(withYear(MON3[m[1].slice(0, 3).toLowerCase()], +m[2], m[3] ? +m[3] : 0, now), m.index);
    const reDM = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?[\\s-]+(?:of\\s+)?${M}(?:[\\s,-]+(20\\d\\d)\\b)?`, 'gi');
    while ((m = reDM.exec(s))) push(withYear(MON3[m[2].slice(0, 3).toLowerCase()], +m[1], m[3] ? +m[3] : 0, now), m.index);
    const reISO = /\b(20\d\d)-(\d{1,2})-(\d{1,2})\b/g;
    while ((m = reISO.exec(s))) push(dayEnd(+m[1], +m[2] - 1, +m[3]), m.index);
    const reNum = /\b(\d{1,2})[/.](\d{1,2})(?:[/.](\d{4}|\d{2}))?\b(?!\s*(?:%|am|pm|a\.m|p\.m|hours?|hrs?))/gi;
    while ((m = reNum.exec(s))) {
      const a = +m[1], b = +m[2], y = m[3] ? +m[3] : 0;
      if (!m[3] && !/[/]/.test(m[0])) continue;                                          // "4.0" is a GPA, not a date
      const [mm, dd] = a > 12 ? [b, a] : [a, b];                                          // 30/11/2026 is 30 November
      if (mm < 1 || mm > 12 || dd < 1 || dd > 31) continue;
      push(withYear(mm - 1, dd, y, now), m.index);
    }
    return out.sort((x, y) => x.i - y.i);
  }
  function deadline(raw, now) {
    now = now || Date.now();
    const text = htmlToText(raw).slice(0, 40000);
    if (!text) return null;
    const found = [];
    DL_KEY.lastIndex = 0; let k;
    while ((k = DL_KEY.exec(text))) {
      const after = text.slice(k.index + k[0].length, k.index + k[0].length + 140).split(/\n|(?<=[a-z0-9)])\.\s+(?=[A-Z])/)[0];
      const ds = datesIn(after, now), d = /window|period|dates?\b|from$/i.test(k[0].trim()) ? ds[ds.length - 1] : ds[0];
      if (d) found.push({ ts: d.t.getTime(), text: text.slice(Math.max(0, k.index - 20), k.index + k[0].length + Math.min(after.length, 90)).replace(/\s+/g, ' ').trim() });
    }
    const rolling = ROLLING.test(text);
    if (!found.length) return rolling ? { rolling: true } : null;
    const soon = found.filter(f => f.ts >= now - 864e5).sort((a, b) => a.ts - b.ts)[0];
    const pick = soon || found.sort((a, b) => b.ts - a.ts)[0];
    const d = new Date(pick.ts);
    return { ts: pick.ts, date: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, text: pick.text.slice(0, 160), rolling };
  }
  globalThis.APElig = { check, htmlToText, gradCheck, usLocation, pastTerm, deadline };
})();
