/* ApplyPilot Brain — the memory of everything you have already written and applied to.
   Classic script: attaches to globalThis.APBrain (background worker, content script, popup, options, tracker, tests).

   What it holds (chrome.storage.local → "brain"):
     items      every essay answer, cover letter, outreach set and interview sheet, with the question it answered, the
                company and role it was for, where the text came from (you / AI / template) and how often it was reused
     companies  what ApplyPilot has read about each company (the "about us" lines of its postings, the roles you applied
                to there, when) so AI prompts can say something true about the company without re-reading the posting
   What it does:
     decide()   before anything is generated: is there an answer to this exact question for this company? → reuse it.
                A near-identical question at another company, answered without naming that company? → reuse it, flagged.
     forPrompt() when something IS generated: the related material (earlier answers, the letter sent to this company,
                company facts) goes into the prompt so Claude / Ollama build on it instead of starting from zero,
                keep facts consistent, and do not send the same story to the same company twice.
   Everything is deterministic and local; no embeddings, no network. */
(function () {
  const U = globalThis.APUtil;
  const VERSION = 1;
  const TYPES = { essay: 'Essay answer', cover: 'Cover letter', outreach: 'Outreach messages', interview: 'Interview prep', resume: 'Tailored resume', answer: 'Short answer' };
  const STOP = new Set(['the', 'a', 'an', 'of', 'to', 'your', 'you', 'please', 'in', 'on', 'for', 'and', 'or', 'is', 'are', 'do', 'does', 'this', 'that', 'with', 'what', 'which', 'if', 'any', 'optional', 'required', 'us', 'we', 'our', 'be', 'at', 'as', 'it', 'its', 'about', 'tell', 'describe', 'briefly', 'explain', 'share', 'would', 'like', 'want', 'why', 'how', 'most', 'one', 'role', 'position', 'internship', 'intern', 'program', 'team', 'company', 'words', 'characters', 'max', 'maximum', 'minimum', 'limit', 'less', 'than', 'or', 'fewer', 'summer', 'next', 'job', 'opportunity', 'here', 'there', 'their', 'them', 'they', 'from', 'have', 'has', 'had', 'will', 'can', 'could', 'should', 'into', 'out', 'over', 'make', 'made', 'get', 'got', 'very', 'some', 'more', 'other', 'also', 'such', 'these', 'those', 'when', 'where', 'who', 'whom', 'whose', 'yourself', 'myself', 'own', 'specifically', 'specific', 'particular', 'particularly', 'currently', 'interested', 'interest', 'applying', 'apply', 'application', 'applicant', 'candidate', 'student', 'per', 'via', 'thi', 'tha']);

  const lc = s => String(s || '').toLowerCase();
  function empty() { return { version: VERSION, items: [], companies: {}, stats: { reused: 0, generated: 0, captured: 0 } }; }
  function ensure(b) { b = b && typeof b === 'object' ? b : empty(); b.version = VERSION; b.items = Array.isArray(b.items) ? b.items : []; b.companies = b.companies && typeof b.companies === 'object' ? b.companies : {}; b.stats = { reused: 0, generated: 0, captured: 0, ...(b.stats || {}) }; return b; }

  // ---- keys
  function companyKey(name) { return lc(name).replace(/\b(inc|llc|ltd|corp|corporation|co|company|group|holdings|plc|technologies|technology|labs?)\b\.?/g, ' ').replace(/[^a-z0-9]+/g, '').trim(); }
  function roleKey(title) { return lc(U && U.cleanRole ? U.cleanRole(title) : title).replace(/\(.*?\)/g, ' ').replace(/\b(summer|fall|spring|winter|20\d\d|internship|intern|program)\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim(); }
  // the question with the company name (and lengths, stars, "optional") taken out, so "Why HP IQ?" ≈ "Why Sonos?"
  function qWords(question, company) {
    let q = lc(question).replace(/\(.*?(words?|characters?|chars?|max|limit).*?\)/g, ' ').replace(/\b\d{2,5}\s*(words?|characters?|chars?)\b/g, ' ').replace(/\b(words?|characters?) (or fewer|or less|max(imum)?)\b/g, ' ');
    for (const c of companyTokens(company)) q = q.replace(new RegExp('\\b' + c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'g'), ' xcompanyx ');
    return q.replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(w => w.length > 2 && !STOP.has(w)).map(w => w.replace(/(ies)$/, 'y').replace(/(s|ing|ed)$/, '')).filter(w => w.length > 2 && !STOP.has(w));
  }
  function companyTokens(company) { const n = lc(company).replace(/[^a-z0-9 ]+/g, ' ').trim(); if (!n) return []; const parts = n.split(/\s+/).filter(p => p.length > 2 && !/^(inc|llc|ltd|the|and|of|co)$/.test(p)); return [n].concat(parts.length > 1 ? parts : []); }
  function qKey(question, company) { return [...new Set(qWords(question, company))].sort().join(' '); }
  function qSimilarity(a, ca, b, cb) {
    const ta = new Set(qWords(a, ca)), tb = new Set(qWords(b, cb));
    if (!ta.size || !tb.size) return 0;
    let inter = 0; for (const t of ta) if (tb.has(t)) inter++;
    return 0.6 * (inter / (ta.size + tb.size - inter)) + 0.4 * (inter / Math.min(ta.size, tb.size));
  }
  function hash(s) { let h = 2166136261; for (const ch of String(s || '')) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }
  function mentions(text, company) { const t = lc(text); return companyTokens(company).some(c => c.length > 2 && new RegExp('\\b' + c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b').test(t)); }
  // does the text name ANY company the brain knows (other than this one)? Such text is not reusable elsewhere as-is.
  function namesOtherCompany(b, text, company) {
    const me = companyKey(company);
    return Object.values(b.companies).some(c => companyKey(c.name) !== me && c.name && c.name.length > 2 && mentions(text, c.name));
  }

  // ---- ingest
  // item: { type, company, title, url, question, text, mode, source: 'you'|'ai'|'template'|'brain', model, ts }
  function remember(b, item) {
    b = ensure(b);
    const text = String(item.text || '').trim();
    if (!text || text.length < 20) return null;
    const type = TYPES[item.type] ? item.type : 'essay';
    const company = String(item.company || '').trim();
    const question = String(item.question || '').trim();
    const ck = companyKey(company), qk = type === 'essay' || type === 'answer' ? qKey(question, company) : '', h = hash(text);
    const now = item.ts || Date.now();
    // the same text for the same company+question already saved → touch it; a new text for the same slot → add a version
    let cur = b.items.find(x => x.type === type && x.ck === ck && (type === 'essay' || type === 'answer' ? x.qk === qk : (x.rk || '') === roleKey(item.title)) && x.h === h);
    if (cur) { cur.ts = Math.max(cur.ts || 0, now); if (item.source === 'you') cur.source = 'you'; if (item.approved) cur.approved = true; return cur; }
    // your own edit of an AI draft for the same slot replaces the draft (yours is the truth)
    if (item.source === 'you') {
      const draft = b.items.find(x => x.type === type && x.ck === ck && x.qk === qk && x.source !== 'you' && (type !== 'essay' || x.qk));
      if (draft && type === 'essay') { Object.assign(draft, { text, h, source: 'you', ts: now, url: item.url || draft.url, edited: true }); return draft; }
    }
    cur = { id: (U && U.uid ? U.uid('b') : 'b' + now.toString(36)), type, company, ck, title: String(item.title || '').trim(), rk: roleKey(item.title), url: item.url || '', question, qk, text, h, mode: item.mode || '', source: item.source || 'ai', model: item.model || '', ...(item.approved ? { approved: true } : {}), ts: now, created: now, uses: 0, lastUsed: 0, block: false };
    b.items.unshift(cur);
    if (b.items.length > 1500) b.items = b.items.slice(0, 1500);
    b.stats.captured = (b.stats.captured || 0) + (cur.source === 'you' ? 1 : 0);
    if (cur.source !== 'you' && cur.source !== 'template') b.stats.generated = (b.stats.generated || 0) + 1;
    if (company) rememberCompany(b, { company, url: item.url, title: item.title });
    return cur;
  }
  // "About us" lines from a posting, and the roles seen at that company
  function rememberCompany(b, { company, url, title, description, status }) {
    b = ensure(b);
    const name = String(company || '').trim(); const ck = companyKey(name); if (!ck) return null;
    const c = b.companies[ck] || (b.companies[ck] = { name, roles: [], facts: [], about: '', urls: [], first: Date.now(), last: 0, applied: 0 });
    if (name.length > (c.name || '').length && !/\bcareers?\b/i.test(name)) c.name = name;
    c.last = Date.now();
    if (title) { const t = String(title).trim(); if (t && !c.roles.includes(t)) c.roles.unshift(t); c.roles = c.roles.slice(0, 20); }
    if (url) { try { const h = new URL(url).hostname.replace(/^www\./, ''); if (!c.urls.includes(h)) c.urls.push(h); } catch (e) { /* ignore */ } }
    if (status === 'Applied') c.applied = (c.applied || 0) + 1;
    if (description && description.length > 200) {
      const d = String(description).replace(/\s+/g, ' ');
      const m = d.match(/(?:about (?:us|the company|[A-Z][\w&.-]+)|who we are|our mission|company overview|about the team)[:\s]+([\s\S]{80,700}?)(?=\s(?:about the role|the role|what you|responsibilities|requirements|qualifications|who you are|you will|your impact|$))/i);
      const about = (m ? m[1] : d.slice(0, 420)).trim();
      if (about && (!c.about || about.length > c.about.length) && !/cookie|javascript|sign in/i.test(about)) c.about = about.slice(0, 700);
      for (const f of d.match(/\b(?:founded in \d{4}|\d[\d,.]*\+? (?:employees|customers|users|countries|offices)|headquartered in [A-Z][\w ,.]{2,40}|fortune \d+|series [a-e]\b)/gi) || []) { const fact = f.trim(); if (!c.facts.some(x => lc(x) === lc(fact))) c.facts.push(fact); }
      c.facts = c.facts.slice(0, 8);
    }
    return c;
  }
  // An answer you can stand behind: one you wrote or edited, or an AI draft you put into a form yourself. Drafts nobody
  // looked at (an automatic essay from the local model, a draft left in the popup) are never placed on a page from
  // memory, never shown to the AI as "already sent", and never offered as your earlier answer: one made-up sentence in
  // one of them would otherwise spread to every later application.
  const vetted = it => !!it && (it.source === 'you' || it.source === 'template' || !!it.approved);
  function touch(b, id) { const it = (b.items || []).find(x => x.id === id); if (it) { it.uses = (it.uses || 0) + 1; it.lastUsed = Date.now(); b.stats.reused = (b.stats.reused || 0) + 1; } return it; }

  // ---- retrieval
  // Should this question be answered from memory? Returns { reuse: 'exact'|'adapt'|null, item, score, note, prior: [...] }
  function decide(b, { question, company, mode, type = 'essay', maxlength = 0, vettedOnly = false }) {
    b = ensure(b);
    const ck = companyKey(company), qk = qKey(question, company);
    const fits = it => !it.block && (!maxlength || it.text.length <= maxlength) && (!mode || !it.mode || it.mode === mode) && it.type === type && (!vettedOnly || vetted(it));
    const pool = b.items.filter(fits);
    if (!qk && type === 'essay') return { reuse: null, item: null, score: 0, prior: [] };
    // 1. the same question at the same company (your edited version wins over an AI draft)
    const exact = pool.filter(it => it.ck === ck && it.qk === qk).sort((x, y) => (y.source === 'you') - (x.source === 'you') || (y.ts || 0) - (x.ts || 0))[0];
    if (exact) return { reuse: 'exact', item: exact, score: 1, note: `Your answer to this question for ${exact.company || 'this company'}` + (exact.source === 'you' ? '' : ' (AI draft)'), prior: [] };
    // 2. the same question elsewhere, written without naming that company → reusable, flagged for a look
    const scored = pool.filter(it => it.qk && it.ck !== ck).map(it => ({ it, s: qSimilarity(question, company, it.question, it.company) })).filter(x => x.s >= 0.55).sort((x, y) => y.s - x.s || (y.it.source === 'you') - (x.it.source === 'you') || (y.it.ts || 0) - (x.it.ts || 0));
    const best = scored[0];
    const prior = scored.slice(0, 4).map(x => ({ id: x.it.id, score: Math.round(x.s * 100) / 100, question: x.it.question, company: x.it.company, text: x.it.text, source: x.it.source, ts: x.it.ts }));
    if (best && best.s >= 0.86 && !mentions(best.it.text, best.it.company) && !namesOtherCompany(b, best.it.text, company)) {
      return { reuse: 'adapt', item: best.it, score: best.s, note: `Reused from your ${best.it.company || 'earlier'} application — check it fits here`, prior };
    }
    return { reuse: null, item: null, score: best ? best.s : 0, prior };
  }
  // Material for a prompt: what you already told THIS company, your best earlier answers to similar questions, company facts.
  function forPrompt(b, { company, title, question, mode, type = 'essay', limit = 3200 }) {
    b = ensure(b);
    const ck = companyKey(company);
    const parts = [];
    const c = b.companies[ck];
    if (c && (c.about || c.facts.length || c.roles.length > 1)) parts.push(`ABOUT ${c.name.toUpperCase()} (from its postings): ${[c.about, c.facts.join('; ')].filter(Boolean).join(' ')}${c.roles.length > 1 ? ` Roles seen there: ${c.roles.slice(0, 5).join('; ')}.` : ''}`);
    const toThem = b.items.filter(it => it.ck === ck && !it.block && (it.type === 'essay' || it.type === 'cover') && (it.type === 'cover' || vetted(it)) && (!mode || !it.mode || it.mode === mode)).slice(0, 4);
    if (toThem.length) parts.push(`ALREADY SENT TO ${(c ? c.name : company || 'THIS COMPANY').toUpperCase()} (keep facts consistent; do not repeat these sentences or lead with the same story again):\n` + toThem.map(it => `- ${it.type === 'cover' ? 'Cover letter' : 'Q: ' + it.question}${it.title ? ` [${it.title}]` : ''}\n  ${it.text.replace(/\s+/g, ' ').slice(0, 420)}`).join('\n'));
    if (question) {
      const sim = b.items.filter(it => it.type === 'essay' && !it.block && vetted(it) && it.ck !== ck && (!mode || !it.mode || it.mode === mode)).map(it => ({ it, s: qSimilarity(question, company, it.question, it.company) })).filter(x => x.s >= 0.45).sort((x, y) => y.s - x.s || (y.it.source === 'you') - (x.it.source === 'you')).slice(0, 3);
      if (sim.length) parts.push(`YOUR EARLIER ANSWERS TO SIMILAR QUESTIONS (reuse the good material and voice; adapt to this company; nothing here is about ${company || 'this company'}):\n` + sim.map(x => `- (${x.it.company || 'another company'}) Q: ${x.it.question}\n  ${x.it.text.replace(/\s+/g, ' ').slice(0, 900)}`).join('\n'));
    } else if (type === 'cover') {
      const best = b.items.filter(it => it.type === 'cover' && !it.block && it.ck !== ck && (!mode || !it.mode || it.mode === mode)).sort((x, y) => (y.source === 'you') - (x.source === 'you') || (y.ts || 0) - (x.ts || 0))[0];
      if (best) parts.push(`YOUR MOST RECENT COVER LETTER (to ${best.company}; same voice and facts, but write this one for ${company || 'this company'} and do not copy its sentences):\n${best.text.slice(0, 1600)}`);
    }
    const yours = b.items.filter(it => it.source === 'you' && it.type === 'essay' && !it.block && it.ck !== ck).slice(0, 2);
    if (yours.length && !parts.some(p => p.startsWith('YOUR EARLIER'))) parts.push(`HOW YOU ACTUALLY WRITE (answers you wrote or edited yourself):\n` + yours.map(it => it.text.replace(/\s+/g, ' ').slice(0, 600)).join('\n---\n'));
    let out = '', used = 0;
    for (const p of parts) { if (used + p.length > limit) { out += p.slice(0, Math.max(0, limit - used)); break; } out += (out ? '\n\n' : '') + p; used += p.length; }
    return out;
  }
  // compact copy for the content script (essay fields that already have an answer are filled without any AI)
  // What the page needs to answer from memory: with the page's company known, only answers that decide() could ever
  // reuse there — this company's own, and company-free ones that name no company in your memory (judged here, with the
  // full company list the page doesn't have). Keeps the per-frame payload small as memory grows.
  function compact(b, { mode, company, limit } = {}) {
    b = ensure(b);
    const ck = company ? companyKey(company) : '';
    const usable = it => !ck || it.ck === ck || (!mentions(it.text, it.company) && !namesOtherCompany(b, it.text, company));
    return b.items.filter(it => it.type === 'essay' && !it.block && vetted(it) && (!mode || !it.mode || it.mode === mode) && usable(it)).slice(0, limit || (ck ? 150 : 300)).map(it => ({ id: it.id, question: it.question, company: it.company, text: it.text, source: it.source, ts: it.ts, mode: it.mode }));
  }
  // decide() for the compact list (content script has no companies map → only exact matches, plus company-free adapt)
  function decideCompact(list, { question, company, mode, maxlength = 0 }) {
    const b = ensure({ items: (list || []).map(it => ({ ...it, type: 'essay', ck: companyKey(it.company), qk: qKey(it.question, it.company), block: false })), companies: {} });
    for (const it of list || []) if (it.company) b.companies[companyKey(it.company)] = { name: it.company, roles: [], facts: [] };
    return decide(b, { question, company, mode, type: 'essay', maxlength });
  }

  // ---- search / stats / maintenance
  function search(b, q, { type, company } = {}) {
    b = ensure(b);
    const words = lc(q).split(/\s+/).filter(Boolean);
    return b.items.filter(it => (!type || it.type === type) && (!company || it.ck === companyKey(company)) && words.every(w => lc(`${it.company} ${it.title} ${it.question} ${it.text}`).includes(w)));
  }
  function stats(b) {
    b = ensure(b);
    const by = {}; for (const it of b.items) by[it.type] = (by[it.type] || 0) + 1;
    return { items: b.items.length, by, companies: Object.keys(b.companies).length, yours: b.items.filter(it => it.source === 'you').length, reused: b.stats.reused || 0, generated: b.stats.generated || 0 };
  }
  function update(b, id, patch) { b = ensure(b); const it = b.items.find(x => x.id === id); if (!it) return null; if (patch.text != null) { it.text = String(patch.text).trim(); it.h = hash(it.text); it.source = 'you'; it.edited = true; } if (patch.block != null) it.block = !!patch.block; if (patch.question != null) { it.question = patch.question; it.qk = qKey(it.question, it.company); } it.ts = Date.now(); return it; }
  function remove(b, id) { b = ensure(b); b.items = b.items.filter(x => x.id !== id); return b; }
  // index what the other stores already hold (first run / "Rebuild memory")
  function rebuild(b, { tracker = [], resumeVersions = [], learned = {} } = {}) {
    b = ensure(b);
    for (const v of resumeVersions) if (v && v.status === 'ready' && v.text && TYPES[v.type || 'resume'] && v.type !== 'resume') remember(b, { type: v.type, company: v.company, title: v.title, url: v.url, text: v.text, mode: v.mode, source: v.source === 'you' ? 'you' : 'ai', model: v.model, ts: v.createdAt });
    for (const t of tracker) rememberCompany(b, { company: t.company, url: t.url, title: t.title, description: t.description, status: t.status === 'Applied' || t.status === 'Interviewing' || t.status === 'Offer' ? 'Applied' : '' });
    for (const e of Object.values(learned || {})) if (e && !e.blank && (e.optionText || e.value || '').length > 300) remember(b, { type: 'essay', company: e.company || '', url: e.url, question: e.label, text: e.optionText || e.value, mode: e.mode, source: 'you', ts: e.ts });
    return b;
  }

  globalThis.APBrain = { VERSION, TYPES, empty, ensure, companyKey, roleKey, qKey, qSimilarity, remember, rememberCompany, touch, decide, decideCompact, forPrompt, compact, search, stats, update, remove, rebuild, mentions, vetted };
})();
