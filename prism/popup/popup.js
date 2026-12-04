/* ApplyPilot popup: orchestrates scanning/filling on the current tab, essays, and learned answers. */
(function () {
  // A phone browser shows the popup as a full-width sheet or page, not as a 400-px window: let it use the screen.
  try { if ((navigator.userAgentData && navigator.userAgentData.mobile) || /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)) document.documentElement.classList.add('mobile'); } catch (e) { /* keep the desktop layout */ }
  const U = globalThis.APUtil, M = globalThis.APMapper, P = globalThis.APPrompts;
  const $ = s => document.querySelector(s);
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };

  const state = {
    settings: null, profiles: null, learned: {}, overrides: {}, samples: [],
    mode: 'tech', tabId: null, tabUrl: '', report: null, essays: {}, context: null, frames: []
  };

  const INJECT_FILES = ['lib/util.js', 'lib/mapper.js', 'lib/keywords.js', 'data/standardAnswers.js', 'data/coverLetters.js', 'lib/docx.js', 'content.js'];

  // ------------------------------------------------------------ helpers
  const send = msg => new Promise(res => chrome.runtime.sendMessage(msg, r => res(r || { ok: false, error: chrome.runtime.lastError && chrome.runtime.lastError.message })));
  const store = keys => new Promise(res => chrome.storage.local.get(keys, res));
  const put = obj => new Promise(res => chrome.storage.local.set(obj, res));
  // change one or two settings in what is stored now (not the copy read when the popup opened)
  async function setSetting(patch) { const { settings = {} } = await new Promise(res => chrome.storage.local.get('settings', res)); const next = { ...settings, ...patch }; await put({ settings: next }); state.settings = { ...state.settings, ...patch }; }
  const sessGet = key => new Promise(res => chrome.storage.session ? chrome.storage.session.get(key, r => res(r[key])) : res(null));
  const sessSet = obj => new Promise(res => chrome.storage.session ? chrome.storage.session.set(obj, res) : res());

  // the status line wraps to two lines (a long result used to be cut off mid-word); the full text is its tooltip
  function setStatus(text, isErr) {
    const s = $('#status'); s.textContent = '';
    const t = document.createElement('span'); t.className = 'st-text'; t.textContent = text; s.appendChild(t); s.title = String(text || '');
    s.classList.toggle('err', !!isErr); s.classList.toggle('busy', !isErr && /(…|\.\.\.)$/.test(String(text).trim()));
  }

  function mergedProfile(mode) {
    const p = state.profiles || {};
    const merged = globalThis.APUtil && globalThis.APUtil.mergeProfile ? globalThis.APUtil.mergeProfile(p, mode) : { ...(p.common || {}), ...(p[mode] || {}) };
    return merged;
  }

  function learnedList() { return Object.values(state.learned || {}); }

  // Shown inside the card on the page ("Review & essays"): the same popup, in a frame. Its tab is the one it sits in.
  // Any load inside a frame counts as that, whatever its address says: popup.html is web-accessible, so any page can
  // frame it (and lay it, invisible, over its own button). In a frame it shows nothing until the card that opened it
  // vouches for it with its one-time code (embed.check in init).
  let framed = true;
  try { framed = window.top !== window; } catch (e) { framed = true; }
  const EMBED = framed || new URLSearchParams(location.search).get('embed') === '1';
  if (EMBED) {
    document.documentElement.classList.add('embed');
    document.documentElement.style.visibility = 'hidden';            // nothing to see or click until the check in init passes
    // Escape inside the frame closes it (a key pressed in a frame never reaches the card's own listener)
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !e.defaultPrevented && !(document.activeElement && /^(TEXTAREA|SELECT)$/.test(document.activeElement.tagName))) { e.preventDefault(); chrome.runtime.sendMessage({ type: 'embed.close' }, () => void chrome.runtime.lastError); } });
  }
  async function targetTab() {
    if (EMBED) { try { const t = await chrome.tabs.getCurrent(); if (t) return t; } catch (e) { /* fall through */ } }
    const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
    // opened in the claude.ai chat Prism started: the popup is about the application that chat is for
    if (active && /^https:\/\/claude\.ai\//i.test(active.url || '')) {
      const job = Object.values((await sessGet('claudeaiJobs')) || {}).find(j => j && j.tabId === active.id && j.returnTabId);
      if (job) { try { return await chrome.tabs.get(job.returnTabId); } catch (e) { /* that tab is gone */ } }
    }
    if (active && /^https?:\/\//i.test(active.url || '')) return active;
    const r = await send({ type: 'tabs.last' });
    if (r.ok && r.result && r.result.tabId) { try { return await chrome.tabs.get(r.result.tabId); } catch (e) { /* ignore */ } }
    return active || null;
  }

  // Prism into the page and into each frame that has a form (frames without one — ads, players — are left alone).
  // Returns the frames a fill may write to: the page, its own site's frames, and another site's frame only when it is an
  // application form you can see (background.js fillFrames). If the background cannot say, the page alone.
  async function inject() {
    const r = await send({ type: 'frames.ensure', tabId: state.tabId });
    if (r && r.ok) return Array.isArray(r.result && r.result.fill) && r.result.fill.length ? r.result.fill : [0];
    try {
      await chrome.scripting.executeScript({ target: { tabId: state.tabId, allFrames: true }, files: INJECT_FILES });
    } catch (e) {
      await chrome.scripting.executeScript({ target: { tabId: state.tabId }, files: INJECT_FILES });
    }
    return [0];
  }

  async function runInFrames(func, args, frameIds) {
    const target = { tabId: state.tabId };
    if (frameIds && frameIds.length) target.frameIds = frameIds; else target.allFrames = true;
    let results;
    try { results = await chrome.scripting.executeScript({ target, func, args: args || [] }); }
    catch (e) { results = await chrome.scripting.executeScript({ target: { tabId: state.tabId }, func, args: args || [] }); }
    return results || [];
  }

  function frameOf(fieldId) { return Number(String(fieldId).split('|')[0]); }
  function localId(fieldId) { return String(fieldId).split('|').slice(1).join('|'); }

  // ------------------------------------------------------------ scan & fill
  async function scanAndFill() {
    if (!state.tabId) { setStatus('No web page tab found. Open a job application and try again.', true); return; }
    const btn = $('#scanBtn'); btn.disabled = true; btn.querySelector('.spinner').hidden = false; btn.querySelector('.btn-label').textContent = 'Scanning…'; btn.querySelector('.btn-label').classList.add('ap-shiny'); state.animateList = true;
    setStatus('Injecting into the page…');
    try {
      const fillIds = await inject();
      let pageCtx = null;                     // the page's company: memory sends only answers that could be reused here
      try { const [cr] = await chrome.scripting.executeScript({ target: { tabId: state.tabId }, func: () => (window.__applyPilot ? window.__applyPilot.getContext() : null) }); pageCtx = cr && cr.result; } catch (e) { /* no context */ }
      const payload = { mode: state.mode, profile: mergedProfile(state.mode), learned: state.learned, standardOverrides: state.overrides, brain: state.settings.memoryReuse === false ? [] : (((await send({ type: 'brain.compact', mode: state.mode, company: pageCtx && pageCtx.company })) || {}).result || []), applied: ((await send({ type: 'tracker.applied' })) || {}).result || [], options: { overwrite: !!state.settings.overwrite, skip: ((await send({ type: 'settings.skipKeys' })) || {}).result || [] } };
      try {                                   // a tailored cover letter saved for this company/role replaces the general template
        const [ctxRes] = await chrome.scripting.executeScript({ target: { tabId: state.tabId }, func: () => (window.__applyPilot ? window.__applyPilot.getContext() : null) });
        const c = ctxRes && ctxRes.result;
        if (c) { setStatus('Checking the cover letter…'); const cv = await send({ type: 'docs.coverForFill', tabId: state.tabId, mode: state.mode }); if (cv && cv.ok && cv.result && cv.result.text) payload.profile = { ...payload.profile, coverLetter: cv.result.text }; state.coverNote = (cv && cv.ok && cv.result && cv.result.note) || ''; }
      } catch (e) { /* keep the general template */ }
      setStatus('Filling fields…');
      const results = await runInFrames(p => window.__applyPilot ? window.__applyPilot.scanAndFill(p) : null, [payload], fillIds);
      // the next steps of this application fill themselves, as after the card's Autofill (the background keeps the session;
      // not when the page went away during the fill, which happens when Apply was pressed: that step noted its own)
      const topRes = results.find(r => r && r.frameId === 0 && r.result);
      if (topRes) await send({ type: 'flow.filled', tabId: state.tabId, mode: state.mode, company: ((topRes.result.context || pageCtx || {}).company) || '' });
      const fields = []; let context = null; const frames = [];
      for (const r of results) {
        if (!r || !r.result) continue;
        frames.push(r.frameId);
        for (const f of r.result.fields) fields.push({ ...f, id: `${r.frameId}|${f.id}`, frameId: r.frameId });
        if (!context || r.frameId === 0 || (r.result.context && r.result.context.description && r.result.context.description.length > (context.description || '').length && r.frameId !== 0 && !context.isTop)) {
          context = { ...r.result.context, isTop: r.frameId === 0 };
        }
      }
      state.frames = frames;
      state.context = context;
      state.report = { fields, url: state.tabUrl, ts: Date.now() };
      // AI mapping for leftovers (API mode only)
      if (((state.settings.connection === 'api' && state.settings.apiKey) || state.settings.connection === 'local' || state.settings.connection === 'claudecode') && state.settings.aiMapping) await aiMapLeftovers();
      await persist();
      render();
      renderCover().catch(() => {});
      if (state.settings.autoEssays !== false && state.report.fields.some(f => f.status === 'essay')) send({ type: 'essays.auto', tabId: state.tabId, mode: state.mode });
      const c = counts();
      setStatus(`Filled ${c.filled || 0} · ${c.essay || 0} essay question(s) · ${(c.unmatched || 0) + (c['needs-you'] || 0)} need you.${state.coverNote ? ' ' + state.coverNote : ''}`);
    } catch (e) {
      console.error(e);
      setStatus('Could not run on this page: ' + (e.message || e), true);
    } finally {
      btn.disabled = false; btn.querySelector('.spinner').hidden = true; btn.querySelector('.btn-label').textContent = 'Scan & fill this page'; btn.querySelector('.btn-label').classList.remove('ap-shiny');
    }
  }

  async function aiMapLeftovers() {
    const left = state.report.fields.filter(f => (f.status === 'unmatched' || f.status === 'needs-you') && f.kind !== 'file');
    if (!left.length) return;
    setStatus(`Asking Claude about ${left.length} unmatched field(s)…`);
    const profile = M.profileForPrompt(mergedProfile(state.mode), { resumeChars: 3000 });
    const learnedExamples = learnedList().slice(0, 40).map(e => ({ q: e.label, a: e.optionText || e.value }));
    const r = await send({ type: 'claude.map', fields: left.map(f => ({ id: f.id, label: f.label, question: f.question, kind: f.kind, placeholder: f.placeholder, hint: f.hint, maxlength: f.maxlength, options: f.options })), profile, learnedExamples, description: String((state.context || {}).description || '') });
    if (!r.ok) { setStatus('AI mapping failed: ' + r.error, true); return; }
    if (r.result.noAi) { setStatus('This application asks to be completed without AI: the remaining questions are left for you.'); return; }
    const answers = (r.result.answers || []).filter(a => a && a.id && (a.value || a.optionText) && (a.confidence == null || a.confidence >= 0.6));
    await applyAnswers(answers.map(a => ({ id: a.id, value: a.value, optionText: a.optionText })), 'ai');
  }

  async function applyAnswers(list, source) {
    const byFrame = {};
    for (const a of list) (byFrame[frameOf(a.id)] = byFrame[frameOf(a.id)] || []).push({ id: localId(a.id), value: a.value, optionText: a.optionText });
    const profile = mergedProfile(state.mode);
    for (const [fid, items] of Object.entries(byFrame)) {
      const res = await runInFrames((items, profile) => window.__applyPilot ? window.__applyPilot.fillValues(items, profile) : [], [items, profile], [Number(fid)]);
      const out = (res[0] && res[0].result) || [];
      for (const o of out) {
        const row = state.report.fields.find(f => f.id === `${fid}|${o.id}`);
        if (row && o.ok) { row.status = 'filled'; row.value = o.display; row.source = source; row.key = row.key || source; }
      }
    }
  }

  async function answerField(row, value, optionText) {
    await applyAnswers([{ id: row.id, value, optionText }], 'you');
    // learn it
    const entry = { id: U.uid('l'), by: 'you', label: row.label, normLabel: U.normalizeLabel(row.label), question: row.question || '', kind: row.kind, value, optionText: optionText || '', url: state.tabUrl, host: safeHost(state.tabUrl), mode: state.mode, ts: Date.now() };
    const r = await send({ type: 'learn.save', entry });
    if (r.ok && r.result && r.result.saved) { state.learned[r.result.key] = entry; }
    await persist(); render();
    // the row you answered is redrawn under "Filled": go on to the next one that needs you (focus was on a button that is gone)
    if (!document.activeElement || document.activeElement === document.body) { const next = document.querySelector('#fieldList .answer input, #fieldList .answer select'); if (next) next.focus(); }
    setStatus(`Saved "${U.clamp(row.label, 40)}" — it will be filled automatically next time.`);
  }

  function safeHost(url) { try { return new URL(url).hostname; } catch (e) { return ''; } }

  async function undo() {
    const res = await runInFrames(() => window.__applyPilot ? window.__applyPilot.undo() : null);
    const n = res.reduce((a, r) => a + ((r.result && r.result.restored) || 0), 0);
    setStatus(`Restored ${n} field(s).`);
    if (state.report) { state.report.fields.forEach(f => { if (f.status === 'filled') { f.status = 'unmatched'; f.value = ''; } }); await persist(); render(); }
  }

  function counts() { return (state.report ? state.report.fields : []).reduce((a, r) => { a[r.status] = (a[r.status] || 0) + 1; return a; }, {}); }

  async function persist() {
    if (!state.tabId) return;
    await sessSet({ ['tab:' + state.tabId]: { report: state.report, essays: state.essays, context: state.context, mode: state.mode, url: state.tabUrl } });
  }

  // ------------------------------------------------------------ rendering: fill tab
  const STATUS_ORDER = ['needs-you', 'unmatched', 'essay', 'essay-kept', 'filled', 'kept', 'skipped'];
  const nice = k => { const h = U.humanize(k).toLowerCase(); return h.charAt(0).toUpperCase() + h.slice(1); };   // coverLetterText → "Cover letter text"
  const NEEDS_YOU = { coverLetterFile: 'Cover letter upload — generated from your template; rescan if it did not attach.', coverLetterText: 'Paste a cover letter below, or write one with Letter on the card.', gpa: 'Set your GPA in Settings → Profile, or pick it below.', transcriptFile: 'No transcript PDF saved yet — upload one in Settings → Profile → Education.', resumeFile: 'No resume PDF for this mode yet — upload one in Settings → Resumes.', citizenship: 'Set your country of citizenship in Settings → Profile.', middleName: 'Optional — leave blank or answer below.', referral: 'Referral name — answer below if you have one.', salutation: 'Set a salutation in Settings → Profile.', skillYears: 'That skill is not on this mode\'s resume — enter your years yourself (0 if none).' };
  const GROUP_TITLES = { 'needs-you': 'Needs you', unmatched: 'Not recognized — answer once and it learns', essay: 'Essay questions (see Essays tab)', 'essay-kept': 'Essay questions already answered', filled: 'Filled', kept: 'Already had a value (left as is)', skipped: 'Skipped (sensitive)' };

  function render() {
    renderSummary(); renderFields(); renderEssays(); renderLearned();
  }

  function renderSummary() {
    const box = $('#summary'); box.innerHTML = '';
    if (!state.report) { box.hidden = true; $('#fillActions').hidden = true; return; }
    const c = counts();
    // a chip with something behind it is a button: "need you" scrolls to those fields, "essays" opens the Essays tab
    const chip = (n, text, cls, go) => { const s = el(n && go ? 'button' : 'span', 'chip ' + (cls || ''), `${n} ${text}`); if (n && go) { s.type = 'button'; s.onclick = go; } box.appendChild(s); };
    const need = (c.unmatched || 0) + (c['needs-you'] || 0);
    chip(c.filled || 0, 'filled', 'ok');
    chip(need, 'need you', need ? 'warn' : '', () => { const g = document.querySelector('.group-title[data-group="needs-you"], .group-title[data-group="unmatched"]'); if (g) g.scrollIntoView({ block: 'start', behavior: 'smooth' }); });
    chip((c.essay || 0), 'essays', c.essay ? 'info' : '', () => { const t = document.querySelector('.tab[data-tab="essays"]'); if (t) t.click(); });
    if (c.kept) chip(c.kept, 'kept');
    if (!state.report.fields.length) { box.appendChild(el('span', 'chip', 'No form fields found on this page')); $('#fieldList').innerHTML = ''; $('#fieldList').appendChild(el('div', 'empty', 'Nothing to fill here. To write into a document (e.g. Google Docs), use Essays → Free-form → Insert at cursor.')); }
    box.hidden = false; $('#fillActions').hidden = false;
  }

  function iconFor(status, row) {
    if (status === 'filled') return ['✓', 'ok'];
    if (status === 'needs-you' || status === 'unmatched') return ['?', 'warn'];
    if (status === 'essay' || status === 'essay-kept') return ['✎', 'info'];
    return ['·', 'muted'];
  }

  function renderFields() {
    const list = $('#fieldList'); list.innerHTML = '';
    if (!state.report) return;
    const groups = {};
    for (const f of state.report.fields) (groups[f.status] = groups[f.status] || []).push(f);
    for (const st of STATUS_ORDER) {
      const rows = groups[st]; if (!rows || !rows.length) continue;
      const gt = el('div', 'group-title', GROUP_TITLES[st] || st); gt.dataset.group = st;
      gt.append(' ', el('span', 'n', String(rows.length)));          // how many rows follow (the long Filled list in particular)
      list.appendChild(gt);
      for (const row of rows) list.appendChild(fieldCard(row));
    }
    if (state.animateList && globalThis.APBits) { state.animateList = false; globalThis.APBits.stagger(list, '.group-title, .card'); }   // AnimatedList: a fresh scan's rows rise in
  }

  function fieldCard(row) {
    const card = el('div', 'card field'); card.dataset.status = row.status;   // (the stylesheet sets apart the rows that need you)
    const [ico, cls] = iconFor(row.status, row);
    card.appendChild(el('span', 'ico ' + cls, ico));
    const body = el('div');
    // the label's own text is cut short with "…", never its tags: "default · check" on a long question used to be cut off
    const lab = el('div', 'label'); lab.appendChild(el('span', 'lt', row.label || row.name || '(unlabeled field)')); lab.title = [row.section, row.question, row.label].filter(Boolean).join(' › ');
    if (row.source === 'standard') lab.appendChild(Object.assign(el('span', 'tag' + (row.confirm ? ' warn' : ''), row.confirm ? 'default · check' : 'default'), { title: row.note || 'Answered from the built-in question bank' }));
    if (row.source === 'learned') lab.appendChild(el('span', 'tag', 'learned'));
    if (row.source === 'ai') lab.appendChild(/^ollama\//.test(row.model || '') ? Object.assign(el('span', 'tag warn', 'local model · check'), { title: row.note || 'Written by your local model. Read it before you submit.' }) : el('span', 'tag', 'Claude'));
    if (row.source === 'you') lab.appendChild(el('span', 'tag', 'saved'));
    if (row.source === 'brain') lab.appendChild(Object.assign(el('span', 'tag' + (row.confirm ? ' warn' : ''), row.confirm ? 'memory · check' : 'memory'), { title: row.note || 'Reused from your memory' }));
    if (row.replaced && row.status === 'filled') lab.appendChild(Object.assign(el('span', 'tag warn', 'replaced'), { title: 'Was: ' + row.replaced }));
    if (row.legacy) lab.appendChild(Object.assign(el('span', 'tag warn', 'older answer not used'), { title: `An answer saved by an older version of Prism (“${row.legacy}”) was not used: Prism can't tell whether you or the website entered it. If it was yours, change this field on the page and Prism will remember it — or confirm it in Settings → Learned answers.` }));
    body.appendChild(lab);
    if (row.status === 'filled' || row.status === 'kept' || row.status === 'essay-kept') { const v = el('div', 'val'); v.textContent = row.value; v.title = row.value; body.appendChild(v); }
    else if (row.status === 'needs-you') { body.appendChild(el('div', 'val full', row.note || NEEDS_YOU[row.key] || `Add "${nice(row.key)}" to your profile in Settings, or answer below.`)); }
    else if (row.status === 'skipped') { const v = el('div', 'val', 'Left for you to decide.'); v.title = 'Prism never fills passwords, ID numbers, birth dates or opt-in boxes.'; body.appendChild(v); }
    else if (row.status === 'essay') body.appendChild(el('div', 'val', 'Long answer — draft it in the Essays tab.'));
    card.appendChild(body);
    const actions = el('div');
    const go = el('button', 'link-btn', 'Show'); go.title = 'Scroll the page to this field';
    go.setAttribute('aria-label', `Show "${U.clamp(row.label || row.name || 'this field', 60)}" on the page`);   // (a screen reader lists dozens of plain "Show" buttons otherwise)
    go.onclick = () => runInFrames(id => window.__applyPilot && window.__applyPilot.scrollTo(id), [localId(row.id)], [frameOf(row.id)]);
    actions.appendChild(go);
    card.appendChild(actions);
    if ((row.status === 'unmatched' || row.status === 'needs-you') && row.kind === 'file') {   // an upload can't be answered here: say where the file goes
      const ans = el('div', 'answer');
      const b = el('button', 'ghost small', 'Add files in Settings'); b.onclick = () => chrome.runtime.openOptionsPage();
      ans.appendChild(b); card.appendChild(ans);
    } else if ((row.status === 'unmatched' || row.status === 'needs-you') && row.kind !== 'manual') {   // (a "jobs to add by hand" note has nothing to answer here)
      const ans = el('div', 'answer');
      let input;
      if ((row.kind === 'select' || row.kind === 'radio' || row.kind === 'buttons') && row.options && row.options.length) {
        input = el('select'); input.appendChild(el('option', '', 'Choose…'));
        row.options.forEach(o => { const op = el('option', '', o.text); op.value = o.text; input.appendChild(op); });
      } else if (row.kind === 'checkbox') {
        input = el('select'); ['yes', 'no'].forEach(v => { const op = el('option', '', v === 'yes' ? 'Check it' : 'Leave unchecked'); op.value = v; input.appendChild(op); });
      } else {
        input = el('input'); input.placeholder = 'Type the answer…';
      }
      input.setAttribute('aria-label', row.label || 'Answer');
      const btn = el('button', 'small-btn', 'Fill & remember');
      btn.onclick = () => { const v = input.value.trim(); if (!v) return; answerField(row, v, (row.kind === 'select' || row.kind === 'radio' || row.kind === 'buttons') ? v : ''); };
      input.addEventListener('keydown', e => { if (e.key === 'Enter') btn.click(); });
      ans.appendChild(input); ans.appendChild(btn);
      card.appendChild(ans);
    }
    return card;
  }

  // ------------------------------------------------------------ essays
  // the long questions on the page — also the ones already answered by your local model or from your memory, so you can
  // read and change them here (they dropped out of this tab once they were on the page)
  const essayDone = f => f.status === 'filled' && f.key === 'essay' && (f.source === 'ai' || f.source === 'brain');
  function essayFields() { return state.report ? state.report.fields.filter(f => f.status === 'essay' || f.status === 'essay-kept' || essayDone(f)) : []; }

  function renderEssays() {
    const list = $('#essayList'); list.innerHTML = '';
    const fields = essayFields();
    $('#essayBadge').hidden = !fields.length; $('#essayBadge').textContent = fields.length;
    $('#essayEmpty').hidden = true;
    const todo = batchFields();
    if (todo.length >= 2) list.appendChild(batchCard(todo));
    list.appendChild(essayCard({ id: '__free', label: '', free: true }));
    fields.forEach(f => list.appendChild(essayCard(f)));
  }

  // Who drafts an essay without leaving the popup: Claude with your API key, Claude Code on this computer, or your local
  // model — in Local mode, and also in claude.ai mode when Ollama is running in the background (it was offered only in
  // Local mode, so with the default connection the essay cards had nothing but claude.ai, and "Optional guidance" never
  // reached your local model). Every button says which route it takes.
  const ROUTE = { claude: 'Claude API', claudecode: 'Claude Code', ollama: 'Ollama' };
  function drafter() {
    const c = state.settings.connection;
    if (c === 'api' && state.settings.apiKey) return 'claude';
    if (c === 'claudecode') return 'claudecode';
    if (c === 'local') return 'ollama';
    return state.localUp && state.settings.ollamaAuto !== false ? 'ollama' : '';
  }
  const aiFirst = () => !drafter() || state.settings.connection === 'claudeai';   // the claude.ai button leads
  function essayState(id) { return state.essays[id] || (state.essays[id] = { draft: '', guidance: '', question: '' }); }

  // ------------------------------------------------------------ claude.ai round trip
  // "Write in claude.ai" opens claude.ai with the prompt in its message box. the user presses Send there (Prism never does)
  // and the background reads Claude's reply back into the card. The jobs live in session storage (claudeaiJobs): the
  // toolbar popup closes as soon as the user clicks into claude.ai, so it finds the answer when it is opened again, and the
  // drawer on the page, which stays open, follows each step.
  const LIVE = ['opening', 'waiting-send', 'writing'];
  const PASTE_BACK = ['unreadable', 'error', 'expired', 'signin'];        // nothing came back: pasting it is the way now
  const TAG = { 'claude.ai': 'claude.ai · check', claudecode: 'Claude Code · check', claude: 'Claude API · check', ollama: 'local model · check' };
  const BUSY = { claudecode: 'Claude Code is writing…', claude: 'Claude is writing…', ollama: 'Your local model is writing…' };
  const pageUrl = () => String(state.tabUrl || '').split('#')[0];
  const isCover = f => /cover ?letter/i.test(f.free ? essayState(f.id).question || '' : f.label || '');
  const newKey = f => isCover(f) ? 'cover:' + pageUrl() : `essay:${pageUrl()}#${f.id}`;
  const cardKey = f => essayState(f.id).jobKey || newKey(f);           // the card's last job, or the one it would start
  function jobFor(key) {
    let best = null;
    for (const j of Object.values(state.jobs || {})) if (j && j.key === key && (!best || (j.createdAt || 0) >= (best.createdAt || 0))) best = j;
    return best;
  }
  // a card has taken in its job's outcome (the answer, or one you pasted or drafted instead): its message goes
  function settle(f) { const j = jobFor(cardKey(f)); if (j) essayState(f.id).jobDone = j.jobId; }

  // what a card says about its claude.ai job, in plain words
  function jobText(job, many) {
    const it = many ? 'the answers' : 'the answer', paste = many ? 'Paste all answers' : 'Paste answer';
    const copy = `copy ${it} there and press "${paste}"`;
    switch (job.status) {
      case 'opening': case 'waiting-send': return `Press Send in the claude.ai tab. Prism brings ${it} back here.`;
      case 'writing': return 'Claude is writing…';
      case 'signin': return `claude.ai asked you to sign in. Sign in there, then press "${many ? 'Write all in claude.ai' : 'Write in claude.ai'}" again.`;
      case 'error': return `claude.ai showed an error${job.error ? ': ' + U.clamp(String(job.error), 160) : ''}. If Claude answered anyway, ${copy}.`;
      case 'unreadable': return job.reason === 'artifact' ? `Claude put ${it} in an artifact, which Prism does not read. Copy it there and press "${paste}".` : `Prism could not read Claude's reply. Copy ${it} in claude.ai and press "${paste}".`;
      case 'expired': return `Nothing came back from claude.ai in time. If Claude answered, ${copy}.`;
      case 'cancelled': return 'Stopped waiting for claude.ai.';
      default: return '';
    }
  }
  function cancelBtn(job) {
    const c = el('button', 'lnk', 'Cancel'); c.title = 'Stop waiting for claude.ai (the chat stays open)'; c.setAttribute('aria-label', 'Cancel: stop waiting for claude.ai');
    c.onclick = async () => { const r = await send({ type: 'claudeai.cancel', jobId: job.jobId }); if (!r || !r.ok) setStatus('Could not stop waiting: ' + ((r && r.error) || 'no answer'), true); };
    return c;
  }

  // The prompt goes into claude.ai's message box, and on the clipboard in case the box stays empty. What the card needs
  // later is saved before this is called: the toolbar popup closes the moment claude.ai opens.
  async function runInClaudeAi(kind, key, prompt, meta) {
    try { await navigator.clipboard.writeText(prompt); } catch (e) { /* the message box gets it anyway */ }
    const r = await send({ type: 'claudeai.run', prompt, kind, key, returnTabId: state.tabId || undefined, meta });
    if (r && r.ok && r.result && r.result.jobId) return r.result;
    if (r && r.error && !/port closed|receiving end/i.test(r.error)) throw new Error(r.error);
    // a Prism without the round trip: claude.ai opens as before, and the answer is pasted back by hand
    const o = await send({ type: 'claudeai.open', prompt });
    return { manual: true, prefilled: !!(o && o.ok && o.result && o.result.prefilled) };
  }
  function essayMeta(f) {
    const a = essayArgs(f), c = state.context || {};
    return { question: a.question, label: f.label || a.question, hint: a.hint, maxlength: a.maxlength, guidance: a.guidance, company: c.company || '', jobTitle: c.jobTitle || '', mode: state.mode, fieldId: f.id };
  }
  async function writeInClaudeAi(f) {
    await inject().catch(() => {});
    const es = essayState(f.id), cover = isCover(f), key = newKey(f);
    const prompt = cover ? coverPrompt(f) : P.buildManualEssayPrompt(essayArgs(f));
    es.jobKey = key; await persist();
    try {
      const r = await runInClaudeAi(cover ? 'cover' : 'essay', key, prompt, essayMeta(f));
      setStatus(!r.manual ? 'Press Send in the claude.ai tab. Prism brings the answer back here.' : r.prefilled ? 'Opened claude.ai with the prompt. Send it, copy the answer, come back and click "Paste answer".' : 'Opened claude.ai. The prompt is on your clipboard — paste it (Ctrl/Cmd+V), send, copy the answer, then click "Paste answer" here.');
    } catch (e) { setStatus('Could not open claude.ai: ' + (e.message || e), true); }
  }
  // A cover letter asked for on this page: the letter prompt Prism uses with a key (this posting, this mode's resume,
  // your base letter as the skeleton), as one message for claude.ai.
  function coverPrompt(f) {
    const profile = mergedProfile(state.mode), c = state.context || {};
    const template = globalThis.APCover ? ((globalThis.APCover.forMode(profile, state.mode, c) || {}).full || '') : '';
    const args = { profile, mode: state.mode, job: { company: c.company || '', jobTitle: c.jobTitle || '', description: c.description || '', url: state.tabUrl }, template, samples: state.samples, style: state.settings.aiStyle || null };
    // (the chat version is shorter, so it fits the claude.ai link; the full one where this build has no chat version)
    const b = P.buildManualCoverLetterPrompt ? P.buildManualCoverLetterPrompt(args) : P.buildCoverLetterPrompt(args);
    const g = String(essayState(f.id).guidance || '').trim();
    return `${typeof b === 'string' ? b : `${b.system}\n\n${b.user}`}${g ? `\n\nMY OWN INSTRUCTIONS FOR THIS LETTER (they come first): ${g}` : ''}`;
  }

  // The same finishing step as a reply Prism brings back (chat openers out, length, checks), for text you paste in.
  // Without it (an older background) the text is checked here as before.
  async function finishText(kind, text, meta) {
    const r = await send({ type: 'ai.finish', kind, text, meta });
    return r && r.ok && r.result ? r.result : null;
  }
  const localCheck = (text, f) => P.essayCheck ? P.essayCheck(text, { company: (state.context || {}).company, maxlength: f.maxlength || 0, label: f.label, hint: f.hint }) : { text: String(text).trim(), warnings: [] };

  // Answers that came back go into their boxes, once each. A box you are typing in waits until you leave it.
  // Held answers go in when focus leaves the box. A focusout covers most of it; this also covers a box that is redrawn
  // or removed while focused (no focusout then): look again whenever the focused element changes.
  let applyTimer = 0;
  function retryLater() {
    state.applyLater = true;
    if (applyTimer) return;
    let last = document.activeElement;
    applyTimer = setInterval(() => {
      if (!state.applyLater) { clearInterval(applyTimer); applyTimer = 0; return; }
      if (document.activeElement !== last) { last = document.activeElement; state.applyLater = false; onJobs(); }
    }, 400);
  }
  function typingIn(id) { const a = document.activeElement, c = a && a.tagName === 'TEXTAREA' && a.closest('.essay'); return !!(c && c.dataset.id === id); }
  function applyJobs() {
    const url = pageUrl(), changed = [];
    if (!url || !state.report) return changed;
    for (const job of Object.values(state.jobs || {})) {
      if (!job || job.status !== 'done' || typeof job.key !== 'string') continue;
      if (job.key === 'batch:' + url) applyBatchJob(job, changed);
      else if (job.key.startsWith(`essay:${url}#`) || job.key === 'cover:' + url) applyEssayJob(job, changed);
    }
    return changed;
  }
  function applyEssayJob(job, changed) {
    const url = pageUrl();
    const id = job.key.startsWith('essay:') ? job.key.slice(`essay:${url}#`.length)
      : Object.keys(state.essays).find(k => state.essays[k] && state.essays[k].jobKey === job.key) || (essayFields().find(isCover) || { id: '__free' }).id;
    const es = essayState(id), text = String(job.text || '').trim();
    if (es.jobDone === job.jobId || !text) return;
    if (typingIn(id)) { retryLater(); return; }
    const f = essayFields().find(x => x.id === id) || { id, label: es.question || '', free: id === '__free' };
    const chk = Array.isArray(job.warnings) ? { text, warnings: job.warnings } : localCheck(text, f);
    Object.assign(es, { draft: chk.text, ai: chk.text, via: 'claude.ai', warnings: chk.warnings, reused: '', jobDone: job.jobId, jobKey: job.key });
    changed.push(id);
  }
  function applyBatchJob(job, changed) {
    const b = essayState('__batch');
    if (b.jobDone === job.jobId) return;
    const all = essayFields(), ids = b.ids && b.ids.length ? b.ids : (job.meta && job.meta.ids) || [];
    const order = ids.map(id => all.find(f => f.id === id) || null);
    if (!order.some(Boolean)) return;
    if (order.some(f => f && typingIn(f.id))) { retryLater(); return; }
    const res = spreadAnswers(order, Array.isArray(job.answers) ? job.answers : P.splitBatchAnswers(job.text || '', order.length), 'claude.ai');
    Object.assign(b, { jobDone: job.jobId, applied: job.jobId, got: res.got, missing: res.missing });
    changed.push(...res.ids, '__batch');
  }
  // answers[i] (a string, or { text, warnings } from the finishing step; empty or null when missing) into the box of the
  // prompt's i-th question
  function spreadAnswers(order, answers, via) {
    const warns = [], ids = []; let missing = 0;
    order.forEach((f, i) => {
      if (!f) return;
      const a = answers[i], raw = String((a && typeof a === 'object' ? a.text : a) || '').trim();
      if (!raw) { missing++; return; }
      const chk = a && typeof a === 'object' && Array.isArray(a.warnings) ? { text: raw, warnings: a.warnings } : localCheck(raw, f);
      Object.assign(essayState(f.id), { draft: chk.text, ai: chk.text, reused: '', via, warnings: chk.warnings });
      settle(f); ids.push(f.id);
      if (chk.warnings.length) warns.push(`${i + 1}: ${chk.warnings[0]}`);
    });
    return { got: ids.length, missing, warns, ids };
  }
  const cardOf = id => Array.from(document.querySelectorAll('#essayList .essay')).find(c => c.dataset.id === id);
  // a job moved on (or the popup just opened): answers into their boxes, every card's line redrawn in place
  function onJobs() {
    if (!state.settings) return;                                       // (still starting: init does this itself)
    const changed = applyJobs();
    if (changed.length) {
      persist();
      for (const id of changed) { const c = cardOf(id), ta = c && c.querySelector('textarea'); if (ta) { ta.value = essayState(id).draft || ''; ta.dispatchEvent(new Event('input')); } }
      const b = essayState('__batch');
      setStatus(changed.includes('__batch') ? `${b.got} answer${b.got === 1 ? '' : 's'} from claude.ai ${b.got === 1 ? 'is' : 'are'} in ${b.got === 1 ? 'its box' : 'their boxes'}${b.missing ? ` (${b.missing} missing: paste ${b.missing === 1 ? 'it' : 'them'} yourself)` : ''}. Read each one, then "Insert all".` : 'The answer from claude.ai is in its box. Read it before you insert it.');
    }
    document.querySelectorAll('#essayList .essay').forEach(c => { if (c.paint) c.paint(); });
    return changed;
  }

  function essayCard(f) {
    const es = essayState(f.id);
    const card = el('div', 'card essay glass-r'); card.dataset.id = f.id;
    // each card's question is a heading (a screen reader can jump card to card); the boxes are named after it
    const heading = text => { const h = el('div', 'q', text); h.setAttribute('role', 'heading'); h.setAttribute('aria-level', '3'); return h; };
    const about = f.free ? '' : ': ' + U.clamp(f.label || '', 80);
    if (f.free) {
      card.appendChild(heading('Free-form (any page, e.g. a Google Doc or cover letter)'));
      const q = el('input', 'guid'); q.placeholder = 'What should it answer? e.g. "Why do you want this internship?"'; q.value = es.question || ''; q.setAttribute('aria-label', 'What should it answer?');
      q.oninput = () => { es.question = q.value; persist(); if (/cover ?letter/i.test(q.value) && !es.draft && globalThis.APCover) { es.draft = (globalThis.APCover.forMode(mergedProfile(state.mode), state.mode, state.context || {}) || {}).full || ''; const t = card.querySelector('textarea'); if (t) { t.value = es.draft; t.dispatchEvent(new Event('input')); } } };
      card.appendChild(q);
    } else {
      card.appendChild(heading(f.label));
      const meta = [];
      if (f.hint) meta.push(f.hint);
      if (f.maxlength) meta.push(`max ${f.maxlength} characters`);
      if (f.status === 'essay-kept') meta.push('already has text on the page');
      if (essayDone(f)) {
        meta.push(f.source === 'brain' ? 'on the page, from your memory' : 'on the page, written by your local model: read it');
        if (!es.draft && f.value && !/…$/.test(f.value)) es.draft = f.value;                // (the draft box shows what is on the page)
      }
      if (meta.length) card.appendChild(el('div', 'meta', meta.join(' · ')));
      if (es.warn && !essayDone(f)) card.appendChild(el('div', 'meta warn', '⚠ Not put on the page: ' + es.warn));
    }
    const guid = el('input', 'guid'); guid.placeholder = 'Optional guidance: e.g. "150 words, focus on my research project"'; guid.value = es.guidance || ''; guid.setAttribute('aria-label', 'Optional guidance' + about);
    guid.oninput = () => { es.guidance = guid.value; persist(); };
    card.appendChild(guid);
    const btns = el('div', 'btns');
    const who = drafter();
    let d = null;
    if (who) { d = el('button', 'small-btn', `Draft with ${ROUTE[who]}`); d.onclick = () => draftWithApi(f, card); btns.appendChild(d); }
    const w = el('button', aiFirst() ? 'small-btn' : 'ghost', 'Write in claude.ai'); w.title = 'Opens claude.ai with the prompt in its message box. You press Send there; Prism brings the answer back here.'; w.onclick = () => writeInClaudeAi(f); btns.appendChild(w);
    const pb = el('button', 'ghost', 'Paste answer'); pb.title = 'Paste an answer you copied from claude.ai'; btns.appendChild(pb);
    card.appendChild(btns);
    // where this card's answer is: claude.ai waiting for Send or writing, Claude Code / the API / your local model
    // writing, or the draft below and whose it is
    const line = el('div', 'job'); line.setAttribute('aria-live', 'polite'); line.hidden = true; card.appendChild(line);
    const mem = el('div', 'mem'); mem.hidden = true; const ms = el('span'); mem.appendChild(ms);
    if (who) { const fr = el('button', 'lnk', 'Write a fresh one'); fr.onclick = () => draftWithApi(f, card, true); mem.appendChild(fr); }
    card.appendChild(mem);
    if (!es.draft && !f.free && /cover ?letter/i.test(f.label || '') && globalThis.APCover) { es.draft = (globalThis.APCover.forMode(mergedProfile(state.mode), state.mode, state.context || {}) || {}).body || ''; }
    if (f.free && !es.draft && /cover ?letter/i.test(es.question || '') && globalThis.APCover) { es.draft = (globalThis.APCover.forMode(mergedProfile(state.mode), state.mode, state.context || {}) || {}).full || ''; }
    const ta = el('textarea'); ta.placeholder = 'The answer will appear here. You can edit it before inserting.'; ta.value = es.draft || ''; ta.setAttribute('aria-label', 'Answer' + about);
    ta.oninput = () => { es.draft = ta.value; updateCounts(); persist(); };
    card.appendChild(ta);
    pb.onclick = async () => {
      let t = '';
      try { t = String(await navigator.clipboard.readText() || '').trim(); } catch (e) { setStatus('Clipboard read failed — click into the box and press Ctrl/Cmd+V instead.', true); return; }
      if (!t) { setStatus('The clipboard is empty — copy Claude\'s answer first.', true); return; }
      const fin = await finishText(isCover(f) ? 'cover' : 'essay', t, essayMeta(f));
      const text = fin && String(fin.text || '').trim() ? String(fin.text).trim() : t;
      ta.value = text; Object.assign(es, { draft: text, via: '', reused: '', warnings: (fin && fin.warnings) || [] }); settle(f);
      persist(); updateCounts(); card.paint();
      setStatus(es.warnings.length ? 'Pasted — check it: ' + es.warnings.join(' · ') : 'Pasted. Edit if you like, then insert.', !!es.warnings.length);
    };
    card.paint = () => {
      const job = jobFor(cardKey(f)), st = job ? job.status : '', open = !!job && es.jobDone !== job.jobId;
      line.replaceChildren(); line.className = 'job';
      if (es.busy) { line.classList.add('live'); line.appendChild(el('span', 'txt', BUSY[es.busy] || 'Writing…')); }
      else if (open && st && st !== 'done') {
        line.classList.add(LIVE.includes(st) ? 'live' : PASTE_BACK.includes(st) ? 'warn' : 'quiet');
        line.appendChild(el('span', 'txt', jobText(job, false)));
        if (LIVE.includes(st)) line.appendChild(cancelBtn(job));
      } else if (es.via && String(es.draft || '').trim()) {
        line.classList.add('done'); line.append(el('span', 'tag', TAG[es.via] || 'check'), el('span', 'txt', 'Read it before you insert it.'));
      }
      line.hidden = !line.childNodes.length;
      pb.className = open && PASTE_BACK.includes(st) ? 'small-btn' : 'ghost';      // nothing came back: paste it
      w.disabled = open && LIVE.includes(st);
      if (d) d.disabled = !!es.busy;
      const warn = (es.warnings || []).join(' · ');
      mem.hidden = !(es.reused || warn); mem.classList.toggle('warn', !!warn && !es.reused);
      ms.textContent = es.reused ? '↺ ' + es.reused : warn ? '⚠ Check before inserting: ' + warn : '';
    };
    const cnt = el('div', 'counts');
    // over the box's limit: the count turns amber (inserting it puts only that many characters in the box)
    const updateCounts = () => { const t = ta.value.trim(); const w = t ? t.split(/\s+/).length : 0; cnt.textContent = `${w} words · ${t.length} chars${f.maxlength ? ' / ' + f.maxlength : ''}`; cnt.classList.toggle('over', !!f.maxlength && t.length > f.maxlength); };
    updateCounts();
    card.appendChild(cnt);
    card.paint();
    const btns2 = el('div', 'btns');
    const ins = el('button', 'small-btn', f.free ? 'Insert at cursor' : 'Insert into form');
    ins.onclick = async () => {
      const text = ta.value.trim(); if (!text) return;
      if (f.free) {
        const res = await runInFrames(t => window.__applyPilot ? window.__applyPilot.insertAtCursor(t) : { ok: false, error: 'not injected' }, [text]);
        const ok = res.find(r => r.result && r.result.ok);
        if (ok) setStatus('Inserted at the cursor.'); else { const err = (res.find(r => r.result && r.result.error) || {}).result; setStatus(err ? err.error : 'Click into the page where the text should go, then try again.', true); }
      } else {
        if (await insertEssay(f, text)) { setStatus('Inserted into the form.'); renderSummary(); renderFields(); }
        else setStatus('Could not insert — rescan the page and try again.', true);
      }
    };
    const cp = el('button', 'ghost', 'Copy'); cp.onclick = async () => { await navigator.clipboard.writeText(ta.value); setStatus('Copied.'); };
    btns2.appendChild(ins); btns2.appendChild(cp);
    card.appendChild(btns2);
    return card;
  }

  // Put an answer into its box on the page; it then counts as answered and goes to your memory (Brain).
  async function insertEssay(f, text) {
    const es = essayState(f.id);
    const res = await runInFrames((id, t) => window.__applyPilot ? window.__applyPilot.insertText(id, t) : { ok: false }, [localId(f.id), text], [frameOf(f.id)]);
    if (!(res[0] && res[0].result && res[0].result.ok)) return false;
    f.status = 'essay-kept'; f.value = text; es.draft = text; await persist();
    if (text.length > 60) send({ type: 'brain.remember', item: { type: 'essay', company: (state.context || {}).company, title: (state.context || {}).jobTitle, url: state.tabUrl, question: f.label, text, mode: state.mode, source: es.ai && es.ai === text ? 'ai' : 'you', approved: true } });   // (you put it into the form: an answer you stand behind)
    return true;
  }

  // ------------------------------------------------------------ every long question at once
  // Two or more empty long questions: one claude.ai chat writes them all (one prompt, your profile and samples once), and
  // Prism brings every answer back into its own box — or, with a route that drafts here, they are drafted one after
  // another. "Paste all answers" (Claude's whole reply, copied) stays as the way back by hand. You read each one, then
  // "Insert all" puts them on the page (you still submit yourself).
  function batchFields() { return essayFields().filter(f => f.status === 'essay'); }
  function batchCard(fields) {
    const who = drafter();
    const card = el('div', 'card essay batch glass-r'); card.dataset.id = '__batch';
    const h = el('div', 'q', `${fields.length} long questions on this page`); h.setAttribute('role', 'heading'); h.setAttribute('aria-level', '3'); card.appendChild(h);
    card.appendChild(el('div', 'meta', who && !aiFirst() ? 'Draft them all, read each answer below, then insert them.' : 'Write them all in one claude.ai chat. You press Send there; Prism brings each answer back into its box below.'));
    const btns = el('div', 'btns');
    let d = null;
    if (who) { d = el('button', 'small-btn', `Draft all ${fields.length} with ${ROUTE[who]}`); d.onclick = () => draftAll(fields); btns.appendChild(d); }
    const o = el('button', aiFirst() ? 'small-btn' : 'ghost', `Write all ${fields.length} in claude.ai`); o.title = 'One claude.ai chat for every question. You press Send there; Prism brings the answers back here.'; o.onclick = () => writeAllInClaudeAi(fields); btns.appendChild(o);
    const pb = el('button', 'ghost', 'Paste all answers'); pb.title = 'Paste Claude\'s whole reply: each answer goes into its own box'; pb.onclick = () => pasteAll(fields); btns.appendChild(pb);
    const ins = el('button', 'ghost', 'Insert all'); ins.title = 'Put every answer below into its box on the page'; ins.onclick = () => insertAll(fields); btns.appendChild(ins);
    card.appendChild(btns);
    const line = el('div', 'job'); line.setAttribute('aria-live', 'polite'); line.hidden = true; card.appendChild(line);
    const warnLine = el('div', 'mem warn'); warnLine.hidden = true; card.appendChild(warnLine);
    card.paint = () => {
      const b = essayState('__batch'), job = jobFor('batch:' + pageUrl()), st = job ? job.status : '', open = !!job && b.jobDone !== job.jobId;
      line.replaceChildren(); line.className = 'job';
      if (b.busy) { line.classList.add('live'); line.appendChild(el('span', 'txt', BUSY[b.busy] || 'Writing…')); }
      else if (open && st && st !== 'done') {
        line.classList.add(LIVE.includes(st) ? 'live' : PASTE_BACK.includes(st) ? 'warn' : 'quiet');
        line.appendChild(el('span', 'txt', jobText(job, true)));
        if (LIVE.includes(st)) line.appendChild(cancelBtn(job));
      } else if (job && st === 'done' && b.applied === job.jobId) {
        line.classList.add('done');
        line.append(el('span', 'tag', TAG['claude.ai']), el('span', 'txt', `${b.got || 0} answer${b.got === 1 ? '' : 's'} came back${b.missing ? `, ${b.missing} missing: paste ${b.missing === 1 ? 'it on its card' : 'them on their cards'}` : ''}. Read each one, then "Insert all".`));
      }
      line.hidden = !line.childNodes.length;
      const w = job && st === 'done' && b.applied === job.jobId && Array.isArray(job.warnings) ? job.warnings : [];
      warnLine.hidden = !w.length; warnLine.textContent = w.length ? '⚠ Check: ' + w.join(' · ') : '';
      pb.className = open && PASTE_BACK.includes(st) ? 'small-btn' : 'ghost';
      o.disabled = open && LIVE.includes(st);
      if (d) d.disabled = !!b.busy;
    };
    card.paint();
    return card;
  }
  function batchArgs(fields) {
    const shared = essayArgs(fields[0]);
    const questions = fields.map(f => ({ question: f.label, label: f.label, hint: f.hint || '', maxlength: f.maxlength || 0, guidance: essayState(f.id).guidance || '' }));
    return { shared: { ...shared, guidance: '' }, questions };
  }
  function batchMeta(fields) {
    const c = state.context || {}, qs = fields.map(f => f && { question: f.label, label: f.label, hint: f.hint || '', maxlength: f.maxlength || 0, guidance: essayState(f.id).guidance || '' });
    return { count: fields.length, ids: fields.map(f => f && f.id), questions: qs, labels: qs.map(q => q && q.label), maxlengths: qs.map(q => q && q.maxlength), company: c.company || '', jobTitle: c.jobTitle || '', mode: state.mode };
  }
  async function writeAllInClaudeAi(fields) {
    await inject().catch(() => {});
    const { shared, questions } = batchArgs(fields);
    const prompt = P.buildManualBatchEssayPrompt(shared, questions);
    essayState('__batch').ids = fields.map(f => f.id); await persist();   // the order the answers come back in
    try {
      const r = await runInClaudeAi('batch', 'batch:' + pageUrl(), prompt, batchMeta(fields));
      setStatus(!r.manual ? `Press Send in the claude.ai tab. Prism brings all ${fields.length} answers back here.` : r.prefilled ? `Opened claude.ai with all ${fields.length} questions. Send it, copy the whole reply, then click "Paste all answers".` : `Opened claude.ai. The prompt (all ${fields.length} questions) is on your clipboard — paste it (Ctrl/Cmd+V), send, copy the whole reply, then click "Paste all answers".`);
    } catch (e) { setStatus('Could not open claude.ai: ' + (e.message || e), true); }
  }
  async function pasteAll(fields) {
    let text = '';
    try { text = await navigator.clipboard.readText(); } catch (e) { setStatus('Could not read the clipboard — allow it, or paste each answer into its box.', true); return; }
    // answer n goes to the n-th question of the prompt you sent (even if you have answered one of them since)
    const all = essayFields(), ids = essayState('__batch').ids || [];
    const order = ids.length && ids.some(id => all.some(f => f.id === id)) ? ids.map(id => all.find(f => f.id === id) || null) : fields;
    const fin = await finishText('batch', text, batchMeta(order));
    const answers = fin && Array.isArray(fin.answers) ? fin.answers : P.splitBatchAnswers(text, order.length);
    const filled = order.filter((f, i) => f && answers[i] && String(typeof answers[i] === 'object' ? answers[i].text || '' : answers[i]).trim()).length;
    if (!filled) { setStatus('No "=== ANSWER 1 ===" lines in what you copied — copy Claude\'s whole reply (the copy button under it), then try again.', true); return; }
    const res = spreadAnswers(order, answers, '');
    const b = essayState('__batch'), job = jobFor('batch:' + pageUrl()); if (job) b.jobDone = job.jobId;
    await persist(); renderEssays();
    setStatus(`Pasted ${res.got} answer${res.got === 1 ? '' : 's'}${res.missing ? ` (${res.missing} missing — ask Claude for the rest)` : ''}. Read each one, then "Insert all".${res.warns.length ? ' Check ' + res.warns.join(' · ') : ''}`, !!(res.missing || res.warns.length));
  }
  async function draftAll(fields) {
    const b = essayState('__batch'), who = drafter() || 'claude'; let n = 0;
    b.busy = who; const bc = cardOf('__batch'); if (bc && bc.paint) bc.paint();
    for (const [i, f] of fields.entries()) {
      setStatus(`Drafting ${i + 1} of ${fields.length} with ${ROUTE[who] || 'Claude'}…`);
      const r = await send({ type: 'claude.essay', ...essayArgs(f) });
      if (!r.ok) { setStatus((who === 'claude' ? 'Claude error: ' : '') + r.error, true); break; }
      const es = essayState(f.id); Object.assign(es, { draft: r.result.text, ai: r.result.text, reused: r.result.reused ? (r.result.note || 'Reused from your memory') : '', via: r.result.reused ? '' : (r.result.fallback ? 'ollama' : who), warnings: r.result.warnings || [] }); settle(f); n++;
      await persist();
    }
    b.busy = '';
    renderEssays();
    if (n === fields.length) setStatus(`Drafted ${n}. Read each one, then "Insert all".`);
  }
  async function insertAll(fields) {
    let done = 0, empty = 0, failed = 0;
    for (const f of fields) {
      const text = String(essayState(f.id).draft || '').trim();
      if (!text) { empty++; continue; }
      if (await insertEssay(f, text)) done++; else failed++;
    }
    renderSummary(); renderFields(); renderEssays();
    setStatus(done ? `Inserted ${done} answer${done === 1 ? '' : 's'}${empty ? ` — ${empty} still empty` : ''}${failed ? ` — ${failed} could not be inserted (rescan the page)` : ''}. Read them on the page before you submit.` : empty === fields.length ? 'Nothing to insert yet — paste or draft the answers first.' : 'Could not insert — rescan the page and try again.', !done || failed > 0);
  }

  function essayArgs(f) {
    const es = essayState(f.id);
    const profile = mergedProfile(state.mode);
    const learnedQA = learnedList().filter(e => (e.optionText || e.value || '').length <= 120).slice(0, 15).map(e => ({ q: e.label, a: e.optionText || e.value }));
    return {
      question: f.free ? (es.question || 'Write the requested text') : f.label,
      hint: f.hint || '', maxlength: f.maxlength || 0, label: f.label,
      context: state.context || {}, profile, profileCompact: M.profileForPrompt(profile, { resumeChars: 0 }),
      samples: state.samples, mode: state.mode, guidance: es.guidance || '', learnedQA, style: state.settings.aiStyle || null
    };
  }

  // Drafted right here: Claude with your API key, Claude Code on this computer, or your local model. The card says who
  // is writing while it waits, the same way it does for claude.ai.
  async function draftWithApi(f, card, fresh) {
    const ta = card.querySelector('textarea'), es = essayState(f.id), who = drafter() || 'claude';
    const guided = !!String(es.guidance || '').trim();
    setStatus(fresh ? 'Writing a fresh answer…' : guided ? 'Drafting with your guidance…' : 'Checking your memory, then drafting…');
    es.busy = who; settle(f); if (card.paint) card.paint();
    const before = ta.value; ta.value = 'Drafting…';
    const r = await send({ type: 'claude.essay', ...essayArgs(f), fresh: !!fresh });
    es.busy = '';
    if (!r.ok) { ta.value = before; if (card.paint) card.paint(); setStatus((who === 'claude' ? 'Claude error: ' : '') + r.error, true); return; }
    ta.value = r.result.text;
    Object.assign(es, { draft: r.result.text, ai: r.result.text, reused: r.result.reused ? (r.result.note || 'Reused from your memory') : '', via: r.result.reused ? '' : (r.result.fallback ? 'ollama' : who), warnings: r.result.warnings || [] });
    ta.dispatchEvent(new Event('input')); await persist(); if (card.paint) card.paint();
    const warn = es.warnings.join(' · ');
    setStatus(r.result.reused ? 'Answered from your memory (no AI call). Edit if needed, then insert — or write a fresh one.' : r.result.declined ? `Claude declined this one, so your local model (${r.result.model}) wrote it${warn ? ` — needs a look: ${warn}` : ''}. Read it closely, then insert.` : warn ? `Drafted with ${r.result.model} — needs a look: ${warn}` : `Drafted with ${r.result.model}${r.result.fallback ? ' (Ollama backup)' : ''}. Edit, then insert.`);
  }

  // ------------------------------------------------------------ import from page (Simplify, LinkedIn, Workday profiles…)
  const MODE_KEYS = new Set(['major', 'skills', 'headline', 'summary', 'resumeText', 'targetRoles']);
  const KEY_TO_PROFILE = {
    fullName: 'fullName', firstName: 'firstName', lastName: 'lastName', middleName: 'middleName', preferredName: 'preferredName', pronouns: 'pronouns', salutation: 'salutation',
    email: 'email', universityEmail: 'email', phone: 'phone', phoneType: 'phoneType', phoneCountry: 'phoneCountryCode', linkedin: 'linkedin', github: 'github', website: 'website',
    address1: 'address1', address2: 'address2', city: 'city', state: 'state', zip: 'zip', country: 'country', location: 'location', citizenship: 'citizenship',
    school: 'school', highSchool: 'highSchool', degree: 'degree', major: 'major', minor: 'minor', gpa: 'gpa', eduStart: 'startYear', studentStatus: 'classYear',
    workAuthorized: 'workAuthorized', sponsorship: 'needSponsorship', gender: 'gender', hispanic: 'hispanic', ethnicity: 'ethnicity', veteran: 'veteran', disability: 'disability', sexualOrientation: 'sexualOrientation',
    hearAbout: 'hearAbout', referral: 'referral', salary: 'salary', availableStart: 'availableStart', relocate: 'relocate', preferredLocation: 'preferredLocations', remote: 'remotePreference',
    currentCompany: 'currentCompany', currentTitle: 'currentTitle', yearsExperience: 'yearsExperience', headline: 'headline', summary: 'summary', skills: 'skills', languages: 'languages'
  };
  const STD_TO_PROFILE = { sponsor_now: 'needSponsorship', sponsor_future: 'needSponsorship', auth_us: 'workAuthorized', us_citizen: 'usCitizen', perm_resident: 'permanentResident', visa_type: 'visaType', citizenship_status: 'citizenshipStatus', standing: 'classYear', office_pref: 'preferredLocations', how_hear: 'hearAbout', languages_other: 'otherLanguages', residence_country: 'country', timezone: 'timezone', gpa_bucket: 'gpa', start_date: 'availableStart', term: 'targetTerm', years_exp: 'yearsExperience', currently_employed: 'currentlyEmployed', edu_completed: 'educationCompleted', edu_start_year: 'startYear', edu_start_month: 'startMonth', edu_end_year: 'gradYear', edu_end_month: 'gradMonth', military_service: 'veteran', first_gen: 'firstGen', pronouns: 'pronouns', gender_identity: 'gender', ethnicity: 'ethnicity', hispanic: 'hispanic', disability: 'disability', veteran_status: 'veteran', sexual_orientation: 'sexualOrientation', remote_pref: 'remotePreference', weeks: 'weeksAvailable', hours: 'hoursPerWeek', salary: 'salary', relocate: 'relocate' };
  const YESNO_KEYS = new Set(['workAuthorized', 'needSponsorship', 'usCitizen', 'permanentResident', 'relocate', 'currentlyEmployed', 'firstGen']);

  function proposalsFrom(items) {
    const common = (state.profiles && state.profiles.common) || {};
    const modeP = (state.profiles && state.profiles[state.mode]) || {};
    const profile = [], learned = [];
    const seen = new Set();
    for (const it of items) {
      if (it.essay && it.value.length > 300) continue;
      let pkey = null, value = it.value;
      if (it.key === 'gradDate') {
        const m = value.match(/([A-Za-z]+)?\s*(\d{4})/);
        if (m) { if (m[1]) profile.push({ field: 'gradMonth', value: U.monthName(m[1]) || m[1], from: it, target: 'common' }); pkey = 'gradYear'; value = m[2]; }
      } else if (it.key && KEY_TO_PROFILE[it.key]) pkey = KEY_TO_PROFILE[it.key];
      else if (it.stdId && STD_TO_PROFILE[it.stdId]) pkey = STD_TO_PROFILE[it.stdId];
      if (pkey === 'fullName') {
        const parts = value.split(/\s+/); if (parts.length >= 2) { profile.push({ field: 'firstName', value: parts[0], from: it, target: 'common' }); pkey = 'lastName'; value = parts.slice(1).join(' '); } else pkey = null;
      }
      if (pkey === 'gpa' && !/^\d(\.\d{1,2})?$/.test(value)) pkey = null;        // GPA buckets like "3.7 - 3.89" go to learned instead
      if (pkey && YESNO_KEYS.has(pkey)) { const yn = U.yesNo(value); value = yn === 'yes' || yn === 'no' ? yn : null; }
      if (pkey && value != null && !seen.has(pkey + '=' + value)) {
        seen.add(pkey + '=' + value);
        const target = MODE_KEYS.has(pkey) ? state.mode : 'common';
        const cur = target === 'common' ? common[pkey] : modeP[pkey];
        const curStr = Array.isArray(cur) ? cur.join(', ') : (cur || '');
        if (pkey === 'preferredLocations') value = [value, ...(Array.isArray(cur) ? cur.filter(x => x !== value) : [])];
        if (String(Array.isArray(value) ? value.join(', ') : value) !== curStr) profile.push({ field: pkey, value, current: curStr, from: it, target });
        continue;
      }
      if (it.label && it.value) {
        const norm = U.normalizeLabel(it.label);
        if (!norm || seen.has('L:' + norm)) continue; seen.add('L:' + norm);
        const existing = Object.values(state.learned).find(e => e.normLabel === norm && (e.optionText || e.value) === it.value);
        if (existing) continue;
        learned.push({ label: it.label, question: it.question, kind: it.kind, value: it.value, optionText: (it.kind === 'select' || it.kind === 'radio' || it.kind === 'buttons' || it.kind === 'custom-select') ? it.value : '', from: it });
      }
    }
    return { profile, learned };
  }

  async function importFromPage() {
    if (!state.tabId) return;
    const panel = $('#importPanel'); panel.hidden = false; panel.innerHTML = ''; panel.appendChild(el('div', 'empty', 'Reading the page…'));
    try {
      await inject();
      const results = await runInFrames(() => window.__applyPilot ? window.__applyPilot.harvest() : null);
      const items = [];
      for (const r of results) if (r && r.result) for (const it of r.result.items) items.push({ ...it, frameId: r.frameId });
      const props = proposalsFrom(items);
      panel.innerHTML = '';
      if (!props.profile.length && !props.learned.length) { panel.appendChild(el('div', 'empty', items.length ? 'Nothing new here — everything on this page is already in your profile.' : 'No filled-in fields found. On Simplify/LinkedIn, open the section in edit mode so the values are in form fields, then try again.')); return; }
      const head = el('div', 'group-title', `Found ${props.profile.length} profile value(s) and ${props.learned.length} answer(s) to learn`);
      panel.appendChild(head);
      const boxes = [];
      const mk = (text, sub, obj) => { const card = el('div', 'card imp'); const row = el('label', 'imp-row'); const cb = el('input'); cb.type = 'checkbox'; cb.checked = true; row.appendChild(cb); const t = el('div'); t.appendChild(el('div', 'label', text)); if (sub) t.appendChild(el('div', 'val full', sub)); row.appendChild(t); card.appendChild(row); boxes.push({ cb, obj }); panel.appendChild(card); };
      for (const p of props.profile) mk(`${(h => h.charAt(0).toUpperCase() + h.slice(1))(U.humanize(p.field))} → ${Array.isArray(p.value) ? p.value.join(', ') : p.value}`, p.current ? `currently: ${p.current}` : `from "${U.clamp(p.from.label, 50)}"`, { type: 'profile', p });
      for (const l of props.learned) mk(`${U.clamp(l.label, 60)}`, `answer: ${U.clamp(l.optionText || l.value, 80)}`, { type: 'learned', l });
      const row = el('div', 'row');
      const apply = el('button', 'primary', 'Apply selected');
      apply.onclick = async () => {
        let n = 0; const patches = {};                    // profile fields to set, applied to the profiles as stored NOW
        for (const { cb, obj } of boxes) {
          if (!cb.checked) continue;
          if (obj.type === 'profile') { (patches[obj.p.target] = patches[obj.p.target] || {})[obj.p.field] = obj.p.value; n++; }
          else { const e = { id: U.uid('l'), by: 'you', label: obj.l.label, normLabel: U.normalizeLabel(obj.l.label), question: obj.l.question || '', kind: obj.l.kind, value: obj.l.value, optionText: obj.l.optionText || '', url: state.tabUrl, host: safeHost(state.tabUrl), mode: state.mode, ts: Date.now() }; const r = await send({ type: 'learn.save', entry: e }); if (r.ok && r.result && r.result.saved) { state.learned[r.result.key] = e; n++; } }
        }
        if (Object.keys(patches).length) {
          const { profiles = {} } = await new Promise(res => chrome.storage.local.get('profiles', res));
          for (const [sec, f] of Object.entries(patches)) profiles[sec] = { ...(profiles[sec] || {}), ...f };
          await put({ profiles }); state.profiles = profiles;
        }
        panel.innerHTML = ''; panel.appendChild(el('div', 'empty', `Imported ${n} item(s). They will be used on your next fill.`));
        renderLearned(); setStatus(`Imported ${n} item(s) from ${safeHost(state.tabUrl)}.`);
      };
      const cancel = el('button', 'ghost', 'Cancel'); cancel.onclick = () => { panel.hidden = true; panel.innerHTML = ''; };
      row.appendChild(apply); row.appendChild(cancel); panel.appendChild(row);
    } catch (e) {
      panel.innerHTML = ''; panel.appendChild(el('div', 'empty', 'Could not read this page: ' + (e.message || e)));
    }
  }

  // ------------------------------------------------------------ learned tab
  function renderLearned() {
    const list = $('#learnedList'); list.innerHTML = '';
    const all = learnedList().sort((a, b) => (a.mode === state.mode ? -1 : 1) - (b.mode === state.mode ? -1 : 1) || (b.ts || 0) - (a.ts || 0));
    $('#learnedCount').textContent = all.length ? `${all.length} learned answer(s). Used automatically when the same question appears.` : 'Nothing learned yet. Answer an unrecognized field once and it is remembered.';
    $('#learnedCount').classList.toggle('empty', !all.length);         // nothing yet: the line is the tab's empty state
    $('#learnToggle').checked = state.settings.learnFromEdits !== false;
    for (const [i, e] of all.slice(0, 60).entries()) {
      const card = el('div', 'card learned-item');
      const left = el('div');
      const q = el('div', 'q', e.label); q.title = e.host || '';
      left.appendChild(q);
      left.appendChild(el('div', 'a', `${e.optionText || e.value}  ·  ${e.mode}`));
      card.appendChild(left);
      const x = el('button', 'x-btn', '×'); x.title = 'Forget'; x.setAttribute('aria-label', 'Forget: ' + U.clamp(e.label || '', 60));
      // after a forget, the keyboard stays in the list: on the next answer's ×, or the switch once the list is empty
      x.onclick = async () => { const key = Object.keys(state.learned).find(k => state.learned[k] === e || state.learned[k].id === e.id); if (key) { const { learned = {} } = await new Promise(res => chrome.storage.local.get('learned', res)); delete learned[key]; await put({ learned }); state.learned = learned; renderLearned(); if (!document.activeElement || document.activeElement === document.body) { const xs = document.querySelectorAll('#learnedList .x-btn'); (xs[Math.min(i, xs.length - 1)] || $('#learnToggle')).focus(); } } };
      card.appendChild(x);
      list.appendChild(card);
    }
  }

  // ------------------------------------------------------------ init
  async function init() {
    if (EMBED) {
      const ok = await send({ type: 'embed.check' });
      if (!ok || !ok.ok || !ok.result || !ok.result.open) { document.body.innerHTML = '<p style="margin:24px;font:13px/1.5 system-ui">Open this from the Prism card on the page (Review &amp; essays).</p>'; document.documentElement.style.visibility = ''; return; }
      document.documentElement.style.visibility = '';
    }
    const data = await store(['settings', 'profiles', 'learned', 'standardOverrides', 'samples']);
    state.settings = { connection: 'claudeai', essayModel: 'claude-opus-5-5', fastModel: 'claude-sonnet-5-5', learnFromEdits: true, aiMapping: true, overwrite: false, mode: 'tech', ...(data.settings || {}) };
    state.profiles = data.profiles || { common: {}, tech: {}, finance: {} };
    state.learned = data.learned || {};
    state.overrides = data.standardOverrides || {};
    state.samples = data.samples || [];
    // in the card's drawer, the card's Tech/Finance choice for this page (it can differ from the default in Settings)
    const asked = EMBED ? new URLSearchParams(location.search).get('mode') : '';
    state.mode = asked === 'tech' || asked === 'finance' ? asked : state.settings.mode === 'finance' ? 'finance' : 'tech';
    applyMode();
    if (!drafter() && state.settings.ollamaAuto !== false) {   // no API key and not Local mode: is a local model running? (it can draft the essays here)
      send({ type: 'ai.localStatus' }).then(r => { const up = !!(r && r.ok && r.result && r.result.up); if (up !== !!state.localUp) { state.localUp = up; try { renderEssays(); } catch (e) { /* not drawn yet */ } } });
    }

    const tab = await targetTab();
    if (tab) { state.tabId = tab.id; state.tabUrl = tab.url || ''; $('#pageHost').textContent = safeHost(tab.url) || '(not a web page)'; $('#pageHost').title = tab.url || ''; }
    else $('#pageHost').textContent = '(no tab)';
    try {
      const u = new URL(state.tabUrl); const h = u.hostname.replace(/^www\./, ''); const seg = u.pathname.split('/').filter(Boolean)[0] || '';
      const key = /(greenhouse\.io|lever\.co|ashbyhq\.com|smartrecruiters\.com|workable\.com|myworkdayjobs\.com|icims\.com|bamboohr\.com)$/i.test(h) && seg ? `${h}/${seg}` : h;
      const st = await send({ type: 'panel.state', host: key });
      if (st.ok && st.result.dismissedHere) {
        $('#hiddenNotice').hidden = false;
        $('#unhideBtn').onclick = async () => { await send({ type: 'panel.undismiss', host: key }); $('#hiddenNotice').hidden = true; setStatus('The card will show again when you reload the page.'); };
      }
    } catch (e) { /* not a web page */ }

    const notice = $('#setupNotice');
    const p = mergedProfile(state.mode);
    // (the links have an href so the Tab key reaches them; a link without one is skipped)
    const toSettings = e => { e.preventDefault(); chrome.runtime.openOptionsPage(); };
    if (!p.firstName || !p.email) { notice.hidden = false; notice.innerHTML = 'Your profile is empty. <a id="openSettings" href="#">Open Settings</a> to upload a resume and fill it in.'; notice.querySelector('a').onclick = toSettings; }
    else if (!state.samples.length) { notice.hidden = false; notice.innerHTML = 'Tip: add 2–3 essay samples in <a id="openSettings" href="#">Settings</a> so Claude writes in your voice.'; notice.querySelector('a').onclick = toSettings; }

    const saved = state.tabId ? await sessGet('tab:' + state.tabId) : null;
    if (saved && saved.url === state.tabUrl) { state.report = saved.report; state.essays = saved.essays || {}; state.context = saved.context; }
    // claude.ai answers that came back while the popup was closed go into their boxes now
    state.jobs = (await sessGet('claudeaiJobs')) || {};
    const back = applyJobs();
    if (back.length) persist();
    render();
    if (back.length) {
      const t = document.querySelector('.tab[data-tab="essays"]'); if (t) t.click();
      const b = essayState('__batch');
      setStatus(back.includes('__batch') ? `${b.got} answer${b.got === 1 ? '' : 's'} from claude.ai ${b.got === 1 ? 'is' : 'are'} in ${b.got === 1 ? 'its box' : 'their boxes'}. Read each one, then "Insert all".` : 'The answer from claude.ai is in its box. Read it before you insert it.');
    }
    if (EMBED) {                                           // the card asks for a tab in the address; tell it the frame is up
      const tabName = new URLSearchParams(location.search).get('tab');
      const t = tabName && document.querySelector(`.tab[data-tab="${CSS.escape(tabName)}"]`); if (t) t.click();
      send({ type: 'embed.ready' });
      renderCover().catch(() => {});
      return;
    }
    // opened from the card's "Review & essays" with only essays left: start on the Essays tab
    const want = await sessGet('popupTab');
    if (want && want.tab && Date.now() - (want.at || 0) < 15000) { sessSet({ popupTab: null }); const t = document.querySelector(`.tab[data-tab="${want.tab}"]`); if (t) t.click(); }
    renderCover().catch(() => {});
  }

  // ------------------------------------------------------------ cover letters written in the last 24 hours
  // The one written for the job in this tab first (open, ready to copy or download); the others one click away.
  const agoTxt = t => { const m = Math.max(0, Math.round((Date.now() - (t || Date.now())) / 60000)); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.floor(m / 60)} h ago`; };
  const leftTxt = t => { const left = (t || 0) - Date.now(); if (left <= 0) return 'deleted soon'; const h = Math.floor(left / 3600e3), m = Math.max(1, Math.round((left % 3600e3) / 60000)); return h ? `deleted in ${h} h` : `deleted in ${m} min`; };
  async function renderCover(showId) {
    const box = $('#coverBox'); if (!box) return;
    const r = await send({ type: 'docs.coversForPopup', tabId: state.tabId, mode: state.mode });
    const res = r && r.ok && r.result ? r.result : { current: null, recent: [] };
    const all = [res.current || res.base].concat(res.recent || []).filter(Boolean);
    if (!all.length) { box.hidden = true; state.coverShown = null; return; }
    const v = all.find(x => x.id === (showId || state.coverShown)) || all[0];
    const here = !!(res.current && v.id === res.current.id), base = !!v.base;
    if (state.coverShown !== v.id) state.coverOpen = here;      // the letter for this job opens by itself
    state.coverShown = v.id;
    box.hidden = false;
    $('#coverTitle').textContent = here ? 'Cover letter for this job' : base ? 'Your base letter for this job' : 'Latest cover letter';
    $('#coverFor').textContent = [v.company, v.title].filter(Boolean).join(' — ');
    $('#coverFor').title = $('#coverFor').textContent;
    $('#coverMeta').textContent = base ? `Filled in from your base letter (Settings) — used here unless a letter is written for this job${v.company ? '' : ' · company not found on this page'}`
      : `Written ${agoTxt(v.createdAt)}${v.mode ? ` from your ${v.mode === 'finance' ? 'Finance' : 'Tech'} resume` : ''} · ${leftTxt(v.expiresAt)} (your base letter stays)`;
    $('#coverOpen').textContent = base ? 'Edit base letter' : 'Edit';
    const pre = $('#coverText'), view = $('#coverView');
    pre.textContent = v.text;
    const show = open => { state.coverOpen = open; pre.hidden = !open; view.textContent = open ? 'Hide' : 'View'; view.setAttribute('aria-expanded', String(open)); };
    show(!!state.coverOpen);
    view.onclick = () => show(pre.hidden);
    $('#coverCopy').onclick = async () => { try { await navigator.clipboard.writeText(v.text); setStatus(`Cover letter for ${v.company || 'this job'} copied.`); } catch (e) { show(true); setStatus('Could not copy — select the text and copy it.', true); } };
    $('#coverDl').onclick = () => {
      const p = mergedProfile(v.mode || state.mode), D = globalThis.APDocx;
      const name = [p.firstName, p.lastName, 'Cover_Letter', v.company].filter(Boolean).join('_').replace(/[^A-Za-z0-9_-]+/g, '_').replace(/_+/g, '_');
      const blob = D ? new Blob([D.build(v.text)], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }) : new Blob([v.text], { type: 'text/plain' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name + (D ? '.docx' : '.txt'); document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      setStatus('Downloading ' + a.download);
    };
    $('#coverOpen').onclick = () => base ? chrome.runtime.openOptionsPage() : chrome.tabs.create({ url: chrome.runtime.getURL('tracker/tracker.html') + '#resumes/' + encodeURIComponent(v.id) });
    const others = all.filter(x => x.id !== v.id).slice(0, 4), ob = $('#coverOthers');
    ob.hidden = !others.length; ob.innerHTML = '';
    if (others.length) {
      ob.appendChild(el('span', '', base ? 'Written today:' : 'Also written today:'));
      for (const o of others) { const b = el('button', '', o.base ? 'Your base letter for this job' : [o.company, o.title].filter(Boolean).join(' — ') || 'Cover letter'); b.title = `Written ${agoTxt(o.createdAt)}`; b.onclick = () => { state.coverOpen = true; state.coverShown = o.id; renderCover(o.id); }; ob.appendChild(b); }
    }
  }
  try { chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && ch.resumeVersions) renderCover().catch(() => {}); }); } catch (e) { /* ignore */ }
  // essays the local model wrote in the background (after a fill): shown here as they arrive — a box you are typing in
  // keeps what you typed
  try {
    chrome.storage.onChanged.addListener((ch, area) => {
      if (area !== 'session' || !state.tabId || !ch['tab:' + state.tabId]) return;
      const nv = ch['tab:' + state.tabId].newValue;
      if (!nv || !nv.report || nv.url !== state.tabUrl || !state.report) return;
      let changed = false;
      for (const row of nv.report.fields || []) {
        const mine = state.report.fields.find(x => x.id === row.id);
        if (!mine || row.key !== 'essay' || row.status !== 'filled' || mine.status === 'filled') continue;
        Object.assign(mine, { status: row.status, value: row.value, key: row.key, source: row.source, model: row.model, confirm: row.confirm, note: row.note }); changed = true;
      }
      for (const [id, e] of Object.entries(nv.essays || {})) {
        if (!e || !e.auto) continue;
        const es = essayState(id);
        if (!es.draft || es.draft === es.ai) { if (es.draft !== e.draft || es.warn !== e.warn) { Object.assign(es, { draft: e.draft, ai: e.ai, reused: e.reused || '', auto: true, warn: e.warn || '' }); changed = true; } }
      }
      if (!changed) return;
      const typing = document.activeElement && /^(TEXTAREA|INPUT)$/.test(document.activeElement.tagName);
      if (typing) { renderSummary(); return; }                     // (the essay boxes are redrawn once you leave the box)
      render();
    });
  } catch (e) { /* ignore */ }
  // the claude.ai jobs: each step shows on its card as it happens (the drawer stays open while the user is in claude.ai)
  try { chrome.storage.onChanged.addListener((ch, area) => { if (area === 'session' && ch.claudeaiJobs) { state.jobs = ch.claudeaiJobs.newValue || {}; onJobs(); } }); } catch (e) { /* ignore */ }
  // an answer that came back while you were typing in its box goes in once you leave the box
  $('#essayList').addEventListener('focusout', () => { if (state.applyLater) { state.applyLater = false; setTimeout(onJobs, 0); } });
  // in the card's drawer: the card's Tech/Finance switch was flipped (the card sends it on, for this tab only)
  if (EMBED) {
    try {
      chrome.runtime.onMessage.addListener(m => {
        if (!m || m.target !== 'embed' || m.op !== 'mode' || m.tabId !== state.tabId || !/^(tech|finance)$/.test(m.mode) || m.mode === state.mode) return;
        state.mode = m.mode; applyMode(); renderLearned(); renderCover().catch(() => {});
      });
    } catch (e) { /* ignore */ }
  }

  function applyMode() {
    document.body.dataset.mode = state.mode;
    document.querySelectorAll('.mode-btn').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === state.mode)));
  }

  document.querySelectorAll('.mode-btn').forEach(b => b.onclick = async () => {
    state.mode = b.dataset.mode; applyMode();
    // the drawer's switch is the card's choice for this page: the card follows it, the default in Settings stays
    if (EMBED) send({ type: 'embed.mode', mode: state.mode }); else await setSetting({ mode: state.mode });
    runInFrames(m => window.__applyPilot && window.__applyPilot.setMode(m), [state.mode]).catch(() => {});
    renderLearned();
    renderCover().catch(() => {});
    setStatus(`${state.mode === 'tech' ? 'Tech' : 'Finance'} mode: uses that resume and profile.`);
  });
  // Tabs: only the open tab is in the Tab order; Left/Right (and Home/End) move along the strip and open that tab.
  // A tab opened from inside a panel (the "essays" count) takes the focus, which would otherwise vanish with the panel.
  function selectTab(t, focus) {
    const tabs = Array.from(document.querySelectorAll('.tab')), a = document.activeElement;
    const lost = !!(a && a.closest && a.closest('.panel') && !a.closest('#panel-' + t.dataset.tab));
    tabs.forEach(x => { x.classList.toggle('active', x === t); x.setAttribute('aria-selected', String(x === t)); x.tabIndex = x === t ? 0 : -1; });
    document.querySelectorAll('.panel').forEach(p => p.classList.toggle('active', p.id === 'panel-' + t.dataset.tab));
    $('main').scrollTop = 0;                                          // each tab opens at its top (it used to keep the last tab's scroll)
    if (focus || lost) t.focus();
  }
  document.querySelectorAll('.tab').forEach(t => t.onclick = () => selectTab(t));
  $('.tabs').addEventListener('keydown', e => {
    const tabs = Array.from(document.querySelectorAll('.tab')), i = tabs.indexOf(e.target.closest ? e.target.closest('.tab') : null);
    if (i < 0 || e.altKey || e.ctrlKey || e.metaKey) return;
    const j = { ArrowRight: (i + 1) % tabs.length, ArrowLeft: (i - 1 + tabs.length) % tabs.length, Home: 0, End: tabs.length - 1 }[e.key];
    if (j == null) return;
    e.preventDefault(); selectTab(tabs[j], true);
  });
  $('#scanBtn').onclick = scanAndFill;
  $('#rescanBtn').onclick = scanAndFill;
  $('#importBtn').onclick = importFromPage;
  $('#undoBtn').onclick = undo;
  $('#settingsBtn').onclick = () => chrome.runtime.openOptionsPage();
  $('#dashBtn').onclick = () => chrome.tabs.create({ url: chrome.runtime.getURL('tracker/tracker.html') });
  $('#manageLearned').onclick = () => chrome.runtime.openOptionsPage();
  $('#learnToggle').onchange = async e => { await setSetting({ learnFromEdits: e.target.checked }); };

  // React Bits touches: rubber thumbs on the mode and tab switches, a glossy main button that sparks when pressed,
  // scroll edges that fade
  const B = globalThis.APBits;
  if (B) {
    try {
      const mode = $('.mode'); if (mode) { mode.classList.add('accent'); B.segment(mode, { items: '.mode-btn', isActive: b => b.getAttribute('aria-pressed') === 'true' }); }
      B.segment($('.tabs'), { items: '.tab', isActive: b => b.classList.contains('active') });
      $('#scanBtn').classList.add('ap-glare');
      $('#scanBtn').addEventListener('click', ev => B.spark(ev, { color: getComputedStyle(document.body).getPropertyValue('--accent-2').trim() || '#5b73f2' }));
      B.edgeFade($('main'));
    } catch (e) { /* cosmetic only */ }
  }
  init().catch(e => setStatus('Startup error: ' + e.message, true));
})();
