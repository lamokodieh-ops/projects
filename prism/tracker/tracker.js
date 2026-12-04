/* ApplyPilot dashboard: application tracker, tailored resumes, job alerts, AI settings. */
(function () {
  const U = globalThis.APUtil;
  const $ = s => document.querySelector(s);
  const send = msg => new Promise(res => chrome.runtime.sendMessage(msg, r => { void chrome.runtime.lastError; res(r || {}); }));
  const esc = s => U.escapeHtml(String(s == null ? '' : s));
  const STATUSES = ['Saved', 'Applied', 'Online assessment', 'Interviewing', 'Offer', 'Rejected', 'Withdrawn'];
  const fmt = t => t ? new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: new Date(t).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' }) : '';
  const band = x => (x == null ? '' : x >= 70 ? 'hi' : x >= 45 ? 'mid' : 'lo');
  let toastT;
  function toast(msg, err) { const t = $('#toast'); t.textContent = msg; t.className = 'toast' + (err ? ' err' : ''); t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 3200); }

  // ---------------------------------------------------------------- navigation
  function show() {
    let [id, arg] = (location.hash.slice(1) || 'applications').split('/');
    const secEl = document.getElementById(id);
    if (!secEl || !secEl.classList.contains('sec')) id = 'applications';   // an unknown link: Applications, not a blank page
    document.querySelectorAll('.sec').forEach(s => s.classList.toggle('active', s.id === id));
    document.querySelectorAll('nav a').forEach(a => a.classList.toggle('active', a.getAttribute('href') === '#' + id));
    if (id === 'resumes') renderVersions(arg);
    if (id === 'alerts') renderAlerts();
    if (id === 'applications') renderApps();
    if (id === 'jobs') renderJobs();
    if (id === 'brain') renderBrain();
    if (id !== shownSection) { shownSection = id; window.scrollTo(0, 0); }   // a new section starts at its top
  }
  let shownSection = '';
  window.addEventListener('hashchange', show);

  // ---------------------------------------------------------------- application deadlines
  // "Closes Nov 15 · 11 days", "Closes tomorrow", "Closed Nov 1", "Rolling — apply early" (only for jobs not applied to yet)
  const dayStart = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
  function dueInfo(i) {
    if (!i || i.status !== 'Saved') return null;
    if (i.deadline) {
      const days = Math.round((dayStart(i.deadline) - dayStart(Date.now())) / 864e5), d = new Date(i.deadline).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      if (i.deadline < Date.now()) return { cls: 'past', days, text: `Closed ${d}` };
      return { cls: days <= 3 ? 'soon' : days <= 7 ? 'week' : '', days, text: days <= 0 ? 'Closes today' : days === 1 ? 'Closes tomorrow' : `Closes ${d} · ${days} days` };
    }
    return i.rolling ? { cls: 'roll', text: 'Rolling — apply early' } : null;
  }
  // short (board cards): "Due Nov 6 · 2d", "Due tomorrow", "Closed Nov 2", "Rolling"
  const shortDue = d => d.cls === 'roll' ? 'Rolling' : d.cls === 'past' ? d.text : d.days <= 0 ? 'Due today' : d.days === 1 ? 'Due tomorrow' : d.text.replace(/^Closes /, 'Due ').replace(/ · (\d+) days$/, ' · $1d');
  const dueHtml = (i, short) => { const d = dueInfo(i); return d ? `<span class="due ${d.cls}" title="${esc((d.text) + ' — ' + (i.deadlineBy === 'you' ? 'deadline you set' : i.deadlineText ? 'from the posting: ' + i.deadlineText : 'from the posting'))}">${esc(short ? shortDue(d) : d.text)}</span>` : ''; };
  const ord = (x, y) => (x === y ? 0 : x - y);                               // Infinity-safe comparison
  const byDeadline = (a, b) => { const fa = a.deadline && a.deadline >= Date.now() ? a.deadline : Infinity, fb = b.deadline && b.deadline >= Date.now() ? b.deadline : Infinity; return ord(fa, fb) || (b.savedAt || 0) - (a.savedAt || 0); };
  // follow-ups: a date you set on an application to check in ("Follow up Nov 20", "Follow up today", overdue)
  const shortDay = t => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  function fuInfo(i) {
    if (!i || !i.followUp || ['Rejected', 'Withdrawn'].includes(i.status)) return null;
    const days = Math.round((dayStart(i.followUp) - dayStart(Date.now())) / 864e5);
    return { days, cls: days < 0 ? 'over' : days === 0 ? 'today' : days <= 2 ? 'near' : '', text: days < 0 ? `Follow-up overdue (${shortDay(i.followUp)})` : days === 0 ? 'Follow up today' : days === 1 ? 'Follow up tomorrow' : `Follow up ${shortDay(i.followUp)}` };
  }
  const fuHtml = (i, short) => { const f = fuInfo(i); return f ? `<span class="due fu ${f.cls}" title="${esc(f.text)}">${esc(short && f.days < 0 ? 'Follow-up overdue' : f.text)}</span>` : ''; };
  const ymd = t => { if (!t) return ''; const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const fmtWhen = t => new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', year: new Date(t).getFullYear() === new Date().getFullYear() ? undefined : 'numeric', hour: 'numeric', minute: '2-digit' });
  const rel = t => { if (!t) return 'never'; const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 24 * 60 ? `${Math.round(m / 60)} h ago` : m < 48 * 60 ? 'yesterday' : fmt(t); };

  // ---------------------------------------------------------------- applications
  let filterStatus = '';
  const shownStats = {};
  let boardShown = false;
  const pref = { get: (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } } };
  let modeFilter = pref.get('ap-mode', ''), sortBy = pref.get('ap-sort', ''), appsEmpty = false;
  // sorting (stable: equal items keep the tracker's order, newest first)
  const STAGE_ORDER = ['Offer', 'Interviewing', 'Online assessment', 'Applied', 'Saved', 'Rejected', 'Withdrawn'];
  const nextDate = i => Math.min(i.status === 'Saved' && i.deadline && i.deadline >= Date.now() ? i.deadline : Infinity, fuInfo(i) ? i.followUp : Infinity);
  const SORTS = {
    due: (a, b) => ord(nextDate(a), nextDate(b)),
    updated: (a, b) => (b.updatedAt || 0) - (a.updatedAt || 0),
    company: (a, b) => String(a.company || '').localeCompare(String(b.company || ''), undefined, { sensitivity: 'base' }) || String(a.title || '').localeCompare(String(b.title || '')),
    match: (a, b) => (b.score == null ? -1 : b.score) - (a.score == null ? -1 : a.score),
    stage: (a, b) => STAGE_ORDER.indexOf(a.status) - STAGE_ORDER.indexOf(b.status)
  };
  const sortRows = rows => (SORTS[sortBy] ? rows.slice().sort(SORTS[sortBy]) : rows);
  function emptyState(all, rows, q) {
    const box = $('#appEmptyState');
    appsEmpty = !rows.length;
    box.hidden = !appsEmpty;
    $('#stats').hidden = !all.length;                                     // nothing to count yet
    if (!appsEmpty) return;
    if (!all.length) {
      box.innerHTML = `<h2>No applications yet</h2><p>Jobs you save from the Prism card on a posting, and applications you submit after autofilling, show up here by themselves. You can also add them by hand.</p>
        <div class="row" style="margin-top:0"><a class="btn primary" href="#jobs">Find internships</a><button class="btn" data-act="import">Import ones you applied to</button><button class="btn" data-act="add">+ Add a job</button></div>`;
    } else {
      const what = [filterStatus && `“${filterStatus}”`, modeFilter && (modeFilter === 'finance' ? 'Finance' : 'Tech'), q && `“${q}”`].filter(Boolean).join(', ');
      box.innerHTML = `<h2>Nothing matches</h2><p>No application matches ${esc(what || 'these filters')}.</p><div class="row" style="margin-top:0"><button class="btn" data-act="clear">Show all applications</button></div>`;
    }
    box.querySelectorAll('[data-act]').forEach(b => b.onclick = () => {
      if (b.dataset.act === 'import') $('#importApplied').click();
      else if (b.dataset.act === 'add') $('#addJob').click();
      else { filterStatus = ''; modeFilter = ''; pref.set('ap-mode', ''); $('#appFilter').value = ''; paintModeSeg(); renderApps(); }
    });
  }
  // "Up next": saved jobs that close within a week and follow-ups that are due, soonest first
  function upNext(list) {
    const closing = list.filter(i => { const d = dueInfo(i); return d && d.days != null && d.cls !== 'past' && d.days <= 7; }).sort(byDeadline);
    const follow = list.filter(i => { const f = fuInfo(i); return f && f.days <= 7; }).sort((a, b) => a.followUp - b.followUp);
    const chip = (i, cls, when) => `<a class="nchip ${cls}" data-open="${esc(i.id)}" role="button" tabindex="0"><b>${esc(i.company)}</b><span class="nt"> — ${esc(U.clamp(i.title || '', 46))}</span><span class="when">${esc(when)}</span></a>`;
    const day = (t, n) => (n <= 0 ? 'today' : n === 1 ? 'tomorrow' : `${shortDay(t)} · ${n} days`);
    const groups = [];
    if (closing.length) groups.push(`<div class="ngroup"><span class="nlabel">Closing this week</span><div class="nchips">${closing.slice(0, 6).map(i => { const d = dueInfo(i); return chip(i, d.cls, day(i.deadline, d.days)); }).join('')}</div></div>`);
    if (follow.length) groups.push(`<div class="ngroup"><span class="nlabel">Follow up</span><div class="nchips">${follow.slice(0, 6).map(i => { const f = fuInfo(i); return chip(i, 'fu ' + f.cls, f.days < 0 ? `overdue · ${shortDay(i.followUp)}` : day(i.followUp, f.days)); }).join('')}</div></div>`);
    const bar = $('#dueBar'); bar.hidden = !groups.length; bar.innerHTML = groups.join('');
    bar.querySelectorAll('[data-open]').forEach(a => { a.onclick = () => openDrawer(a.dataset.open, a); a.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDrawer(a.dataset.open, a); } }; });
  }
  function paintModeSeg() {
    $('#modeSeg').querySelectorAll('button').forEach(b => { const on = b.dataset.m === modeFilter; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    $('#modeSeg').dataset.on = modeFilter || 'all';
  }
  async function renderApps() {
    const r = await send({ type: 'tracker.list' });
    const all = r.ok ? r.result : [];
    const list = all.filter(i => !modeFilter || !i.mode || i.mode === modeFilter);   // jobs with no mode (added by hand, imported) show under both
    const counts = {}; for (const i of list) counts[i.status] = (counts[i.status] || 0) + 1;
    // CountUp (React Bits): each number eases up the first time it shows and whenever it changes
    const num = (k, n) => `<b class="ap-count" data-k="${esc(k)}" data-to="${n}" data-shown="${shownStats[k] != null ? shownStats[k] : 0}"><span class="ap-sr">${n}</span></b>`;
    $('#stats').innerHTML = `<button class="stat ${filterStatus ? '' : 'on'}" data-s="">${num('All', list.length)}<span>All</span></button>` +
      STATUSES.filter(s => s !== 'Withdrawn' || counts[s]).map(s => `<button class="stat ${filterStatus === s ? 'on' : ''}" data-s="${s}">${num(s, counts[s] || 0)}<span>${s}</span></button>`).join('');
    if (globalThis.APBits) {
      for (const el of $('#stats').querySelectorAll('.ap-count')) { const k = el.dataset.k, to = +el.dataset.to; if (shownStats[k] !== to) { APBits.countUp(el, to); shownStats[k] = to; } }
      APBits.proximityGlow($('#stats'), '.stat');                     // MagicBento border glow
    }
    $('#stats').querySelectorAll('.stat').forEach(b => { b.setAttribute('aria-pressed', String(b.dataset.s === filterStatus)); b.onclick = () => { filterStatus = b.dataset.s; renderApps(); }; });
    upNext(list);
    const q = $('#appFilter').value.trim().toLowerCase();
    const rows = sortRows(list.filter(i => (!filterStatus || i.status === filterStatus) && (!q || `${i.company} ${i.title} ${i.notes} ${i.location}`.toLowerCase().includes(q))));
    emptyState(all, rows, $('#appFilter').value.trim());
    $('#appTable thead').querySelectorAll('th[data-sort]').forEach(th => { const on = !!sortBy && th.dataset.sort === sortBy; th.classList.toggle('sorted', on); th.setAttribute('aria-sort', on ? (sortBy === 'company' ? 'ascending' : 'descending') : 'none'); });
    $('#appTable tbody').innerHTML = rows.map(i => `<tr data-id="${i.id}">
      <td class="q">${esc(i.company)}</td>
      <td>${i.url ? `<a href="${esc(i.url)}" target="_blank" rel="noopener">${esc(i.title || 'Posting')}</a>` : esc(i.title)}${i.mode ? ` <span class="pill ${i.mode === 'finance' ? 'fin' : ''}">${i.mode === 'finance' ? 'Finance' : 'Tech'}</span>` : ''}${i.source === 'auto' ? ' <span class="pill">auto</span>' : ''}</td>
      <td><select class="status st-${esc(i.status.split(' ')[0])}" aria-label="Status of ${esc(i.company)}">${STATUSES.map(s => `<option ${s === i.status ? 'selected' : ''}>${s}</option>`).join('')}</select></td>
      <td>${i.score != null ? `<span class="score ${band(i.score)}">${i.score}%</span>` : '<span class="d">–</span>'}</td>
      <td class="d">${i.appliedAt ? 'Applied ' + fmt(i.appliedAt) : 'Saved ' + fmt(i.savedAt)}${dueHtml(i)}${fuHtml(i)}</td>
      <td style="min-width:180px"><input type="text" class="notes" value="${esc(i.notes || '')}" placeholder="Add a note" aria-label="Notes for ${esc(i.company)}"></td>
      <td><button class="x" title="Remove">×</button></td></tr>`).join('');
    $('#appTable tbody').querySelectorAll('tr').forEach(tr => {
      const id = tr.dataset.id;
      tr.querySelector('.status').onchange = async e => { await send({ type: 'tracker.update', id, patch: { status: e.target.value } }); toast('Status updated'); renderApps(); };
      tr.querySelector('.notes').onchange = async e => { await send({ type: 'tracker.update', id, patch: { notes: e.target.value } }); toast('Saved'); };
      const x = tr.querySelector('.x');                                // Hold Button: hold to remove, no dialog
      if (globalThis.APBits) APBits.hold(x, async () => { await send({ type: 'tracker.delete', id }); toast('Removed'); renderApps(); }, { hint: 'Hold to remove from the tracker' });
      else x.onclick = async () => { if (!confirm('Remove this job from the tracker?')) return; await send({ type: 'tracker.delete', id }); renderApps(); };
      tr.classList.add('clickable');
      tr.addEventListener('click', e => { if (e.target.closest('input,select,button,a')) return; openDrawer(id, tr); });
    });
    renderBoard(rows);
    applyView();
  }

  // ---------------------------------------------------------------- Kanban board (drag cards between stages, or "Move" on a card)
  let view = 'board';
  try { view = localStorage.getItem('ap-view') || 'board'; } catch (e) { /* ignore */ }
  function applyView() {
    $('#board').hidden = appsEmpty || view !== 'board'; $('#tableCard').hidden = appsEmpty || view !== 'table';
    $('#viewSeg').querySelectorAll('button').forEach(b => { b.classList.toggle('on', b.dataset.v === view); b.setAttribute('aria-pressed', String(b.dataset.v === view)); });
  }
  $('#viewSeg').querySelectorAll('button').forEach(b => b.onclick = () => { view = b.dataset.v; try { localStorage.setItem('ap-view', view); } catch (e) { /* ignore */ } applyView(); });
  applyView();
  if (globalThis.APBits) APBits.segment($('#viewSeg'), { items: 'button', isActive: b => b.classList.contains('on') });   // Rubber Segment
  // Tech / Finance filter and sorting (remembered in this browser)
  paintModeSeg();
  $('#modeSeg').querySelectorAll('button').forEach(b => b.onclick = () => { modeFilter = b.dataset.m; pref.set('ap-mode', modeFilter); paintModeSeg(); renderApps(); });
  if (globalThis.APBits) APBits.segment($('#modeSeg'), { items: 'button', isActive: b => b.classList.contains('on') });
  $('#appSort').value = SORTS[sortBy] ? sortBy : '';
  const setSort = v => { sortBy = SORTS[v] ? v : ''; pref.set('ap-sort', sortBy); $('#appSort').value = sortBy; renderApps(); };
  $('#appSort').onchange = () => setSort($('#appSort').value);
  $('#appTable thead').querySelectorAll('th[data-sort]').forEach(th => { th.tabIndex = 0; th.title = 'Sort by ' + th.textContent.toLowerCase(); th.onclick = () => setSort(th.dataset.sort); th.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSort(th.dataset.sort); } }; });
  async function moveTo(id, status, focusAfter) {
    await send({ type: 'tracker.update', id, patch: { status } }); toast(`Moved to ${status}`);
    await renderApps();
    if (focusAfter) { const k = $(`#board .kcard[data-id="${CSS.escape(id)}"]`); if (k) k.focus(); }
  }
  function renderBoard(rows) {
    const cols = STATUSES.filter(s => s !== 'Withdrawn');
    // no whitespace before the company name: a card's text starts with it
    const card = i => `<div class="kcard${i.mode === 'finance' ? ' m-finance' : i.mode === 'tech' ? ' m-tech' : ''}" draggable="true" tabindex="0" data-id="${esc(i.id)}" aria-label="${esc(`${i.company} — ${i.title} (${i.status}). Press Enter for details.`)}"><div class="c">${esc(i.company)}</div><div class="t">${esc(i.title)}</div><div class="m">${dueHtml(i, true) || `<span>${i.appliedAt ? fmt(i.appliedAt) : fmt(i.savedAt)}</span>`}${fuHtml(i, true)}${i.score != null ? `<span class="score ${band(i.score)}">${i.score}%</span>` : ''}</div>` +
      `<select class="kmove" aria-label="Move ${esc(i.company)} to another stage" title="Move to another stage"><option value="" selected hidden>Move</option>${STATUSES.filter(s => s !== i.status).map(s => `<option>${s}</option>`).join('')}</select></div>`;
    $('#board').innerHTML = cols.map(st => { let items = rows.filter(i => i.status === st || (st === 'Rejected' && i.status === 'Withdrawn'));
      if (st === 'Saved' && !sortBy) items = items.slice().sort(byDeadline);    // the one that closes first on top
      return `<div class="col" data-st="${st}"><h4>${st}<span>${items.length}</span></h4>${items.map(card).join('') || `<div class="col-empty">${st === 'Saved' ? 'Jobs you save land here' : 'Drag a card here'}</div>`}</div>`; }).join('');
    if (globalThis.APBits) {
      APBits.proximityGlow($('#board'), '.kcard');
      if (!boardShown) { boardShown = true; APBits.stagger($('#board'), '.kcard', { step: 22 }); }   // AnimatedList: cards rise in once
    }
    $('#board').querySelectorAll('.kcard').forEach(k => {
      const id = k.dataset.id;
      k.ondragstart = e => { if (e.target.closest && e.target.closest('select')) { e.preventDefault(); return; } e.dataTransfer.setData('text/plain', id); k.classList.add('dragging'); };
      k.ondragend = () => k.classList.remove('dragging');
      k.onclick = e => { if (e.target.closest('select')) return; openDrawer(id, k); };
      k.onkeydown = e => { if (e.target === k && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openDrawer(id, k); } };
      const mv = k.querySelector('.kmove');
      mv.onchange = () => { if (mv.value) moveTo(id, mv.value, true); };
    });
    $('#board').querySelectorAll('.col').forEach(c => {
      c.ondragover = e => { e.preventDefault(); c.classList.add('over'); };
      c.ondragleave = e => { if (!c.contains(e.relatedTarget)) c.classList.remove('over'); };
      c.ondrop = async e => { e.preventDefault(); c.classList.remove('over'); const id = e.dataTransfer.getData('text/plain'); if (!id) return; await send({ type: 'tracker.update', id, patch: { status: c.dataset.st } }); toast(`Moved to ${c.dataset.st}`); renderApps(); };
    });
  }

  // ---------------------------------------------------------------- application detail drawer: timeline, contacts, notes, documents, AI tools
  let drawerOpener = null;
  function closeDrawer() {
    const d = $('#drawer'); if (d.hidden) return;
    d.hidden = true; $('#scrim').hidden = true; delete d.dataset.id;
    const was = drawerOpener; drawerOpener = null; if (!was) return;
    // the card or row that opened it (re-found if the board was redrawn meanwhile)
    const back = was.isConnected ? was : [...document.querySelectorAll(`.kcard[data-id="${CSS.escape(was.dataset.id || '')}"]`)].find(n => n.offsetParent);
    if (back && back.focus) back.focus({ preventScroll: true });
  }
  const FU_TIP = { Saved: 'Pick a day to come back to this job.', Applied: 'No reply after 1–2 weeks? A short note to the recruiter is normal.', 'Online assessment': 'No reply a week after the assessment? A short check-in is fine.', Interviewing: 'Send a thank-you within a day of each interview, then check in if it goes quiet.', Offer: 'Put down when you have to decide.' };
  let schoolCache = null;
  async function profileSchool() {
    if (schoolCache != null) return schoolCache;
    try { const { profiles = {} } = await chrome.storage.local.get('profiles'); schoolCache = String((profiles.common && profiles.common.school) || '').replace(/\s+(University|College)$/i, '').replace(/^University of\s+/i, ''); } catch (e) { schoolCache = ''; }
    return schoolCache;
  }
  async function openDrawer(id, opener) {
    const r = await send({ type: 'tracker.list' }); const it = (r.result || []).find(i => i.id === id); if (!it) return;
    const docs = ((await send({ type: 'tailor.list' })).result || []).filter(v => (v.key && v.key === it.key) || (v.url && it.url && v.url === it.url) || (v.company === it.company && v.title === it.title));
    const school = await profileSchool();                         // your school (it was "Harvard" for everyone)
    const co = encodeURIComponent(it.company);
    const mem = ((await send({ type: 'brain.search', q: '', company: it.company })).result || []).filter(m => m.type === 'essay' || m.type === 'cover').slice(0, 6);
    const d = $('#drawer');
    const same = !d.hidden && d.dataset.id === id, keepScroll = same ? d.scrollTop : 0;   // re-drawn after a change: stay where you were
    if (opener) drawerOpener = opener;
    d.hidden = false; $('#scrim').hidden = false; d.dataset.id = id;
    const closed = ['Rejected', 'Withdrawn'].includes(it.status);
    d.innerHTML = `<div class="row" style="margin-top:0;justify-content:space-between;align-items:flex-start;flex-wrap:nowrap"><div><h2 style="margin:0">${esc(it.company)}</h2><div class="muted">${esc(it.title)}</div></div><button class="x" id="dClose" title="Close (Esc)" aria-label="Close">×</button></div>
      <div class="row"><select id="dStatus" aria-label="Status">${STATUSES.map(s => `<option ${s === it.status ? 'selected' : ''}>${s}</option>`).join('')}</select>${it.url ? `<a class="btn small" href="${esc(it.url)}" target="_blank" rel="noopener">Open posting</a>` : ''}${it.score != null ? `<span class="score ${band(it.score)}">${it.score}% match</span>` : ''}</div>
      <h3>Deadline</h3>
      <div class="dline"><input type="date" id="dDeadline" aria-label="Application deadline" value="${it.deadline ? new Date(it.deadline - new Date(it.deadline).getTimezoneOffset() * 60e3).toISOString().slice(0, 10) : ''}">${it.deadline || it.deadlineBy ? '<button class="btn small" id="dDeadlineClear">Clear</button>' : ''}${dueHtml(it)}</div>
      <div class="dsrc">${it.deadlineBy === 'you' ? 'Set by you.' : it.deadlineText ? 'From the posting: “' + esc(it.deadlineText) + '”' : it.rolling ? 'The posting says applications are reviewed on a rolling basis — apply early.' : it.description ? 'The posting names no deadline — set one if you know it.' : 'Set one if you know it.'}${it.status === 'Saved' ? ' You get a reminder 3 days before, the day before and on the day.' : ''}</div>
      ${closed ? '' : `<h3>Follow up</h3>
      <div class="dline"><input type="date" id="dFollow" aria-label="Follow-up date" value="${ymd(it.followUp)}"><button class="btn small" data-fu="7">In 1 week</button><button class="btn small" data-fu="14">In 2 weeks</button>${it.followUp ? '<button class="btn small" id="dFollowClear">Clear</button>' : ''}${fuHtml(it)}</div>
      <div class="dnote">${esc(FU_TIP[it.status] || '')} It shows under <b>Up next</b> when it’s due.</div>`}
      <h3>Claude tools</h3>
      <div class="row" style="margin-top:0"><button class="btn small" data-tool="cover">✎ Cover letter</button><button class="btn small" data-tool="outreach">✉ Outreach</button><button class="btn small" data-tool="interview">◎ Interview prep</button><button class="btn small" data-tool="tailor">Tailor resume</button></div>
      <h3>Referrals</h3>
      <div class="row" style="margin-top:0"><a class="btn small" target="_blank" rel="noopener" href="https://www.linkedin.com/search/results/people/?keywords=${co}${school ? '%20' + encodeURIComponent(school) : ''}">${school ? esc(school) + ' alumni' : 'People'} at ${esc(it.company)}</a><a class="btn small" target="_blank" rel="noopener" href="https://www.linkedin.com/search/results/people/?keywords=${co}%20university%20recruiter">Campus recruiters</a></div>
      <h3>Contacts</h3><div id="dContacts"></div>
      <div class="addc contact"><input id="cName" placeholder="Name"><input id="cInfo" placeholder="Role · email · LinkedIn"><button class="x" id="cAdd" title="Add" style="color:var(--accent)">+</button></div>
      <h3>Notes</h3><textarea id="dNotes" placeholder="OA deadline, recruiter call notes, interview dates…">${esc(it.notes || '')}</textarea>
      ${docs.length ? `<h3>Documents</h3>${docs.map(v => `<div><a href="#resumes/${v.id}" class="docl">${esc({ cover: 'Cover letter', outreach: 'Outreach messages', interview: 'Interview prep' }[v.type] || 'Tailored resume')}</a> <span class="muted" style="font-size:12px">${fmt(v.createdAt)} · ${v.status === 'ready' ? 'ready' : 'waiting for Claude'}</span></div>`).join('')}` : ''}
      ${mem.length ? `<h3>Sent to ${esc(it.company)} <a href="#brain" class="docl" style="font-weight:500;font-size:12px;margin-left:6px">memory ↗</a></h3>${mem.map(m => `<div class="memline"><b>${esc(m.type === 'cover' ? 'Cover letter' : m.question)}</b><span>${esc(m.text.replace(/\s+/g, ' ').slice(0, 160))}…</span></div>`).join('')}` : ''}
      <h3>Timeline</h3><ul class="tl">${(it.history || []).map(h => `<li><b>${esc(h.status)}</b> · ${esc(fmtWhen(h.at))}</li>`).join('')}</ul>
      ${it.description ? `<h3>Job description</h3><div class="jd">${esc(it.description.slice(0, 6000))}</div>` : ''}`;
    d.scrollTop = keepScroll;
    if (!same) $('#dClose').focus({ preventScroll: true });
    const contacts = Array.isArray(it.contacts) ? it.contacts.slice() : [];
    const drawContacts = () => { $('#dContacts').innerHTML = contacts.length ? contacts.map((c, i) => `<div class="contact"><input value="${esc(c.name)}" data-i="${i}" data-f="name"><input value="${esc(c.info)}" data-i="${i}" data-f="info"><button class="x" data-del="${i}">×</button></div>`).join('') : '<p class="muted" style="margin:0 0 6px;font-size:12.5px">No contacts yet.</p>';
      $('#dContacts').querySelectorAll('input').forEach(inp => inp.onchange = async () => { contacts[+inp.dataset.i][inp.dataset.f] = inp.value; await send({ type: 'tracker.update', id, patch: { contacts } }); });
      $('#dContacts').querySelectorAll('[data-del]').forEach(b => b.onclick = async () => { contacts.splice(+b.dataset.del, 1); await send({ type: 'tracker.update', id, patch: { contacts } }); drawContacts(); }); };
    drawContacts();
    $('#cAdd').onclick = async () => { const name = $('#cName').value.trim(), info = $('#cInfo').value.trim(); if (!name && !info) return; contacts.push({ name, info }); await send({ type: 'tracker.update', id, patch: { contacts } }); $('#cName').value = ''; $('#cInfo').value = ''; drawContacts(); };
    $('#dClose').onclick = closeDrawer;
    $('#dStatus').onchange = async e => { await send({ type: 'tracker.update', id, patch: { status: e.target.value } }); toast('Status updated'); renderApps(); openDrawer(id); };
    $('#dNotes').onchange = async e => { await send({ type: 'tracker.update', id, patch: { notes: e.target.value } }); toast('Saved'); };
    $('#dDeadline').onchange = async e => { const v = e.target.value; const ts = v ? new Date(v + 'T23:59:00').getTime() : null; await send({ type: 'tracker.update', id, patch: { deadline: ts } }); toast(v ? 'Deadline saved' : 'Deadline cleared'); renderApps(); openDrawer(id); };
    if ($('#dDeadlineClear')) $('#dDeadlineClear').onclick = async () => { await send({ type: 'tracker.update', id, patch: { deadline: null } }); toast('Deadline cleared'); renderApps(); openDrawer(id); };
    const setFollow = async ts => { await send({ type: 'tracker.update', id, patch: { followUp: ts } }); toast(ts ? `Follow-up set for ${shortDay(ts)}` : 'Follow-up cleared'); renderApps(); openDrawer(id); };
    if ($('#dFollow')) $('#dFollow').onchange = e => setFollow(e.target.value ? new Date(e.target.value + 'T12:00:00').getTime() : null);
    d.querySelectorAll('[data-fu]').forEach(b => b.onclick = () => { const t = new Date(); t.setHours(12, 0, 0, 0); t.setDate(t.getDate() + Number(b.dataset.fu)); setFollow(t.getTime()); });
    if ($('#dFollowClear')) $('#dFollowClear').onclick = () => setFollow(null);
    d.querySelectorAll('.docl').forEach(a => a.onclick = () => { closeDrawer(); if (a.getAttribute('href') === '#brain') { brainUi.company = it.company; brainUi.type = ''; } });
    d.querySelectorAll('[data-tool]').forEach(b => b.onclick = async () => {
      const job = { company: it.company, jobTitle: it.title, url: it.url, description: it.description || '' };
      b.disabled = true; const mode = it.mode || 'tech';
      let r;
      if (b.dataset.tool === 'tailor') {
        const missing = [], matched = [];
        r = await send({ type: 'tailor.run', mode, kind: 'full', job, missing, matched });
      } else r = await send({ type: 'ai.run', tool: b.dataset.tool, mode, job });
      b.disabled = false;
      if (!r.ok) { toast(r.error || 'Failed', true); return; }
      closeDrawer(); location.hash = 'resumes/' + r.result.version.id;
    });
  }
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') closeDrawer();
    const typing = e.target.closest && e.target.closest('input, textarea, select, [contenteditable="true"]');
    const box = { applications: '#appFilter', jobs: '#fQ', brain: '#brainQ' }[shownSection];   // "/" jumps to this section's search, as in Settings
    if (e.key === '/' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey && box && $('#drawer').hidden) { e.preventDefault(); $(box).focus(); }
  });
  $('#scrim').onclick = closeDrawer;
  $('#appFilter').oninput = () => renderApps();
  $('#nStatus').innerHTML = STATUSES.map(s => `<option>${s}</option>`).join('');
  $('#addJob').onclick = async () => {
    $('#addForm').hidden = false; $('#importForm').hidden = true;
    const { settings = {} } = await chrome.storage.local.get('settings');
    $('#nMode').value = modeFilter || settings.mode || 'tech';
    $('#addForm').scrollIntoView({ block: 'nearest' }); $('#nCompany').focus();
  };
  $('#nCancel').onclick = () => { $('#addForm').hidden = true; };
  $('#nSave').onclick = async () => {
    const item = { company: $('#nCompany').value.trim(), title: $('#nTitle').value.trim(), url: $('#nUrl').value.trim(), status: $('#nStatus').value, mode: $('#nMode').value, source: 'manual' };
    if (!item.company && !item.title) { toast('Add a company or role', true); return; }
    const r = await send({ type: 'tracker.save', item });
    const dl = $('#nDeadline').value;
    if (dl && r.ok && r.result && r.result.id) await send({ type: 'tracker.update', id: r.result.id, patch: { deadline: new Date(dl + 'T23:59:00').getTime() } });   // a date you set: "Set by you"
    $('#addForm').hidden = true; ['#nCompany', '#nTitle', '#nUrl', '#nDeadline'].forEach(s => { $(s).value = ''; }); toast(r.ok ? `Added ${item.company || item.title}` : (r.error || 'Could not add it'), !r.ok); renderApps();
  };
  $('#importApplied').onclick = () => { $('#importForm').hidden = false; $('#addForm').hidden = true; $('#importForm').scrollIntoView({ block: 'nearest' }); $('#importText').focus(); };
  $('#importCancel').onclick = () => { $('#importForm').hidden = true; };
  $('#importSave').onclick = async () => {
    const text = $('#importText').value.trim(); if (!text) { toast('Paste at least one line', true); return; }
    $('#importSave').disabled = true; $('#importResult').textContent = 'Adding…';
    const r = await send({ type: 'tracker.import', text, status: 'Applied' });
    $('#importSave').disabled = false;
    if (!r.ok) { $('#importResult').textContent = ''; toast(r.error, true); return; }
    $('#importResult').textContent = `${r.result.added} added, ${r.result.updated} already there`; toast(`Logged ${r.result.added + r.result.updated} application${r.result.added + r.result.updated === 1 ? '' : 's'} as Applied`);
    $('#importText').value = ''; renderApps();
  };
  $('#exportCsv').onclick = async () => {
    const r = await send({ type: 'tracker.list' });
    const cols = ['company', 'title', 'status', 'score', 'mode', 'savedAt', 'appliedAt', 'deadlineAt', 'url', 'notes', 'followUpAt'];
    const cell = v => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
    const day = t => (t ? U.localDay(new Date(t)) : '');             // the day in your time zone (an evening application is not "tomorrow")
    const val = (i, c) => (c === 'deadlineAt' ? day(i.deadline) : c === 'followUpAt' ? day(i.followUp) : /At$/.test(c) ? day(i[c]) : i[c]);
    const csv = [cols.join(',')].concat((r.result || []).map(i => cols.map(c => cell(val(i, c))).join(','))).join('\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = `applypilot-applications-${U.localDay(new Date())}.csv`; a.click();
  };

  // ---------------------------------------------------------------- tailored resumes
  // a cover letter written for one job is deleted 24 hours after it was written (your base letter stays)
  const coverLeft = v => { const left = (v.createdAt || 0) + 24 * 3600e3 - Date.now(); if (left <= 0) return 'deleted soon'; const h = Math.floor(left / 3600e3), m = Math.max(1, Math.round((left % 3600e3) / 60000)); return `deleted in ${h ? h + ' h ' : ''}${h >= 3 ? '' : m + ' min'}`.trim(); };
  async function letterName() { try { const { profiles = {} } = await chrome.storage.local.get('profiles'); const c = profiles.common || {}; return [c.firstName, c.lastName].filter(Boolean).join('_').replace(/[^A-Za-z0-9_-]+/g, '_') || 'Cover'; } catch (e) { return 'Cover'; } }
  async function renderVersions(focusId) {
    await send({ type: 'docs.pruneCovers' });
    const who = await letterName();
    const r = await send({ type: 'tailor.list' });
    const list = r.ok ? r.result : [];
    const box = $('#versionList');
    if (!list.length) { box.innerHTML = '<div class="card empty-state"><h2>No AI documents yet</h2><p>Open a job posting and press <b>Tailor resume</b>, <b>Cover letter</b>, <b>Outreach</b> or <b>Interview prep</b> on the Prism card — or open an application here and pick a Claude tool. What Claude writes for a role lands here.</p><a class="btn small" href="#applications">Open applications</a></div>'; return; }
    const TYPE = { cover: 'Cover letter', outreach: 'Outreach messages', interview: 'Interview prep' };
    box.innerHTML = list.map(v => (v.type && v.type !== 'resume') ? `<div class="card ver" id="v-${v.id}" data-id="${v.id}">
      <div class="row" style="margin-top:0;justify-content:space-between"><div><h2 style="margin:0">${TYPE[v.type]} · ${esc(v.company || '')}</h2>
        <div class="meta">${esc(v.title || '')} · ${v.mode === 'finance' ? 'Finance' : 'Tech'} profile · ${fmt(v.createdAt)}${v.url ? ` · <a href="${esc(v.url)}" target="_blank" rel="noopener">posting</a>` : ''}${v.type === 'cover' ? ` · <span title="Letters written for one job are kept for 24 hours; your base letter in Settings stays">${coverLeft(v)}</span>` : ''}</div></div>
        <button class="btn small danger del">Delete</button></div>
      ${v.status === 'chat' ? `<ol><li><button class="btn primary small open">Copy prompt &amp; open Claude</button> <span class="muted">Paste it into the new chat. Claude writes a prep sheet, then runs a mock interview with you.</span></li></ol>
        <details><summary class="muted">Save the prep sheet here (optional)</summary><textarea class="reply" placeholder="Paste Claude’s prep sheet…"></textarea><div class="row"><button class="btn small save">Save</button></div></details>`
      : v.status === 'waiting' ? `<ol><li><button class="btn primary small open">Copy prompt &amp; open Claude</button> <span class="muted">The prompt is copied; paste it into the new chat and send.</span></li><li>Paste Claude’s reply here:</li></ol>
        <textarea class="reply"></textarea><div class="row"><button class="btn primary save">Save</button></div>`
      : `<pre class="${v.type === 'interview' ? '' : 'letter'}">${esc(v.text || '')}</pre><div class="row"><button class="btn small copyt">Copy</button>${v.type === 'cover' ? '<button class="btn small docx">Download .docx</button><span class="muted" style="font-size:12px">Used automatically when you autofill this company’s application.</span>' : ''}${v.type === 'interview' ? '<button class="btn small open">Start a mock interview in Claude</button>' : ''}</div>`}
    </div>` : `<div class="card ver" id="v-${v.id}" data-id="${v.id}">
      <div class="row" style="margin-top:0;justify-content:space-between"><div><h2 style="margin:0">${esc(v.title || 'Role')} · ${esc(v.company || '')}</h2>
        <div class="meta">${v.mode === 'finance' ? 'Finance' : 'Tech'} resume · ${v.kind === 'keywords' ? 'missing keywords added' : 'tailored version'} · ${fmt(v.createdAt)}${v.url ? ` · <a href="${esc(v.url)}" target="_blank" rel="noopener">posting</a>` : ''}</div></div>
        <button class="btn small danger del">Delete</button></div>
      ${v.missing && v.missing.length ? `<div class="kwrow"><span class="muted" style="font-size:12px">Targeted keywords: </span>${v.missing.map(k => `<span class="pill warn">${esc(k)}</span>`).join('')}</div>` : ''}
      ${v.status === 'waiting' ? `
        <ol><li><button class="btn primary small open">Copy prompt &amp; open Claude</button> <span class="muted">The prompt is copied; paste it into the new chat and send.</span></li>
        <li>Paste Claude’s whole reply here:</li></ol>
        <textarea class="reply" placeholder="TAILORED RESUME …"></textarea>
        <div class="row"><button class="btn primary save">Save tailored resume</button></div>` : `
        <h3>Tailored resume</h3><pre>${esc(v.resume || '')}</pre>
        <div class="row"><button class="btn small copy">Copy</button><button class="btn small dl">Download .txt</button><button class="btn small prompt">Ask Claude to format it as LaTeX</button></div>
        ${v.changes ? `<h3>What changed</h3><pre>${esc(v.changes)}</pre>` : ''}
        ${v.notAdded ? `<h3>Not added (not supported by your experience)</h3><pre>${esc(v.notAdded)}</pre>` : ''}`}
    </div>`).join('');
    box.querySelectorAll('.ver').forEach(card => {
      const id = card.dataset.id, v = list.find(x => x.id === id);
      card.querySelector('.del').onclick = async () => { await send({ type: 'tailor.delete', id }); renderVersions(); };
      const open = card.querySelector('.open');
      if (open) open.onclick = async () => { const pr = v.prompt || `Run a mock interview for the ${v.title} role at ${v.company}, based on this prep sheet. Ask one question at a time, give brief feedback after each answer, and score me at the end.\n\n${v.text || ''}`; try { await navigator.clipboard.writeText(pr); } catch (e) { /* ignore */ } await send({ type: 'claudeai.open', prompt: pr.length <= 7000 ? pr : '' }); toast(pr.length <= 7000 ? 'Opened Claude with the prompt.' : 'Prompt copied — paste it into Claude.'); };
      const save = card.querySelector('.save');
      if (save) save.onclick = async () => { const text = card.querySelector('.reply').value.trim(); if (!text) { toast('Paste the reply first', true); return; } await send({ type: 'docs.paste', id, text }); toast('Saved'); renderVersions(id); };
      const copyt = card.querySelector('.copyt'); if (copyt) copyt.onclick = async () => { await navigator.clipboard.writeText(v.text || ''); toast('Copied'); };
      const docx = card.querySelector('.docx'); if (docx && globalThis.APDocx) docx.onclick = () => { const bytes = APDocx.build(v.text || ''); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' })); a.download = `${who}_Cover_Letter_${(v.company || '').replace(/[^A-Za-z0-9]+/g, '_')}.docx`.replace(/_+/g, '_'); a.click(); };
      const copy = card.querySelector('.copy'); if (copy) copy.onclick = async () => { await navigator.clipboard.writeText(v.resume || ''); toast('Copied'); };
      const dl = card.querySelector('.dl'); if (dl) dl.onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([v.resume || ''], { type: 'text/plain' })); a.download = `Resume_${(v.company || 'tailored').replace(/[^A-Za-z0-9]+/g, '_')}.txt`; a.click(); };
      const pr = card.querySelector('.prompt'); if (pr) pr.onclick = async () => { const p = `Format this resume as a one-page LaTeX resume (Jake's Resume template style, \\resumeItem bullets). Do not change any wording.\n\n${v.resume}`; await navigator.clipboard.writeText(p).catch(() => {}); await send({ type: 'claudeai.open', prompt: p.length <= 7000 ? p : '' }); toast('Prompt copied — paste it into Claude.'); };
    });
    if (focusId) { const el = document.getElementById('v-' + focusId); if (el) { el.scrollIntoView({ block: 'start' }); el.style.outline = '2px solid var(--accent)'; } }
  }

  // ---------------------------------------------------------------- Memory (the Brain): what was written, for whom, and company knowledge
  const BR = globalThis.APBrain;
  const brainUi = { type: '', company: '', open: new Set() };
  const SRC = { you: ['You', 'you'], ai: ['AI', 'ai'], template: ['Template', 'tpl'], brain: ['Memory', 'ai'] };
  async function renderBrain() {
    const r = await send({ type: 'brain.get' }); if (!r.ok) { $('#brainList').innerHTML = `<div class="card"><p class="muted" style="margin:0">${esc(r.error || 'Memory unavailable')}</p></div>`; return; }
    const { stats, items, companies } = r.result;
    const { settings = {} } = await chrome.storage.local.get('settings');
    $('#brainReuse').checked = settings.memoryReuse !== false;
    const by = stats.by || {};
    $('#brainStats').innerHTML = [['items', stats.items, 'Memories'], ['essay', by.essay || 0, 'Essay answers'], ['cover', by.cover || 0, 'Cover letters'], ['outreach', by.outreach || 0, 'Outreach'], ['companies', stats.companies, 'Companies'], ['reused', stats.reused, 'Reused']].map(([k, n, l]) => `<div class="stat ${brainUi.type === k && k !== 'items' && k !== 'reused' ? 'on' : ''}" data-k="${k}"><b>${n}</b><span>${l}</span></div>`).join('');
    $('#brainStats').querySelectorAll('.stat').forEach(b => b.onclick = () => { const k = b.dataset.k; brainUi.type = (k === 'items' || k === 'reused') ? '' : (brainUi.type === k ? '' : k); renderBrain(); });
    const TYPES = [['', 'All'], ['essay', 'Essays'], ['cover', 'Cover letters'], ['outreach', 'Outreach'], ['interview', 'Interview prep'], ['companies', 'Companies']];
    $('#brainTypes').innerHTML = TYPES.map(([k, l]) => `<button class="fchip ${brainUi.type === k ? 'on' : ''}" data-k="${k}">${l}</button>`).join('');
    $('#brainTypes').querySelectorAll('[data-k]').forEach(b => b.onclick = () => { brainUi.type = b.dataset.k; renderBrain(); });
    const cc = {}; for (const it of items) if (it.company) cc[it.company] = (cc[it.company] || 0) + 1;
    const top = Object.entries(cc).sort((a, b) => b[1] - a[1]).slice(0, 14);
    $('#brainCompanies').innerHTML = top.length ? '<span class="muted" style="font-size:12px;align-self:center">Company</span>' + top.map(([c, n]) => `<button class="fchip ${brainUi.company === c ? 'on' : ''}" data-c="${esc(c)}">${esc(c)} <small>${n}</small></button>`).join('') : '';
    $('#brainCompanies').querySelectorAll('[data-c]').forEach(b => b.onclick = () => { brainUi.company = brainUi.company === b.dataset.c ? '' : b.dataset.c; renderBrain(); });
    const q = $('#brainQ').value.trim().toLowerCase();
    const box = $('#brainList');
    $('#brainCount').hidden = !stats.items; $('#brainCount').textContent = stats.items;
    if (brainUi.type === 'companies') {
      const list = Object.values(companies).filter(c => !q || `${c.name} ${c.about} ${c.roles.join(' ')}`.toLowerCase().includes(q)).sort((a, b) => (b.last || 0) - (a.last || 0));
      box.innerHTML = list.length ? list.map(c => `<div class="card mem"><div class="mem-head"><div><div class="mem-title">${esc(c.name)}${c.applied ? ` <span class="pill ok">applied ×${c.applied}</span>` : ''}</div><div class="meta">${c.roles.length ? esc(c.roles.slice(0, 4).join(' · ')) : 'No roles recorded'}${c.urls && c.urls.length ? ' · ' + esc(c.urls.slice(0, 2).join(', ')) : ''} · ${fmt(c.last)}</div></div></div>${c.about ? `<p class="mem-text">${esc(c.about)}</p>` : '<p class="muted" style="margin:6px 0 0;font-size:12.5px">Nothing read about this company yet — it fills in from the next posting you open.</p>'}${c.facts && c.facts.length ? `<div class="chiprow" style="margin-top:8px">${c.facts.map(f => `<span class="pill">${esc(f)}</span>`).join('')}</div>` : ''}</div>`).join('') : '<div class="card"><p class="muted" style="margin:0">No companies yet.</p></div>';
      return;
    }
    const list = items.filter(it => (!brainUi.type || it.type === brainUi.type) && (!brainUi.company || it.company === brainUi.company) && (!q || `${it.company} ${it.title} ${it.question} ${it.text}`.toLowerCase().includes(q)));
    if (!list.length) { box.innerHTML = items.length ? '<div class="card"><p class="muted" style="margin:0">Nothing matches.</p></div>' : '<div class="card empty-state"><h2>Nothing remembered yet</h2><p>Draft an essay or a cover letter, or write a long answer on an application, and it is kept here, so the next form that asks the same question can be answered from memory.</p></div>'; return; }
    box.innerHTML = list.slice(0, 120).map(it => { const [sl, sc] = SRC[it.source] || SRC.ai; const open = brainUi.open.has(it.id); return `<div class="card mem${it.block ? ' off' : ''}" data-id="${it.id}">
      <div class="mem-head"><div><div class="mem-title"><span class="badge t-${it.type}">${esc(BR.TYPES[it.type] || it.type)}</span> ${esc(it.company || 'No company')}${it.title ? ` <span class="muted">· ${esc(it.title)}</span>` : ''}</div>${it.question ? `<div class="mem-q">${esc(it.question)}</div>` : ''}<div class="meta"><span class="src ${sc}">${sl}${it.edited ? ' (edited)' : ''}</span>${it.model ? ` · ${esc(it.model)}` : ''} · ${fmt(it.ts)}${it.uses ? ` · reused ${it.uses}×` : ''}${it.mode ? ` · ${it.mode === 'finance' ? 'Finance' : 'Tech'}` : ''}${it.block ? ' · <b>not reused</b>' : ''}</div></div>
        <div class="mem-actions"><button class="btn small copy">Copy</button><button class="btn small edit">${open ? 'Close' : 'Edit'}</button><button class="btn small block">${it.block ? 'Reuse again' : 'Don’t reuse'}</button><button class="x del" title="Forget">×</button></div></div>
      ${open ? `<textarea class="mem-edit">${esc(it.text)}</textarea><div class="row"><button class="btn primary small save">Save</button></div>` : `<p class="mem-text clamp" title="Click to expand">${esc(it.text)}</p>`}</div>`; }).join('') + (list.length > 120 ? `<p class="muted">Showing 120 of ${list.length} — narrow the search.</p>` : '');
    box.querySelectorAll('.mem').forEach(card => {
      const id = card.dataset.id, it = items.find(x => x.id === id);
      card.querySelector('.copy').onclick = async () => { await navigator.clipboard.writeText(it.text); toast('Copied'); };
      card.querySelector('.edit').onclick = () => { if (brainUi.open.has(id)) brainUi.open.delete(id); else brainUi.open.add(id); renderBrain(); };
      card.querySelector('.block').onclick = async () => { await send({ type: 'brain.update', id, patch: { block: !it.block } }); toast(it.block ? 'Will be reused again' : 'Won’t be reused'); renderBrain(); };
      const del = card.querySelector('.del');
      if (globalThis.APBits) APBits.hold(del, async () => { await send({ type: 'brain.delete', id }); toast('Forgotten'); renderBrain(); }, { hint: 'Hold to forget this memory' });
      else del.onclick = async () => { if (!confirm('Forget this memory?')) return; await send({ type: 'brain.delete', id }); renderBrain(); };
      const save = card.querySelector('.save'); if (save) save.onclick = async () => { await send({ type: 'brain.update', id, patch: { text: card.querySelector('.mem-edit').value } }); brainUi.open.delete(id); toast('Saved as your version'); renderBrain(); };
      const t = card.querySelector('.mem-text'); if (t) t.onclick = () => t.classList.toggle('clamp');
    });
  }
  $('#brainQ').oninput = () => renderBrain();
  $('#brainReuse').onchange = async () => { const { settings = {} } = await chrome.storage.local.get('settings'); settings.memoryReuse = $('#brainReuse').checked; await chrome.storage.local.set({ settings }); toast('Saved'); };
  $('#brainExport').onclick = async () => { const r = await send({ type: 'brain.get' }); if (!r.ok) return; const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify({ version: 1, items: r.result.items, companies: r.result.companies }, null, 1)], { type: 'application/json' })); a.download = `applypilot-memory-${new Date().toISOString().slice(0, 10)}.json`; a.click(); };
  $('#brainImport').onclick = () => $('#brainFile').click();
  $('#brainFile').onchange = async () => { const f = $('#brainFile').files[0]; if (!f) return; try { const brain = JSON.parse(await f.text()); const r = await send({ type: 'brain.import', brain }); toast(r.ok ? `Imported — ${r.result.items} memories` : r.error, !r.ok); } catch (e) { toast('Not a memory file', true); } $('#brainFile').value = ''; renderBrain(); };
  $('#brainRebuild').onclick = async () => { $('#brainRebuild').disabled = true; const r = await send({ type: 'brain.rebuild' }); $('#brainRebuild').disabled = false; toast(r.ok ? `${r.result.items} memories, ${r.result.companies} companies` : r.error, !r.ok); renderBrain(); };

  // ---------------------------------------------------------------- alerts
  async function renderAlerts() {
    const st = await chrome.storage.local.get(['watches', 'alertFeed', 'settings']);
    const watches = st.watches || [], feed = st.alertFeed || [];
    const cfg = Object.assign({ enabled: true, intervalHours: 6, include: '', exclude: '', notify: true }, (st.settings || {}).alerts || {});
    $('#aInclude').value = cfg.include; $('#aExclude').value = cfg.exclude; $('#aInterval').value = String(cfg.intervalHours); $('#aEnabled').checked = cfg.enabled !== false; $('#aNotify').checked = cfg.notify !== false; $('#aDeadline').checked = (st.settings || {}).deadlineNotify !== false;
    $('#watchList').innerHTML = watches.length ? watches.map(w => `<div class="watch" data-id="${w.id}"><div class="nm">${esc(w.name)}</div><span class="pill">${esc(w.type)}</span>
      <span class="muted" style="font-size:12px" title="${w.lastChecked ? esc(new Date(w.lastChecked).toLocaleString()) : ''}">${w.lastChecked ? 'checked ' + rel(w.lastChecked) : ''}${w.lastTotal != null && !w.lastError ? (w.lastTotal ? ` · ${w.lastMatches} of ${w.lastTotal} opening${w.lastTotal === 1 ? '' : 's'} match` : ' · no openings right now') : ''}</span>${w.lastError ? `<span class="err">${esc(w.lastError)}</span>` : ''}<div style="flex:1"></div><a href="${esc(w.url)}" target="_blank" rel="noopener">board</a><button class="x" title="Stop watching">×</button></div>`).join('')
      : '<p class="muted" style="margin:10px 0 0">Not watching any boards yet.</p>';
    $('#watchList').querySelectorAll('.watch .x').forEach(b => b.onclick = async () => { await send({ type: 'alerts.remove', id: b.closest('.watch').dataset.id }); renderAlerts(); });
    $('#feedEmpty').hidden = feed.length > 0;
    $('#feedTable tbody').innerHTML = feed.slice(0, 300).map((j, i) => `<tr data-i="${i}"><td class="q"><a href="${esc(j.url)}" target="_blank" rel="noopener">${esc(j.title)}</a>${j.isNew && !j.read ? '<span class="new">NEW</span>' : ''}</td><td>${esc(j.company)}</td><td class="d">${esc(j.location)}</td><td class="d">${fmt(j.foundAt)}</td><td><button class="btn small trk">Save</button></td></tr>`).join('');
    $('#feedTable tbody').querySelectorAll('.trk').forEach(b => b.onclick = async () => { const j = feed[+b.closest('tr').dataset.i]; await send({ type: 'tracker.save', item: { company: j.company, title: j.title, url: j.url, location: j.location, status: 'Saved', source: 'alert', deadline: j.deadline || null } }); b.textContent = '✓ Saved'; b.disabled = true; });
    const n = feed.filter(j => j.isNew && !j.read).length; $('#alertCount').hidden = !n; $('#alertCount').textContent = n;
  }
  $('#addWatch').onclick = async () => {
    const url = $('#watchUrl').value.trim(); if (!url) return;
    $('#addWatch').disabled = true; const r = await send({ type: 'alerts.add', url }); $('#addWatch').disabled = false;
    if (!r.ok) { toast(r.error, true); return; }
    $('#watchUrl').value = ''; toast(r.result.lastError ? 'Added, but the board could not be read: ' + r.result.lastError : `Watching ${r.result.name}`, !!r.result.lastError); renderAlerts();
  };
  $('#checkNow').onclick = async () => { $('#checkNow').disabled = true; const r = await send({ type: 'alerts.check' }); $('#checkNow').disabled = false; toast(r.ok ? `${r.result.found} new matching opening${r.result.found === 1 ? '' : 's'}` : r.error, !r.ok); renderAlerts(); };
  $('#markRead').onclick = async () => { await send({ type: 'alerts.markRead' }); renderAlerts(); };
  async function saveAlertCfg() {
    const { settings = {} } = await chrome.storage.local.get('settings');
    settings.alerts = { ...(settings.alerts || {}), include: $('#aInclude').value, exclude: $('#aExclude').value, intervalHours: Number($('#aInterval').value), enabled: $('#aEnabled').checked, notify: $('#aNotify').checked }; settings.deadlineNotify = $('#aDeadline').checked;
    await chrome.storage.local.set({ settings }); await send({ type: 'alerts.reschedule' }); toast('Alert settings saved');
  }
  ['#aInclude', '#aExclude', '#aInterval', '#aEnabled', '#aNotify', '#aDeadline'].forEach(s => { $(s).onchange = saveAlertCfg; });

  async function addBanks(btn) { btn.disabled = true; toast('Adding investment banks…'); const r = await send({ type: 'jobs.starter', kind: 'banking' }); btn.disabled = false; toast(r.ok ? `Watching ${r.result.added.length} banks${r.result.failed && r.result.failed.length ? ` (${r.result.failed.length} could not be read yet)` : ''}` : r.error, !r.ok); renderAlerts(); renderJobs(); }
  $('#packBank').onclick = () => addBanks($('#packBank'));
  $('#packBank2').onclick = () => addBanks($('#packBank2'));
  $('#packFin').onclick = async () => { $('#packFin').disabled = true; toast('Adding finance & trading boards…'); const r = await send({ type: 'jobs.starter', kind: 'finance' }); $('#packFin').disabled = false; toast(r.ok ? `Watching ${r.result.added.length} boards` : r.error, !r.ok); renderAlerts(); };
  $('#packTech').onclick = async () => { $('#packTech').disabled = true; toast('Adding tech boards…'); const r = await send({ type: 'jobs.starter', kind: 'tech' }); $('#packTech').disabled = false; toast(r.ok ? `Watching ${r.result.added.length} boards` : r.error, !r.ok); renderAlerts(); };

  // ---------------------------------------------------------------- job matches (Simplify-style job board with dealbreaker filters)
  const JB = globalThis.APJobs;
  let jobsShown = 60, jobsLoading = false;
  async function jobFilters() { const { settings = {} } = await chrome.storage.local.get('settings'); return { ...JB.DEFAULT_FILTERS, ...(settings.jobFilters || {}) }; }
  async function setJobFilters(patch) { const { settings = {} } = await chrome.storage.local.get('settings'); settings.jobFilters = { ...JB.DEFAULT_FILTERS, ...(settings.jobFilters || {}), ...patch }; await chrome.storage.local.set({ settings }); jobsShown = 60; renderJobs(); }
  const TERMS = ['Summer 2028', 'Fall 2027', 'Spring 2028', 'Winter 2028', 'Summer 2027'];
  const KINDS = [['internship', 'Internships'], ['program', 'Short programs (discovery, insight, explore…)']];
  async function renderJobs() {
    const st = await chrome.storage.local.get(['jobsCache', 'alertFeed', 'tracker', 'profiles', 'settings']);
    const f = await jobFilters();
    const mode = ((st.settings || {}).jobsMode) || ((st.settings || {}).mode) || 'tech';
    $('#jobsMode').textContent = mode === 'finance' ? 'Finance' : 'Tech'; $('#jobsMode2').textContent = `Rank for ${mode === 'finance' ? 'Tech' : 'Finance'}`;
    $('#fQ').value = f.q; $('#fLoc').value = f.location; $('#fSort').value = f.sort; $('#fNoSponsor').checked = !!f.hideNoSponsor; $('#fSponsorOnly').checked = !!f.sponsorOnly; $('#fRemote').checked = !!f.remoteOnly; $('#fUS').checked = f.usOnly !== false; $('#fDays').value = String(f.days || 0); $('#fBachelor').checked = f.degree === "Bachelor's";
    $('#fCats').innerHTML = '<span class="muted" style="font-size:12px;align-self:center">Categories</span>' + JB.CATS.map(c => `<button class="fchip ${f.categories.includes(c) ? 'on' : ''}" data-c="${c}">${c}</button>`).join('');
    $('#fTerms').innerHTML = '<span class="muted" style="font-size:12px;align-self:center">Term</span>' + TERMS.map(t => `<button class="fchip ${f.terms.includes(t) ? 'on' : ''}" data-t="${t}">${t}</button>`).join('');
    $('#fCats').querySelectorAll('[data-c]').forEach(b => b.onclick = () => { const c = b.dataset.c; setJobFilters({ categories: f.categories.includes(c) ? f.categories.filter(x => x !== c) : f.categories.concat(c) }); });
    $('#fTerms').querySelectorAll('[data-t]').forEach(b => b.onclick = () => { const t = b.dataset.t; setJobFilters({ terms: f.terms.includes(t) ? f.terms.filter(x => x !== t) : f.terms.concat(t) }); });
    // Type: internships, or the short programs (discovery / insight days and weeks, launchpads, coffee chats…) on their own
    const kinds = f.kinds || [];
    $('#fKinds').innerHTML = '<span class="muted" style="font-size:12px;align-self:center">Type</span>' + KINDS.map(([k, l]) => `<button class="fchip ${kinds.includes(k) ? 'on' : ''}" data-k="${k}">${l}</button>`).join('');
    $('#fKinds').querySelectorAll('[data-k]').forEach(b => b.onclick = () => { const k = b.dataset.k; setJobFilters({ kinds: kinds.includes(k) ? kinds.filter(x => x !== k) : kinds.concat(k) }); });
    const cache = st.jobsCache;
    if (!cache && !jobsLoading) { jobsLoading = true; $('#jobsInfo').textContent = 'Downloading the internship list…'; const r = await send({ type: 'jobs.refresh' }); jobsLoading = false; if (!r.ok) { $('#jobsInfo').textContent = 'Could not download the list: ' + r.error; } return renderJobs(); }
    const all = JB.fromSimplify([]).concat((cache && cache.items) || [], JB.fromFeed(st.alertFeed || []));
    { // investment banking: banks' programs come from their own career sites — offer to watch them
      const { watches = [] } = await chrome.storage.local.get('watches');
      const bank = (JB.STARTER.banking || []).map(x => x.url), watched = bank.filter(u => watches.some(w => w.url === u)).length;
      $('#ibCard').hidden = !(mode === 'finance' || f.categories.includes('Banking')) || watched >= bank.length;
      if (watched && watched < bank.length) $('#ibText').textContent = `You watch ${watched} of ${bank.length} banks’ career sites. Add the rest and their summer analyst programs appear here (Banking).`;
    }
    const profiles = st.profiles || {};
    const ctx = { tracked: new Set((st.tracker || []).map(i => i.key)), trackedIdx: JB.trackedIndex(st.tracker || []), mode, profile: U.mergeProfile(profiles, mode) };
    const list = JB.filterAndRank(all, f, ctx);
    const newIds = new Set((cache && cache.newIds) || []);
    $('#jobsInfo').textContent = `${list.length} of ${all.length} roles · list updated ${cache ? rel(cache.fetchedAt) : 'never'}`;
    $('#jobsEmpty').hidden = list.length > 0;
    $('#jobsMoreRow').hidden = list.length <= jobsShown;
    const ago = t => { if (!t) return ''; const d = Math.floor((Date.now() - t) / 864e5); return d <= 0 ? 'today' : d === 1 ? '1 day' : d < 30 ? d + ' days' : Math.floor(d / 30) + ' mo'; };
    $('#jobsTable tbody').innerHTML = list.slice(0, jobsShown).map((j, i) => `<tr data-i="${i}"><td class="q">${esc(j.company)}</td>
      <td><a href="${esc(j.url)}" target="_blank" rel="noopener">${esc(j.title)}</a>${newIds.has(j.id) ? '<span class="new">NEW</span>' : ''}<br><span class="pill">${esc(j.category)}</span>${JB.isProgram(j) ? '<span class="pill ok" style="margin-left:4px">Short program</span>' : ''}${/offers sponsorship/i.test(j.sponsorship) ? '<span class="spons yes">Sponsors visas</span>' : /does not offer/i.test(j.sponsorship) ? '<span class="spons no">No sponsorship</span>' : /citizenship/i.test(j.sponsorship) ? '<span class="spons no">U.S. citizens only</span>' : ''}${j.source === 'board' ? '<span class="pill fin">watched</span>' : ''}${j.deadline ? dueHtml({ status: 'Saved', deadline: j.deadline, deadlineText: 'Posting end date on the career site' }) : ''}</td>
      <td class="d">${esc(j.locations.slice(0, 3).join(' · '))}${j.locations.length > 3 ? ` +${j.locations.length - 3}` : ''}</td><td class="d">${ago(j.posted)}</td>
      <td style="white-space:nowrap"><a class="btn small" href="${esc(j.url)}" target="_blank" rel="noopener">Apply</a> <button class="btn small sv">Save</button> <button class="btn small ap" title="I already applied to this one — log it and hide it">Applied</button></td></tr>`).join('');
    const shown = list.slice(0, jobsShown);
    $('#jobsTable tbody').querySelectorAll('.sv').forEach(b => b.onclick = async () => { const j = shown[+b.closest('tr').dataset.i]; await send({ type: 'tracker.save', item: { company: j.company, title: j.title, url: j.url, location: j.locations.join(' · '), status: 'Saved', source: 'jobs', mode, deadline: j.deadline || null } }); b.textContent = '✓ Saved'; b.disabled = true; });
    $('#jobsTable tbody').querySelectorAll('.ap').forEach(b => b.onclick = async () => { const j = shown[+b.closest('tr').dataset.i]; await send({ type: 'tracker.save', item: { company: j.company, title: j.title, url: j.url, location: j.locations.join(' · '), status: 'Applied', source: 'jobs', mode, force: true } }); b.textContent = '✓ Applied'; b.disabled = true; toast(`${j.company} logged as Applied`); });
    const n = newIds.size; $('#jobsNew').hidden = !n; $('#jobsNew').textContent = n;
  }
  $('#jobsMore').onclick = () => { jobsShown += 60; renderJobs(); };
  $('#jobsRefresh').onclick = async () => { $('#jobsRefresh').disabled = true; const r = await send({ type: 'jobs.refresh' }); $('#jobsRefresh').disabled = false; toast(r.ok ? `${r.result.count} open roles (${r.result.fresh} new)` : r.error, !r.ok); renderJobs(); };
  $('#jobsMode2').onclick = async () => { const { settings = {} } = await chrome.storage.local.get('settings'); settings.jobsMode = (settings.jobsMode || settings.mode || 'tech') === 'finance' ? 'tech' : 'finance'; await chrome.storage.local.set({ settings }); renderJobs(); };
  let qT; $('#fQ').oninput = () => { clearTimeout(qT); qT = setTimeout(() => setJobFilters({ q: $('#fQ').value.trim() }), 300); };
  $('#fLoc').onchange = () => setJobFilters({ location: $('#fLoc').value.trim() });
  $('#fSort').onchange = () => setJobFilters({ sort: $('#fSort').value });
  $('#fNoSponsor').onchange = () => setJobFilters({ hideNoSponsor: $('#fNoSponsor').checked });
  $('#fSponsorOnly').onchange = () => setJobFilters({ sponsorOnly: $('#fSponsorOnly').checked });
  $('#fRemote').onchange = () => setJobFilters({ remoteOnly: $('#fRemote').checked });
  $('#fUS').onchange = () => setJobFilters({ usOnly: $('#fUS').checked });
  $('#fDays').onchange = () => setJobFilters({ days: Number($('#fDays').value) });
  $('#fBachelor').onchange = () => setJobFilters({ degree: $('#fBachelor').checked ? "Bachelor's" : '' });

  // ---------------------------------------------------------------- AI & tracking settings
  async function loadAi() {
    const { settings = {} } = await chrome.storage.local.get('settings');
    const st = Object.assign({ tone: 'natural', length: 'balanced', emphasize: '', avoid: '' }, settings.aiStyle || {});
    $('#sTone').value = st.tone; $('#sLength').value = st.length; $('#sEmph').value = st.emphasize; $('#sAvoid').value = st.avoid; $('#sAutoTrack').checked = settings.autoTrack !== false;
    $('#sContinuous').checked = settings.continuousFill !== false;
    const off = new Set(settings.fieldsOff || []);
    $('#fieldToggles').innerHTML = FIELD_LABELS.map(([k, l]) => `<button class="fchip ${off.has(k) ? '' : 'on'}" data-k="${k}">${off.has(k) ? '' : '✓ '}${l}</button>`).join('');
    $('#fieldToggles').querySelectorAll('[data-k]').forEach(b => b.onclick = async () => { const { settings: st2 = {} } = await chrome.storage.local.get('settings'); const o = new Set(st2.fieldsOff || []); if (o.has(b.dataset.k)) o.delete(b.dataset.k); else o.add(b.dataset.k); st2.fieldsOff = [...o]; await chrome.storage.local.set({ settings: st2 }); toast('Saved'); loadAi(); });
  }
  const FIELD_LABELS = [['resume', 'Resume upload'], ['coverLetter', 'Cover letter'], ['transcript', 'Transcript'], ['linkedin', 'LinkedIn'], ['phone', 'Phone'], ['location', 'Location & address'], ['education', 'Education'], ['experience', 'Current job'], ['workAuth', 'Work authorization'], ['eeo', 'Demographics / EEO'], ['salary', 'Salary']];
  async function saveAi() {
    const { settings = {} } = await chrome.storage.local.get('settings');
    settings.aiStyle = { tone: $('#sTone').value, length: $('#sLength').value, emphasize: $('#sEmph').value.trim(), avoid: $('#sAvoid').value.trim() };
    settings.autoTrack = $('#sAutoTrack').checked;
    settings.continuousFill = $('#sContinuous').checked;
    await chrome.storage.local.set({ settings }); toast('Saved');
  }
  ['#sTone', '#sLength', '#sEmph', '#sAvoid', '#sAutoTrack', '#sContinuous'].forEach(s => { $(s).onchange = saveAi; });

  chrome.storage.onChanged.addListener((ch, area) => {
    if (area !== 'local') return;
    const id = (location.hash.slice(1) || 'applications').split('/')[0];
    if (ch.tracker && id === 'applications') renderApps();
    if ((ch.alertFeed || ch.watches) && id === 'alerts') renderAlerts();
    if (ch.resumeVersions && id === 'resumes' && !document.activeElement.matches('textarea')) renderVersions();
    if ((ch.jobsCache || ch.alertFeed) && id === 'jobs') renderJobs();
    if (ch.brain && id === 'brain' && !document.activeElement.matches('textarea,input')) renderBrain();
  });
  send({ type: 'brain.stats' }).then(r => { if (r.ok && r.result.items) { $('#brainCount').hidden = false; $('#brainCount').textContent = r.result.items; } });
  loadAi(); show();
  chrome.storage.local.get('alertFeed').then(({ alertFeed = [] }) => { const n = alertFeed.filter(j => j.isNew && !j.read).length; $('#alertCount').hidden = !n; $('#alertCount').textContent = n; });
})();
