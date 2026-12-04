/* ApplyPilot cover-letter templates (per mode) and renderer. Classic script: globalThis.APCover.
   Placeholders: {{company}} {{role}} {{date}} {{name}}. Company and role come from the application page. */
(function () {
  // The built-in letters belong to the bundled profile (its owner's facts, phone and e-mail), so they sit between the
  // personal markers below: tools/build.mjs leaves those lines out of the store package, where TECH and FINANCE stay
  // empty and builtInFor is false for everyone — a new user writes a letter of their own (Settings → Resumes & modes)
  // or has the AI write one from their resume.
  // Every fact about you in these templates comes from that mode's resume (data/seed.json → resumeText).
  // test/unit/coverletters.test.js fails if a number or name appears that the resume doesn't contain.
  let TECH = '', FINANCE = '', OWNER = null;

  function todayLong() {
    return new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
  }

  // Normalize a scraped job title into "X Internship, Summer 2027"-style line.
  function roleLine(ctx, profile) {
    const term = ((profile && profile.targetTerm) || 'Summer 2028').trim();          // e.g. "Summer 2027"
    let r = (globalThis.APUtil && globalThis.APUtil.cleanRole ? globalThis.APUtil.cleanRole(ctx && ctx.jobTitle) : (ctx && ctx.jobTitle || '')).replace(/\s+\|\s+.*$/, '').replace(/\s+at\s+[A-Z][^|]*$/, '').replace(/\s*[-–—]\s*(apply now|job details|careers?)$/i, '').replace(/\s+/g, ' ').trim();
    if (!r) return `${term} Internship`;
    const hasYear = /\b20\d\d\b/.test(r);
    const hasSeason = /\b(summer|fall|autumn|winter|spring|off-?cycle)\b/i.test(r);
    if (hasYear || hasSeason) return r;                       // already dated ("Summer Analyst", "2027 Internship") — never add the term again
    if (/\bintern(ship)?\b|\bco-?op\b/i.test(r)) return `${r}, ${term}`;
    return r;
  }

  // a web address or a job board is never the company a letter is addressed to ("Dear job-boards.greenhouse.io Hiring Team")
  function companyFor(c) {
    const t = String(c || '').replace(/\s+/g, ' ').trim();
    if (!t || /^https?:/i.test(t) || /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(t) || /^(greenhouse|lever|workday|ashby|smartrecruiters|icims|workable|linkedin|indeed|handshake|simplify|careers?|jobs?)$/i.test(t)) return '';
    return t;
  }
  function render(template, { company, role, name, date } = {}) {
    return String(template || '')
      .replace(/\{\{\s*company\s*\}\}/g, companyFor(company) || 'your team')
      .replace(/\{\{\s*role\s*\}\}/g, role || 'Internship')
      .replace(/\{\{\s*name\s*\}\}/g, name || '')
      .replace(/\{\{\s*date\s*\}\}/g, date || todayLong())
      .replace(/Dear your team Hiring Team/g, 'Dear Hiring Team')
      .replace(/at your team\b/g, 'with your team')
      .replace(/to your team is/g, 'to your team is');
  }

  // Body-only version for textareas (drops the letterhead block).
  function renderBody(template, vars) {
    const full = render(template, vars);
    const i = full.indexOf('Dear ');
    return i >= 0 ? full.slice(i) : full;
  }

  function builtInFor(profile) {
    return !!OWNER && OWNER.is(profile || {});
  }
  function forMode(profile, mode, ctx) {
    if (!(profile && profile.coverLetter) && !builtInFor(profile)) return null;
    const tpl = (profile && profile.coverLetter) || (mode === 'finance' ? FINANCE : TECH);
    const name = [profile && profile.firstName, profile && profile.lastName].filter(Boolean).join(' ') || (builtInFor(profile) ? OWNER.name : '');
    const vars = { company: ctx && ctx.company, role: roleLine(ctx, profile), name };
    return { full: render(tpl, vars), body: renderBody(tpl, vars), vars };
  }

  globalThis.APCover = { TECH, FINANCE, render, renderBody, forMode, roleLine, builtInFor };
})();
