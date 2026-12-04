/* ApplyPilot on-page assistant (like Simplify): runs on every page, quietly checks whether it is a job
   application, and if so shows a small glass card at the top right with "Autofill this page".
   Detection is local: it only reads the page's form structure. Nothing is filled until you click. */
(function () {
  const aliveRt = () => { try { return !!(chrome && chrome.runtime && chrome.runtime.id); } catch (e) { return false; } };
  if (window.__applyPilotPanel && window.__applyPilotPanel.alive && window.__applyPilotPanel.alive()) return;
  // after an update, the old card belongs to a dead copy of the extension: remove it
  try { document.querySelectorAll('[data-applypilot-ui]').forEach(h => h.remove()); } catch (e) { /* ignore */ }
  // (detect: the background asks a frame whether it is an application form of its own before it fills it, background.js
  // fillFrames; this object lives in Prism's own world, which the page cannot reach)
  window.__applyPilotPanel = { alive: aliveRt, detect: () => detect() };
  const U = globalThis.APUtil, M = globalThis.APMapper, K = globalThis.APKeywords;
  if (!U || !M || typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.id) return;
  const isTop = window.top === window;
  // A newer Prism copied into its folder, not running yet: asked when the page loads and whenever you come back to the
  // tab (kept outside the card's saved state, which is restored per page).
  let updVersion = '';
  const askUpdate = () => send({ type: 'update.check' }).then(u => { const v = u.ok && u.result && u.result.newer ? String(u.result.installed) : ''; if (v !== updVersion) { updVersion = v; try { render(true); } catch (e) { /* the card is not up yet: its first render shows it */ } } });
  setTimeout(askUpdate, 1200);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) askUpdate(); });
  const send = msg => new Promise(res => { try { chrome.runtime.sendMessage(msg, r => { void chrome.runtime.lastError; res(r || {}); }); } catch (e) { res({}); } });
  // This tab's autofill session as the background keeps it: { flow, filledAt, submittedAt } (panel.state, then op 'flow').
  // It used to live in the page's own sessionStorage, where any page could forge it and have Prism fill by itself.
  let flowCache = null;

  // ------------------------------------------------------------------ detection
  const ATS = /(greenhouse\.io|lever\.co|myworkdayjobs\.com|myworkday\.com|workday\.com|ashbyhq\.com|smartrecruiters\.com|icims\.com|workable\.com|bamboohr\.com|taleo\.net|successfactors\.(com|eu)|jobvite\.com|tal\.net|avature\.net|eightfold\.ai|oraclecloud\.com|ultipro\.com|paylocity\.com|dayforcehcm\.com|recruitee\.com|rippling\.com|breezy\.hr|applytojob\.com|jazz\.co|teamtailor\.com|pinpointhq\.com|gem\.com|simplify\.jobs|handshake|symplicity\.com|joinhandshake\.com|linkedin\.com\/jobs|indeed\.com|wellfound\.com|ycombinator\.com\/companies|google\.com\/about\/careers)/i;
  const JOBWORDS = /\b(apply|application|applicant|candidate|resume|résumé|curriculum vitae|\bcv\b|cover letter|job|career|internship|position|requisition|hiring|analyst|summer|graduate program|early careers?)\b/i;
  const CORE = new Set(['firstName', 'lastName', 'fullName', 'email', 'phone', 'resumeFile', 'linkedin', 'school', 'degree', 'major', 'gradDate', 'workAuthorized', 'sponsorship', 'address1', 'city', 'country', 'location', 'currentCompany', 'currentTitle', 'gpa', 'hearAbout', 'coverLetterFile', 'website', 'github', 'gender', 'ethnicity', 'veteran', 'disability', 'hispanic', 'over18', 'relocate', 'availableStart']);
  const SKIP_HOSTS = /(^|\.)(google\.com|youtube\.com|facebook\.com|instagram\.com|twitter\.com|x\.com|amazon\.|paypal\.com|chase\.com|bankofamerica\.com\/(login|online)|claude\.ai|anthropic\.com|chatgpt\.com|openai\.com)$/i;
  // big non-job sites: never watched for changes (YouTube's player clock, Gmail…), only checked once on load
  const GFORMS = /^https:\/\/docs\.google\.com\/forms\//i;          // Google Forms applications: detected like any other form
  const skipHost = SKIP_HOSTS.test(location.hostname) && !ATS.test(location.href) && !GFORMS.test(location.href);

  // Fields in the page and in open shadow roots (web-component forms: SmartRecruiters spl-*, SAP SuccessFactors ui5-*).
  const FIELD_SEL = 'input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=password]),select,textarea,[role="combobox"],button[aria-haspopup="listbox"],[role="radiogroup"]';   // a radiogroup of div[role=radio] choices is a question too
  function deepFields() {
    const out = Array.from(document.querySelectorAll(FIELD_SEL));
    const roots = []; const walk = r => { for (const el of r.querySelectorAll('*')) if (el.shadowRoot) { roots.push(el.shadowRoot); if (roots.length < 400) walk(el.shadowRoot); } };
    try { walk(document); } catch (e) { /* ignore */ }
    for (const r of roots) out.push(...r.querySelectorAll(FIELD_SEL));
    return out;
  }
  // Re-check after the page changes: 900 ms after it settles, but no later than 3 s after the first change, so a page
  // that never stops changing still gets checked. Background churn (a live-chat clock, a rotating banner — see
  // APUtil.isChurn) doesn't count as a change at all.
  // After ApplyPilot is updated or reloaded, this copy is orphaned (chrome.runtime is gone) while the page stays open and
  // the new copy starts its own card. Without stopping, the old copy kept watching the page and re-created its dead card
  // next to the new one. gone() turns this copy off for good: watchers disconnected, timers cleared, its card removed.
  const cleanups = []; let isGone = false;
  function gone() {
    if (isGone) return true;
    if (aliveRt()) return false;
    isGone = true;
    for (const f of cleanups) { try { f(); } catch (e) { /* ignore */ } }
    try { if (host) host.remove(); } catch (e) { /* not created in this frame */ }
    try { clearInterval(state.closingT); clearTimeout(state.autoT); } catch (e) { /* ignore */ }
    return true;
  }
  function watchChanges(fn, ignore) {
    let t = null, since = 0;
    const run = ms => { if (isGone) return; clearTimeout(t); t = setTimeout(() => { since = 0; if (!gone()) fn(); }, ms); };
    cleanups.push(() => clearTimeout(t));
    if (!skipHost) {
      const mo = new MutationObserver(muts => {
        if (gone()) return;
        if (U.churnNote) U.churnNote(muts);
        const now = Date.now();
        // new nodes — or a part of the page that holds form fields being shown / hidden (a step switched by class, like
        // a one-question-per-screen form's next question)
        const counts = m => m.type === 'childList' || (m.type === 'attributes' && m.target.nodeType === 1 && !!m.target.querySelector('input,select,textarea,[role="radio"],[role="combobox"],[role="checkbox"]'));
        if (!muts.some(m => counts(m) && !(ignore && ignore(m)) && !(U.isChurn && U.isChurn(m, now)))) return;
        if (!since) since = now;
        run(Math.max(0, Math.min(900, since + 3000 - now)));
      });
      mo.observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['class', 'style', 'hidden', 'aria-hidden'] });
      cleanups.push(() => mo.disconnect());
    }
    return run;
  }
  // label of a control inside a web component: its own shadow root's label, the host's label attribute, or <label for=host>
  function hostLabel(el) {
    const root = el.getRootNode && el.getRootNode(); if (!root || !root.host) return '';
    const host = root.host;
    const own = root.querySelector('[part~="label"], label'); if (own && own.textContent.trim()) return own.textContent.trim();
    const attr = host.getAttribute('label') || host.getAttribute('aria-label') || host.getAttribute('text') || host.getAttribute('placeholder');
    if (attr) return attr;
    const hr = host.getRootNode && host.getRootNode();
    const lf = host.id && hr && hr.querySelector ? hr.querySelector(`label[for="${globalThis.CSS.escape(host.id)}"]`) : null;
    return lf ? lf.textContent.trim() : '';
  }
  // aria-labelledby text (Google Forms: the question title, plus the " *" inside it — read once)
  function ariaLabelledBy(el) {
    const ids = (el.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean); if (!ids.length) return '';
    const root = el.getRootNode && el.getRootNode();
    const nodes = ids.map(id => (root && root.getElementById ? root.getElementById(id) : null) || document.getElementById(id)).filter(Boolean);
    return nodes.filter(n => !nodes.some(o => o !== n && o.contains(n))).map(n => n.textContent.trim()).join(' ').trim();
  }
  const STOCK_LABEL = /^\s*((your |my )?(answer|response)|search|select( an option| one)?|choose( one)?|please select|type (here|your answer( here)?)|enter (here|your answer))\s*[.…:*]*\s*$/i;
  const richSeen = new WeakMap(); let richBudget = 0, richWords = false;
  function richLabel(el) {
    if (richSeen.has(el)) return richSeen.get(el);
    if (!richWords || richBudget <= 0 || !(window.__applyPilot && window.__applyPilot.labelOf)) return '';
    richBudget--;
    let t = '';
    try { t = String(window.__applyPilot.labelOf(el) || '').slice(0, 200); } catch (e) { t = ''; }
    richSeen.set(el, t);
    return t;
  }
  function quickFields() {
    const out = [];
    const nodes = deepFields();
    let n = 0;
    richBudget = 60;
    try { richWords = JOBWORDS.test(document.title + ' ' + ((document.querySelector('h1,h2') || {}).innerText || '') + ' ' + location.pathname) || ATS.test(location.href); } catch (e) { richWords = false; }
    for (const el of nodes) {
      if (++n > 400) break;
      if (el.closest('[data-applypilot-ui]')) continue;
      const type = (el.getAttribute('type') || el.tagName).toLowerCase();
      const r = el.getBoundingClientRect();
      if (type !== 'file' && r.width === 0 && r.height === 0) continue;
      let lab = (el.labels && el.labels[0] && el.labels[0].innerText) || el.getAttribute('aria-label') || ariaLabelledBy(el) || hostLabel(el) || '';
      // a box with no <label> or aria label of its own (a caption in a div beside it, a table's header row, a form
      // builder's stock "Answer"): read it the way a scan would — on pages that talk about a job, a few dozen boxes at most
      if ((!lab.trim() || STOCK_LABEL.test(lab)) && type !== 'radio' && type !== 'file') lab = richLabel(el) || lab;
      if (!lab.trim()) lab = el.getAttribute('placeholder') || el.getAttribute('name') || el.id || '';
      if (type === 'radio') {                                    // a radio's own label is "Yes": the question is the group's
        const fs = el.closest('fieldset'), lg = fs && fs.querySelector(':scope > legend'), rg = el.closest('[role="radiogroup"],[role="group"]');
        const q = (lg && lg.innerText) || (rg && (rg.getAttribute('aria-label') || ariaLabelledBy(rg))) || richLabel(el) || '';
        if (q) lab = q;
      }
      const ff = el.closest('[data-automation-id^="formField-"]');
      const flab = ff && ff.querySelector('label') ? ff.querySelector('label').innerText : '';
      const near = type === 'file' ? (((el.closest('label,fieldset,[class*="upload" i],[class*="resume" i],[data-automation-id*="file" i]') || el.parentElement || {}).innerText) || '').slice(0, 300) : '';
      out.push({ near, kind: type === 'file' ? 'file' : (el.tagName === 'SELECT' ? 'select' : el.tagName === 'TEXTAREA' ? 'textarea' : (type === 'email' || type === 'tel' ? type : 'text')), label: (flab || lab).slice(0, 200), name: el.getAttribute('name') || '', idAttr: el.id || el.getAttribute('data-automation-id') || '', placeholder: el.getAttribute('placeholder') || '', autocomplete: el.getAttribute('autocomplete') || '', accept: el.getAttribute('accept') || '' });
    }
    return out;
  }

  // Your basics on any form (Google Forms, sign-ups, contact and event forms) — the card offers "Fill my details" there
  const BASIC_DETECT = { firstName: 'Name', lastName: 'Name', fullName: 'Name', preferredName: 'Name', email: 'Email', universityEmail: 'Email', phone: 'Phone',
    city: 'Address', state: 'Address', zip: 'Address', country: 'Address', location: 'Address', school: 'School', major: 'School', degree: 'School', gradDate: 'School',
    linkedin: 'Links', github: 'Links', website: 'Links', pronouns: 'Pronouns', currentCompany: 'Work', currentTitle: 'Work' };
  const IDENTITY = new Set(['firstName', 'lastName', 'fullName', 'preferredName', 'email', 'universityEmail', 'phone']);
  const FORM_BUILDERS = /(docs\.google\.com\/forms|forms\.gle|forms\.office\.com|forms\.microsoft\.com|typeform\.com|jotform\.com|tally\.so|airtable\.com|surveymonkey\.com|formstack\.com|wufoo\.com|cognitoforms\.com|paperform\.co|fillout\.com|formsite\.com|123formbuilder\.com|qualtrics\.com|hsforms\.com|hubspot\.com\/forms|eventbrite\.com|lu\.ma)/i;
  function detect() {
    if (skipHost) return { relevant: false, score: 0, fields: 0 };
    const fields = quickFields();
    const keys = new Set();
    let resume = false;
    const basicKeys = new Set(); let who = false;
    for (const f of fields) {
      const d = M.ruleDecision(f, {});
      if (d && !d.skip && CORE.has(d.key)) keys.add(d.key);
      if (d && !d.skip && BASIC_DETECT[d.key]) { basicKeys.add(d.key); if (IDENTITY.has(d.key)) who = true; }
      if (f.kind === 'file' && /resume|résumé|\bcv\b|curriculum/i.test(f.label + ' ' + f.name + ' ' + f.idAttr + ' ' + (f.near || '') + ' ' + Array.from(document.querySelectorAll('h1,h2,h3,legend')).slice(0, 6).map(h => h.textContent).join(' '))) resume = true;
    }
    const ats = ATS.test(location.href);
    const words = JOBWORDS.test(document.title + ' ' + (document.querySelector('h1,h2') || {}).innerText + ' ' + location.pathname);
    const score = keys.size + (resume ? 2 : 0) + (ats ? 2 : 0);
    // basics: name / email / phone plus other things from your profile — 3 of them anywhere, 2 on a form builder;
    // never on sign-in or sign-up pages (a password box) — the browser's password manager owns those
    const pw = Array.from(document.querySelectorAll('input[type=password]')).some(x => { const r = x.getBoundingClientRect(); return r.width || r.height; });
    // …nor at a checkout: shipping and payment are the browser's own autofill's job, and a card there is noise
    const heads = Array.from(document.querySelectorAll('h1,h2,legend')).slice(0, 6).map(h => h.textContent).join(' ');
    const commerce = /\b(checkout|check out|shopping (cart|bag)|your (cart|bag)|basket|billing|payment|place (your )?order|order summary|shipping (details|address|information|method))\b/i.test(document.title + ' ' + heads) ||
      !!document.querySelector('input[autocomplete^="cc-"], input[name*="cardnumber" i], input[name*="card_number" i], input[name*="cvv" i], input[name*="cvc" i]') ||
      Array.from(document.querySelectorAll('button, input[type=submit]')).some(b => /^\s*(pay( now)?|place (my |your )?order|complete (purchase|order)|buy now)\s*$/i.test(b.innerText || b.value || ''));
    // one question per screen (Typeform): a lone name question on a form builder is enough to offer the card, and once
    // you filled your details here, the next screens' questions (email, graduation year…) are part of the same form
    const builder = FORM_BUILDERS.test(location.href), flow = sessionActive();
    const flowBasic = !!(flow && flow.basics && flow.host === location.hostname && basicKeys.size >= 1);
    const basic = (who || flowBasic) && !pw && !commerce && (basicKeys.size >= 3 || (basicKeys.size >= 2 && builder) || (basicKeys.size >= 1 && builder && fields.length <= 2) || flowBasic);
    const basicTags = [...new Set([...basicKeys].map(k => BASIC_DETECT[k]))];
    const relevant = (keys.size >= 3 && (ats || words || resume)) || (resume && (keys.size >= 1 || ((ats || words) && !fields.some(f => /search|keyword|find (a )?job/i.test(f.label + ' ' + f.name + ' ' + f.placeholder))))) || (ats && keys.size >= 2);
    // application-step evidence for a later step of a flow you autofilled: real questions, not a job-search box
    const asked = fields.filter(f => !/search|keyword|filter|sort by|find (a )?job/i.test(`${f.label} ${f.name} ${f.placeholder || ''}`));
    const questions = asked.filter(f => /\?/.test(f.label)).length;
    return { relevant, score, fields: fields.length, keys: [...keys], resume, ats, basic, basicTags, asked: asked.length, questions };
  }

  // ------------------------------------------------------------------ iframes just report to the top frame
  let lastSig = '';
  function report() {
    const d = detect();
    const sig = `${d.relevant}|${d.basic}|${d.score}|${d.fields}|${location.href}`;
    if (sig === lastSig) return d;
    lastSig = sig;
    if (!isTop) send({ type: 'frame.detected', detect: d, url: location.href });
    return d;
  }

  // ------------------------------------------------------------------ application tracking: log when you press Submit
  const SUBMIT_RE = /^\s*(submit( (my |your |the )?application)?|send( my)? application|submit & finish|finish( and submit| application)?|complete( my)? application|submit now|apply and submit)\s*[›»→]?\s*$/i;
  let lastSubmit = 0;
  // when Prism last filled here: in this frame (content.js keeps it), or in this tab's session (the background's record)
  function filledAt() {
    let t = 0;
    try { t = Number(window.__applyPilot && window.__applyPilot.filledAt ? window.__applyPilot.filledAt() : 0) || 0; } catch (e) { t = 0; }
    return Math.max(t, Number(flowCache && flowCache.filledAt) || 0);
  }
  function submitted(source) {
    if (gone() || Date.now() - lastSubmit < 15000) return;
    const filledHere = Date.now() - filledAt() < 3 * 3600e3;
    if (!filledHere && !detect().relevant && !(isTop && state.shown)) return;
    lastSubmit = Date.now();
    // (the background notes the submit for this tab: the confirmation page that follows is logged from that record)
    send({ type: 'tracker.submitted', url: location.href, source, mode: isTop ? state.mode : undefined, score: isTop && state.match && state.match[state.mode] ? state.match[state.mode].score : undefined });
  }
  // only your own press counts: a page script's click, or a form the page sends by itself, is not you submitting
  document.addEventListener('click', ev => {
    if (!ev.isTrusted) return;
    const b = ev.target && ev.target.closest && ev.target.closest('button,input[type=submit],[role="button"],a[data-automation-id="pageFooterNextButton"]');
    if (!b || b.closest('[data-applypilot-ui]')) return;
    const label = (b.innerText || b.value || b.getAttribute('aria-label') || '').trim();
    if (SUBMIT_RE.test(label)) submitted('click');
  }, true);
  document.addEventListener('submit', ev => {
    if (!ev.isTrusted || (navigator.userActivation && !navigator.userActivation.isActive)) return;
    const f = ev.target; if (!(f instanceof HTMLFormElement)) return;
    const btn = ev.submitter; const label = btn ? (btn.innerText || btn.value || '').trim() : '';
    if (btn ? SUBMIT_RE.test(label) : f.querySelector('input[type=file]')) submitted('form');
  }, true);

  if (!isTop) {
    watchChanges(() => report())(1200);
    return;
  }

  // ------------------------------------------------------------------ top frame: the card
  const FIN = /\b(financ\w*|accounting|accountant|audit\w*|tax|treasury|bank\w*|invest\w*|trad(er|ing)|equit(y|ies)|credit|capital|asset management|wealth|private equity|venture|hedge|portfolio|economics?|economist|fp&a|m&a|markets?|summer analyst|actuar\w*|underwrit\w*|valuation|risk)\b/i;
  const TECH = /\b(software|engineer\w*|developer|swe|sde|tech|technology|computer science|frontend|front-end|backend|back-end|full[- ]?stack|data scien\w*|machine learning|\bml\b|\bai\b|devops|sre|infrastructure|platform|mobile|ios|android|security|cloud|product manager|technical|programm\w*)\b/i;
  // 'tech' / 'finance' only when the title points one way and not the other; null when it's mixed or silent
  function titleMode(title) {
    const t = String(title || '');
    const f = new RegExp(FIN.source, 'i').test(t), s = new RegExp(TECH.source, 'i').test(t);
    return s && !f ? 'tech' : f && !s ? 'finance' : null;
  }
  function guessMode(title, fallback) {
    const t = String(title || '');
    const f = (t.match(new RegExp(FIN.source, 'gi')) || []).length, s = (t.match(new RegExp(TECH.source, 'gi')) || []).length;
    if (f > s) return 'finance'; if (s > f) return 'tech'; return fallback || 'tech';
  }

  const state = { settings: null, frames: {}, shown: false, collapsed: false, mode: 'tech', result: null, filling: false, dismissed: false, url: location.href, match: null, tracked: null, showKw: false, toast: null, busy: null, watch: null, formRelevant: false, gaps: [], reqSeen: 0, ai: {}, aiSeen: {} };
  let host, root, mount = null, drawerEl = null;         // mount: the card's HTML (rewritten on every change); drawerEl: the review frame (kept)

  function ctx() {
    try { return window.__applyPilot ? window.__applyPilot.getContext() : { company: location.hostname, jobTitle: document.title }; } catch (e) { return { company: location.hostname, jobTitle: document.title }; }
  }

  const CSS = `
  :host { all: initial; }
  * { box-sizing: border-box; font-family: -apple-system, "SF Pro Text", BlinkMacSystemFont, "Segoe UI Variable Text", "Segoe UI", Inter, Roboto, Helvetica, Arial, sans-serif; }
  .wrap { line-height: 1.4; letter-spacing: normal; text-transform: none; text-align: left; position: fixed; top: var(--top, 16px); right: 16px; z-index: 2147483646; width: min(322px, calc(100vw - 32px)); color: #111527; font-size: 13px; max-height: calc(100vh - var(--top, 16px) - 12px); overflow: auto; border-radius: 22px; scrollbar-width: thin;
    --ink2: rgba(17,21,39,.64); --ink3: rgba(17,21,39,.44); --line: rgba(16,24,40,.09); --well: rgba(255,255,255,.56); --well2: rgba(255,255,255,.8); --ok: #168a4a; --warn: #b8640a; --info: #2563eb; --danger: #d12f3a;
    /* the same backdrop as Settings and the popup (ui/glass.css): the page colour, four colour pools, a dot grid — the card
       carries it with it, because the job page behind it can be anything (over a white page the old frosted card was a
       flat grey slab that looked like another product) */
    --mesh-c: rgba(168,85,247,.17); --mesh-d: rgba(251,146,60,.14); --mesh-light: rgba(255,255,255,.9); --dot: rgba(17,21,39,.11); }
  .wrap[data-mode="tech"] { --acc: #3451e6; --acc2: #5b73f2; --tint: rgba(52,81,230,.12); --tint2: rgba(52,81,230,.24); --mesh-a: rgba(52,81,230,.30); --mesh-b: rgba(15,143,122,.22); }
  .wrap[data-mode="finance"] { --acc: #0f8f7a; --acc2: #27a892; --tint: rgba(15,143,122,.12); --tint2: rgba(15,143,122,.24); --mesh-a: rgba(15,143,122,.34); --mesh-b: rgba(52,81,230,.24); }
  .card { position: relative; border-radius: 22px; padding: 14px 14px 12px; overflow: hidden;
    background: rgba(228,231,241,.94); -webkit-backdrop-filter: blur(20px) saturate(140%); backdrop-filter: blur(20px) saturate(140%);
    border: 1px solid rgba(255,255,255,.82); box-shadow: 0 24px 60px rgba(20,28,60,.16), 0 2px 4px rgba(20,28,60,.06), inset 0 1px 0 rgba(255,255,255,.95), inset 0 0 0 1px rgba(255,255,255,.3); }
  .card::before { content: ""; position: absolute; inset: -6%; z-index: 0; pointer-events: none; filter: blur(6px);
    background: radial-gradient(34% 30% at 12% 10%, var(--mesh-a) 0 55%, transparent 72%), radial-gradient(32% 26% at 88% 88%, var(--mesh-b) 0 52%, transparent 70%), radial-gradient(28% 22% at 84% 12%, var(--mesh-c) 0 50%, transparent 70%), radial-gradient(26% 20% at 20% 92%, var(--mesh-d) 0 50%, transparent 70%), linear-gradient(135deg, var(--mesh-light), transparent 60%); }
  .card::after { content: ""; position: absolute; inset: 0; z-index: 0; pointer-events: none; border-radius: inherit; background-image: radial-gradient(var(--dot) 1.1px, transparent 1.4px); background-size: 22px 22px; }
  .card > * { position: relative; z-index: 1; }
  /* GlassSurface (ui/glass.js): the page behind the card bends around its rim; frosted enough to read over text */
  .card { --gs-bg: .94; --gs-tint: 228 231 241; --gs-scale: -100; --gs-displace: 3; --gs-saturation: 1.45; --gs-green: 0; --gs-blue: 0; --gs-border: .08; }   /* the component's lens, tinted and softly frosted (displace = blur) so a job page's lines, arrows and text don't show through the card's own text; one colour offset (split channels drew blue contour lines, see ui/glass.css) */
  /* custom properties inherit into the shadow root from the job site: never let a page's own --gs-* tune our glass */
  .wrap { --gs-bg: initial; --gs-scale: initial; --gs-displace: initial; --gs-saturation: initial; --gs-red: initial; --gs-green: initial; --gs-blue: initial; --gs-border: initial; --gs-blur: initial; --gs-brightness: initial; --gs-opacity: initial; --gs-radius: initial; --gs-tint: initial; }
  .card > .glass-surface__filter { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; pointer-events: none; z-index: -1; }
  .card.glass-surface--svg { border-color: rgba(255,255,255,.55); }
  @media (prefers-color-scheme: dark) {
    .wrap { color: #edeff7; --ink2: rgba(237,239,247,.7); --ink3: rgba(237,239,247,.5); --line: rgba(255,255,255,.13); --well: rgba(22,25,38,.58); --well2: rgba(255,255,255,.1); --ok: #4ade80; --warn: #fbbf24; --info: #7dd3fc; --danger: #f87171;
      --mesh-c: rgba(217,70,239,.24); --mesh-d: rgba(251,191,36,.13); --mesh-light: rgba(255,255,255,.06); --dot: rgba(255,255,255,.09); }
    .wrap[data-mode="tech"] { --acc: #7f93ff; --acc2: #a4b2ff; --tint: rgba(127,147,255,.16); --tint2: rgba(127,147,255,.3); --mesh-a: rgba(93,112,255,.46); --mesh-b: rgba(63,209,176,.28); }
    .wrap[data-mode="finance"] { --acc: #3fd1b0; --acc2: #7fe3cc; --tint: rgba(63,209,176,.16); --tint2: rgba(63,209,176,.3); --mesh-a: rgba(63,209,176,.40); --mesh-b: rgba(93,112,255,.30); }
    .card { background: rgba(7,9,18,.94); border-color: rgba(255,255,255,.13); box-shadow: 0 24px 60px rgba(0,0,0,.55), inset 0 1px 0 rgba(255,255,255,.18); --gs-bg: .94; --gs-tint: 7 9 18; }
    .card.glass-surface--svg { border-color: rgba(255,255,255,.16); }
    .go, .pc button, .pill, .seg button[aria-pressed="true"], .gaps .nx { color: #0b0d15 !important; }
  }
  /* devices and the computer's own settings */
  @media (pointer: coarse) { .go { min-height: 48px; } .st, .dk { min-height: 44px; } .ib { min-width: 36px; min-height: 36px; } .lnk, .links a { padding: 6px 4px; } .pc button, .pc input, .pc select, .gaps .nx { min-height: 38px; } }
  @media (prefers-reduced-transparency: reduce), (prefers-contrast: more) { .card::before { opacity: .35; filter: none; } .card::after { display: none; } }
  @media (prefers-contrast: more) { .wrap { --ink2: rgba(17,21,39,.86); --ink3: rgba(17,21,39,.72); --line: rgba(16,24,40,.3); } .card { border-color: rgba(16,24,40,.45) !important; } }
  @media (prefers-contrast: more) and (prefers-color-scheme: dark) { .wrap { --ink2: rgba(237,239,247,.9); --ink3: rgba(237,239,247,.74); --line: rgba(255,255,255,.36); } .card { border-color: rgba(255,255,255,.5) !important; } }
  @media (forced-colors: active) {
    .card { background: Canvas !important; border: 1px solid CanvasText !important; }
    .card::before, .card::after, .card > .ap-light { display: none !important; }
    .go, .st, .dk, .seg, .chip, .match, .sec, .pend, .gaps, .pc input, .pc select, .pc button, .ib { border: 1px solid ButtonText !important; }
    .go, .seg button[aria-pressed="true"] { border-width: 2px !important; }
    :focus-visible { outline: 2px solid Highlight !important; outline-offset: 2px; }
    /* backgrounds are the system's here: without these the switch's sliding thumb (which side is on), the progress bar's
       fill, the pill's count and the spinner's gap all vanished */
    .seg::before { display: none !important; }
    .seg button[aria-pressed="true"] { forced-color-adjust: none; background: Highlight !important; color: HighlightText !important; }
    .bar { border: 1px solid CanvasText; } .bar i { forced-color-adjust: none; background: Highlight !important; }
    .pill .bdg, .pill .aid { forced-color-adjust: none; background: Highlight !important; color: HighlightText !important; box-shadow: none !important; }
    .spin { forced-color-adjust: none; border-color: GrayText !important; border-top-color: CanvasText !important; }
    .pill, .toast, .tagc, .dk .dl, .ring, .undo, .coed button { border: 1px solid ButtonText !important; }
  }
  .wrap.enter { animation: slide .32s cubic-bezier(.2,.8,.2,1); }
  .wrap.dodge { opacity: .14; pointer-events: none; transition: opacity .2s; }   /* typing in a field under the card (see onType) */
  @keyframes slide { from { opacity: 0; transform: translateX(20px); } to { opacity: 1; transform: none; } }
  .lnk { all: unset; cursor: pointer; text-decoration: underline; font-weight: 600; margin-left: 6px; }
  .top { display: flex; align-items: center; gap: 8px; cursor: grab; user-select: none; } .top.dragging { cursor: grabbing; }
  .logo { width: 22px; height: 22px; border-radius: 7px; display: block; flex: none; box-shadow: 0 2px 6px rgba(10,14,40,.3); }
  .brand { font-weight: 740; font-size: 13.5px; letter-spacing: -.015em; }
  .sp { flex: 1; }
  .ib { width: 26px; height: 26px; border-radius: 8px; border: 0; background: transparent; color: inherit; opacity: .55; cursor: pointer; font-size: 15px; line-height: 1; }
  .ib:hover { opacity: 1; background: var(--well2); }
  .job { margin: 10px 2px 2px; }
  .role { font-weight: 700; font-size: 14px; line-height: 1.3; letter-spacing: -.012em; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .muted { color: var(--ink2); font-size: 12px; }
  .co { all: unset; cursor: pointer; color: var(--ink2); font-size: 12px; border-radius: 6px; padding: 1px 3px; margin-left: -3px; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; display: inline-block; vertical-align: bottom; }
  .co:hover { background: var(--well2); color: var(--ink); } .co .pen { opacity: .4; margin-left: 5px; font-size: 11px; } .co:hover .pen, .co:focus-visible .pen { opacity: .9; }
  .co.missing { color: var(--warn); text-decoration: underline dotted; }
  .coed { display: flex; gap: 6px; align-items: center; margin-top: 3px; }
  .due { margin: 6px 2px 0; font-size: 11.5px; font-weight: 640; color: var(--ink2); display: flex; align-items: center; gap: 6px; }
  .due::before { content: ""; width: 7px; height: 7px; border-radius: 50%; background: currentColor; opacity: .75; flex: none; }
  .due.week { color: var(--warn); } .due.soon { color: var(--danger); } .due.past { color: var(--ink3); text-decoration: line-through; } .due.roll { color: var(--ok); }
  .coed input { flex: 1; min-width: 0; font: inherit; font-size: 12.5px; padding: 4px 8px; border-radius: 8px; border: 1px solid var(--line); background: var(--well); color: var(--ink); }
  .coed button { font: inherit; font-size: 12px; font-weight: 640; padding: 4px 9px; border-radius: 8px; border: 0; cursor: pointer; background: var(--acc); color: #fff; } .coed .lnk { background: none; color: var(--ink2); padding: 0; font-weight: 600; }
  .bar { height: 3px; border-radius: 3px; background: var(--line); overflow: hidden; margin-top: 7px; } .bar i { display: block; height: 100%; width: 40%; border-radius: 3px; background: var(--acc); animation: slidebar 1.1s ease-in-out infinite; }
  @keyframes slidebar { from { transform: translateX(-100%); } to { transform: translateX(260%); } }
  .kbd { text-align: center; font-size: 11px; color: var(--ink2); margin-top: 5px; line-height: 1.35; }
  .undo { font-size: 12px; font-weight: 600; padding: 8px 10px; border-radius: 12px; margin-bottom: 8px; background: rgba(184,100,10,.12); color: var(--warn); } .undo a { color: inherit; text-decoration: underline; cursor: pointer; margin-left: 4px; }
  /* (the ring follows each control's own corners: forcing a radius here reshaped the pill, the tiles and the match row on focus) */
  button:focus-visible, a:focus-visible, input:focus-visible, select:focus-visible, [role="button"]:focus-visible { outline: 2px solid var(--acc); outline-offset: 2px; }
  .links a:focus-visible, .lnk:focus-visible, .more:focus-visible, .pl:focus-visible { border-radius: 4px; }
  .seg { position: relative; display: grid; grid-template-columns: 1fr 1fr; margin: 10px 0; padding: 3px; border-radius: 999px; background: var(--well); border: 1px solid var(--line); }
  .seg::before { content: ""; position: absolute; top: 3px; bottom: 3px; left: 3px; width: calc(50% - 3px); border-radius: 999px; background: var(--acc); transition: transform .28s cubic-bezier(.2,.8,.2,1); box-shadow: 0 4px 12px var(--tint2), inset 0 1px 0 rgba(255,255,255,.3); }
  .wrap[data-mode="finance"] .seg::before { transform: translateX(100%); }
  .seg button { position: relative; z-index: 1; border: 0; background: transparent; padding: 6px 0; font-weight: 640; font-size: 12.5px; border-radius: 999px; cursor: pointer; color: var(--ink2); }
  .seg button[aria-pressed="true"] { color: #fff; }
  .seg small { font-weight: 600; opacity: .8; margin-left: 4px; }
  .go { width: 100%; border: 0; border-radius: 14px; padding: 11px 12px; font-weight: 720; font-size: 14px; color: #fff; cursor: pointer; letter-spacing: -.01em;
    background: linear-gradient(180deg, var(--acc2), var(--acc)); box-shadow: 0 8px 20px var(--tint2), 0 1px 2px rgba(0,0,0,.14), inset 0 1px 0 rgba(255,255,255,.4); transition: transform .12s, filter .15s; }
  .go:hover { filter: brightness(1.05); transform: translateY(-1px); } .go:disabled { opacity: .75; cursor: default; transform: none; }
  .chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
  .chip { font-size: 11.5px; font-weight: 650; padding: 3px 9px; border-radius: 999px; background: var(--well); border: 1px solid var(--line); color: var(--ink2); }
  .chip.ok { color: var(--ok); background: rgba(22,138,74,.12); border-color: transparent; } .chip.warn { color: var(--warn); background: rgba(184,100,10,.13); border-color: transparent; } .chip.info { color: var(--info); background: rgba(37,99,235,.12); border-color: transparent; } .chip.mem { color: var(--acc); background: var(--tint); border-color: transparent; }
  .links { display: flex; gap: 12px; margin-top: 10px; font-size: 12px; flex-wrap: wrap; }
  .links a { color: var(--acc); font-weight: 640; cursor: pointer; text-decoration: none; }
  .links a:hover { text-decoration: underline; }
  .pill { position: fixed; top: 96px; right: 0; z-index: 2147483646; border: 0; cursor: pointer; padding: 8px 10px 8px 9px; border-radius: 14px 0 0 14px; display: flex; align-items: center; gap: 6px;
    background: linear-gradient(180deg, var(--acc2), var(--acc)); color: #fff; font-weight: 800; font-size: 13px; box-shadow: 0 8px 20px rgba(0,0,0,.18); }
  .pill .logo { width: 22px; height: 22px; box-shadow: 0 1px 3px rgba(10,14,40,.35); }
  .pill .bdg { min-width: 18px; height: 18px; padding: 0 5px; border-radius: 999px; display: grid; place-items: center; font-size: 11px; font-weight: 800; color: #fff; background: #b8640a; box-shadow: 0 0 0 2px rgba(255,255,255,.85); }
  .pill:focus-visible { outline: 2px solid #fff; outline-offset: -4px; }
  .spin { display: inline-block; width: 12px; height: 12px; border: 2px solid rgba(255,255,255,.5); border-top-color: #fff; border-radius: 50%; animation: s .7s linear infinite; vertical-align: -2px; margin-right: 6px; }
  @keyframes s { to { transform: rotate(360deg); } }
  .go .spin { border-color: color-mix(in srgb, currentColor 36%, transparent); border-top-color: currentColor; }   /* dark mode's button is light with dark text: a white spinner vanished on it */
  .match { display: flex; align-items: center; gap: 10px; margin: 10px 0 2px; padding: 8px 10px; border-radius: 14px; background: var(--well); border: 1px solid var(--line); cursor: pointer; }
  .match:hover { background: var(--well2); }
  .ring { --p: 0; width: 42px; height: 42px; border-radius: 50%; flex: none; display: grid; place-items: center; font-weight: 760; font-size: 12px; font-variant-numeric: tabular-nums;
    background: radial-gradient(closest-side, rgba(255,255,255,.96) 74%, transparent 75% 100%), conic-gradient(var(--rc) calc(var(--p) * 1%), rgba(16,24,40,.1) 0); }
  .ring.hi { --rc: var(--ok); } .ring.mid { --rc: var(--warn); } .ring.lo { --rc: var(--danger); }
  .mt { font-weight: 700; font-size: 12.5px; } .mt small { font-weight: 600; color: var(--ink2); }
  .caret { margin-left: auto; color: var(--ink3); font-size: 11px; }
  .kw { margin: 6px 2px 0; } .kw h4 { margin: 8px 0 4px; font-size: 10.5px; text-transform: uppercase; letter-spacing: .07em; color: var(--ink3); font-weight: 700; }
  .kw .chip { display: inline-block; margin: 0 4px 4px 0; font-weight: 600; }
  .chip.miss { color: var(--warn); background: rgba(184,100,10,.12); border-color: transparent; } .chip.hit { color: var(--ok); background: rgba(22,138,74,.12); border-color: transparent; }
  .row2 { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; margin-top: 8px; }
  .sec { border: 1px solid var(--line); border-radius: 12px; padding: 8px 10px; font-weight: 650; font-size: 12.5px; cursor: pointer; color: var(--acc); background: var(--well); box-shadow: inset 0 1px 0 rgba(255,255,255,.8); }
  .sec:hover { background: var(--well2); } .sec:disabled { opacity: .55; cursor: default; }
  .sec.done { color: var(--ok); }
  .tools { display: grid; grid-template-columns: 1fr 1fr; gap: 2px 8px; margin-top: 9px; font-size: 12px; }
  .tools a { padding: 4px 6px; border-radius: 8px; color: inherit; opacity: .8; cursor: pointer; font-weight: 600; text-decoration: none; white-space: nowrap; }
  .tools a:hover { opacity: 1; color: var(--acc); background: var(--well2); }
  .pend { margin-top: 10px; padding: 8px 10px; border-radius: 14px; background: var(--well); border: 1px solid var(--line); max-height: 280px; overflow: auto; }
  .pend h4 { margin: 0 0 6px; font-size: 10.5px; text-transform: uppercase; letter-spacing: .07em; color: var(--warn); font-weight: 700; }
  .pq { margin-bottom: 8px; } .pl { font-size: 12px; font-weight: 600; line-height: 1.3; margin-bottom: 4px; cursor: pointer; } .pl:hover { text-decoration: underline; } .pl b, .pl .rq { color: var(--danger); font-weight: 800; }
  .pl .rq { margin-left: 3px; text-decoration: none; display: inline-block; } .pl .nw { white-space: nowrap; }
  .pl .wrong { display: block; font-weight: 600; font-size: 11.5px; color: var(--danger); }
  .pc { display: flex; gap: 6px; } .pc input, .pc select { flex: 1; min-width: 0; font-size: 12px; padding: 6px 8px; border-radius: 9px; border: 1px solid var(--line); background: var(--well2); color: inherit; }
  .pc input:focus, .pc select:focus { outline: none; border-color: var(--acc); box-shadow: 0 0 0 3px var(--tint2); }
  .pc input::placeholder, .coed input::placeholder { color: var(--ink3); opacity: 1; }
  .pc button { border: 0; border-radius: 9px; padding: 6px 10px; font-weight: 700; font-size: 12px; color: #fff; background: var(--acc); cursor: pointer; }
  .toast { margin-top: 8px; font-size: 12px; font-weight: 600; color: var(--ok); }
  .toast.err { color: var(--danger); }
  .note { margin-top: 6px; font-size: 12px; color: var(--ink2); }
  @media (prefers-color-scheme: dark) { .ring { background: radial-gradient(closest-side, rgba(22,25,38,.96) 74%, transparent 75% 100%), conic-gradient(var(--rc) calc(var(--p) * 1%), rgba(255,255,255,.12) 0); } .sec { box-shadow: none; } }
  /* ---- React Bits, ported (ui/bits.js): SpotlightCard, CountUp, ShinyText, GlareHover, Dock, Rubber Segment, Swipe Toast */
  .ap-sr { position: absolute !important; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }
  .card > .ap-light { position: absolute; inset: 0; z-index: 0; border-radius: inherit; pointer-events: none; opacity: 0; transition: opacity .4s;
    background: radial-gradient(220px circle at var(--mx, 50%) var(--my, 20%), var(--spot, rgba(255,255,255,.65)), transparent 70%); }
  .card:hover > .ap-light { opacity: 1; }
  .ap-count { font-variant-numeric: tabular-nums; } .ap-count::after { content: attr(data-shown); }
  /* the main button: shortcut inside it, a glossy streak on hover, a shimmering label while it works */
  .go { position: relative; overflow: hidden; display: flex; align-items: center; justify-content: center; gap: 10px; }
  .go > span { position: relative; z-index: 2; }
  .go kbd { position: relative; z-index: 2; font: 600 9.5px/1 inherit; letter-spacing: .03em; padding: 3px 5px; border-radius: 5px; background: rgba(255,255,255,.16); border: 1px solid rgba(255,255,255,.24); color: rgba(255,255,255,.82); }
  .go.busy:disabled { opacity: 1; filter: saturate(.92); }
  .ap-glare::after { content: ""; position: absolute; inset: 0; z-index: 1; pointer-events: none; border-radius: inherit;
    background: linear-gradient(-45deg, transparent 60%, rgba(255,255,255,.4) 70%, transparent 80%); background-size: 250% 250%; background-repeat: no-repeat; background-position: -100% -100%; transition: background-position .7s ease; }
  .ap-glare:hover::after { background-position: 100% 100%; }
  .ap-shiny { color: transparent; background: linear-gradient(120deg, rgba(255,255,255,.62) 40%, #fff 50%, rgba(255,255,255,.62) 60%); background-size: 200% 100%; -webkit-background-clip: text; background-clip: text; animation: shine 2.2s linear infinite; }
  @keyframes shine { from { background-position: 100% 0; } to { background-position: -100% 0; } }
  .go.busy { cursor: progress; }
  .hint { margin-top: 8px; font-size: 11.5px; color: var(--ink2); text-align: center; }
  /* Rubber Segment: the thumb stretches toward the new side, overshoots a hair and settles */
  .seg.rub-r::before { animation: rubR .44s cubic-bezier(.3,.7,.2,1); } .seg.rub-l::before { animation: rubL .44s cubic-bezier(.3,.7,.2,1); }
  @keyframes rubR { 0% { transform: translateX(0) scaleX(1); } 45% { transform: translateX(52%) scaleX(1.32); } 80% { transform: translateX(103%) scaleX(.93); } 100% { transform: translateX(100%) scaleX(1); } }
  @keyframes rubL { 0% { transform: translateX(100%) scaleX(1); } 45% { transform: translateX(48%) scaleX(1.32); } 80% { transform: translateX(-3%) scaleX(.93); } 100% { transform: translateX(0) scaleX(1); } }
  /* results: what got filled, what needs you, essays (CountUp + an animated check) */
  .stats { display: flex; gap: 6px; margin-top: 10px; }
  .st { flex: 1 1 auto; min-width: 0; display: flex; align-items: center; gap: 5px; padding: 8px 9px; border-radius: 13px; border: 0; font: inherit; color: var(--ink2); background: var(--well); text-align: left; cursor: default; transition: transform .15s, filter .15s; }
  button.st { cursor: pointer; } button.st:hover { transform: translateY(-1px); filter: brightness(1.04); }
  .st b { font-size: 17px; font-weight: 780; letter-spacing: -.02em; color: var(--c); line-height: 1; }
  .st .sl { font-size: 11.5px; font-weight: 650; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .st.ok { --c: var(--ok); background: rgba(22,138,74,.11); } .st.warn { --c: var(--warn); background: rgba(184,100,10,.12); } .st.info { --c: var(--info); background: rgba(37,99,235,.11); }
  .st .ic { flex: none; color: var(--ok); }
  .st.fresh .tick { stroke-dasharray: 22; stroke-dashoffset: 22; animation: tick .55s .1s cubic-bezier(.6,0,.2,1) forwards; }
  @keyframes tick { to { stroke-dashoffset: 0; } }
  /* Dock: the job tools as one row of icons that swell toward the pointer */
  .dock { display: flex; gap: 2px; margin-top: 10px; padding: 3px; border-radius: 15px; background: var(--well); border: 1px solid var(--line); }
  .dk { position: relative; flex: 1 1 0; min-width: 0; display: grid; place-items: center; height: 38px; padding: 0; border: 0; border-radius: 12px; background: transparent; color: var(--ink2); cursor: pointer; font: inherit; box-shadow: none; transition: background .15s, color .15s; }
  .dk:hover { background: var(--well2); color: var(--acc); }
  .dk:disabled { opacity: .42; cursor: default; } .dk:disabled:hover { background: transparent; color: var(--ink2); }
  .dk.done { color: var(--ok); }
  .dk .ap-dock-ic { display: grid; place-items: center; height: 20px; transform: scale(var(--dock, 1)); transform-origin: 50% 70%; transition: transform .2s cubic-bezier(.3,1.5,.5,1); }
  .dk .dl { position: absolute; left: 50%; bottom: calc(100% + 4px); z-index: 5; transform: translate(-50%, 4px); opacity: 0; pointer-events: none; white-space: nowrap; font-size: 11px; font-weight: 650; padding: 4px 8px; border-radius: 8px; color: #fff; background: rgba(17,21,39,.88); box-shadow: 0 6px 16px rgba(0,0,0,.18); transition: opacity .16s, transform .2s cubic-bezier(.2,.8,.2,1); }
  .dk:hover .dl, .dk:focus-visible .dl { opacity: 1; transform: translate(-50%, 0); }
  .dk:first-child .dl { left: 0; transform: translate(0, 4px); } .dk:first-child:hover .dl, .dk:first-child:focus-visible .dl { transform: none; }
  .dk:last-child .dl { left: auto; right: 0; transform: translate(0, 4px); } .dk:last-child:hover .dl, .dk:last-child:focus-visible .dl { transform: none; }
  .dk.done .ap-dock-ic::after { content: ""; position: absolute; top: 7px; right: calc(50% - 15px); width: 7px; height: 7px; border-radius: 50%; background: var(--ok); box-shadow: 0 0 0 2px var(--well2); }
  .spin.dark { border-color: rgba(0,0,0,.18); border-top-color: currentColor; margin: 0; width: 14px; height: 14px; }
  .note { display: flex; gap: 6px; align-items: flex-start; } .note .ic { flex: none; margin-top: 2px; opacity: .8; } .note.ok { color: var(--ok); }
  .pq .why { font-weight: 400; font-size: 11.5px; line-height: 1.35; color: var(--ink2); margin-top: 2px; }
  /* Swipe Toast: slides in, a life line runs out, flick it sideways to dismiss */
  .toast { position: relative; display: flex; align-items: center; gap: 8px; margin-top: 10px; padding: 9px 12px; border-radius: 14px; font-size: 12px; font-weight: 640; line-height: 1.35; color: var(--ok); background: rgba(22,138,74,.11); overflow: hidden; animation: toastIn .35s cubic-bezier(.2,.8,.2,1); transition: transform .2s, opacity .2s; }
  .toast.swipe { cursor: grab; user-select: none; touch-action: pan-y; }
  .toast.err { color: var(--danger); background: rgba(209,47,58,.11); }
  .toast .ic { flex: none; } .toast > span { flex: 1; min-width: 0; } .toast .lnk { flex: none; margin-left: 0; }
  .toast .life { position: absolute; left: 0; right: 0; bottom: 0; height: 2px; background: currentColor; opacity: .35; transform-origin: left; animation: life 6s linear forwards; }
  @keyframes life { to { transform: scaleX(0); } }
  @keyframes toastIn { from { opacity: 0; transform: translateY(-6px) scale(.98); } to { opacity: 1; transform: none; } }
  .links { align-items: center; gap: 12px; margin-top: 12px; padding-top: 10px; border-top: 1px solid var(--line); font-size: 11.5px; }
  .links .sp { flex: 1; }
  .links a { color: var(--ink2); font-weight: 640; } .links a:hover { color: var(--acc); text-decoration: none; }
  @media not (pointer: coarse) { .links a { padding: 4px 0; margin: -4px 0; } }   /* a 24-px-tall target, the row's look unchanged */
  .pend.ap-fade { -webkit-mask-image: linear-gradient(to bottom, transparent 0, #000 var(--fade-t, 0px), #000 calc(100% - var(--fade-b, 0px)), transparent 100%); mask-image: linear-gradient(to bottom, transparent 0, #000 var(--fade-t, 0px), #000 calc(100% - var(--fade-b, 0px)), transparent 100%); }
  @media (prefers-color-scheme: dark) {
    .card > .ap-light { --spot: rgba(255,255,255,.07); }
    .go kbd { background: rgba(0,0,0,.08); border-color: rgba(0,0,0,.14); color: rgba(11,13,21,.72); }
    .ap-shiny { background-image: linear-gradient(120deg, rgba(11,13,21,.5) 40%, #0b0d15 50%, rgba(11,13,21,.5) 60%); }
    .ap-glare::after { background-image: linear-gradient(-45deg, transparent 60%, rgba(255,255,255,.5) 70%, transparent 80%); }
    .st.ok { background: rgba(74,222,128,.11); } .st.warn { background: rgba(251,191,36,.11); } .st.info { background: rgba(125,211,252,.11); }
    .toast { background: rgba(74,222,128,.11); } .toast.err { background: rgba(248,113,113,.11); }
    .spin.dark { border-color: rgba(255,255,255,.2); border-top-color: currentColor; }
  }
  /* the compact card for other forms (Google Forms, sign-ups, contact forms): what it can fill, one button */
  .wrap[data-kind="basic"] { width: min(300px, calc(100vw - 32px)); }
  /* Phones: the card is a sheet along the bottom edge (the form stays readable above it), the tab that reopens it sits
     where a thumb reaches, and the keyboard shortcut is not shown where there is no keyboard. */
  @media (max-width: 520px) {
    .wrap, .wrap[data-kind="basic"] { top: auto; bottom: calc(8px + env(safe-area-inset-bottom, 0px)); left: 8px; right: 8px; width: auto; max-height: min(66vh, calc(100vh - 24px)); }
    .pill { top: auto; bottom: calc(96px + env(safe-area-inset-bottom, 0px)); }
  }
  @media (pointer: coarse) { .go kbd { display: none; } }
  .found { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; margin: 10px 0 2px; }
  .found .fl { font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: .07em; color: var(--ink3); margin-right: 2px; }
  .tagc { font-size: 11.5px; font-weight: 650; padding: 3px 9px; border-radius: 999px; color: var(--acc); background: var(--tint); }
  .card.basic .go { margin-top: 10px; }
  /* after a fill: required fields still empty — one row with Next, and dashed outlines on the page */
  .gaps { display: flex; align-items: center; gap: 8px; margin-top: 8px; padding: 6px 6px 6px 10px; border-radius: 13px; font-size: 12px; font-weight: 640; line-height: 1.3; color: var(--warn); background: rgba(184,100,10,.1); }
  .gaps .ic { flex: none; }
  .gaps .gt { flex: 1; min-width: 0; }
  .gaps .gt b { font-weight: 800; font-variant-numeric: tabular-nums; }
  .gaps .nx { flex: none; display: inline-flex; align-items: center; gap: 4px; border: 0; border-radius: 9px; padding: 6px 8px 6px 11px; font: inherit; font-size: 12px; font-weight: 700; cursor: pointer; color: #fff; background: var(--acc); box-shadow: 0 3px 10px var(--tint2); }
  .gaps .nx:hover { filter: brightness(1.06); }
  .gaps.ok { color: var(--ok); background: rgba(22,138,74,.1); padding: 8px 10px; }
  .more { all: unset; display: block; margin-top: 2px; font-size: 11.5px; font-weight: 640; color: var(--ink2); cursor: pointer; border-radius: 6px; }
  .more:hover { color: var(--acc); text-decoration: underline; }
  .pend .more { margin-top: 0; }
  /* fill progress: the bar moves on with each step; long fills show the time so far */
  .prog { display: flex; align-items: center; gap: 8px; margin-top: 7px; }
  .prog .bar { flex: 1; margin-top: 0; }
  .bar.det i { width: var(--pw, 8%); background-image: linear-gradient(90deg, var(--acc), var(--acc2) 50%, var(--acc)); background-size: 200% 100%; animation: barflow 1.3s linear infinite; transition: width .6s cubic-bezier(.2,.8,.2,1); }
  @keyframes barflow { from { background-position: 100% 0; } to { background-position: -100% 0; } }
  .prog .el { flex: none; min-width: 30px; text-align: right; font-size: 11px; font-weight: 650; color: var(--ink2); font-variant-numeric: tabular-nums; }
  .slow { margin-top: 5px; font-size: 11.5px; color: var(--ink2); text-align: center; }
  /* the outlines on the page: a layer of the card's own (the page's fields are never restyled) */
  .rings { position: fixed; inset: 0; pointer-events: none; z-index: 2147483645; overflow: hidden; }
  .rg { position: absolute; box-sizing: border-box; border: 2px dashed rgba(184,100,10,.78); border-radius: 9px; pointer-events: none; }
  .rg.cur { border-style: solid; border-color: #b8640a; box-shadow: 0 0 0 4px rgba(184,100,10,.2); animation: rgIn .7s cubic-bezier(.2,.8,.2,1); }
  @keyframes rgIn { 0% { box-shadow: 0 0 0 14px rgba(184,100,10,0); } 45% { box-shadow: 0 0 0 7px rgba(184,100,10,.32); } 100% { box-shadow: 0 0 0 4px rgba(184,100,10,.2); } }
  @media (prefers-color-scheme: dark) { .gaps { background: rgba(251,191,36,.1); } .gaps.ok { background: rgba(74,222,128,.1); } }
  /* AI work for this page (a claude.ai answer, Claude Code, automatic essays): one quiet row, in the shape of .gaps */
  .ai { display: flex; align-items: center; gap: 8px; margin-top: 8px; padding: 6px 6px 6px 10px; min-height: 38px; border-radius: 13px; font-size: 12px; font-weight: 640; line-height: 1.3; color: var(--info); background: rgba(37,99,235,.09); }
  .ai .ic, .ai .spin { flex: none; }
  .ai .at { flex: 1; min-width: 0; }
  .ai .ax { flex: none; border: 0; border-radius: 9px; padding: 6px 11px; min-height: 28px; font: inherit; font-size: 12px; font-weight: 700; cursor: pointer; color: #fff; background: var(--acc); box-shadow: 0 3px 10px var(--tint2); }
  .ai .ax:hover { filter: brightness(1.06); }
  .ai .ax.quiet { color: inherit; background: transparent; box-shadow: none; text-decoration: underline; text-underline-offset: 2px; padding: 6px 5px; }
  .ai.ready { color: var(--ok); background: rgba(22,138,74,.1); } .ai.warn { color: var(--warn); background: rgba(184,100,10,.1); }
  .ai .spin.dark { width: 13px; height: 13px; }
  .ai.fresh { animation: aiIn .9s cubic-bezier(.2,.8,.2,1); }
  @keyframes aiIn { 0% { box-shadow: 0 0 0 0 currentColor; } 60% { box-shadow: 0 0 0 5px transparent; } 100% { box-shadow: none; } }
  .links a.hot { color: var(--acc); }
  .links a.hot::after { content: ""; display: inline-block; width: 6px; height: 6px; margin-left: 5px; border-radius: 50%; background: currentColor; vertical-align: 1px; }
  .pill .aid { width: 8px; height: 8px; border-radius: 50%; background: #fff; box-shadow: 0 0 0 2px rgba(255,255,255,.35); }
  .pill .aid.run { animation: aiPulse 1.4s ease-in-out infinite; }
  @keyframes aiPulse { 50% { opacity: .35; } }
  @media (prefers-color-scheme: dark) { .ai { background: rgba(125,211,252,.1); } .ai.ready { background: rgba(74,222,128,.1); } .ai.warn { background: rgba(251,191,36,.1); } .ai .ax:not(.quiet) { color: #0b0d15; } .pill .aid { background: #0b0d15; box-shadow: 0 0 0 2px rgba(0,0,0,.2); } }
  @media (forced-colors: active) { .ai { border: 1px solid CanvasText; } .ai .ax { border: 1px solid ButtonText; } .pill .aid { background: CanvasText; } }
  @media (pointer: coarse) { .ai .ax { min-height: 38px; } }
  /* short screens (a laptop at 125%): the results and Undo stay in view */
  @media (max-height: 760px) { .pend { max-height: 170px; } .card > .hint { display: none; } .dk { height: 34px; } .job { margin-top: 8px; } .match { margin-top: 8px; } .seg { margin: 8px 0; }
    .card.done .match, .card.done .kw { display: none; } }   /* after a fill the Tech / Finance switch still shows both scores */
  .kbd, .hint, .slow { text-wrap: balance; }
  .prog .el:empty { display: none; }
  @media (prefers-reduced-motion: reduce) {
    .rg.cur, .bar.det i { animation: none !important; }
    .wrap.enter, .seg.rub-r::before, .seg.rub-l::before, .toast, .ap-shiny, .st.fresh .tick, .bar i, .ai.fresh, .pill .aid.run { animation: none !important; }
    .spin { animation-duration: 2.4s !important; }                    /* (still turning, slowly: a frozen ring reads as "stuck") */
    .seg::before, .go, .st, .toast, .dk .dl, .card > .ap-light, .wrap.dodge { transition: none !important; } .go:hover, button.st:hover { transform: none; }
    .st.fresh .tick { stroke-dashoffset: 0; } .ap-shiny { color: inherit; background: none; } .ap-glare::after, .card > .ap-light { display: none; }
  }
  `;

  // line icons for the card (currentColor, 24-unit grid)
  const svg = (d, w) => `<svg class="ic" viewBox="0 0 24 24" width="${w || 18}" height="${w || 18}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const IC = {
    save: svg('<path d="M18 21l-6-3.6L6 21V5.5A2.5 2.5 0 0 1 8.5 3h7A2.5 2.5 0 0 1 18 5.5z"/>'),
    saved: svg('<path d="M18 21l-6-3.6L6 21V5.5A2.5 2.5 0 0 1 8.5 3h7A2.5 2.5 0 0 1 18 5.5z"/><path d="M9.2 10.2l2 2 3.6-3.8"/>'),
    tailor: svg('<path d="M12 3.5l1.7 4.1 4.1 1.7-4.1 1.7L12 15.1l-1.7-4.1-4.1-1.7 4.1-1.7z"/><path d="M18.5 14.5l.8 1.9 1.9.8-1.9.8-.8 1.9-.8-1.9-1.9-.8 1.9-.8z"/><path d="M5.5 15.5l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4-1.4-.6 1.4-.6z"/>'),
    letter: svg('<path d="M14 3H7.5A2.5 2.5 0 0 0 5 5.5v13A2.5 2.5 0 0 0 7.5 21h9a2.5 2.5 0 0 0 2.5-2.5V8z"/><path d="M14 3v5h5M8.8 13h6.4M8.8 16.6h4.4"/>'),
    outreach: svg('<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M3.5 7.5l8.5 5.7 8.5-5.7"/>'),
    interview: svg('<path d="M20.5 11.5a8 8 0 0 1-11.7 7.1L4 20l1.2-4.4a8 8 0 1 1 15.3-4.1z"/><path d="M9 10.4h.01M12.5 10.4h.01M16 10.4h.01" stroke-width="2.6"/>'),
    referrals: svg('<circle cx="9" cy="8.2" r="3.2"/><path d="M3.4 19.2a5.6 5.6 0 0 1 11.2 0"/><path d="M15.8 5.2a3.2 3.2 0 0 1 0 6M17.8 13.9a5.6 5.6 0 0 1 2.8 5.3"/>'),
    check: svg('<path class="tick" d="M5 12.6l4.3 4.3L19 7.2"/>', 16),
    pen: svg('<path d="M15.2 4.8l4 4L8.5 19.5 4 20l.5-4.5z"/><path d="M13.4 6.6l4 4"/>', 14),
    redo: svg('<path d="M20 11.5A8 8 0 1 1 17.6 5.8"/><path d="M20 4v5h-5"/>', 14),
    plane: svg('<path d="M21 3L10.2 13.8M21 3l-6.8 18-4-7.2L3 9.8z"/>', 14),
    bell: svg('<path d="M6 16.5V11a6 6 0 1 1 12 0v5.5l1.5 2H4.5z"/><path d="M10 20.5a2.2 2.2 0 0 0 4 0"/>', 14),
    down: svg('<path d="M12 5v14M6.5 13.5L12 19l5.5-5.5"/>', 14),
    alert: svg('<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.2M12 16.4h.01"/>', 16),
    done: svg('<circle cx="12" cy="12" r="9"/><path d="M8 12.4l2.7 2.7L16.2 9.6"/>', 16)
  };
  const LOGO = `<svg class="logo" viewBox="0 0 128 128" aria-hidden="true"><defs><linearGradient id="apbg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#262d7c"/><stop offset="1" stop-color="#0e1135"/></linearGradient><linearGradient id="apfa" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#a9b6ff"/><stop offset="1" stop-color="#4f66ee"/></linearGradient><linearGradient id="apfb" x1="1" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8ff0d8"/><stop offset="1" stop-color="#1fae8f"/></linearGradient><linearGradient id="apfc" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#c4b2ff"/><stop offset="1" stop-color="#7c5cf0"/></linearGradient></defs><rect x="6" y="6" width="116" height="116" rx="30" fill="url(#apbg)"/><g stroke-linejoin="round"><polygon points="64,24 64,72 25,97" fill="url(#apfa)"/><polygon points="64,24 103,97 64,72" fill="url(#apfb)"/><polygon points="25,97 64,72 103,97" fill="url(#apfc)"/><path d="M64 24 L64 72 M64 72 L25 97 M64 72 L103 97" stroke="#fff" stroke-opacity=".75" stroke-width="2.4" fill="none"/><polygon points="64,24 103,97 25,97" fill="none" stroke="#fff" stroke-width="5"/></g></svg>`;
  function ensureRoot() {
    if (host && host.isConnected) return;
    host = document.createElement('div');
    host.setAttribute('data-applypilot-ui', '');
    try { host.setAttribute('data-prism', chrome.runtime.getManifest().version); } catch (e) { /* (which build is on this page: for bug reports) */ }
    // Page CSS beats :host rules (Ashby gives every div line-height: 0, which collapsed the card): reset inline.
    host.style.cssText = 'all: initial !important; line-height: normal !important; display: block !important;';
    root = host.attachShadow({ mode: 'open' });
    mount = document.createElement('div'); root.appendChild(mount); drawerEl = null; state.drawer = '';
    root.addEventListener('keydown', cardKeys);
    (document.body || document.documentElement).appendChild(host);
  }
  // Layers that outlive a render (render() rewrites the card's HTML): the outlines drawn on the page, and a live region
  // that reads toasts and results out to screen readers.
  let ringsEl = null, liveEl = null;
  function mountLayers() {
    if (!root) return;
    if (!ringsEl) { ringsEl = document.createElement('div'); ringsEl.className = 'rings'; ringsEl.setAttribute('aria-hidden', 'true'); }
    if (!liveEl) { liveEl = document.createElement('div'); liveEl.className = 'ap-sr'; liveEl.setAttribute('role', 'status'); liveEl.setAttribute('aria-live', 'polite'); }
    root.appendChild(liveEl);
    placeDrawer();                                                  // (the card may have moved or grown)
    paintRings();                                                   // (mounts the outline layer only while there is something to outline)
  }
  function announce(text) { if (!liveEl) return; liveEl.textContent = ''; setTimeout(() => { if (liveEl) liveEl.textContent = String(text || ''); }, 60); }
  // Keyboard: Escape tucks the card away (focus goes to its tab); Enter / Space work on the few non-button controls.
  function cardKeys(e) {
    const t = e.target;
    if (!t || !t.closest) return;
    if (e.key === 'Escape' && !state.collapsed && !t.closest('input, select, textarea')) { e.preventDefault(); e.stopPropagation(); if (state.drawer) { closeDrawer(); return; } state.collapsed = true; state.focusPill = true; render(); return; }
    // the control's own handler gets the key press itself: t.click() would be a script's click, which every handler
    // that fills, saves or asks the background ignores (and a page script can press keys on the card too: isTrusted)
    if ((e.key === 'Enter' || e.key === ' ') && t.getAttribute('role') === 'button' && !/^(BUTTON|INPUT|SELECT|TEXTAREA)$/.test(t.tagName)) { e.preventDefault(); if (typeof t.onclick === 'function') t.onclick(e); }
  }
  // Your click or key press, not a page script's: the card sits in an open shadow root, so a page can reach its buttons.
  // Every handler that fills, runs AI, saves, learns or asks the background for anything checks it.
  const yours = ev => !!(ev && ev.isTrusted);

  function esc(s) { return U.escapeHtml(s); }
  function spark(ev) { try { const acc = getComputedStyle(root.querySelector('.wrap')).getPropertyValue('--acc2').trim() || '#5b73f2'; if (globalThis.APBits) globalThis.APBits.spark(ev, { color: acc, host: document.documentElement }); } catch (e) { /* cosmetic */ } }
  const pct = x => (x == null ? '–' : x + '%');
  const band = x => (x == null ? 'lo' : x >= 70 ? 'hi' : x >= 45 ? 'mid' : 'lo');

  // Hiding the card is scoped: on shared job boards it hides only that company's board, not every company on the ATS.
  function siteKey() {
    const h = location.hostname.replace(/^www\./, '');
    const seg = location.pathname.split('/').filter(Boolean).find(x => !/^[a-z]{2}(-[A-Za-z]{2})?$/.test(x)) || '';   // skip locale ("en-US") so a dismissal stays with one company board
    return /(greenhouse\.io|lever\.co|ashbyhq\.com|smartrecruiters\.com|workable\.com|myworkdayjobs\.com|icims\.com|bamboohr\.com)$/i.test(h) && seg ? `${h}/${seg}` : h;
  }
  function enableDrag() {
    const head = root.querySelector('.top'), wrap = root.querySelector('.wrap'); if (!head || !wrap) return;
    head.onpointerdown = e => {
      if (!yours(e) || e.target.closest('button')) return;
      const y0 = e.clientY, t0 = state.top || 16; head.classList.add('dragging'); head.setPointerCapture(e.pointerId);
      head.onpointermove = ev => { state.top = Math.max(8, Math.min(window.innerHeight - 120, t0 + ev.clientY - y0)); wrap.style.setProperty('--top', state.top + 'px'); };
      head.onpointerup = () => { head.onpointermove = null; head.classList.remove('dragging'); send({ type: 'panel.position', top: state.top }); };
    };
  }

  let lastRender = '';
  // ---- pieces of the card
  // How far a fill has got, from the step it reports (content.js / background.js progress texts): the bar moves on with
  // each step instead of sliding forever; the clock shows on fills that take a while (a cover letter, Claude).
  const PHASES = [[/pressing apply/i, 6], [/uploading your resume/i, 16], [/letting the site read/i, 30], [/filling the form/i, 48], [/follow-up/i, 66], [/what the site changed/i, 80], [/cover letter/i, 86], [/asking claude/i, 90]];
  const phasePct = t => { for (const [re, p] of PHASES) if (re.test(t || '')) return p; return null; };
  function elapsed() { const s = Math.round((Date.now() - (state.fillT0 || Date.now())) / 1000); return s >= 4 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : ''; }
  function busyBar() {
    const p = phasePct(state.progress), slow = /cover letter|claude/i.test(state.progress || '');
    return `<div class="prog"><div class="bar${p != null ? ' det' : ''}"${p != null ? ` style="--pw:${p}%"` : ''}><i></i></div><span class="el" aria-hidden="true">${elapsed()}</span></div>${slow ? '<div class="slow">Writing with AI can take a minute or two.</div>' : ''}`;
  }
  const cntHtml = (k, n) => { const sh = state.shownCounts || {}; return `<b class="ap-count" data-k="${k}" data-to="${n}" data-shown="${sh[k] != null ? sh[k] : 0}"><span class="ap-sr">${n}</span></b>`; };
  const lk = (a, text, hidden) => `<a data-a="${a}" role="button" tabindex="0"${hidden ? ' style="display:none"' : ''}>${text}</a>`;
  // "Review & essays", marked while answers from Claude wait there
  const reviewLink = (text, hidden) => { const n = aiNow().ready.length; return `<a data-a="details" role="button" tabindex="0"${n ? ' class="hot"' : ''}${hidden ? ' style="display:none"' : ''}>${text}${n ? '<span class="ap-sr"> (answers ready)</span>' : ''}</a>`; };
  const toastHtml = () => state.toast ? `<div class="toast swipe${state.toast.err ? ' err' : ' ok'}" title="Swipe to dismiss">${state.toast.err ? IC.bell : IC.check}<span>${esc(state.toast.text)}</span><i class="life" style="animation-delay:-${Math.min(6000, Date.now() - (state.toast.at || Date.now()))}ms"></i></div>` : '';
  function statsHtml(counts, need, needWord, essays) {
    const sh = state.shownCounts || {};
    return `<div class="stats"><div class="st ok${sh.filled !== (counts.filled || 0) ? ' fresh' : ''}">${IC.check}${cntHtml('filled', counts.filled || 0)} <span class="sl">filled</span></div>${need ? `<button class="st warn" data-a="needs" title="Show the next one on the page">${cntHtml('need', need)} <span class="sl">${needWord}</span></button>` : ''}${essays && counts.essay ? `<button class="st info" data-a="essays" title="Draft them in the Essays tab">${cntHtml('essay', counts.essay)} <span class="sl">essay${counts.essay > 1 ? 's' : ''}</span></button>` : ''}</div>`;
  }
  // after a fill: how many required fields are still empty, and Next to walk to them (see gapList)
  function gapsHtml() {
    if (!state.result || state.filling) return '';
    const n = state.gaps.length;
    if (n) return `<div class="gaps" role="group" aria-label="Required fields still empty">${IC.alert}<span class="gt"><b>${n}</b> required field${n === 1 ? '' : 's'} still empty</span><button class="nx" data-a="next" title="Go to the next one (Alt+Shift+N)" aria-keyshortcuts="Alt+Shift+N">Next${IC.down}</button></div>`;
    return state.reqSeen ? `<div class="gaps ok">${IC.done}<span class="gt">Required fields look complete. Check your answers, then submit yourself.</span></div>` : '';
  }
  // the questions Prism left for you, each with its own picker; the count matches the "need you" tile
  function pendHtml(r, need) {
    const p = (r && r.pending) || [];
    if (!p.length) return need ? `<button class="more" data-a="details">See what needs you in Review</button>` : '';
    const total = Math.max(need, p.length), shown = p.slice(0, 6), more = total - shown.length;
    return `<div class="pend"><h4>Needs you · ${total}</h4>${shown.map(pqHtml).join('')}${more > 0 ? `<button class="more" data-a="details">+${more} more in Review</button>` : ''}</div>`;
  }
  function pqHtml(q, i) {
    const label = String(q.label || '').replace(/(\s*[*✱＊])+\s*$/, '');      // the page's own "*" (the card marks required once)
    const ph = q.attempted && !/^__[A-Z0-9_]+__$/.test(q.attempted) ? 'e.g. ' + q.attempted : q.kind === 'textarea' ? 'Type or paste your answer' : 'Your answer';   // never an internal token
    const v = (state.pendVals || {})[q.rawId], name = esc(U.clamp(label, 80));   // (a typed answer belongs to its question, not to a position in the list)
    // something to do by hand on the page (content.js: a site that takes one job at a time): the line and its note, no box
    if (q.kind === 'manual') return `<div class="pq" data-rid="${esc(q.frameId + '|' + q.rawId)}"><div class="pl" data-goto="${i}" role="button" tabindex="0" title="Show it on the page">${esc(U.clamp(label, 110))}</div>${q.note ? `<div class="why">${esc(U.clamp(q.note, 420))}</div>` : ''}</div>`;
    const shown = U.clamp(label, 110), cut = q.required ? shown.search(/\S+$/) : -1;   // the "*" stays on the line of the last word
    return `<div class="pq" data-rid="${esc(q.frameId + '|' + q.rawId)}"><div class="pl" data-goto="${i}" role="button" tabindex="0" title="Show this question on the page">${cut > 0 ? `${esc(shown.slice(0, cut))}<span class="nw">${esc(shown.slice(cut))}<span class="rq" aria-hidden="true" title="Required">*</span></span><span class="ap-sr"> (required)</span>` : `${esc(shown)}${q.required ? '<span class="rq" aria-hidden="true" title="Required">*</span><span class="ap-sr"> (required)</span>' : ''}`}${q.wrong ? `<span class="wrong">shows “${esc(U.clamp(q.wrong, 40))}”</span>` : ''}${q.note && /isn't in this list/.test(q.note) ? `<div class="why">${esc(U.clamp(q.note, 170))}</div>` : ''}</div>` +
      `<div class="pc">${q.options.length ? `<select data-pi="${i}" aria-label="${name}"><option value="">Choose…</option>${q.options.map(o => `<option ${v === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>` : `<input data-pi="${i}" value="${esc(v || '')}" placeholder="${esc(ph)}" aria-label="${name}">`}<button data-fill="${i}">Fill</button></div></div>`;
  }
  // Re-rendering rebuilds the card: keep the keyboard focus (and the caret) where it was.
  function focusKey() {
    const a = root && root.activeElement; if (!a) return null;
    const d = a.dataset || {}, pq = a.closest && a.closest('.pq[data-rid]');
    const inQ = pq ? `.pq[data-rid="${cssEsc(pq.dataset.rid)}"] ` : '';   // a question's box keeps its place by question, not by position
    const sel = d.pi != null ? inQ + '[data-pi]' : d.fill != null ? inQ + '[data-fill]' : d.goto != null ? inQ + '.pl' : d.a ? `[data-a="${d.a}"]` : d.m ? `[data-m="${d.m}"]` : a.classList.contains('coin') ? '.coin' : a.classList.contains('go') ? '.go' : null;
    let s = null, e = null; try { s = a.selectionStart; e = a.selectionEnd; } catch (x) { /* not a text box */ }
    return sel ? { sel, s, e } : null;
  }
  function restoreFocus(k) {
    if (!k) return;
    const n = root.querySelector(k.sel); if (!n) return;
    try { n.focus({ preventScroll: true }); if (k.s != null && n.setSelectionRange) n.setSelectionRange(k.s, k.e); } catch (x) { /* ignore */ }
  }

  // ---- Review & essays, inside the card. Everything the toolbar's dropdown does — each field Prism filled and what it
  // put there, the ones that need you, essays to draft, edit and insert, your learned answers, the cover letter — is the
  // popup's own page shown in a frame beside the card (over it on a narrow window). A frame, because the page under the
  // card can read the card's HTML but not a frame's; and kept outside the HTML render() rewrites, because a frame that
  // is rebuilt loses the draft you are typing.
  const DRAWER_CSS = `
    .apdw { position: fixed; z-index: 2147483646; width: 400px; border-radius: 22px; overflow: hidden; display: flex; flex-direction: column; background: #e4e7f1; border: 1px solid rgba(255,255,255,.82); box-shadow: 0 24px 60px rgba(20,28,60,.18), 0 2px 4px rgba(20,28,60,.06); animation: apdwin .26s cubic-bezier(.2,.8,.2,1); }
    .apdw[hidden] { display: none; }
    .apdw .dwbar { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 7px 8px 7px 14px; font: 650 12px/1.2 -apple-system, "Segoe UI Variable Text", "Segoe UI", Inter, Roboto, Helvetica, Arial, sans-serif; letter-spacing: .02em; color: rgba(17,21,39,.64); border-bottom: 1px solid rgba(16,24,40,.09); }
    .apdw .dwx { all: unset; cursor: pointer; width: 24px; height: 24px; border-radius: 8px; display: grid; place-items: center; font-size: 16px; line-height: 1; color: inherit; }
    .apdw .dwx:hover, .apdw .dwx:focus-visible { background: rgba(16,24,40,.08); }
    .apdw .dwx:focus-visible { outline: 2px solid #3451e6; outline-offset: 1px; }
    .apdw iframe { flex: 1 1 auto; width: 100%; min-height: 0; border: 0; display: block; background: transparent; color-scheme: light dark; }
    @keyframes apdwin { from { opacity: 0; transform: translateX(14px); } to { opacity: 1; transform: none; } }
    @media (prefers-color-scheme: dark) { .apdw { background: #070912; border-color: rgba(255,255,255,.13); box-shadow: 0 24px 60px rgba(0,0,0,.55); } .apdw .dwbar { color: rgba(237,239,247,.7); border-bottom-color: rgba(255,255,255,.1); } .apdw .dwx:hover, .apdw .dwx:focus-visible { background: rgba(255,255,255,.1); } .apdw .dwx:focus-visible { outline-color: #7f93ff; } }
    @media (prefers-reduced-motion: reduce) { .apdw { animation: none; } }
    @media (forced-colors: active) { .apdw { background: Canvas; border: 1px solid CanvasText; } .apdw .dwbar { border-bottom-color: CanvasText; } }
    @media (pointer: coarse) { .apdw .dwx { width: 40px; height: 40px; } }`;
  function placeDrawer() {
    if (!drawerEl || drawerEl.hidden) return;
    const w = root.querySelector('.wrap'), r = w ? w.getBoundingClientRect() : { top: 16, left: innerWidth - 338, right: innerWidth - 16 };
    // the review's own page gets at least 340 px under the bar wherever the window has room: the drawer moves up from
    // the card's top if it must (a card dragged low, a short window); on a window shorter than that it takes all of it
    const bar = (drawerEl.querySelector('.dwbar') || {}).offsetHeight || 39, want = 340 + bar;
    const top = Math.max(8, Math.min(r.top, innerHeight - want - 12)), beside = r.left - 410 >= 8;
    const right = beside ? innerWidth - r.left + 10 : Math.max(8, innerWidth - r.right);
    drawerEl.style.top = top + 'px';
    drawerEl.style.right = right + 'px';
    drawerEl.style.width = Math.max(240, Math.min(400, innerWidth - right - 8)) + 'px';
    drawerEl.style.height = Math.max(Math.min(want, innerHeight - top - 8), Math.min(innerHeight > 900 ? 720 : 640, innerHeight - top - 12)) + 'px';
  }
  function openDrawer(tab) {
    ensureRoot();
    if (!drawerEl) {
      drawerEl = document.createElement('div'); drawerEl.className = 'apdw'; drawerEl.setAttribute('data-applypilot-ui', 'drawer'); drawerEl.setAttribute('role', 'dialog'); drawerEl.setAttribute('aria-label', 'Prism: review and essays');
      drawerEl.innerHTML = `<style>${DRAWER_CSS}</style><div class="dwbar"><span>Review &amp; essays</span><button class="dwx" type="button" aria-label="Close review" title="Close (Esc)">×</button></div><iframe title="Prism: review and essays" allow="clipboard-read; clipboard-write"></iframe>`;
      drawerEl.querySelector('.dwx').addEventListener('click', closeDrawer);
      drawerEl.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); closeDrawer(); } });
      root.appendChild(drawerEl);
      addEventListener('resize', placeDrawer);
    }
    state.drawer = tab || 'fill'; state.drawerReady = false;
    for (const j of Object.values(state.ai)) if (aiForPage(j) && !AI_LIVE.includes(j.status)) state.aiSeen[j.id] = true;   // the review shows them now
    drawerEl.hidden = false; placeDrawer();
    // mode: this page's Tech / Finance choice, so the frame's switch starts where the card's is (webui reads it)
    state.drawerCode = Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join(''); state.drawerFrame = null;   // one-time code (see embedOpen)
    drawerEl.querySelector('iframe').src = chrome.runtime.getURL('popup/popup.html') + '?embed=1' + (tab ? '&tab=' + encodeURIComponent(tab) : '') + '&mode=' + (state.mode === 'finance' ? 'finance' : 'tech') + '&n=' + state.drawerCode + '&t=' + Date.now();
    render();
    // a site that will not show the frame: the toolbar's own dropdown, as before
    clearTimeout(state.drawerT);
    state.drawerT = setTimeout(async () => { if (!state.drawer || state.drawerReady) return; closeDrawer(); const r = await send({ type: 'panel.openPopup', tab: tab || '' }); if (!r || !r.ok) toast('Click the Prism icon in the toolbar to review fields and draft essays.'); }, 3500);
  }
  function closeDrawer() {
    clearTimeout(state.drawerT); state.drawer = ''; state.drawerReady = false;
    if (!drawerEl) return;
    drawerEl.hidden = true; try { drawerEl.querySelector('iframe').src = 'about:blank'; } catch (e) { /* ignore */ }
    const l = root && root.querySelector('[data-a="details"]'); if (l && l.focus) try { l.focus(); } catch (e) { /* ignore */ }
  }
  function render(force) {
    if (gone()) return;
    ensureRoot();
    const c = ctx();
    const m = state.match && state.match[state.mode];
    const sig = JSON.stringify([state.basicForm, state.basicTags, state.mode, state.collapsed, state.filling, state.progress, state.undoClose, state.result && state.result.counts, state.result && state.result.pending && state.result.pending.length, c.jobTitle, c.company, state.match, state.tracked && [state.tracked.id, state.tracked.status], state.showKw, state.toast, state.busy, state.watch, state.formRelevant, state.canStart, state.editCo, state.gaps.length, !!state.reqSeen, aiRow(), essayRow()]);
    if (!force && sig === lastRender && root.querySelector('.wrap')) return;
    lastRender = sig;
    const keep = focusKey();
    try { const old = root.querySelector('.card'); if (old && old.__glass) old.__glass.destroy(); } catch (e) { /* ignore */ }   // the card is rebuilt below
    const enter = !state.entered; state.entered = true;
    if (state.collapsed || state.drawer) { dodgeEl = null; state.dodge = false; }   // (stepping back is only for the open card)
    if (state.collapsed) {
      const n = state.result ? state.gaps.length : 0, s = aiNow(), run = s.wait.length || s.writing.length || !!state.essayRun;
      const aiTxt = s.ready.length ? ` — ${aiWhat(s.ready, true).toLowerCase()} ready` : s.wait.length ? ' — press Send in claude.ai' : run ? ' — writing essays' : '';
      mount.innerHTML = `<style>${CSS}</style><div class="wrap" data-mode="${state.mode}"><button class="pill" title="Show Prism" aria-label="Show the Prism card${n ? ` — ${n} required field${n === 1 ? '' : 's'} still empty` : ''}${aiTxt}">${LOGO}${m && m.score != null ? `<span>${m.score}%</span>` : ''}${n ? `<b class="bdg">${n}</b>` : ''}${s.ready.length || run ? `<i class="aid${run && !s.ready.length ? ' run' : ''}" aria-hidden="true"></i>` : ''}</button></div>`;
      const pill = root.querySelector('.pill');
      pill.onclick = ev => { if (!yours(ev)) return; state.collapsed = false; state.entered = false; render(); if (ev.detail === 0) { const f = root.querySelector('.go:not([disabled]), .ib'); if (f) f.focus(); } };   // (from the keyboard: focus lands in the card)
      if (state.focusPill) { state.focusPill = false; try { pill.focus(); } catch (e) { /* ignore */ } }
      mountLayers();
      return;
    }
    const r = state.result;
    const counts = r ? r.counts : null;
    const need = counts ? (counts.unmatched || 0) + (counts['needs-you'] || 0) : 0;
    const busy = state.filling;
    const tr = state.tracked;
    const sc = mode => { const x = state.match && state.match[mode]; return x && x.score != null ? `<small>${x.score}%</small>` : ''; };
    const chips = (list, cls, max) => list.slice(0, max).map(k => `<span class="chip ${cls}">${esc(k)}</span>`).join('') + (list.length > max ? `<span class="chip">+${list.length - max}</span>` : '');
    const matchHtml = m && m.score != null ? `
        <div class="match" data-a="kw" role="button" tabindex="0" aria-expanded="${!!state.showKw}" title="${state.showKw ? 'Hide' : 'Show'} the keywords"><div class="ring ${band(m.score)}" style="--p:${m.score}">${pct(m.score)}</div>
          <div><div class="mt">Keyword match <small>· ${state.mode === 'finance' ? 'Finance' : 'Tech'} resume</small></div><div class="muted">${m.matched.length} of ${m.total} keywords on your resume${state.match.fromCache ? ' (from the posting)' : ''}</div></div>
          <div class="caret" aria-hidden="true">${state.showKw ? '▲' : '▼'}</div></div>
        ${state.showKw ? `<div class="kw">${m.missing.length ? `<h4>Missing (${m.missing.length})</h4>${chips(m.missing, 'miss', 12)}` : '<h4>Nothing missing</h4>'}
          ${m.matched.length ? `<h4>On your resume (${m.matched.length})</h4>${chips(m.matched, 'hit', 10)}` : ''}</div>` : ''}` : '';
    const savedLabel = tr ? (tr.status === 'Saved' ? '✓ Saved' : '✓ ' + tr.status) : 'Save job';
    const goHtml = idle => `<button class="go ap-glare${busy ? ' busy' : ''}" ${busy ? 'disabled aria-busy="true"' : ''}>${busy ? `<span class="spin" aria-hidden="true"></span><span class="ap-shiny">${esc(state.progress || 'Filling…')}</span>` : idle}</button>`;
    if (state.basicForm && !state.formRelevant) {
      // the form's name — not the question on screen (Typeform's heading is "1 → What's your first name?")
      const jt = c.jobTitle && c.jobTitle !== location.hostname ? c.jobTitle : '';
      const asked = /\?\s*$/.test(jt) || /^\s*\d{1,3}\s*[.):→\-]/.test(jt);
      const title = U.clamp((!asked && jt) || document.title || jt || 'This form', 80);
      mount.innerHTML = `<style>${CSS}</style>
      <div class="wrap${enter ? ' enter' : ''}${state.dodge ? ' dodge' : ''}" data-mode="${state.mode}" data-kind="basic" style="--top:${state.top || 16}px"><div class="card basic"><i class="ap-light" aria-hidden="true"></i>
        ${state.undoClose ? `<div class="undo">Hidden on ${esc(siteKey().replace(/^www\./, ''))} for 30 days. ${lk('unclose', 'Undo')}</div>` : ''}
        <div class="top" title="Drag to move">${LOGO}<div class="brand">Prism</div><div class="sp"></div>
          <button class="ib" data-a="min" title="Minimize (Esc)" aria-label="Minimize">–</button><button class="ib" data-a="close" title="Don't offer on this site" aria-label="Don't offer on this site">×</button></div>
        <div class="job"><div class="role">${esc(title)}</div><div class="muted">${esc(location.hostname.replace(/^www\./, ''))}</div></div>
        ${!counts && state.basicTags.length ? `<div class="found"><span class="fl">Can fill</span>${state.basicTags.map(t => `<span class="tagc">${esc(t)}</span>`).join('')}</div>` : ''}
        ${goHtml(`<span>${r ? 'Fill again' : 'Fill my details'}</span><kbd>Alt+Shift+F</kbd>`)}${busy ? busyBar() : ''}
        ${counts ? statsHtml(counts, need, 'left for you', false) : `<div class="hint">Just your basics · nothing is submitted</div>`}
        ${gapsHtml()}
        ${aiRow()}
        ${updVersion ? `<div class="note upd" title="The files in Prism's folder are newer than the version that is running. Open chrome://extensions and press the reload arrow on Prism. What is filled in on open pages stays.">${IC.redo}<span>Prism ${esc(updVersion)} is installed but not running yet. Reload Prism on chrome://extensions to use it.</span></div>` : ''}
        ${toastHtml()}
        <div class="links">${lk('undo', 'Undo', !r)}${reviewLink('Review', !r && !aiNow().ready.length)}<span class="sp"></span>${lk('settings', 'Settings')}</div>
      </div></div>`;
      const go = root.querySelector('.go'); if (go) go.onclick = ev => { if (!yours(ev)) return; spark(ev); fill(false); };
      enableDrag();
      mount.querySelectorAll('[data-a]').forEach(a => a.onclick = ev => action(a.dataset.a, ev));
      try { if (globalThis.APGlass) globalThis.APGlass.surface(root.querySelector('.card')); } catch (e) { /* plain frosted card */ }
      const B = globalThis.APBits;
      if (B) try {
        B.spotlight(root.querySelector('.card'));
        state.shownCounts = state.shownCounts || {};
        for (const el of root.querySelectorAll('.ap-count')) { const k = el.dataset.k, to = +el.dataset.to; if (state.shownCounts[k] !== to) { B.countUp(el, to, { from: +el.dataset.shown || 0 }); state.shownCounts[k] = to; } }
        const t = root.querySelector('.toast.swipe'); if (t) B.swipeAway(t, () => { state.toast = null; clearTimeout(state.toastT); render(); });
      } catch (e) { /* cosmetic only */ }
      mountLayers(); restoreFocus(keep);
      return;
    }
    // Before a fill the job tools sit under the main button; after it, what is left for you comes first.
    const dock = `<div class="dock" role="toolbar" aria-label="Job tools">
          <button class="sec dk${tr ? ' done' : ''}" data-a="save" title="${tr ? 'In your tracker as ' + esc(tr.status) : 'Save this job to your tracker'}"><span class="ap-dock-ic">${tr ? IC.saved : IC.save}</span><span class="dl">${savedLabel}</span></button>
          <button class="sec dk" data-a="tailor" title="${m && m.total ? 'Claude rewrites your resume for this role (truthfully)' : 'Needs a job description on the page'}" ${state.busy === 'tailor' || !(m && m.total) ? 'disabled' : ''}><span class="ap-dock-ic">${state.busy === 'tailor' ? '<span class="spin dark"></span>' : IC.tailor}</span><span class="dl">${state.busy === 'tailor' ? 'Tailoring…' : 'Tailor'}</span><span class="ap-sr"> resume</span></button>
          <button class="dk" data-a="ai:cover" title="Claude writes a cover letter for this role (used automatically when you autofill here)"><span class="ap-dock-ic">${state.busy === 'cover' ? '<span class="spin dark"></span>' : IC.letter}</span><span class="dl">Letter</span><span class="ap-sr"> (cover letter)</span></button>
          <button class="dk" data-a="ai:outreach" title="Recruiter, alumni, referral and follow-up messages"><span class="ap-dock-ic">${state.busy === 'outreach' ? '<span class="spin dark"></span>' : IC.outreach}</span><span class="dl">Outreach</span></button>
          <button class="dk" data-a="ai:interview" title="Likely questions and a mock interview"><span class="ap-dock-ic">${state.busy === 'interview' ? '<span class="spin dark"></span>' : IC.interview}</span><span class="dl">Interview</span><span class="ap-sr"> prep</span></button>
          <button class="dk" data-a="referrals" title="Find alumni of your school and recruiters at this company on LinkedIn"><span class="ap-dock-ic">${IC.referrals}</span><span class="dl">Referrals</span></button>
        </div>`;
    mount.innerHTML = `<style>${CSS}</style>
      <div class="wrap${enter ? ' enter' : ''}${state.dodge ? ' dodge' : ''}" data-mode="${state.mode}" style="--top:${state.top || 16}px"><div class="card${counts ? ' done' : ''}"${busy ? ' aria-busy="true"' : ''}><i class="ap-light" aria-hidden="true"></i>
        ${state.undoClose ? `<div class="undo">Hidden on ${esc(siteKey().replace(/^www\./, ''))} for 30 days. ${lk('unclose', 'Undo')}</div>` : ''}
        <div class="top" title="Drag to move">${LOGO}<div class="brand">Prism</div><div class="sp"></div>
          <button class="ib" data-a="min" title="Minimize (Esc)" aria-label="Minimize">–</button><button class="ib" data-a="close" title="Hide on this site" aria-label="Hide on this site">×</button></div>
        <div class="job"><div class="role">${esc(U.clamp(c.jobTitle || document.title, 90))}</div>${state.editCo
          ? `<div class="coed"><input class="coin" value="${esc(state.coDraft != null ? state.coDraft : (c.company || ''))}" placeholder="Company name" aria-label="Company name" maxlength="80"><button data-a="cosave">Save</button><button class="lnk" data-a="cocancel">Cancel</button></div>`
          : `<button class="co${c.company ? '' : ' missing'}" data-a="editco" title="${c.company ? 'Not the right company? Click to fix it — cover letters and answers use this name' : 'Add the company name — cover letters and answers use it'}">${esc(c.company || 'Add the company name')}<span class="pen" aria-hidden="true">✎</span></button>`}</div>
        ${dueLine()}
        ${matchHtml}
        <div class="seg${state.segAnim ? ' rub-' + state.segAnim : ''}" role="group" aria-label="Resume to use"><button data-m="tech" aria-pressed="${state.mode === 'tech'}">Tech${sc('tech')}</button><button data-m="finance" aria-pressed="${state.mode === 'finance'}">Finance${sc('finance')}</button></div>
        ${state.formRelevant ? `${goHtml(`<span>${r ? 'Fill again' : 'Autofill this page'}</span><kbd>Alt+Shift+F</kbd>`)}${busy ? busyBar() : ''}` : (state.canStart ? `<button class="go ap-glare${busy ? ' busy' : ''}" data-a="start" ${busy ? 'disabled' : ''}>${busy ? `<span class="spin" aria-hidden="true"></span><span class="ap-shiny">Pressing Apply…</span>` : '<span>Apply &amp; autofill</span>'}</button><div class="kbd">${busy ? '' : 'Presses Apply, then fills each step. Sign in if the site asks.'}</div>` : '')}
        ${counts ? '' : dock}
        ${counts ? `${statsHtml(counts, need, 'need you', true)}${counts.memory || counts.kept ? `<div class="chips">${counts.memory ? `<span class="chip mem" title="Answered from your memory — no AI call">${counts.memory} from memory</span>` : ''}${counts.kept ? `<span class="chip" title="These already had an answer, so Prism left them as they were">${counts.kept} kept</span>` : ''}</div>` : ''}` : (state.formRelevant ? `<div class="hint">${state.mode === 'finance' ? 'Finance' : 'Tech'} resume · nothing is submitted for you</div>` : '')}
        ${gapsHtml()}
        ${pendHtml(r, need)}
        ${aiRow()}${essayRow()}
        ${r && r.note ? `<div class="note">${/cover letter|resume/i.test(r.note) ? IC.pen : IC.redo}<span>${esc(r.note)}</span></div>` : ''}${r && r.coverTailored && !r.note ? `<div class="note">${IC.pen}<span>Cover letter written for this job</span></div>` : ''}
        ${state.apNote ? `<div class="note ok">${IC.plane}<span>${esc(state.apNote)}</span></div>` : ''}
        ${state.closing ? `<div class="toast ok">${IC.check}<span>Submitted and logged in your tracker — closing this tab in ${Math.max(0, Math.ceil((state.closing.until - Date.now()) / 1000))} s</span><button class="lnk" data-a="keepopen">Keep open</button></div>` : ''}
        ${counts ? dock : ''}
        ${updVersion ? `<div class="note upd" title="The files in Prism's folder are newer than the version that is running. Open chrome://extensions and press the reload arrow on Prism. What is filled in on open pages stays.">${IC.redo}<span>Prism ${esc(updVersion)} is installed but not running yet. Reload Prism on chrome://extensions to use it.</span></div>` : ''}
        ${toastHtml()}
        <div class="links">${reviewLink('Review &amp; essays')}${lk('undo', 'Undo', !r)}${state.watch ? lk('watch', state.watch.watch ? '✓ Watching' : 'Job alerts') : ''}<span class="sp"></span>${lk('dashboard', 'Tracker')}${lk('settings', 'Settings')}</div>
      </div></div>`;
    root.querySelectorAll('.seg button').forEach(b => b.onclick = ev => { if (yours(ev)) setMode(b.dataset.m); });
    const go = root.querySelector('.go'); if (go && !go.dataset.a) go.onclick = ev => { if (!yours(ev)) return; spark(ev); fill(false); };
    const B = globalThis.APBits;
    if (B) {
      try {
        const card = root.querySelector('.card');
        B.spotlight(card);
        B.dock(root.querySelector('.dock'), '.dk');
        const pend = root.querySelector('.pend'); if (pend) B.edgeFade(pend);
        state.shownCounts = state.shownCounts || {};
        for (const el of root.querySelectorAll('.ap-count')) { const k = el.dataset.k, to = +el.dataset.to; if (state.shownCounts[k] !== to) { B.countUp(el, to, { from: +el.dataset.shown || 0 }); state.shownCounts[k] = to; } }
        const t = root.querySelector('.toast.swipe'); if (t) B.swipeAway(t, () => { state.toast = null; clearTimeout(state.toastT); render(); });
      } catch (e) { /* cosmetic only */ }
    }
    const coin = root.querySelector('.coin');
    if (coin) { coin.oninput = ev => { if (yours(ev)) state.coDraft = coin.value; }; coin.onkeydown = e => { if (!yours(e)) return; if (e.key === 'Enter') { e.preventDefault(); action('cosave', e); } else if (e.key === 'Escape') action('cocancel', e); }; if (!state.coFocused) { state.coFocused = true; setTimeout(() => { try { coin.focus(); coin.select(); } catch (e) { /* ignore */ } }, 0); } }
    // an answer in "Needs you" is what you typed or picked: a page script writing into the box is not (it would be learned)
    root.querySelectorAll('[data-pi]').forEach(inp => { const h = ev => { if (!yours(ev)) return; const q = ((state.result || {}).pending || [])[+inp.dataset.pi]; if (q) { state.pendVals = state.pendVals || {}; state.pendVals[q.rawId] = inp.value; } }; inp.oninput = h; inp.onchange = h; inp.onkeydown = e => { if (e.key === 'Enter' && yours(e)) { h(e); answerPending(+inp.dataset.pi, e); } }; });
    root.querySelectorAll('[data-fill]').forEach(b => b.onclick = ev => answerPending(+b.dataset.fill, ev));
    root.querySelectorAll('.pl[data-goto]').forEach(l => l.onclick = ev => { if (!yours(ev)) return; const q = state.result && state.result.pending && state.result.pending[+l.dataset.goto]; if (q) goTo(q); });
    enableDrag();
    mount.querySelectorAll('[data-a]').forEach(a => a.onclick = ev => action(a.dataset.a, ev));
    try { if (globalThis.APGlass) globalThis.APGlass.surface(root.querySelector('.card')); } catch (e) { /* plain frosted card */ }
    mountLayers(); restoreFocus(keep);
  }
  try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (root && root.querySelector('.card')) render(true); }); } catch (e) { /* ignore */ }

  // the posting's application deadline: "Applications close Nov 15 · in 11 days", "Rolling deadline — apply early"
  function dueLine() {
    const d = state.match && state.match.deadline; if (!d || (!d.ts && !d.rolling)) return '';
    const tip = esc(d.text ? 'From the posting: ' + d.text : 'From the posting');
    if (!d.ts) return `<div class="due roll" title="${tip}">Rolling deadline — apply early</div>`;
    const day = t => { const x = new Date(t); x.setHours(0, 0, 0, 0); return x.getTime(); };
    const days = Math.round((day(d.ts) - day(Date.now())) / 864e5), when = new Date(d.ts).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    if (d.ts < Date.now()) return `<div class="due past" title="${tip}">Applications closed ${esc(when)}</div>`;
    const txt = days <= 0 ? 'Applications close today' : days === 1 ? 'Applications close tomorrow' : `Applications close ${when} · in ${days} days`;
    return `<div class="due ${days <= 3 ? 'soon' : days <= 7 ? 'week' : ''}" title="${tip}">${esc(txt)}</div>`;
  }
  function toast(text, err) { state.toast = { text, err: !!err, at: Date.now() }; render(); announce(text); clearTimeout(state.toastT); state.toastT = setTimeout(() => { state.toast = null; render(); }, 6000); }

  // ---- AI work for this page: an answer coming back from claude.ai (the round trip in claudeai.js), a Claude Code run,
  // automatic essays (op 'essays'). Content scripts can't read chrome.storage.session, where the jobs live, so the card
  // is told: background.js pushes the jobs of this tab whenever one changes (op 'ai'), and the card asks once when it
  // shows (panel.ai). Only a summary comes here — never the answer's text.
  const AI_LIVE = ['opening', 'waiting-send', 'signin', 'writing'], AI_TROUBLE = ['error', 'unreadable'], AI_GONE = ['expired', 'cancelled'];   // (signin: the job goes on once you are signed in)
  const keyUrl = u => String(u || '').split('#')[0].replace(/\/+$/, '');
  // a job belongs to the page whose address is in its key (essay:<url>#<field>, batch:<url>, cover:<url>)
  const aiForPage = j => { const m = /^(essay|batch|cover):(.*)$/.exec(j.key || ''); return !!m && keyUrl(m[2]) === keyUrl(location.href); };
  function aiJob(j, quiet) {
    if (!j || typeof j !== 'object' || !j.jobId || typeof j.status !== 'string') return;
    const id = String(j.jobId), prev = state.ai[id];
    const n = Array.isArray(j.answers) ? j.answers.length : Math.round(+j.count || (j.meta && +j.meta.count) || 1);
    const job = { id, key: String(j.key || ''), kind: /^(essay|batch|cover)$/.test(j.kind) ? j.kind : 'essay', status: j.status, count: Math.max(1, Math.min(40, n || 1)), error: j.error ? U.clamp(String(j.error), 90) : '', reason: String(j.reason || '').slice(0, 40), route: j.route === 'claudecode' ? 'claudecode' : 'claudeai', at: +j.updatedAt || Date.now() };
    if (prev && prev.at > job.at) return;                            // (an older update arriving late)
    for (const [k, o] of Object.entries(state.ai)) if (k !== id && o.key === job.key) delete state.ai[k];   // a new job for the same question replaces the old one
    state.ai[id] = job;
    if (quiet || (prev && prev.status === job.status)) return;
    if (job.status === 'done' && aiForPage(job)) {
      if (state.drawer) state.aiSeen[id] = true;                       // the review is open: the answer shows up there
      else { state.aiFresh = Date.now(); announce(`${aiWhat([job], true)} ready. Open Review & essays.`); }
    }
    if (AI_GONE.includes(job.status)) setTimeout(() => { if (state.shown) render(); }, 61e3);   // that line goes after a minute
  }
  // "your essay", "3 essays", "your cover letter"; ready: "Answer", "3 answers", "Cover letter"
  function aiWhat(jobs, ready) {
    const n = jobs.filter(j => j.kind !== 'cover').reduce((s, j) => s + j.count, 0), cover = jobs.some(j => j.kind === 'cover');
    const a = n ? (ready ? (n === 1 ? 'Answer' : `${n} answers`) : (n === 1 ? 'your essay' : `${n} essays`)) : '';
    return [a, cover ? (ready && !a ? 'Cover letter' : 'your cover letter') : ''].filter(Boolean).join(' and ');
  }
  function aiNow() {
    const jobs = Object.values(state.ai).filter(aiForPage), now = Date.now(), unseen = j => !state.aiSeen[j.id];
    return {
      wait: jobs.filter(j => j.status === 'opening' || j.status === 'waiting-send' || j.status === 'signin'),
      writing: jobs.filter(j => j.status === 'writing'),
      ready: jobs.filter(j => j.status === 'done' && unseen(j)),
      bad: jobs.filter(j => AI_TROUBLE.includes(j.status) && unseen(j) && now - j.at < 30 * 60e3).sort((a, b) => b.at - a.at)[0],
      gone: jobs.filter(j => AI_GONE.includes(j.status) && unseen(j) && now - j.at < 60e3).sort((a, b) => b.at - a.at)[0]
    };
  }
  // one row, the most useful thing first: the user has to press Send; Claude is writing; answers are back; it went wrong
  function aiRow() {
    const s = aiNow();
    if (s.wait.length) return `<div class="ai">${IC.plane}<span class="at">${s.wait.some(j => j.status === 'signin') ? 'Sign in to claude.ai, then press Send there' : s.wait.some(j => j.status === 'waiting-send') ? 'Press Send in claude.ai — Prism brings the answer back' : 'Opening claude.ai…'}</span>${state.aiFocus === false ? '' : '<button class="ax quiet" data-a="aigo" aria-label="Go to the claude.ai tab">Go there</button>'}</div>`;
    if (s.writing.length) return `<div class="ai"><span class="spin dark" aria-hidden="true"></span><span class="at">Claude is writing ${aiWhat(s.writing)}…</span></div>`;
    if (s.ready.length) return `<div class="ai ready${state.aiFresh && Date.now() - state.aiFresh < 1500 ? ' fresh' : ''}">${IC.done}<span class="at">${aiWhat(s.ready, true)} ready</span><button class="ax" data-a="aireview">Review</button></div>`;
    if (s.bad) return `<div class="ai warn">${IC.alert}<span class="at">${s.bad.status === 'unreadable' ? 'Prism couldn’t read the reply. Copy it, then use Paste answer in Review' : `claude.ai: ${esc(s.bad.error || 'something went wrong')}. You can paste the answer in Review`}</span><button class="ax" data-a="aireview">Review</button></div>`;
    if (s.gone) return `<div class="ai warn">${IC.alert}<span class="at">${s.gone.status === 'cancelled' ? 'The claude.ai tab was closed before the answer came back' : s.gone.reason === 'not-sent' ? 'Nothing was sent in claude.ai, so Prism stopped waiting' : 'No answer came back from claude.ai. Try again in Review'}</span></div>`;
    return '';
  }
  // automatic essays after a fill (background.js autoEssays): your local model, or Claude through Claude Code
  function essayRow() {
    const claude = state.essayVia === 'claudecode' || state.essayVia === 'api';
    if (state.essayRun) return `<div class="ai"><span class="spin dark" aria-hidden="true"></span><span class="at">${claude ? `Claude is writing essay ${state.essayRun.i} of ${state.essayRun.total}…` : `Writing essay ${state.essayRun.i} of ${state.essayRun.total} with your local model…`}</span></div>`;
    const d = state.essayDone; if (!d || !(d.done || d.kept || d.failed)) return '';
    const who = claude ? 'Claude' : 'your local model';
    // the ones that could not be written, and why (a missing model, a timeout): they used to vanish without a word
    const why = d.failed ? `${d.done || d.kept ? ` ${d.failed} could not be written` : 'Prism could not write the essays'}: ${esc(essayWhy(d.error))}. Draft ${d.failed === 1 ? 'it' : 'them'} in Review &amp; essays.` : '';
    if (d.failed && !d.done && !d.kept) return `<div class="ai warn">${IC.alert}<span class="at">${why}</span></div>`;
    return `<div class="note ess">${IC.pen}<span>${d.done ? `${d.done} essay${d.done === 1 ? '' : 's'} written by ${who}. Read ${d.done === 1 ? 'it' : 'them'} before you submit.` : ''}${d.kept ? ` ${d.kept} draft${d.kept === 1 ? ' needs' : 's need'} a look in Review &amp; essays.` : ''}${why}</span></div>`;
  }
  const essayWhy = e => U.clamp(String(e || 'no answer came back').replace(/\s+/g, ' ').replace(/[\s.]+$/, ''), 160);
  async function loadAiJobs() {
    const r = await send({ type: 'panel.ai' });
    if (!r || !r.ok || !Array.isArray(r.result)) return;
    for (const j of r.result) aiJob(j, true);
    if (state.shown) render();
  }
  // back on this tab (claude.ai brings you here when the answer is in): point at Review & essays
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || isGone || !state.shown) return;
    loadAiJobs().then(() => { const s = aiNow(); if (s.ready.length && !state.drawer) { state.aiFresh = Date.now(); render(true); announce(`${aiWhat(s.ready, true)} ready. Open Review & essays.`); } }).catch(() => {});
  });
  // the Tech / Finance switch: the card's and the review frame's always agree (the frame tells the card, and back)
  function setMode(m, fromDrawer) {
    if ((m !== 'tech' && m !== 'finance') || m === state.mode) return;
    state.segAnim = m === 'finance' ? 'r' : 'l';                     // Rubber Segment: the thumb stretches over, then settles
    state.mode = m; state.modeLocked = true; render();
    clearTimeout(state.segT); state.segT = setTimeout(() => { state.segAnim = null; }, 450);
    if (!fromDrawer && state.drawer) send({ type: 'panel.mode', mode: m });
  }

  function jobInfo() {
    const c = ctx();
    return { url: location.href, company: c.company || '', title: c.jobTitle || document.title, jobTitle: c.jobTitle || document.title, description: c.description || '' };
  }

  async function action(a, ev) {
    if (!yours(ev)) return;                                         // (your click or key press, not a page script's)
    if (state.drawer && (a === 'min' || a === 'close' || a === 'x' || a === 'dismiss')) closeDrawer();   // the review frame goes with the card
    if (a === 'min') { state.collapsed = true; state.focusPill = !!(root && root.activeElement); render(); }
    else if (a === 'close') {
      await send({ type: 'panel.dismiss', host: siteKey() });
      state.undoClose = true; render();
      clearTimeout(state.closeT); state.closeT = setTimeout(() => { if (state.undoClose) { state.dismissed = true; host && host.remove(); } }, 5000);
    }
    else if (a === 'keepopen') { await send({ type: 'tab.keepOpen' }); state.closing = null; clearInterval(state.closingT); toast('Kept open.'); }
    else if (a === 'unclose') { clearTimeout(state.closeT); state.undoClose = false; await send({ type: 'panel.undismiss', host: siteKey() }); render(); }
    else if (a === 'start') {                                   // posting page: press Apply (Workday: → Apply Manually); the next step fills itself
      if (state.filling || !(window.__applyPilot && window.__applyPilot.startApplication)) return;
      state.filling = true; render(true);
      try { const r = await window.__applyPilot.startApplication(state.mode); if (!r || !r.ok) toast('Could not find the Apply button — press it yourself; the form then fills itself.', true); else if (r.fields >= 3) { state.filling = false; await fill(false); return; } else toast(`Pressed “${r.clicked}”${r.picked ? ' → ' + r.picked : ''}. Sign in if the site asks — the form fills itself after.`); }
      catch (e) { toast('Could not press Apply: ' + String(e.message || e), true); }
      state.filling = false; render(true);
    }
    else if (a === 'editco') { state.editCo = true; state.coDraft = null; state.coFocused = false; render(true); }
    else if (a === 'cocancel') { state.editCo = false; state.coDraft = null; render(true); }
    else if (a === 'cosave') {
      const inp = root.querySelector('.coin'); const v = inp ? inp.value : (state.coDraft || '');
      let n = ''; try { n = window.__applyPilot && window.__applyPilot.setCompany ? await window.__applyPilot.setCompany(v) : ''; } catch (e) { /* ignore */ }
      state.editCo = false; state.coDraft = null; render(true);
      toast(n ? `Company set to ${n} — letters and answers here use it.` : 'Company name cleared — Prism will detect it again.');
    }
    else if (a === 'settings') send({ type: 'panel.openOptions' });
    else if (a === 'dashboard') send({ type: 'dashboard.open', hash: 'applications' });
    else if (a === 'kw') { state.showKw = !state.showKw; render(); }
    else if (a === 'details') {                                     // review everything here, in the card (only essays left: on the Essays tab)
      const c = (state.result && state.result.counts) || {};
      if (state.drawer) closeDrawer(); else openDrawer(c.essay && !(c.unmatched || c['needs-you']) ? 'essays' : '');
    }
    else if (a === 'essays' || a === 'aireview') {                  // the "2 essays" count, or answers back from Claude: straight to the Essays tab
      if (state.drawer !== 'essays') openDrawer('essays');
    }
    else if (a === 'aigo') {                                        // back to the claude.ai tab Prism opened (the user presses Send there himself)
      const j = aiNow().wait[0]; if (!j) return;
      const r = await send({ type: 'claudeai.focus', jobId: j.id });
      if (!r || !r.ok || !r.result || r.result.ok === false) { state.aiFocus = false; toast('Switch to the claude.ai tab and press Send there.'); }
    }
    else if (a === 'undo') {
      state.undoing = true; clearGaps(); render();                  // (the boxes it empties are not "still empty" questions: the row goes now, not mid-undo)
      const r0 = await send({ type: 'panel.undo' }) || {}; const u = r0.result || r0;
      state.undoing = false; state.result = null; state.shownCounts = {}; clearGaps(); render();
      toast(u.stuck ? `Undone — except ${u.stuck} dropdown${u.stuck === 1 ? '' : 's'} this site won't let Prism empty: change ${u.stuck === 1 ? 'it' : 'them'} by hand if needed.` : 'Undone — the form is back as it was.');
    }
    else if (a === 'needs') {                                       // each press: the next question that needs you
      const p = (state.result && state.result.pending) || [];
      if (p.length) { state.pendCur = ((state.pendCur == null ? -1 : state.pendCur) + 1) % p.length; goTo(p[state.pendCur]); } else action('details', ev);
    }
    else if (a === 'next') nextGap();
    else if (a === 'save') {
      if (state.tracked) { send({ type: 'dashboard.open', hash: 'applications' }); return; }
      const j = jobInfo(); const m = state.match && state.match[state.mode];
      const r = await send({ type: 'tracker.save', item: { url: j.url, company: j.company || location.hostname.replace(/^www\./, ''), title: j.title, status: 'Saved', mode: state.mode, score: m ? m.score : null, source: 'saved', description: j.description } });
      if (r.ok) { state.tracked = r.result; toast('Saved to your tracker.'); } else toast('Could not save: ' + (r.error || ''), true);
    }
    else if (a === 'tailor') {
      const m = state.match && state.match[state.mode]; if (!m) return;
      state.busy = 'tailor'; render();
      const r = await send({ type: 'tailor.run', mode: state.mode, kind: m.missing.length ? 'keywords' : 'full', job: jobInfo(), missing: m.missing, matched: m.matched });
      state.busy = null;
      if (!r.ok) { toast('Tailoring failed: ' + (r.error || ''), true); return; }
      if (r.result.api) { toast('Tailored resume ready — opening it.'); send({ type: 'dashboard.open', hash: 'resumes/' + r.result.version.id }); }
      else { toast('Opening the tailoring prompt for Claude.'); send({ type: 'dashboard.open', hash: 'resumes/' + r.result.version.id }); }
    }
    else if (a.startsWith('ai:')) {
      const type = a.slice(3);
      state.busy = type; render();
      const r = await send({ type: 'ai.run', tool: type, mode: state.mode, job: jobInfo() });
      state.busy = null;
      if (!r.ok) { toast('Claude tool failed: ' + (r.error || ''), true); return; }
      toast(r.result.api ? 'Ready — opening it.' : 'Opening the prompt for Claude.');
      send({ type: 'dashboard.open', hash: 'resumes/' + r.result.version.id });
    }
    else if (a === 'referrals') {
      const c = ctx(); const co = (c.company || '').replace(/\s+(inc|llc|ltd|corp|corporation|group|holdings)\.?$/i, '');
      const school = (state.settings && state.settings.school) || '';
      window.open('https://www.linkedin.com/search/results/people/?keywords=' + encodeURIComponent(school ? `${co} ${school}` : co), '_blank', 'noopener');
      toast(school ? `Opened LinkedIn: ${school} alumni at ${co}. Use “Outreach” for the message.` : `Opened LinkedIn: people at ${co}. Add your school in Settings to see alumni first.`);
    }
    else if (a === 'watch') {
      if (state.watch && state.watch.watch) { send({ type: 'dashboard.open', hash: 'alerts' }); return; }
      const r = await send({ type: 'alerts.add', url: location.href, name: ctx().company || '' });
      if (r.ok) { state.watch = { board: state.watch.board, watch: r.result }; toast(`You'll get alerts for new ${r.result.name} internships.`); } else toast(r.error || 'Could not add alerts', true);
    }
  }

  async function fill(auto) {
    if (state.filling) return;
    state.filling = true; state.auto = !!auto; state.fillT0 = Date.now(); state.progress = ''; if (!auto) state.essayDone = null; clearGaps(); render();
    clearInterval(state.tickT); state.tickT = setInterval(() => { const el = root && root.querySelector('.prog .el'); if (el) el.textContent = elapsed(); }, 1000);   // the clock, without re-rendering the card
    // never spin forever: if the extension doesn't answer (worker restarted, AI stuck), give the button back
    // decided once, before the fill: what kind of form this is must not change under it (the card re-reads the page while
    // fields are being filled, and a club sign-up recorded as a job application turned into the full job card afterwards)
    const basics = !!(state.basicForm && !state.formRelevant);
    const r = await Promise.race([send({ type: 'panel.fill', mode: state.mode, auto: !!auto, basics }), new Promise(res => setTimeout(() => res({ ok: false, error: 'Prism stopped answering after 6 minutes. Press Autofill again; if it keeps happening, reload the extension.' }), 6 * 60e3))]);
    clearInterval(state.tickT);
    state.filling = false; state.progress = '';
    if (r && r.ok) {
      const prev = state.result;
      state.result = r.result; state.pendVals = {}; state.pendCur = -1;
      if (auto && prev && prev.counts && r.result.counts && !state.result.note) state.result.note = 'Continued on this step';
      // (the background has noted this fill in the tab's session: the next steps of the application fill themselves)
      state.autoSig = formSig(); state.autoStep = stepKey();
      refreshGaps(true);
      const c = r.result.counts || {}, need = (c.unmatched || 0) + (c['needs-you'] || 0), n = state.gaps.length;
      announce(`${c.filled || 0} filled${need ? `, ${need} need you` : ''}${n ? `, ${n} required field${n === 1 ? '' : 's'} still empty` : ''}.`);
      gapSoon(1500);                                                  // the site may still be settling after the fill
    } else if (!auto) toast('Could not fill this page: ' + ((r && r.error) || 'unknown error'), true);
    render(true);
  }

  // Signature of the visible form fields: changes when a multi-step application moves to its next step.
  function formSig() {
    return location.pathname + '|' + quickFields().map(f => f.label + ':' + f.name).join('§') + '|' + Object.values(state.frames).map(f => f.fields).join(',');
  }
  // Has the application moved to a NEW step since we last filled? (not just a field added by "Add another" or a
  // conditional question appearing). New URL / step heading, or most of the fields are new.
  function stepKey() {
    // only headings on screen: a hidden next question's heading is not this step
    const h = Array.from(document.querySelectorAll('h1,h2,h3,[data-automation-id="pageHeaderTitle"],[aria-current="step"],[data-automation-id*="progressBarActiveStep"]')).filter(x => !x.closest('[data-applypilot-ui]') && x.getClientRects().length > 0).slice(0, 4).map(x => (x.textContent || '').trim().slice(0, 60)).join('|');
    return location.pathname + location.hash + '|' + h;
  }
  function isNewStep(prevSig, prevStep) {
    if (!prevSig) return true;
    if (prevStep !== stepKey()) return true;
    const a = new Set(prevSig.split('|')[1].split('§')), b = formSig().split('|')[1].split('§').filter(Boolean);
    if (!b.length) return false;
    const fresh = b.filter(x => !a.has(x)).length;
    return (fresh / b.length > 0.6 && fresh >= 4) || fresh === b.length;   // …or nothing of the last step is left (one question per screen)
  }
  let lastKey = 0;
  document.addEventListener('keydown', e => {
    // Alt+Shift+N: the next required field still empty (only once a fill left some, while the card is on the page; only
    // your own key press: a field in a frame is reached through the background)
    if (e.isTrusted && e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyN' && state.result && state.gaps.length && host && host.isConnected && !state.undoClose) { e.preventDefault(); e.stopPropagation(); nextGap(); return; }
    if (!(e.target && e.target.closest && e.target.closest('[data-applypilot-ui]'))) lastKey = Date.now();
  }, true);
  function userIsTyping() { const a = document.activeElement; return Date.now() - lastKey < 4000 && a && /^(INPUT|TEXTAREA)$/.test(a.tagName) || !!(a && a.isContentEditable && Date.now() - lastKey < 4000); }
  // the continuous-fill session of this tab on this site (the background's record; null in frames, which never fill by
  // themselves)
  function sessionActive() {
    const s = flowCache && flowCache.flow;
    return s && Date.now() - s.ts < 45 * 60e3 ? s : null;
  }

  async function answerPending(i, ev) {
    if (!yours(ev)) return;                                         // (it fills the page and saves the answer for next time)
    const q = state.result && state.result.pending && state.result.pending[i]; if (!q) return;
    const v = String((state.pendVals || {})[q.rawId] || '').trim(); if (!v) return;
    const r = await send({ type: 'panel.answer', frameId: q.frameId, rawId: q.rawId, value: v, optionText: q.options.length ? v : '', label: q.label, question: q.question, kind: q.kind, url: location.href, host: location.hostname });
    if (r.ok && r.result && r.result.ok) {
      const at = state.result.pending.indexOf(q); if (at >= 0) state.result.pending.splice(at, 1);   // (the list may have changed while it filled)
      if (state.pendVals) delete state.pendVals[q.rawId];
      const c = state.result.counts; c.filled = (c.filled || 0) + 1; if (c['needs-you']) c['needs-you']--; else if (c.unmatched) c.unmatched--;
      toast('Filled — and saved for next time.');
      refreshGaps();
    } else toast('Could not fill that one — answer it on the page and Prism will learn it.', true);
  }

  // ------------------------------------------------------------------ after a fill: required fields still empty
  // Read-only: content.js marks each field it scanned with data-ap-id. Once a fill is done, the ones in this page that
  // are required and still empty are outlined (rings in the card's own layer — the page's fields are never restyled) and
  // "Next" / Alt+Shift+N walks through them in page order, focusing each one so you can type. They leave the list the
  // moment they get an answer. A required question left in another frame comes from the fill result (it leaves once
  // answered in the card). Sources: research.md (jump-to-field and error-summary patterns).
  const PLACEHOLDER = /^(-+\s*)?((please\s+)?(select|choose|pick)(\s+(an?|one|your|the))?(\s+(option|answer|one|value|item))?|none selected|--+|—+)(\s*(\.\.\.|…|-+))?$/i;
  const STAR = /[*✱＊]/;
  const cssEsc = v => globalThis.CSS.escape(String(v));        // (CSS here is the card's stylesheet)
  const CHOSEN = '[class*="singleValue" i], [class*="single-value" i], [class*="multiValue" i], [class*="multi-value" i], .ant-select-selection-item, .el-select__tags-text, .el-select__placeholder:not(.is-transparent), [data-automation-id="selectedItem"], .select2-selection__rendered, .choices__item--selectable';
  const tx = n => String((n && (n.innerText != null ? n.innerText : n.textContent)) || '').replace(/[​-‍﻿]/g, '').replace(/\s+/g, ' ').trim();
  const reducedMotion = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } };
  function deepAll(sel) {                                             // the page and its open shadow roots (never the card's own)
    const out = [], seen = new Set();
    const walk = (r, depth) => {
      try { out.push(...r.querySelectorAll(sel)); } catch (e) { return; }
      if (depth > 5 || seen.size > 300) return;
      for (const el of r.querySelectorAll('*')) if (el.shadowRoot && el.shadowRoot !== root && !seen.has(el.shadowRoot)) { seen.add(el.shadowRoot); walk(el.shadowRoot, depth + 1); }
    };
    walk(document, 0);
    return out;
  }
  function visible(el) {
    if (!el || !el.isConnected || !el.getClientRects().length) return false;
    const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return false;
    const cs = getComputedStyle(el); return cs.visibility !== 'hidden' && cs.display !== 'none';
  }
  const pressedChoice = b => !!b.checked || b.getAttribute('aria-pressed') === 'true' || b.getAttribute('aria-checked') === 'true' || b.getAttribute('aria-selected') === 'true' || /^(on|checked|active|selected)$/.test(b.getAttribute('data-state') || '') || String(b.className || '').split(/\s+/).some(c => /^_?(active|selected|checked|isSelected|is-selected|is-active|on)(_|$)/i.test(c));
  // a searchable dropdown (react-select, antd, Workday, select2…) shows its choice next to the input, not in it
  function chosenNear(el) {
    for (let n = el.parentElement, i = 0; n && i < 4; n = n.parentElement, i++) {
      if (n.querySelectorAll('[data-ap-id]').length > 1) break;           // reached a box shared with the next field
      for (const c of n.querySelectorAll(CHOSEN)) { const t = tx(c); if (t && !PLACEHOLDER.test(t)) return true; }
    }
    return false;
  }
  // What a field holds now: { kind, empty: true / false / null (can't tell — never flagged), group: a radio's buttons }
  function fieldNow(el) {
    const tag = el.tagName, type = (el.getAttribute('type') || '').toLowerCase(), role = el.getAttribute('role') || '';
    if (el.dataset.apSegdate) return { kind: 'other', empty: null };
    if (tag === 'INPUT' && type === 'file') {                        // an upload: a file chosen, or its name / a Remove button shown in its box
      if (el.files && el.files.length) return { kind: 'file', empty: false };
      const zone = fileZone(el), t = zone ? tx(zone) : '';
      return { kind: 'file', empty: !/\.(pdf|docx?|odt|rtf|txt|pages|png|jpe?g)\b|\b(uploaded|attached|remove|replace|delete)\b/i.test(t), zone };
    }
    if (tag === 'INPUT' && type === 'radio') {
      const r = el.getRootNode(), gid = el.dataset.apGroup;
      let group = [];
      try { group = gid ? Array.from(r.querySelectorAll(`[data-ap-group="${cssEsc(gid)}"]`)) : []; if (!group.length && el.name) group = Array.from((el.form || r).querySelectorAll(`input[type="radio"][name="${cssEsc(el.name)}"]`)); } catch (e) { /* odd names */ }
      if (!group.length) group = [el];
      return { kind: 'radio', empty: !group.some(x => x.checked), group };
    }
    if (tag === 'INPUT' && type === 'checkbox') return { kind: 'check', empty: !el.checked };
    if (role === 'checkbox' && tag !== 'INPUT') return { kind: 'check', empty: el.getAttribute('aria-checked') !== 'true' };
    if (tag === 'SELECT') {
      if (el.multiple) return { kind: 'select', empty: !el.selectedOptions.length };
      const o = el.options[el.selectedIndex], t = o ? (tx(o) || o.label || '').trim() : '';
      return { kind: 'select', empty: !o || !el.value || PLACEHOLDER.test(t) || (/^(-1|0|null)$/i.test(o.value) && /^(month|year|day|mm|dd|yy|yyyy|select|choose|none|n\/?a|)$/i.test(t)) };   // ("None" with its own value is an answer)
    }
    if (tag === 'TEXTAREA') return { kind: 'text', empty: !el.value.trim() };
    if (tag === 'INPUT') {
      if (el.closest('[data-automation-id="multiselectInputContainer"],[data-automation-id="multiSelectContainer"]')) { const box = el.closest('[data-automation-id^="formField-"]') || el.parentElement; return { kind: 'combo', empty: !box.querySelector('[data-automation-id="selectedItem"]') }; }
      if (role === 'combobox' || el.getAttribute('aria-autocomplete') === 'list' || el.getAttribute('aria-haspopup') === 'listbox') return { kind: 'combo', empty: !String(el.value || '').trim() && !chosenNear(el) };
      return { kind: 'text', empty: !String(el.value || '').trim() };
    }
    if (el.isContentEditable) return { kind: 'text', empty: !tx(el) };
    if (tag === 'BUTTON' || role === 'combobox' || role === 'listbox') {
      if (el.hasAttribute('data-placeholder')) return { kind: 'combo', empty: true };   // Radix Select showing its placeholder
      const t = tx(el).replace(/^(please\s+)?(select|choose|pick)(\s+(one|an?|the|your)\b.*)?\s*(\.{3}|…)?$/i, '');
      return { kind: 'combo', empty: !t || PLACEHOLDER.test(t) };
    }
    const choices = el.querySelectorAll('button, [role="radio"], [role="button"], input[type="radio"], input[type="checkbox"]');   // Yes / No buttons, a radiogroup of divs
    if (choices.length) return { kind: 'choices', empty: !Array.from(choices).some(pressedChoice) };
    return { kind: 'other', empty: null };
  }
  function fileZone(el) {                                            // the drop zone around a hidden file input
    for (let n = el.parentElement, i = 0; n && i < 4; n = n.parentElement, i++) { if (n.querySelectorAll('[data-ap-id]').length > 1) break; if (visible(n)) return n; }
    return null;
  }
  // the question's own text (label, legend, aria) — a "*" in it marks the field required, like content.js reads it
  function questionText(el, kind) {
    const r = el.getRootNode ? el.getRootNode() : document;
    const byId = id => { try { return (r.getElementById ? r.getElementById(id) : null) || document.getElementById(id); } catch (e) { return null; } };
    const refs = n => String(n.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean).map(byId).filter(Boolean).map(tx).join(' ');
    const out = [];
    if (kind === 'radio' || kind === 'choices') { const g = el.closest('fieldset, [role="radiogroup"], [role="group"]'); if (g) { const lg = g.querySelector(':scope > legend'); out.push(lg ? tx(lg) : '', refs(g), g.getAttribute('aria-label') || ''); } }
    out.push(refs(el), el.getAttribute('aria-label') || '');
    if (kind !== 'radio') { if (el.labels && el.labels[0]) out.push(tx(el.labels[0])); const w = el.closest('label'); if (w) out.push(tx(w)); }
    for (let s = el.previousElementSibling, i = 0; s && i < 3; s = s.previousElementSibling, i++) if (s.tagName === 'LABEL' && !s.querySelector('input,select,textarea')) { out.push(tx(s)); break; }
    const ff = el.closest('[data-automation-id^="formField-"]'); if (ff) { const l = ff.querySelector('label, legend'); if (l) out.push(tx(l)); }
    // No label of its own: a label-like block just before the field's own box (Lever: <div class="application-label">
    // Question ✱</div><div class="application-field"><input>). Never "* marks a required field" notes, and not for a
    // checkbox ("check all that apply ✱" doesn't make each box required).
    if (kind !== 'check' && !out.some(Boolean)) {
      const CTRL = 'input:not([type="hidden"]), select, textarea, [role="combobox"], [role="radio"], [role="checkbox"]';
      for (let n = el.parentElement, i = 0; n && n !== document.body && i < 4; n = n.parentElement, i++) {
        const s = n.previousElementSibling;
        if (s && !s.querySelector(CTRL) && !s.matches(CTRL)) { const t = tx(s); if (t && t.length <= 200 && !/required (field|question)s?|(indicates|denotes|marks?|marked)\b.{0,20}required|are required/i.test(t)) { out.push(t); break; } }
        if (kind !== 'radio' && kind !== 'choices' && n.querySelectorAll(CTRL).length > 1) break;   // left the field's own box
      }
    }
    return out.filter(t => t && t.length <= 300).join(' | ');
  }
  function isRequired(el, f) {
    if ((f.group || [el]).some(x => x.required || x.getAttribute('aria-required') === 'true')) return true;
    const g = el.closest('fieldset, [role="radiogroup"], [role="group"]'); if (g && g.getAttribute('aria-required') === 'true') return true;
    for (let n = el.parentElement, i = 0; n && i < 3; n = n.parentElement, i++) if (n.getAttribute('aria-required') === 'true' || String(n.className || '').split(/\s+/).some(c => /^(required|is-required|required-field|field--required)$/i.test(c))) return true;
    // a label whose "*" is drawn by CSS: class "required", "…--required" or a CSS-module "_required_x1"
    if (el.labels && Array.from(el.labels).some(l => String(l.className || '').split(/\s+/).some(c => /^(is-)?required$|--required$|^_required_/i.test(c)))) return true;
    return STAR.test(questionText(el, f.kind));
  }
  // what to outline (the whole question for radios, the visible widget for a hidden select / upload) and what to focus
  function boxOf(el, f) {
    if (f.kind === 'radio') {
      const g = el.closest('fieldset, [role="radiogroup"], [role="group"]');
      if (g && f.group.every(x => g.contains(x)) && visible(g)) return g;
      for (let n = el.parentElement, i = 0; n && i < 5; n = n.parentElement, i++) if (f.group.every(x => n.contains(x)) && visible(n)) return n;
      return (el.labels && el.labels[0]) || el.parentElement || el;
    }
    if (f.kind === 'check' && el.tagName === 'INPUT') { const l = el.closest('label') || (el.labels && el.labels[0]); return l && visible(l) ? l : el; }
    if (f.kind === 'file') return visible(el) ? el : (f.zone || el);
    if (el.tagName === 'SELECT' && !visible(el)) { const nx = el.nextElementSibling; if (nx && /select2|chosen|selectize|choices/.test(String(nx.className || ''))) return nx; const p = el.parentElement; if (p && /choices/.test(String(p.className || ''))) return p; }
    if (f.kind === 'combo' && el.tagName === 'INPUT') {             // react-select & co: the whole control, not its 2-px input
      for (let n = el.parentElement, i = 0; n && i < 4; n = n.parentElement, i++) { if (n.querySelectorAll('[data-ap-id]').length > 1) break; if (/control/i.test(String(n.className || '')) && visible(n)) return n; }
    }
    return el;
  }
  function focusOf(el, f, box) {
    if (f.kind === 'radio') return f.group.find(x => x.checked) || f.group[0];
    if ((el.tagName === 'SELECT' || f.kind === 'file') && !visible(el)) return box.querySelector('[tabindex]:not([tabindex="-1"]), button, input:not([type="file"])') || el;
    return el;
  }
  function clipsOf(el) {                                             // scrolling / clipping boxes around a field (a modal's body)
    const out = [];
    let n = el.parentElement || (el.getRootNode && el.getRootNode().host) || null;
    for (let i = 0; n && n !== document.body && n !== document.documentElement && i < 30; i++) {
      const cs = getComputedStyle(n);
      if (/(auto|scroll|hidden|clip)/.test(cs.overflowX + ' ' + cs.overflowY)) out.push(n);
      n = n.parentElement || (n.getRootNode && n.getRootNode().host) || null;
    }
    return out;
  }
  function gapList() {
    const out = [], byId = new Map(); let req = 0;
    const r = state.result; if (!r || state.filling || state.undoing) return { gaps: out, req, byId };
    const pend = new Map((r.pending || []).map(q => [(q.frameId || 0) + '|' + q.rawId, q]));
    for (const el of deepAll('[data-ap-id]')) {
      if (el.closest('[data-applypilot-ui]') || el.disabled) continue;
      if (el.dataset.apGroup && el.dataset.apGroup !== el.dataset.apId) continue;   // a radio group is read from its first button
      byId.set(el.dataset.apId, el);
      const f = fieldNow(el); if (f.empty === null) continue;
      const key = '0|' + el.dataset.apId, q = pend.get(key);
      if (!(q && q.required) && !isRequired(el, f)) continue;
      const box = boxOf(el, f); if (!visible(box)) continue;
      req++;
      if (f.empty) out.push({ key, frameId: 0, rawId: el.dataset.apId, el, box, focus: focusOf(el, f, box), clip: clipsOf(box) });
    }
    for (const q of r.pending || []) if (q.frameId && q.required) { req++; out.push({ key: q.frameId + '|' + q.rawId, frameId: q.frameId, rawId: q.rawId }); }
    return { gaps: out, req, byId };
  }
  // A question in "Needs you" that you then answer on the page leaves the list (and the "need you" count). Only one that
  // was empty right after the fill: a box Prism left showing a wrong value still needs you.
  function prunePending(byId) {
    const r = state.result; if (!r || !r.pending || !r.pending.length) return false;
    let changed = false;
    r.pending = r.pending.filter(q => {
      const el = !q.frameId && byId.get(q.rawId); if (!el) return true;
      const f = fieldNow(el); if (f.empty === null) return true;
      if (q.wasEmpty === undefined) { q.wasEmpty = f.empty; return true; }
      if (!(q.wasEmpty && !f.empty)) return true;
      const c = r.counts || {}; if (c['needs-you']) c['needs-you']--; else if (c.unmatched) c.unmatched--;
      if (state.pendVals) delete state.pendVals[q.rawId];
      changed = true; return false;
    });
    return changed;
  }
  function refreshGaps(quiet) {
    if (isGone) return;
    const prev = state.gapSig;
    const { gaps, req, byId } = gapList();
    const pruned = prunePending(byId);
    state.gaps = gaps; state.reqSeen = req;
    state.gapSig = gaps.map(g => g.key).join(',') + '/' + req;
    paintRings();
    if (!quiet && (state.gapSig !== prev || pruned) && state.shown) render();
  }
  function clearGaps() { state.gaps = []; state.reqSeen = 0; state.gapSig = ''; state.gapLast = null; state.gapLastEl = null; state.flash = null; paintRings(); }
  let gapT = null;
  function gapSoon(ms) { if (!state.result || isGone) return; clearTimeout(gapT); gapT = setTimeout(() => { if (!gone()) refreshGaps(); }, ms == null ? 220 : ms); }
  // the outlines follow the page as it scrolls; the last field you went to gets a solid one
  let paintQ = false;
  function queuePaint() { if (paintQ || !ringsEl || !(state.gaps.length || state.flash)) return; paintQ = true; requestAnimationFrame(() => { paintQ = false; paintRings(); }); }
  function paintRings() {
    if (!ringsEl) return;
    if (state.flash && state.flash.until < Date.now()) state.flash = null;
    const on = state.shown && !state.filling && !state.undoClose && !state.dismissed;
    const list = on ? state.gaps.filter(g => g.box) : [];
    if (on && state.flash && !list.some(g => g.box === state.flash.box)) list.push({ key: 'flash', box: state.flash.box, clip: state.flash.clip || [] });
    while (ringsEl.children.length > list.length) ringsEl.lastChild.remove();
    // the full-screen layer sits right under the card's glass: off the page whenever there is nothing to draw
    if (!list.length) { if (ringsEl.isConnected) ringsEl.remove(); return; }
    if (root && ringsEl.parentNode !== root) root.insertBefore(ringsEl, liveEl && liveEl.parentNode === root ? liveEl : null);
    const vw = innerWidth, vh = innerHeight;
    list.forEach((g, i) => {
      let n = ringsEl.children[i]; if (!n) { n = document.createElement('i'); ringsEl.appendChild(n); }
      const b = g.box.getBoundingClientRect();
      let x1 = b.left - 4, y1 = b.top - 4, x2 = b.right + 4, y2 = b.bottom + 4;
      for (const a of g.clip || []) { const c = a.getBoundingClientRect(); x1 = Math.max(x1, c.left - 4); y1 = Math.max(y1, c.top - 4); x2 = Math.min(x2, c.right + 4); y2 = Math.min(y2, c.bottom + 4); }
      const off = !g.box.isConnected || x2 - x1 < 8 || y2 - y1 < 8 || y2 < 0 || y1 > vh || x2 < 0 || x1 > vw;
      n.className = 'rg' + (g.key === state.gapLast || g.key === 'flash' ? ' cur' : '');
      n.style.cssText = off ? 'display:none' : `left:${Math.round(x1)}px;top:${Math.round(y1)}px;width:${Math.round(x2 - x1)}px;height:${Math.round(y2 - y1)}px`;
    });
  }
  // go to one field: bring it to the middle of the screen, focus it, outline it
  function focusField(g) {
    const box = g.box; if (!box || !box.isConnected) return false;
    state.gapLast = g.key; state.gapLastEl = box; state.flash = { box, clip: g.clip || clipsOf(box), until: Date.now() + 2600 };
    try { box.scrollIntoView({ block: 'center', inline: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' }); } catch (e) { /* ignore */ }
    setTimeout(() => { try { if (g.focus) g.focus.focus({ preventScroll: true }); } catch (e) { /* not focusable */ } queuePaint(); }, 380);
    paintRings(); setTimeout(paintRings, 2700);
    return true;
  }
  function nextGap() {
    refreshGaps();
    const list = state.gaps; if (!list.length) return false;
    let i = list.findIndex(g => g.key === state.gapLast);
    if (i >= 0) i = (i + 1) % list.length;
    else {                                                          // the last one got its answer: the next one after it on the page
      const last = state.gapLastEl;
      i = last && last.isConnected ? list.findIndex(g => g.box && g.box !== last && (last.compareDocumentPosition(g.box) & Node.DOCUMENT_POSITION_FOLLOWING)) : 0;
      if (i < 0) i = 0;
    }
    const g = list[i];
    if (g.frameId) { state.gapLast = g.key; state.gapLastEl = null; send({ type: 'panel.scrollTo', frameId: g.frameId, rawId: g.rawId }); paintRings(); return true; }
    return focusField(g);
  }
  // a question in the "Needs you" list: on this page Prism focuses it itself; in a frame, content.js scrolls to it
  function goTo(q) {
    if (!q) return;
    if (!q.frameId) {
      const el = deepAll(`[data-ap-id="${cssEsc(q.rawId)}"]`)[0];
      if (el) { const f = fieldNow(el), box = boxOf(el, f); if (visible(box) && focusField({ key: '0|' + q.rawId, box, focus: focusOf(el, f, box) })) return; }
    }
    send({ type: 'panel.scrollTo', frameId: q.frameId, rawId: q.rawId });
  }
  // Typing in a field the card covers (a narrow window, a wide form): the card steps back — faint, clicks pass through —
  // so you see what you type. It comes back when you leave that field or scroll it out from under the card. Only your
  // own typing keys count (a fill's synthetic events and Tab do not), so it never flickers during a fill.
  let dodgeEl = null;
  function covered(el) {
    const c = root && root.querySelector('.wrap > .card'); if (!c || !el || !el.isConnected) return false;
    const r = el.getBoundingClientRect(), b = c.getBoundingClientRect();
    return r.width > 0 && r.right > b.left + 4 && r.left < b.right - 4 && r.bottom > b.top + 4 && r.top < b.bottom - 4;
  }
  function setDodge(el) { dodgeEl = el; state.dodge = !!el; const w = root && root.querySelector('.wrap'); if (w) w.classList.toggle('dodge', !!el); }
  const onType = e => {
    if (!e.isTrusted || !state.shown || state.collapsed || state.drawer || !host || !host.isConnected || !(e.key.length === 1 || e.key === 'Backspace' || e.key === 'Delete')) return;
    const p = e.composedPath ? e.composedPath() : [], t = p[0] || e.target;
    if (p.includes(host) || !t || !(/^(INPUT|TEXTAREA)$/.test(t.tagName) || t.isContentEditable)) return;
    if (t !== dodgeEl && covered(t)) setDodge(t);
  };
  const onLeave = e => { if (dodgeEl && (e.composedPath ? e.composedPath()[0] : e.target) === dodgeEl) setDodge(null); };
  const onMove = () => { if (dodgeEl && !covered(dodgeEl)) setDodge(null); };
  document.addEventListener('keydown', onType, true); document.addEventListener('focusout', onLeave, true); document.addEventListener('scroll', onMove, { capture: true, passive: true });
  cleanups.push(() => { document.removeEventListener('keydown', onType, true); document.removeEventListener('focusout', onLeave, true); document.removeEventListener('scroll', onMove, true); });
  const onPageEdit = e => { if (!state.result) return; const p = e.composedPath ? e.composedPath() : []; if (host && p.includes(host)) return; gapSoon(e.type === 'click' ? 350 : 220); };
  for (const t of ['input', 'change', 'click']) document.addEventListener(t, onPageEdit, true);
  document.addEventListener('scroll', queuePaint, { capture: true, passive: true });
  window.addEventListener('resize', queuePaint);
  cleanups.push(() => { for (const t of ['input', 'change', 'click']) document.removeEventListener(t, onPageEdit, true); document.removeEventListener('scroll', queuePaint, true); window.removeEventListener('resize', queuePaint); clearTimeout(gapT); });

  // ------------------------------------------------------------------ job posting detection + keyword match + tracker state
  const POSTING_WORDS = /\b(responsibilit\w*|qualifications?|requirements|what you('| wi)ll do|about the (role|team|job|position)|who you are|what we('| a)re looking for|preferred skills|basic qualifications|minimum qualifications|job description|you will)\b/i;
  const CONFIRM_RE = /\b(thank you for (applying|your application|submitting)|application (has been |was )?(submitted|received|complete)|we('ve| have) received your application|successfully (submitted|applied)|your application is (in|complete))\b/i;
  function postingInfo() {
    const c = ctx();
    const d = String(c.description || '');
    if (d.length < 500 || !K) return { posting: false };
    const kws = K.extract(d);
    const jobby = ATS.test(location.href) || JOBWORDS.test(`${c.jobTitle || ''} ${document.title} ${location.pathname}`);
    return { posting: jobby && kws.length >= 4 && POSTING_WORDS.test(d), sig: d.length + ':' + d.slice(0, 80) + ':' + (c.jobTitle || ''), description: d, c };
  }

  async function refreshMatch(p, force) {
    if (!force && p.sig && p.sig === state.matchSig) return;
    state.matchSig = p.sig;
    const c = p.c || ctx();
    const r = await send({ type: 'panel.match', description: p.description || '', company: c.company, title: c.jobTitle, url: location.href });
    if (r.ok && (r.result.tech.total || r.result.finance.total)) {
      state.match = r.result;
      if (!state.modeLocked) {
        const t = r.result.tech.score, f = r.result.finance.score;
        // a handful of keywords is noise (MEMX "Data Engineering Intern": 1 of 5 matched → Finance): trust the title then
        const enough = Math.max(r.result.tech.total || 0, r.result.finance.total || 0) >= 8;
        // The job title decides when it is clear ("Software Engineer Intern" is Tech even if the Finance resume happens to
        // share more of the posting's keywords — that put the Finance resume on Cloudflare). Scores only break ties.
        const tt = `${c.jobTitle || ''} ${document.title}`;
        const clear = titleMode(tt);
        state.mode = clear || ((enough && t != null && f != null && Math.abs(t - f) >= 8) ? (t > f ? 'tech' : 'finance') : guessMode(tt, state.settings.mode));
      }
    } else state.match = null;
    render();
  }

  async function refreshTracked() {
    const c = ctx();
    const r = await send({ type: 'tracker.find', url: location.href, company: c.company, title: c.jobTitle });
    state.tracked = r.ok ? r.result : null;
    const w = await send({ type: 'alerts.watching', url: location.href });
    state.watch = w.ok ? w.result : null;
    render();
  }

  // ------------------------------------------------------------------ show/hide logic
  async function evaluate() {
    if (state.dismissed || gone()) return;
    if (!state.settings) {
      const s = await send({ type: 'panel.state', host: siteKey() });
      if (!s.ok) return;
      state.settings = s.result;
      if (s.result.flow !== undefined) flowCache = s.result.flow;     // this tab's autofill session here (background.js flowView)
      if (state.settings.disabled || state.settings.dismissedHere) { state.dismissed = true; return; }
      state.top = state.settings.cardTop || 16;
    }
    const me = report();
    const anyFrame = Object.values(state.frames).some(f => f.relevant);
    // a later step of an application you autofilled in this tab — LinkedIn / Indeed screening questions, a voluntary
    // self-identification page — has no name or email boxes, but it is still that application (same employer)
    const flow = sessionActive(), co = (ctx().company || '').toLowerCase();
    const flowStep = !!(flow && !flow.basics && flow.company && co && flow.company === co && me.asked >= 2 && (me.questions >= 1 || (me.keys || []).length >= 1 || me.asked >= 4));   // (not after "Fill my details" on a club sign-up: that form stays a basic one)
    state.formRelevant = me.relevant || anyFrame || flowStep;
    const p = postingInfo();
    state.canStart = !state.formRelevant && !!p.posting && !!(window.__applyPilot && window.__applyPilot.hasStartButton && window.__applyPilot.hasStartButton());
    const frameBasic = Object.values(state.frames).filter(f => f.basic);
    state.basicForm = !state.formRelevant && state.settings.basicForms !== false && (me.basic || frameBasic.length > 0);
    state.basicTags = state.basicForm ? [...new Set([...(me.basicTags || []), ...frameBasic.flatMap(f => f.basicTags || [])])] : [];
    const relevant = state.formRelevant || p.posting || state.basicForm;
    if (location.href !== state.url) { state.url = location.href; state.result = null; state.tracked = null; state.trackSig = ''; state.toast = null; clearGaps(); }   // SPA step change → offer to fill again
    // confirmation page after an application we filled or submitted in this tab → log it (the background checks its own
    // record of this tab again: a page cannot write it)
    try {
      const recent = Math.max(Number(flowCache && flowCache.filledAt) || 0, Number(flowCache && flowCache.submittedAt) || 0);
      if (recent && Date.now() - recent < 3 * 3600e3 && !state.confirmLogged && !state.formRelevant && CONFIRM_RE.test((document.body.innerText || '').slice(0, 5000))) {
        state.confirmLogged = true;
        send({ type: 'tracker.submitted', url: location.href, source: 'confirmation', mode: state.mode });
      }
    } catch (e) { /* ignore */ }
    if (relevant && !state.shown) {
      state.shown = true;
      // on a phone the card starts as its small tab, so the form is not covered before you ask for Prism
      try { if (!state.result && !state.apNote && window.matchMedia('(max-width: 520px) and (pointer: coarse)').matches) state.collapsed = true; } catch (e) { /* no matchMedia */ }
      if (!state.modeLocked) state.mode = guessMode(`${ctx().jobTitle || ''} ${document.title}`, state.settings.mode);
      render();
      if (!state.aiAsked) { state.aiAsked = true; loadAiJobs().catch(() => {}); }   // an answer from claude.ai may be waiting for this page (after a reload)
    } else if (relevant && state.shown) {
      render();
    } else if (!relevant && state.shown) {
      state.shown = false; state.entered = false; lastRender = ''; host && host.remove();
    }
    // Continuous autofill (like Simplify): once you've autofilled in this tab, each new step of the application fills itself.
    const sess = sessionActive();
    // same company — or the same site right after "Apply & autofill" pressed Apply there (the step pages may be titled differently)
    const sameFlow = sess && (!sess.company || sess.company === (ctx().company || '').toLowerCase() || (sess.started && sess.host === location.hostname));
    if ((state.formRelevant || state.basicForm) && !state.filling && state.settings.continuous !== false && sameFlow) {
      const fs = formSig();
      if (!state.autoSig && !sess.started && sess.ts > Date.now() - 4000) { state.autoSig = fs; state.autoStep = stepKey(); }   // a fill just finished on this step (popup / Autopilot): this step is done — unless we only pressed Apply
      const busy = !!(window.__applyPilot && window.__applyPilot.isBusy && window.__applyPilot.isBusy());
      if (busy && state.autoSig !== fs) { clearTimeout(state.autoRetry); state.autoRetry = setTimeout(() => evaluate(), 1500); }   // the last fill is still finishing: look again (nothing else may change on the page)
      if (state.autoSig !== fs && isNewStep(state.autoSig, state.autoStep) && !busy) {
        clearTimeout(state.autoT);
        const go = () => { if (userIsTyping() || (window.__applyPilot && window.__applyPilot.isBusy && window.__applyPilot.isBusy())) { state.autoT = setTimeout(go, 1500); return; } if (formSig() === fs && !state.filling) { const s = sessionActive(); if (s && !state.modeLocked) state.mode = s.mode; fill(true); } };
        state.autoT = setTimeout(go, 1500);
      }
    }
    if (relevant) {
      refreshMatch(p).catch(() => {});
      const tsig = location.href + '|' + (ctx().jobTitle || '');
      if (tsig !== state.trackSig) { state.trackSig = tsig; refreshTracked().catch(() => {}); }
    }
    if (state.result && state.shown) gapSoon(150);                    // the page changed: a field may have appeared, gone or been answered
  }

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg || msg.target !== 'panel') return;
    if (msg.op === 'frameDetected') { state.frames[msg.url] = msg.detect; evaluate(); }
    if (msg.op === 'embedReady') { state.drawerReady = true; try { const f = drawerEl && drawerEl.querySelector('iframe'); if (f && root.activeElement && root.activeElement.closest && root.activeElement.closest('.wrap')) f.focus(); } catch (e) { /* ignore */ } }
    if (msg.op === 'embedClose') { if (state.drawer) closeDrawer(); }
    if (msg.op === 'essays') {                                      // the essay answers are being written after a fill (background.js: autoEssays)
      state.essayVia = msg.via === 'claudecode' || msg.via === 'api' ? msg.via : 'ollama';   // (by your local model unless it says Claude)
      const who = state.essayVia === 'ollama' ? 'your local model' : 'Claude';
      if (msg.phase === 'writing') { state.essayRun = { i: +msg.i || 1, total: +msg.total || 1 }; state.essayDone = null; }
      else {
        state.essayRun = null; state.essayDone = { done: msg.done || 0, kept: msg.kept || 0, failed: Math.max(0, Math.min(40, +msg.failed || 0)), error: String(msg.error || '') };
        if (state.result && msg.counts) state.result.counts = msg.counts;
        if (msg.done) toast(`${msg.done} essay${msg.done === 1 ? '' : 's'} written by ${who} — read ${msg.done === 1 ? 'it' : 'them'} before you submit.`);
        else if (msg.kept) toast(`${msg.kept} essay draft${msg.kept === 1 ? ' needs' : 's need'} a look — open Review & essays.`);
        else if (state.essayDone.failed) toast(`Prism could not write the essays: ${essayWhy(msg.error)}. Draft them in Review & essays.`, true);
      }
      if (state.shown) render(true);
    }
    if (msg.op === 'ai') { for (const j of (Array.isArray(msg.jobs) ? msg.jobs : [msg.job])) aiJob(j); if (state.shown) render(); }   // an answer on its way back from claude.ai
    if (msg.op === 'mode') setMode(msg.mode, true);                  // the review frame's Tech / Finance switch
    // the review frame asks whether it may show your data: only the frame the card opened, with the code it was given (a
    // page can read the frame's address in the card's open shadow root and frame its own copy: that copy finds the code taken)
    if (msg.op === 'embedOpen') {
      const ok = !!state.drawer && !!msg.n && msg.n === state.drawerCode && (state.drawerFrame == null || state.drawerFrame === msg.frameId);
      if (ok) state.drawerFrame = msg.frameId;
      sendResponse({ open: ok }); return;
    }
    // this tab's autofill session changed (a fill from the popup, Autopilot or this card, "Apply & autofill", a submit):
    // only the session of this site, and the page is looked at again
    if (msg.op === 'flow' && msg.origin === location.origin) { flowCache = msg.flow || null; if (!isGone) schedule(60); }
    if (msg.op === 'progress') { state.progress = msg.text; if (state.filling) render(); }
    if (msg.op === 'autofill') { if (!state.shown) { state.shown = true; if (!state.basicForm) state.formRelevant = true; } if (state.formRelevant || state.basicForm) fill(false); }
    if (msg.op === 'autopilot') { state.shown = true; state.formRelevant = true; state.apNote = 'Prepared by Autopilot — check every answer, then press Submit yourself.' + (msg.note ? ' ' + msg.note : ''); state.autoSig = formSig(); state.autoStep = stepKey(); render(true); }
    if (msg.op === 'closing') { state.shown = true; state.closing = { until: Date.now() + msg.secs * 1000 }; render(true); clearInterval(state.closingT); state.closingT = setInterval(() => { if (!state.closing) return clearInterval(state.closingT); render(true); }, 1000); }
    if (msg.op === 'tracked' && msg.item) { state.tracked = msg.item; if (state.shown) toast(`Tracked: ${msg.item.company} — ${msg.item.status}.`); }
    sendResponse({ ok: true });
  });

  const schedule = watchChanges(evaluate, m => !!(host && host.contains(m.target)));
  schedule(250);                                                      // first look soon after load (later changes are watched anyway)
  if (!skipHost) window.addEventListener('popstate', () => schedule(600));
})();
