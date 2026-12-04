/* Prism — the finishing step for AI writing, whichever route wrote it: the Claude API, a Vercel AI Gateway key, a
   local model (Ollama), a claude.ai chat that the user sent himself, or Claude Code on his computer. Every route ends here,
   so an answer comes back the same way: without the chat around it ("Here is your essay:", "Let me know if…"), without
   markdown or quotation marks wrapped around it, tidied the way lib/voice.js tidies, cut at a sentence end when it is
   over the form's limit, and checked against his profile and resume. What it cannot fix becomes a warning in plain
   words: the screens show it and the user decides.
   Pure functions, no chrome APIs: the background, the popup, Settings and the unit tests all load it. It uses
   APPrompts (unsupportedClaims, essayCheck, extractJson, guidedLength) and APVoice (tidy, tells) when they are loaded,
   looked up at call time so the load order does not matter.
   Exposes globalThis.APAnswers. */
(function () {
  'use strict';
  const P = () => globalThis.APPrompts || {};
  const V = () => globalThis.APVoice || null;
  const WRITING = new Set(['essay', 'batch', 'cover']);

  // ---- the chat around an answer
  // A paragraph Claude wrote TO the user rather than FOR the form. Openers come first, closers last; both are only ever
  // removed from the ends, never from the middle, and a whole answer is never removed.
  const OPENERS = [
    /^(?:sure|certainly|of course|absolutely|okay|ok|great question|great|got it|happy to help|glad to help|no problem|perfect|alright)[!.,:]*$/i,
    /^(?:sure|certainly|of course|absolutely|okay|ok|great|got it|no problem|perfect|alright)\b[!.,:—–-]*\s+(?:here(?:'s|’s| is| are)|below|happy to|glad to|i(?:'ve|’ve| have)? (?:written|drafted|put together|kept))\b[^\n]{0,200}$/i,
    /^(?:here(?:'s|’s| is| are)|below (?:is|are)|what follows is)\b[^\n]{0,220}(?::|\b(?:draft|answer|response|essay|version|letter|text|reply|paragraph|statement)\b[^\n]*[.:])$/i,
    /^(?:i(?:'ve|’ve| have)?\s+(?:kept|written|drafted|revised|tightened|tailored|aimed|stayed|used only))\b[^\n]{0,240}\b(?:draft|answer|response|essay|version|letter|words|characters|limit|your resume|your profile)\b[^\n]*$/i,
    /^(?:this (?:draft|answer|response|version|essay|letter))\b[^\n]{0,240}$/i,
    /^(?:draft|answer|response|essay|cover letter|final (?:draft|answer|version))\s*(?:\d+\s*)?(?:\([^)\n]{0,60}\))?\s*:$/i
  ];
  const CLOSERS = [
    /^(?:let me know|i hope (?:this|that|it) helps|hope (?:this|that) helps|would you like|do you want me|i can (?:also )?(?:make|adjust|shorten|expand|revise|tweak|tailor|write|trim|cut|add)|i(?:'d|’d) be happy|happy to (?:adjust|revise|help|make)|want me to|shall i|should i|good luck|best of luck)\b/i,
    // "If you want…" and "Feel free…" end essays and letters too: only an offer to change the text is chat
    /^(?:if you(?:'d|’d)? (?:like|want|prefer|need)|feel free)\b[^\n]{0,200}\b(?:adjust|revise|shorten|lengthen|expand|tweak|change|tailor|rewrite|version|draft|tone|trim|edit|modify|another|different)\b/i,
    /^\(?\s*(?:word count|character count|length)\s*[:=]?\s*~?\d[\d,]*(?:\s*(?:words|characters|chars))?\s*\)?\.?$/i,
    /^\(?\s*~?\d[\d,]*\s*(?:words|characters|chars)(?:[^\n]{0,40})?\)?\.?$/i,
    /^(?:\*\*|__)?(?:note|notes|a note|n\.b\.|tip)(?:\*\*|__)?\s*[:—–-]/i,
    /^(?:this (?:draft|answer|response|version|essay|letter) (?:is|comes|stays|runs|uses|keeps|focuses|avoids|leaves|draws|sticks))\b/i,
    /^i (?:kept|used|focused|left|avoided|stayed|stuck|drew|chose|did not|didn't|didn’t)\b[^\n]{0,300}\b(?:your (?:resume|profile|samples?|background|instructions|guidance)|word count|character limit|the limit|placeholder)\b/i
  ];
  const isOpener = p => p.length < 300 && !/\n/.test(p) && OPENERS.some(re => re.test(p));
  const isCloser = (p, kind) => p.length < 400 && !(kind === 'cover' && /^p\.?s\.?\b/i.test(p)) && CLOSERS.some(re => re.test(p.replace(/^[*_]+|[*_]+$/g, '').trim()));
  // a title line above the answer ("**Why Fabrikam**", "# Answer", "Cover letter for Fabrikam"): dropped when text follows
  const isTitle = (p, kind) => p.length < 120 && !/\n/.test(p) && (/^#{1,6}\s+\S/.test(p) || /^(\*\*|__)[^*_\n]+(\*\*|__):?$/.test(p) || /^(?:cover letter|essay|answer|response|draft)\b[^.!?\n]{0,80}:?$/i.test(p)) &&
    (kind !== 'cover' || /\b(?:cover letter|letter|draft|answer)\b/i.test(p));

  // Markdown or quotation marks wrapped around the WHOLE answer (a code fence, a block quote, one pair of quotes, one
  // pair of asterisks). Inside the text they are left for tidy, which knows which ones to keep.
  function unwrap(t) {
    let s = t, prev;
    do {
      prev = s;
      const fence = s.match(/^```[\w-]*[^\S\n]*\n([\s\S]*?)\n?```$/);
      if (fence) s = fence[1].trim();
      const lines = s.split('\n');
      if (lines.length && lines.every(l => !l.trim() || /^\s*>/.test(l))) s = lines.map(l => l.replace(/^\s*>\s?/, '')).join('\n').trim();
      if (/^\*\*[^*][\s\S]*[^*]\*\*$/.test(s) && !/\*\*/.test(s.slice(2, -2))) s = s.slice(2, -2).trim();
      else if (/^\*[^*][\s\S]*[^*]\*$/.test(s) && !/\*/.test(s.slice(1, -1))) s = s.slice(1, -1).trim();
      if (/^"[^"]*"$/.test(s) || (/^“[\s\S]*”$/.test(s) && balancedCurly(s))) s = s.slice(1, -1).trim();
    } while (s !== prev);
    return s;
  }
  // “…” around the whole text, not “one” … “two” (the first quote must close only at the very end)
  function balancedCurly(s) {
    let depth = 0;
    for (let i = 0; i < s.length; i++) {
      if (s[i] === '“') depth++;
      else if (s[i] === '”') { depth--; if (depth === 0 && i < s.length - 1) return false; }
    }
    return depth === 0;
  }
  // One fenced block holding most of the reply, with chat around it: the block is the answer.
  function fencedBody(t) {
    const blocks = [...t.matchAll(/```[\w-]*[^\S\n]*\n([\s\S]*?)\n?```/g)];
    if (blocks.length !== 1) return t;
    const body = blocks[0][1].trim();
    const outside = t.replace(blocks[0][0], '').trim();
    return body.length > 40 && body.length >= outside.length * 1.5 ? body : t;
  }
  // Everything after a last "---" line when it reads as a note to the user, not as part of the answer.
  function dropNotes(t, kind) {
    const m = t.match(/\n[ \t]*(?:-{3,}|\*{3,}|_{3,})[ \t]*\n([\s\S]*)$/);
    if (!m) return t.replace(/\n[ \t]*(?:-{3,}|\*{3,}|_{3,})[ \t]*$/, '').trim();
    const tail = m[1].trim();
    const paras = tail.split(/\n\s*\n/).map(x => x.trim()).filter(Boolean);
    const notey = !tail || paras.some(p => isCloser(p, kind)) || /\b(?:your (?:resume|profile|samples?)|word count|character count|placeholder|let me know)\b/i.test(tail);
    return notey ? t.slice(0, m.index).trim() : t;
  }
  function stripChat(text, kind) {
    let t = String(text || '');
    for (let pass = 0; pass < 3; pass++) {
      const before = t;
      let paras = t.split(/\n[^\S\n]*\n/).map(x => x.trim()).filter(Boolean);
      while (paras.length > 1 && (isOpener(paras[0]) || (WRITING.has(kind) && isTitle(paras[0], kind)))) paras.shift();
      // "Sure! Here is a draft:" on the first line with the answer right under it
      if (paras.length) { const nl = paras[0].indexOf('\n'); if (nl > 0 && isOpener(paras[0].slice(0, nl).trim()) && paras[0].slice(nl + 1).trim().length > 40) paras[0] = paras[0].slice(nl + 1).trim(); }
      while (paras.length > 1 && isCloser(paras[paras.length - 1], kind)) paras.pop();
      t = dropNotes(paras.join('\n\n'), kind);
      t = unwrap(t);
      if (t === before) break;
    }
    return t;
  }

  // ---- length
  const num = x => { const n = Number(x); return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0; };
  // The limits that apply to an answer: the box's maxlength, "(250 words max)" or "1000 characters" in the question or
  // its hint (hard: cut to fit), and a length he asked for in his own guidance (soft: only a warning, as before).
  function limitsOf(o = {}) {
    const txt = `${o.label || ''} ${o.question || ''} ${o.hint || ''}`;
    const w = txt.match(/(\d{2,4})\s*words?/i), c = txt.match(/(\d{1,2},\d{3}|\d{3,5})\s*(?:characters?|chars?)\b/i);
    const limits = [num(o.limit), num(o.maxlength), c ? num(c[1].replace(',', '')) : 0].filter(Boolean);
    const gl = P().guidedLength ? P().guidedLength(o.guidance) : null;
    return { limit: limits.length ? Math.min(...limits) : 0, words: num(o.words) || (w ? num(w[1]) : 0), soft: gl && gl.words ? gl : null };
  }
  const wordCount = t => String(t || '').split(/\s+/).filter(Boolean).length;
  // The longest start of the text that ends at a sentence end and fits; failing that (one very long sentence), the
  // last whole word and an ellipsis.
  function cutChars(t, max) {
    if (t.length <= max) return t;
    const head = t.slice(0, max + 1);
    let best = -1;
    for (const m of head.matchAll(/[.?!…]["”’)\]]*(?=\s|$)/g)) { const end = m.index + m[0].length; if (end <= max) best = end; }
    if (best >= max * 0.5) return t.slice(0, best).trim();
    const sp = t.lastIndexOf(' ', max - 1);
    return (sp > max * 0.5 ? t.slice(0, sp) : t.slice(0, max - 1)).replace(/[\s,;:]+$/, '') + '…';
  }
  function cutWords(t, max) {
    if (wordCount(t) <= max) return t;
    const re = /\S+/g; let m, n = 0, end = 0;
    while ((m = re.exec(t)) && n < max) { n++; end = m.index + m[0].length; }
    return cutChars(t, end);
  }

  // ---- the fact check (the rules live in lib/prompts.js: unsupportedClaims, shared with the cover letter)
  const sourcesText = facts => (Array.isArray(facts) ? facts : [facts]).map(x => (x == null ? '' : typeof x === 'string' ? x : JSON.stringify(x))).filter(Boolean);
  // Enough to check against? With no resume, no experiences and no writing, everything would look made up.
  const enoughFacts = facts => sourcesText(facts).join('\n').length > 200;
  // What an essay may draw on: the profile and resume, his writing samples, his earlier answers and memory, this posting,
  // the question and his guidance. A name or a number in none of them was made up.
  function factSources(a = {}) {
    const prof = a.profile || {}, ctx = a.context || {};
    return [prof.resumeText, JSON.stringify(a.profileCompact || {}), JSON.stringify({ experiences: prof.experiences, projects: prof.projects, activitiesText: prof.activitiesText, skills: prof.skills, coursework: prof.coursework, certifications: prof.certifications, honors: prof.honors, headline: prof.headline, summary: prof.summary, school: prof.school, major: prof.major, highSchool: prof.highSchool, citizenshipCountry: prof.citizenshipCountry, nationality: prof.nationality, otherLanguages: prof.otherLanguages, city: prof.city, state: prof.state }),
      (a.samples || []).map(x => x && x.text).join('\n'), a.memory, (a.learnedQA || []).map(x => `${x.q} ${x.a}`).join('\n'), ctx.description, ctx.company, ctx.jobTitle, a.question, a.label, a.hint, a.guidance, prof.firstName, prof.lastName]
      .filter(x => x != null && x !== '');
  }
  // Is there anything to check against? (the same test writeEssay has always used)
  function hasFacts(profile, samples) {
    const p = profile || {};
    return !!(String(p.resumeText || '').length > 200 || (Array.isArray(p.experiences) && p.experiences.length) || (samples || []).some(x => x && String(x.text || '').length > 200));
  }
  // A cover letter is stricter: facts about him come from THIS mode's resume only (a sample or the template is voice).
  function coverFacts(profile, job) {
    const p = profile || {}, j = job || {};
    return [p.resumeText, j.description, j.company, j.jobTitle, p.firstName, p.lastName, p.email, p.phone, p.city, p.state, p.school].filter(x => x != null && x !== '');
  }

  // ---- a reply that declines to answer ("I'm sorry, but I can't help write this", "I won't make up…", "As an AI…"):
  // never an answer for a form. Only the opening counts, and only a refusal's verbs ("I can't help but…", "I can't
  // remember a time…" and "I cannot overstate…" open real essays).
  const REFUSAL_RE = /^\s*(?:(?:i'?m|i am|i’m)\s+(?:so\s+|really\s+)?sorry|sorry|unfortunately|i apologi[sz]e)?[,.!]?\s*(?:but\s+|however,?\s+)?(?:i\s+(?:can(?:'|’)?t|cannot|can not|won(?:'|’)?t|will not|must|have to|need to|do(?:n'?t|n’t| not) feel comfortable|would rather not)|i(?:\s+am|'m|’m)\s+(?:not able|unable|not going|not comfortable|afraid i (?:can(?:'|’)?t|cannot|won(?:'|’)?t))|i(?:'d|’d)\s+rather not)\b[^.?!\n]{0,40}?\b(?:help(?!\s+but)|assist|write|writing|complete|completing|fill|filling|provide|providing|create|creating|draft|drafting|generate|generating|fabricate|fabricating|make up|making up|invent|inventing|answer|answering|comply|produce|producing|do (?:that|this)|decline|declining|respond|responding|take part|participate)\b/i;
  function isRefusal(text) {
    const t = String(text || '').replace(/\r/g, '').trim().slice(0, 400);
    if (!t) return false;
    if (/^\s*as an ai\b/i.test(t)) return true;
    return REFUSAL_RE.test(t);
  }
  // ---- the application asks for answers written without AI ("Please do not use AI tools to write your responses",
  // "AI-generated answers are not permitted", "Responses must be your own, written without the use of ChatGPT"): no model
  // writes it, whichever one would have. A rule about interviews or assessments only ("AI use is prohibited during
  // interviews") is not about the application.
  const AI_WORDS = "(?:ai|a\\.i\\.|artificial intelligence|chat ?gpt|generative ai|gen ?ai|large language models?|llms?|ai[- ](?:tools?|assistants?|writing tools?|software|models?))";
  const NO_AI_RES = [
    new RegExp("\\b(?:do not|don't|don’t|please do not|must not|may not|should not|cannot|can't|are not (?:permitted|allowed) to|is not (?:permitted|allowed) to|refrain from)\\s+(?:use|using|rely on|utili[sz]e)\\b[^.?!\\n]{0,40}?\\b" + AI_WORDS + "\\b", 'i'),
    new RegExp("\\b" + AI_WORDS + "[- ]?(?:generated|written|assisted)?\\s+(?:responses?|answers?|essays?|content|submissions?|applications?|writing)?\\s*(?:is|are)\\s+(?:strictly\\s+)?(?:not (?:permitted|allowed|accepted)|prohibited|forbidden|banned)\\b", 'i'),
    new RegExp("\\b(?:without|no)\\s+(?:the\\s+)?(?:use|help|assistance|aid)\\s+of\\s+" + AI_WORDS + "\\b", 'i'),
  ];
  function noAiPolicy(text) {
    const parts = String(text || '').replace(/\s+/g, ' ').split(/(?<=[.?!])\s+/);
    return parts.some(p => !/\binterview|\bassessment|\bcoding test|\bonline test|\bhirevue\b/i.test(p) && NO_AI_RES.some(re => re.test(p)));
  }
  // An application that asks you to record a video of yourself ("Please submit a one-minute video introducing
  // yourself", Ardea). A recorded interview later in the process (HireVue) is not part of the application.
  const VIDEO_RES = [
    /\b(?:one|two|three|1|2|3|60|90)[- ]?(?:minute|min|second|sec)s?\b[^.?!]{0,40}\bvideos?\b/i,
    /\bvideos?\s+(?:introduction|intro|submission|response|cover letter|pitch|of yourself|introducing yourself|about yourself)\b/i,
    /\b(?:record|upload|submit|film|send|attach|include)\b[^.?!]{0,40}\b(?:a|an|short|brief|your)\s+(?:\w+\s+){0,2}videos?\b/i,
  ];
  function asksForVideo(text) {
    const parts = String(text || '').replace(/\s+/g, ' ').split(/(?<=[.?!])\s+/);
    return parts.some(p => !/\bhirevue\b|\b(?:video|virtual|recorded|on-?demand|one-?way) interviews?\b|\bvideo (?:games?|editing|production|streaming|content creat\w*)\b/i.test(p) && VIDEO_RES.some(re => re.test(p)));
  }

  // ---- finish: one answer
  // text: what came back. o: { kind, question, label, hint, limit (characters), maxlength, words, guidance, voice,
  // facts (strings to check names and numbers against; none: no fact check), company, otherCompanies, cut (default
  // true: cut to the hard limit; false: only warn, for a caller that asks the model to shorten it first),
  // style (default true: machine habits become a warning; false: returned in `tells` only, for a caller that revises) }.
  // Returns { text, warnings[], tells[], claims[], cut, safe }.
  function finish(text, o = {}) {
    const kind = o.kind || 'essay';
    const writing = WRITING.has(kind);
    let t = String(text == null ? '' : text).replace(/\r/g, '').replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/\u00A0/g, ' ').trim();
    const warnings = [];
    if (!t) return { text: '', warnings: ['the reply was empty'], tells: [], claims: [], cut: false, safe: true };
    if (writing && isRefusal(t)) return { text: '', warnings: ['the reply declined to answer'], tells: [], claims: [], cut: false, safe: true };   // never a refusal in a form box
    t = stripChat(fencedBody(unwrap(t)), kind);
    // markdown images and links never belong in a form box: an image goes (and is flagged below), a link becomes its
    // words and its address, so the address check sees it (before tidy, which turns "!" into ".")
    const hadImage = writing && /!\[[^\]\n]*\]\([^)\n]*\)/.test(t);
    if (writing) t = t.replace(/[^\S\n]*!\[[^\]\n]*\]\([^)\n]*\)/g, '').replace(/\[([^\]\n]+)\]\(((?:https?:\/\/|www\.)[^)\s]+)\)/g, '$1 ($2)').trim();
    const voice = o.voice != null ? !!o.voice : writing;
    if (voice && V()) t = V().tidy(t);
    else if (writing) t = t.replace(/^#{1,6}\s+/gm, '').replace(/\*\*([^*\n]+)\*\*/g, '$1');
    t = stripChat(t, kind).replace(/\n{3,}/g, '\n\n').trim();
    if (!t) return { text: '', warnings: ['the reply had no answer in it, only notes'], tells: [], claims: [], cut: false, safe: true };
    // a placeholder to fill in, another company's name (the essayCheck rules, without its length test)
    if (writing && P().essayCheck) {
      const c = P().essayCheck(t, { company: o.company || '', otherCompanies: o.otherCompanies || [] });
      for (const w of c.warnings) warnings.push(w.replace(/\s+—\s+/g, ': '));
    }
    // a draft with a blank left in it ("[Add details on work authorization…]") is not finished: it never goes onto the
    // page by itself (Bridgewater's follow-up boxes got two of them)
    const blank = writing && warnings.some(w => /\bplaceholder to fill in\b/i.test(w));
    // what a reply should never carry into a form unseen (guard's X2): a link, an email address or a phone number that
    // is not his, or talk of an earlier conversation (a chat page can bring in other chats). safe: false means the
    // screens and automatic insertion never put it on the page without him reading it.
    let safe = !blank;
    if (writing) {
      if (hadImage) { warnings.push('had an image in it, now taken out: read it before you use it'); safe = false; }
      const src = sourcesText(o.facts || []).join('\n').toLowerCase(), digits = src.replace(/\D+/g, ' ');
      const urls = (t.match(/\bhttps?:\/\/[^\s<>()"'\]]+|\bwww\.[^\s<>()"'\]]+/gi) || []).map(u => u.replace(/[.,;:!?]+$/, ''));
      const mails = t.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g) || [];
      const phones = t.match(/(?:\+\d{1,3}[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/g) || [];
      const odd = [...urls.filter(u => !src.includes(u.toLowerCase().replace(/^https?:\/\/(?:www\.)?/, '').replace(/\/$/, ''))), ...mails.filter(m => !src.includes(m.toLowerCase())),
        ...phones.filter(ph => !digits.replace(/ /g, '').includes(ph.replace(/\D+/g, '').slice(-10)))];
      if (odd.length) { warnings.push(`has a link, email address or phone number that is not in your profile: ${odd.slice(0, 3).join(', ')}`); safe = false; }
      // (narrow on purpose: "our last session" or "it stays in my memory" can be his own words)
      if (/\b(?:previous|earlier|last|another|other)\s+(?:conversations?|chats?)\b|\bour (?:previous|earlier|last) (?:conversation|chat)\b|\bas you (?:asked|mentioned|said|requested|wrote)\b[^.?!\n]{0,30}\b(?:earlier|before|previously)\b|\b(?:from|in) your memory\b|\byou (?:told|asked) me\b/i.test(t)) {
        warnings.push('talks about an earlier conversation instead of answering: read it before you use it'); safe = false;
      }
    }
    // length: cut at a sentence end to the hard limit (or warn), and say so
    let cut = false;
    if (writing && kind !== 'cover') {
      const L = limitsOf(o);
      if ((L.limit && t.length > L.limit * 2) || (L.words && wordCount(t) > L.words * 2)) safe = false;   // far over: not the answer that was asked for
      if (L.words && wordCount(t) > L.words) {
        if (o.cut === false) warnings.push(`${wordCount(t)} words, over the ${L.words}-word limit`);
        else { t = cutWords(t, L.words); cut = true; warnings.push(`cut to ${wordCount(t)} words to fit the ${L.words}-word limit: read the ending`); }
      }
      if (L.limit && t.length > L.limit) {
        if (o.cut === false) warnings.push(`${t.length} characters, over the ${L.limit}-character limit`);
        else { t = cutChars(t, L.limit); cut = true; warnings.push(`cut to ${t.length} characters to fit the ${L.limit}-character limit: read the ending`); }
      }
      if (L.soft && wordCount(t) > L.soft.words * 1.25) warnings.push(`over the ${L.soft.text} you asked for (${wordCount(t)} words)`);
    }
    // the fact check: names and numbers that are in none of the sources
    let claims = [];
    if (writing && o.facts && enoughFacts(o.facts) && P().unsupportedClaims) {
      claims = P().unsupportedClaims(t, ...sourcesText(o.facts));
      if (claims.length) warnings.push(`${kind === 'cover' ? `not in your ${o.mode ? o.mode + ' ' : ''}resume` : 'not in your profile or resume'}: ${claims.slice(0, 8).join(', ')}`);
    }
    // the machine habits lib/voice.js names, and the stock phrases of lib/prompts.js
    let tells = [];
    if (writing) {
      tells = (P().clicheHits ? P().clicheHits(t) : []).concat(V() ? V().tells(t) : []).filter((x, i, a) => a.findIndex(y => y.toLowerCase() === x.toLowerCase()) === i);
      if (tells.length && o.style !== false) warnings.push(`reads like a model in places: ${tells.slice(0, 4).join('; ')}`);
    }
    return { text: t, warnings, tells, claims, cut, safe };
  }

  // ---- several answers in one reply
  const qText = q => (q && typeof q === 'object' ? String(q.question || q.label || '') : String(q || ''));
  // The question list from a job's meta: { questions: [{ question|label, hint, maxlength, guidance }] }, or the arrays
  // the popup may send ({ labels: [], maxlengths: [], hints: [], count }).
  function questionsOf(meta) {
    const m = meta || {};
    if (Array.isArray(m.questions) && m.questions.length) return m.questions.map(q => (typeof q === 'string' ? { question: q, label: q } : { ...q, question: q.question || q.label || '', label: q.label || q.question || '' }));
    const n = Math.max(num(m.count), (m.labels || []).length, (m.maxlengths || []).length);
    return Array.from({ length: n }, (_, i) => ({ question: (m.labels || [])[i] || '', label: (m.labels || [])[i] || '', maxlength: (m.maxlengths || [])[i] || 0, hint: (m.hints || [])[i] || '', guidance: (m.guidances || [])[i] || '' }));
  }
  const H = '[^\\S\\n]*';
  // "=== ANSWER 2 ===" anywhere (claude.ai shows a marker typed straight after a paragraph on the same line), also in
  // bold or as a heading, and "=== ANSWERS 2 AND 3 ===" for two answers written as one.
  const STRICT = new RegExp(`[#>*_\`]*${H}={2,}${H}answers?${H}#?${H}(\\d{1,2})(?:${H}(?:and|&|,|to|-|–)${H}(\\d{1,2}))?[^=\\n]{0,80}?={2,}${H}[*_\`]*`, 'gi');
  // A line of its own that names the answer or the question: "### Answer 2", "**Question 2**", "**Answer 2:** text",
  // "Question 2: Why Fabrikam?", "Q2." … but not a sentence that only mentions one ("Question 2 is about teams").
  const LOOSE = new RegExp(`^${H}(?:#{1,6}${H})?(?:[*_]{1,2}${H})?(?:answer|response|question|q)${H}#?${H}(\\d{1,2})(?:${H}(?:and|&|,|-|–)${H}(\\d{1,2}))?${H}(?:(?:[*_]{1,2})${H}(?=$|[:.)—–-])|(?=$|[:.)—–-]))(?:[:.)—–-][^\\n]*)?$`, 'gim');
  // A paragraph that starts with its number ("2. Why Fabrikam?" or "**2.**"): used only when 1..n come in order
  const NUMBERED = new RegExp(`(?:^|\\n${H}\\n)${H}(?:#{1,6}${H})?(?:[*_]{1,2})?(\\d{1,2})[.)](?:[*_]{1,2})?${H}`, 'g');

  function findMarks(t, n) {
    const strict = [...t.matchAll(STRICT)].map(m => ({ n: +m[1], to: m[2] ? +m[2] : 0, start: m.index, end: m.index + m[0].length, inline: true }));
    if (strict.length) return strict;
    const loose = [...t.matchAll(LOOSE)].map(m => {
      // "**Answer 2:** I want…": the answer starts on the marker line itself
      const line = m[0];
      const head = line.match(new RegExp(`^${H}(?:#{1,6}${H})?(?:[*_]{1,2}${H})?(?:answer|response|question|q)${H}#?${H}\\d{1,2}(?:${H}(?:and|&|,|-|–)${H}\\d{1,2})?${H}(?:[*_]{1,2})?${H}[:.)—–-]?${H}(?:[*_]{1,2})?${H}`, 'i'));
      const rest = head ? line.slice(head[0].length) : '';
      const isQuestion = /^\W*(?:question|q)\b/i.test(line.replace(/^[#*_\s]+/, ''));
      // "Question 2: Why Fabrikam?" names the question, and "### Answer 2: Why Fabrikam" or "**Answer 2 (Why Fabrikam)**"
      // is a title: the answer is under them. "Answer 2: I want…" and "**Answer 2:** I want…" are the answer.
      const titled = /^[^\S\n]*#/.test(line) || /[*_]{1,2}[^\S\n]*$/.test(line);
      const keepRest = !isQuestion && !titled && rest.trim().length > 0;
      return { n: +m[1], to: m[2] ? +m[2] : 0, start: m.index, end: keepRest ? m.index + head[0].length : m.index + line.length, inline: false };
    });
    // when both "Question 2" and "Answer 2" lines are there, the answer lines are the marks and the question lines only
    // end the answer above them
    const isQ = k => /^\W*(?:question|q)\b/i.test(t.slice(k.start, k.end).replace(/^[#*_\s]+/, ''));
    if (loose.some(isQ) && loose.some(k => !isQ(k))) loose.forEach(k => { if (isQ(k)) k.edge = true; });
    if (loose.length) return loose;
    const numbered = [...t.matchAll(NUMBERED)].map(m => ({ n: +m[1], to: 0, start: m.index, end: m.index + m[0].length }));
    const inOrder = numbered.length === n && numbered.every((k, i) => k.n === i + 1);
    return inOrder ? numbered : [];
  }
  // A restated question at the top of an answer ("*Why do you want to work at Fabrikam?*"): dropped.
  function dropRestated(body, q) {
    const qq = qText(q).toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(w => w.length > 3);
    const nl = body.search(/\n/);
    if (nl < 0 || !qq.length) return body;
    const first = body.slice(0, nl).trim(), plain = first.replace(/^[#>*_\s]+|[*_\s]+$/g, '').replace(/^(?:question|q)\s*\d*\s*[:.)-]?\s*/i, '');
    const words = plain.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(w => w.length > 3);
    const hit = words.filter(w => qq.includes(w)).length;
    const looksRestated = /\?\W*$/.test(plain) || /^[*_#]/.test(first) || /^question\b/i.test(first) || (first.length < 100 && !/[.!]["”’)]*$/.test(plain));
    // "Describe a project you led." over the answer to "Describe a project you led. (150 words max)": the same words
    const norm = x => x.toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
    const nq = norm(qText(q)), nf = norm(plain);
    const same = nf.length >= 12 && (nq.startsWith(nf) || nf.startsWith(nq));
    return first.length < 300 && words.length && (same || (hit / Math.max(qq.length, words.length) >= 0.6 && looksRestated)) ? body.slice(nl + 1).trim() : body;
  }
  // text: Claude's whole reply; questions: the question list (or how many there are).
  // Returns { answers: (string|null)[], warnings[] }: null for an answer that is missing, empty or merged with another.
  function splitBatch(text, questions) {
    const qs = Array.isArray(questions) ? questions : Array.from({ length: num(questions) }, () => ({}));
    const n = qs.length;
    const answers = new Array(n).fill(null), warnings = [];
    let t = String(text == null ? '' : text).replace(/\r/g, '').replace(/\u00A0/g, ' ').trim();
    t = unwrap(t);
    if (!n) return { answers, warnings };
    if (!t) { warnings.push('the reply was empty'); return { answers, warnings }; }
    const marks = findMarks(t, n).sort((a, b) => a.start - b.start);
    if (!marks.length) {
      if (n === 1) { answers[0] = t; return { answers, warnings }; }
      warnings.push(`the ${n} answers could not be told apart (no "=== ANSWER 1 ===" lines): paste each one into its box`);
      return { answers, warnings };
    }
    const merged = new Set(), twice = new Set(), extra = new Set();
    marks.forEach((k, i) => {
      if (k.edge) return;
      let body = t.slice(k.end, i + 1 < marks.length ? marks[i + 1].start : t.length).trim();
      if (k.to && k.to > k.n) { for (let j = k.n; j <= k.to; j++) merged.add(j); return; }
      if (k.n < 1 || k.n > n) { extra.add(k.n); return; }
      body = stripChat(dropRestated(body, qs[k.n - 1]), 'essay');
      if (!body) return;
      if (answers[k.n - 1] != null) { twice.add(k.n); return; }
      answers[k.n - 1] = body;
    });
    const list = a => (a.length === 1 ? `${a[0]}` : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);
    const mergedIn = [...merged].filter(j => j >= 1 && j <= n).sort((a, b) => a - b);
    mergedIn.forEach(j => { answers[j - 1] = null; });
    if (mergedIn.length) warnings.push(`answers ${list(mergedIn)} came back as one: paste each part into its box`);
    const missing = answers.map((a, i) => (a == null && !merged.has(i + 1) ? i + 1 : 0)).filter(Boolean);
    if (missing.length) {
      // a missing answer next to one that is far too long: probably both in one
      const long = missing.map(j => j - 1).filter(j => j >= 1 && answers[j - 1] && tooLong(answers[j - 1], qs[j - 1]));
      warnings.push(`${missing.length === 1 ? 'answer' : 'answers'} ${list(missing)} ${missing.length === 1 ? 'is' : 'are'} missing${long.length ? ` (answer ${list(long)} may hold ${missing.length === 1 ? 'it' : 'them'} too)` : ''}: ask Claude for ${missing.length === 1 ? 'it' : 'them'}, or paste ${missing.length === 1 ? 'it' : 'them'} into ${missing.length === 1 ? 'its box' : 'their boxes'}`);
    }
    if (twice.size) warnings.push(`answer ${list([...twice].sort((a, b) => a - b))} came twice: the first one is used`);
    if (extra.size) warnings.push(`Claude wrote more answers than there are questions: check that each answer is in the right box`);
    return { answers, warnings };
  }
  function tooLong(text, q) {
    const L = limitsOf(q || {});
    return (L.limit && text.length > L.limit * 1.4) || (L.words && wordCount(text) > L.words * 1.4) || (!L.limit && !L.words && wordCount(text) > 450);
  }
  // Split, then finish each answer with its own question and limit. Returns { text, answers: ({ text, warnings } |
  // null)[], warnings } (the warnings at the top are about the split; each answer carries its own).
  function finishBatch(text, questions, o = {}) {
    const qs = Array.isArray(questions) ? questions : questionsOf({ count: questions });
    const sp = splitBatch(text, qs);
    const answers = sp.answers.map((a, i) => {
      if (a == null) return null;
      const q = qs[i] || {};
      const f = finish(a, { ...o, kind: 'essay', question: q.question || q.label || '', label: q.label || '', hint: q.hint || '', maxlength: q.maxlength || 0, limit: q.limit || 0, words: q.words || 0, guidance: q.guidance || '' });
      return f.text ? { text: f.text, warnings: f.warnings, safe: f.safe } : null;
    });
    const warnings = sp.warnings.slice();
    sp.answers.forEach((a, i) => { if (a != null && !answers[i]) warnings.push(`answer ${i + 1} had no text in it`); });
    return { text: String(text == null ? '' : text).replace(/\r/g, '').trim(), answers, warnings, safe: answers.every(a => !a || a.safe !== false) };
  }

  // ---- JSON (the profile in Settings)
  // The object in a reply: a fenced block or the outermost braces (P.extractJson); failing that, the same with the
  // trailing commas and curly quotes a chat page can add taken out. An array or a bare value is not a profile: null.
  function json(text) {
    const ex = P().extractJson || (() => null);
    let j = ex(text);
    if (j == null && text) {
      const t = String(text).replace(/[“”]/g, '"').replace(/,(\s*[}\]])/g, '$1');
      j = ex(t);
    }
    return j && typeof j === 'object' && !Array.isArray(j) ? j : null;
  }

  // ---- one call per job kind: the fields of a finished job ({ text, answers?, json?, warnings })
  // ctx: the job's meta plus what the caller knows (facts, company, otherCompanies, mode).
  function finishJob(kind, text, ctx = {}) {
    const k = kind || 'other';
    if (k === 'profile') {
      const j = json(text);
      const warnings = j ? (j.profile && typeof j.profile === 'object' ? [] : ['the JSON has no "profile" part: check it before you import it']) : ['no JSON found in Claude\'s reply: copy it by hand into the box'];
      return { text: String(text == null ? '' : text).replace(/\r/g, '').trim(), json: j, warnings };
    }
    if (k === 'batch') return finishBatch(text, questionsOf(ctx), ctx);
    const f = finish(text, { ...ctx, kind: k, question: ctx.question || ctx.label || '' });
    return { text: f.text, warnings: f.warnings, safe: f.safe };
  }

  globalThis.APAnswers = { finish, splitBatch, finishBatch, finishJob, json, questionsOf, limitsOf, factSources, coverFacts, hasFacts, cutChars, cutWords, stripChat, unwrap, isRefusal, noAiPolicy, asksForVideo };
})();
