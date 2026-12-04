/* ApplyPilot options page (ES module). Classic libs (APUtil, APMapper, APPrompts, APResume, APStandard)
   are loaded before this script via plain <script> tags. */
import { extractPdfText } from '../lib/pdfText.js';
import { readResumeFile, ACCEPT as RESUME_ACCEPT } from '../lib/resumeFile.js';

const U = globalThis.APUtil, P = globalThis.APPrompts, R = globalThis.APResume, S = globalThis.APStandard;
const $ = s => document.querySelector(s);
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const store = keys => new Promise(res => chrome.storage.local.get(keys, res));
const put = obj => new Promise(res => chrome.storage.local.set(obj, res));
const send = msg => new Promise(res => chrome.runtime.sendMessage(msg, r => res(r || { ok: false, error: chrome.runtime.lastError && chrome.runtime.lastError.message })));

const DEFAULT_SETTINGS = { panelEnabled: true, basicForms: true, connection: 'claudeai', apiKey: '', essayModel: 'claude-opus-5-5', fastModel: 'claude-sonnet-5-5', learnFromEdits: true, aiMapping: true, overwrite: false, mode: 'tech' };
const data = { settings: null, profiles: null, samples: [], learned: {}, overrides: {} };
const lastImport = {};   // mode (or 'profile') -> status line shown under the resume box
const lastDiff = {};     // the same -> the "what changed / what differs" box, kept across re-renders

let toastTimer = null;
function toast(msg, err) { const t = $('#toast'); t.textContent = msg; t.classList.toggle('err', !!err); t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, err ? 5000 : 2200); }

// ---- saving: write only what THIS page changed, merged into what is stored now. Other parts of ApplyPilot write the
// same keys while this page is open (the card's mode switch and position, skills learned from your edits, answers
// learned on application pages); writing the page's whole copy back used to undo those.
const FIELD = { settings: 'settings', profiles: 'profiles', samples: 'samples', learned: 'learned', standardOverrides: 'overrides' };
const STORE_KEY = { settings: 'settings', profiles: 'profiles', samples: 'samples', learned: 'learned', overrides: 'standardOverrides', standardOverrides: 'standardOverrides' };
const clone = x => (x == null ? x : JSON.parse(JSON.stringify(x)));
const base = {};                                         // storage key -> what this page last loaded or saved
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const norm = (sk, v) => (sk === 'settings' ? { ...DEFAULT_SETTINGS, ...(v || {}) } : v);   // settings are held with defaults filled in
function diffMap(mine, was) { const set = {}, del = []; for (const k of Object.keys(mine || {})) if (!same(mine[k], (was || {})[k])) set[k] = mine[k]; for (const k of Object.keys(was || {})) if (!(k in (mine || {}))) del.push(k); return { set, del }; }
function applyMap(cur, d) { const out = { ...(cur || {}) }; Object.assign(out, d.set); for (const k of d.del) delete out[k]; return out; }
const PROFILE_SECS = ['common', 'tech', 'finance'];
function mergeInto(sk, cur) {                             // stored value + this page's edits
  const f = FIELD[sk];
  if (sk === 'profiles') { const out = { ...(cur || {}) }; for (const sec of PROFILE_SECS) out[sec] = applyMap((cur || {})[sec], diffMap((data.profiles || {})[sec], (base.profiles || {})[sec])); return out; }
  if (sk === 'samples') return same(data.samples, base.samples) ? (cur || []) : data.samples;
  return applyMap(cur, diffMap(data[f], base[sk]));
}
// The form's inputs keep the objects they were drawn from (a profile section, an experience, a learned answer). What is
// stored is therefore copied INTO those objects, never swapped for a fresh copy: a swapped-in copy left every input
// writing to an orphan — after the first save on this page, later edits said "Saved ✓" and were lost.
const isObj = x => !!x && typeof x === 'object' && !Array.isArray(x);
function syncInto(dst, src) {
  if (Array.isArray(dst) && Array.isArray(src)) { for (let i = 0; i < src.length; i++) dst[i] = i < dst.length ? syncInto(dst[i], src[i]) : src[i]; dst.length = src.length; return dst; }
  if (isObj(dst) && isObj(src)) { for (const k of Object.keys(dst)) if (!(k in src)) delete dst[k]; for (const k of Object.keys(src)) dst[k] = syncInto(dst[k], src[k]); return dst; }
  return src;
}
// stored value `nv` + the edits made on this page since `was` (what the page held when the write began) → into the live objects
function foldIn(sk, nv, was) {
  const f = FIELD[sk]; nv = clone(norm(sk, nv));
  if (sk === 'profiles') { const out = { ...(nv || {}) }; for (const sec of PROFILE_SECS) out[sec] = applyMap((nv || {})[sec], diffMap((data.profiles || {})[sec], (was || {})[sec])); data.profiles = syncInto(data.profiles, out); }
  else if (sk === 'samples') { if (same(data.samples, was)) data.samples = syncInto(data.samples, nv || []); }
  else data[f] = syncInto(data[f], applyMap(nv, diffMap(data[f], was)));
}
async function mergeWrite(storeKeys) {
  const cur = await store(storeKeys);
  const obj = {}, was = {};
  for (const sk of storeKeys) { obj[sk] = mergeInto(sk, cur[sk]); was[sk] = clone(data[FIELD[sk]]); }
  await put(obj);
  // (anything typed while that was being written stays in the form and goes out with the next save)
  for (const sk of storeKeys) { foldIn(sk, obj[sk], was[sk]); base[sk] = clone(norm(sk, obj[sk])); }
}
let saveTimer = null; const pendingSave = new Set();
function save(keys) {
  for (const k of keys) pendingSave.add(STORE_KEY[k] || k);   // several sections edited within 300 ms: all of them are saved
  clearTimeout(saveTimer);
  $('#saveState').textContent = 'Saving…';
  saveTimer = setTimeout(async () => {
    const keysNow = [...pendingSave]; pendingSave.clear();
    try { await mergeWrite(keysNow); $('#saveState').textContent = 'Saved ✓'; }
    catch (e) { $('#saveState').textContent = 'Could not save: ' + e.message; toast('Could not save: ' + e.message, true); }   // (on a phone the note is hidden)
  }, 300);
}
// changes made elsewhere while this page is open: fold them in (keeping this page's unsaved edits) and refresh the view
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !data.settings) return;
  for (const [sk, ch] of Object.entries(changes)) {
    if (!(sk in FIELD) || same(norm(sk, ch.newValue), base[sk])) continue;   // our own write
    const nv = clone(ch.newValue);
    foldIn(sk, nv, base[sk]);                              // the new stored value, plus this page's unsaved edits, into the live objects
    base[sk] = clone(norm(sk, nv));
    const quiet = id => { const sec = document.getElementById(id); return !(sec && sec.contains(document.activeElement)); };
    try {
      if (sk === 'settings' && quiet('claude') && quiet('autopilot')) renderSettings();
      if (sk === 'profiles' && quiet('profile') && quiet('resumes')) { renderProfile(); renderModes(); }
      if (sk === 'learned' && quiet('learned')) renderLearned();
      if (sk === 'standardOverrides' && quiet('standard')) renderStandard();
      if (sk === 'samples' && quiet('samples')) renderSamples();
    } catch (e) { /* the next full render catches up */ }
  }
});

// ------------------------------------------------------------------ navigation
function showSection(id) {
  const sec = document.getElementById(id);
  if (!sec || !sec.classList.contains('sec')) id = 'start';             // an old or mistyped link (#backup …): the start page, not a blank one
  document.querySelectorAll('.sec').forEach(s => s.classList.toggle('active', s.id === id));
  document.querySelectorAll('nav a').forEach(a => a.classList.toggle('active', a.getAttribute('href') === '#' + id));
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', () => showSection(location.hash.slice(1) || 'start'));

// ------------------------------------------------------------------ Claude connection
function renderSettings() {
  const s = data.settings;
  document.querySelectorAll('input[name="connection"]').forEach(r => { r.checked = r.value === s.connection; r.onchange = () => { if (r.value === 'claudecode') ccAllow();   /* (asked inside the click: Chrome wants a user gesture) */ s.connection = r.value; save(['settings']); renderSettings(); }; });
  renderClaudeCode();
  $('#apiCard').style.opacity = s.connection === 'api' ? 1 : .6;
  $('#apiKey').value = s.apiKey || '';
  renderModelPickers();
  $('#ollamaUrl').value = s.ollamaUrl || 'http://localhost:11434'; $('#ollamaBackup').checked = !!s.ollamaBackup;
  if (s.ollamaModel && ![...$('#ollamaModel').options].some(o => o.value === s.ollamaModel)) { const o = document.createElement('option'); o.value = o.textContent = s.ollamaModel; $('#ollamaModel').appendChild(o); }
  $('#ollamaModel').value = s.ollamaModel || '';
  // how the local model should write: the built-in guide (lib/voice.js) until you change it
  $('#ollamaVoiceOn').checked = s.ollamaVoiceOn !== false;
  $('#autoEssays').checked = s.autoEssays !== false;
  if (document.activeElement !== $('#ollamaVoice')) $('#ollamaVoice').value = s.ollamaVoice || globalThis.APVoice.GUIDE;
  $('#apiCard').style.opacity = (s.connection === 'api' || s.connection === 'local' || s.connection === 'claudecode') ? 1 : .6;
  $('#modelHint').textContent = s.connection === 'claudecode' ? 'Claude Code gets the same family (Opus, Sonnet or Haiku) from your plan; if your plan has no Opus there, Sonnet answers instead.' : 'The lists show the recommended models first, then every model your key can use.';
  const gw = /^vck_/.test(s.apiKey || ''); $('#gatewayRow').hidden = !gw; $('#gatewayModel').value = s.gatewayModel || 'google/gemini-2.5-flash';
  document.querySelectorAll('#apiCard .model-pick, #modelHint').forEach(n => { n.hidden = gw; });   // a Vercel key uses the gateway model
  if (!keyModels && !modelsAsked && s.connection === 'api' && s.apiKey && !gw) { modelsAsked = true; setTimeout(() => loadKeyModels(false), 0); }   // the models your key can use (cached 12 h)
  renderAiUsage();
  $('#panelEnabled').checked = s.panelEnabled !== false;
  $('#basicForms').checked = s.basicForms !== false;
  $('#autoCloseSubmitted').checked = s.autoCloseSubmitted !== false;
  chrome.storage.local.get('panelDismissed', d => { const l = (d.panelDismissed || []).filter(x => x && typeof x === 'object' && (!x.until || x.until > Date.now())).map(x => x.key); $('#hiddenSites').textContent = l.length ? 'Hidden on: ' + l.join(', ') : 'Not hidden on any site.'; $('#resetHidden').hidden = !l.length; });
  $('#aiMapping').checked = !!s.aiMapping; $('#learnFromEdits').checked = s.learnFromEdits !== false; $('#overwrite').checked = !!s.overwrite;
}
$('#apiKey').oninput = e => { data.settings.apiKey = e.target.value.trim(); if (data.settings.apiKey && data.settings.connection !== 'api') data.settings.connection = 'api'; const gw = /^vck_/.test(data.settings.apiKey); $('#gatewayRow').hidden = !gw; document.querySelectorAll('#apiCard .model-pick, #modelHint').forEach(n => { n.hidden = gw; }); save(['settings']); };
$('#apiKey').onchange = () => { keyModels = null; renderModelPickers(); setTimeout(() => loadKeyModels(false), 600); };   // a new key: list the models it can use (after the save)
$('#ollamaUrl').onchange = e => { data.settings.ollamaUrl = e.target.value.trim() || 'http://localhost:11434'; save(['settings']); };
$('#ollamaModel').onchange = e => { data.settings.ollamaModel = e.target.value; save(['settings']); };
$('#ollamaBackup').onchange = e => { data.settings.ollamaBackup = e.target.checked; save(['settings']); };
$('#ollamaVoiceOn').onchange = e => { data.settings.ollamaVoiceOn = e.target.checked; save(['settings']); };
$('#autoEssays').onchange = e => { data.settings.autoEssays = e.target.checked; save(['settings']); };
$('#autoEssaysClaudeCode').onchange = e => { data.settings.autoEssaysClaudeCode = e.target.checked; save(['settings']); };
$('#ollamaVoice').onchange = e => {                      // the built-in text is stored as "" so a later, better guide reaches you
  const v = e.target.value.trim();
  data.settings.ollamaVoice = !v || v === globalThis.APVoice.GUIDE.trim() ? '' : v;
  if (!v) e.target.value = globalThis.APVoice.GUIDE;
  save(['settings']); $('#ollamaVoiceSaved').textContent = data.settings.ollamaVoice ? '· your own version is saved' : '· using the built-in guide';
};
$('#ollamaVoiceReset').onclick = e => { e.preventDefault(); data.settings.ollamaVoice = ''; $('#ollamaVoice').value = globalThis.APVoice.GUIDE; save(['settings']); $('#ollamaVoiceSaved').textContent = '· using the built-in guide'; };
$('#ollamaDetect').onclick = () => chrome.runtime.sendMessage({ type: 'ollama.models' }, r => {
  if (!r || !r.ok) { $('#ollamaResult').textContent = (r && r.error) || 'Could not reach Ollama.'; return; }
  const sel = $('#ollamaModel'); const keep = data.settings.ollamaModel || '';
  sel.innerHTML = '<option value="">(first installed model)</option>' + r.result.map(m => `<option>${m.replace(/</g, '')}</option>`).join('');
  sel.value = keep; $('#ollamaResult').textContent = r.result.length ? `Found ${r.result.length}: ${r.result.join(', ')}` : 'Ollama is running but has no models — run: ollama pull llama3.2';
});
$('#gatewayModel').onchange = e => { data.settings.gatewayModel = e.target.value; save(['settings']); };
$('#essayModel').onchange = e => { data.settings.essayModel = e.target.value; save(['settings']); };
$('#fastModel').onchange = e => { data.settings.fastModel = e.target.value; save(['settings']); };
$('#mapModel').onchange = e => { data.settings.mapModel = e.target.value; save(['settings']); };
$('#panelEnabled').onchange = e => { data.settings.panelEnabled = e.target.checked; save(['settings']); };
$('#basicForms').onchange = e => { data.settings.basicForms = e.target.checked; save(['settings']); };
$('#autoCloseSubmitted').onchange = e => { data.settings.autoCloseSubmitted = e.target.checked; save(['settings']); };
$('#resetHidden').onclick = () => chrome.storage.local.set({ panelDismissed: [] }, renderSettings);
$('#aiMapping').onchange = e => { data.settings.aiMapping = e.target.checked; save(['settings']); };
$('#learnFromEdits').onchange = e => { data.settings.learnFromEdits = e.target.checked; save(['settings']); };
$('#overwrite').onchange = e => { data.settings.overwrite = e.target.checked; save(['settings']); };
$('#testApi').onclick = async () => {
  clearTimeout(saveTimer); pendingSave.delete('settings'); await mergeWrite(['settings']);
  $('#testResult').textContent = 'Testing…';
  const r = await send({ type: 'claude.test' });
  if (!r.ok) { $('#testResult').textContent = `Failed: ${r.error}`; renderAiUsage(); return; }
  const t = r.result, bits = [`OK — ${t.model} replied "${t.reply}" in ${((t.ms || 0) / 1000).toFixed(1)} s.`];
  if (t.fallback) bits.push(`The API failed, so your Ollama backup answered (${t.fallback}).`);
  if (t.modelNote) bits.push(t.modelNote);
  if (t.models) bits.push(`Your key can use ${t.models} models.`);
  else if (t.listError) bits.push(`(Could not list your models: ${t.listError})`);
  if (t.missing && t.missing.length) bits.push(`Not available to your key: ${t.missing.join(', ')} — pick another model above.`);
  $('#testResult').textContent = bits.join(' ');
  if (t.models) loadKeyModels(false);                    // the test just refreshed the list
  renderAiUsage();
};

// ---- Claude Code on this computer: permission, helper download, Test (background: cc.ping / cc.test)
// Chrome lets Prism talk to programs on this computer only with the optional "nativeMessaging" permission, asked for
// when you pick this connection (and again from Download or Test while it is missing).
const NATIVE = { permissions: ['nativeMessaging'] };
async function ccHasPermission() { try { return await chrome.permissions.contains(NATIVE); } catch (e) { return false; } }
function ccAllow() {
  let p;
  try { p = chrome.permissions.request(NATIVE); } catch (e) { p = Promise.reject(e); }   // first thing in the click handler: Chrome wants a user gesture
  return Promise.resolve(p).then(ok => { if (!ok) ccShow({ ok: false, state: 'no-permission', message: 'Chrome did not get your OK, so Prism cannot talk to its helper. Press Test to be asked again.' }); return !!ok; }, () => false);
}
// What each state means for the four steps: done (✓), the one to do now, or not known yet.
const CC_STEPS = { ready: ['installed', 'signed-in', 'helper', 'test'], checked: ['installed', 'helper'], 'checked-in': ['installed', 'signed-in', 'helper'], limit: ['installed', 'signed-in', 'helper'], 'not-signed-in': ['installed', 'helper'], 'no-access': ['installed', 'helper'], 'not-installed': ['helper'] };
const CC_TODO = { 'not-installed': 'installed', 'not-signed-in': 'signed-in', 'no-access': 'signed-in', 'helper-missing': 'helper', 'helper-forbidden': 'helper', 'helper-broken': 'helper', 'no-permission': 'helper' };
function ccShow(t) {
  const out = $('#ccResult'); if (!out || !t) return;
  const done = new Set(CC_STEPS[t.state] || []);
  document.querySelectorAll('#ccSteps .setup-item').forEach((li, i) => { const on = done.has(li.dataset.step); li.classList.toggle('done', on); li.classList.toggle('todo', CC_TODO[t.state] === li.dataset.step); li.querySelector('.tick').textContent = on ? '✓' : String(i + 1); });
  if (t.ok) out.textContent = `Ready. Claude Code${t.version ? ' ' + t.version : ''} answered in ${((t.ms || 0) / 1000).toFixed(1)} s. Essays, cover letters and resume reading now go through your Claude plan.${t.modelNote ? ' ' + t.modelNote : ''}`;
  else out.textContent = t.message || 'Claude Code could not answer.';
  out.style.color = t.ok || /^checked/.test(t.state) ? '' : 'var(--danger)';
}
let ccAsked = false;   // the quiet check when this page opens: once
function renderClaudeCode() {
  const s = data.settings, on = s.connection === 'claudecode';
  $('#ccCard').hidden = !on;
  $('#autoEssaysCCRow').hidden = !on;
  $('#autoEssaysClaudeCode').checked = s.autoEssaysClaudeCode === true;
  $('#ccExtId').textContent = chrome.runtime.id;
  if (on && !ccAsked) { ccAsked = true; send({ type: 'cc.ping' }).then(r => { if (r.ok && r.result && $('#ccResult').dataset.tested !== '1') { const t = r.result; if (t.ok) ccShow({ ...t, ok: false, state: t.signedIn ? 'checked-in' : 'checked', message: `The helper and Claude Code${t.version ? ' ' + t.version : ''} are installed${t.signedIn ? ' and signed in' : ''}. Press Test to try one tiny request.` }); else ccShow(t); } }); }
}
$('#ccTest').onclick = async () => {
  const allowed = (await ccHasPermission()) || (await ccAllow());
  if (!allowed) return;
  clearTimeout(saveTimer); pendingSave.delete('settings'); await mergeWrite(['settings']);
  const out = $('#ccResult'); out.dataset.tested = '1'; out.style.color = ''; out.textContent = 'Testing… (Claude Code takes a few seconds to start)';
  $('#ccTest').disabled = true;
  try { const r = await send({ type: 'cc.test' }); ccShow(r.ok ? r.result : { ok: false, state: 'failed', message: r.error }); }
  finally { $('#ccTest').disabled = false; renderAiUsage(); }
};
// The helper's installer (bridge/prism-claude-setup.cmd, one self-contained file), with this copy's extension id filled
// in: the helper then answers this copy of Prism and nothing else.
$('#ccDownload').onclick = async () => {
  ccHasPermission().then(ok => { if (!ok) ccAllow(); });
  const note = $('#ccDlResult'); note.textContent = 'Preparing…';
  try {
    const res = await fetch(chrome.runtime.getURL('bridge/prism-claude-setup.cmd'));
    if (!res.ok) throw new Error('the installer is missing from this copy of Prism');
    const text = (await res.text()).replace('{{PRISM_EXTENSION_ID}}', chrome.runtime.id);
    if (!text.includes(chrome.runtime.id)) throw new Error('the installer has no place for the extension id');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'application/octet-stream' })); a.download = 'Prism-Claude-Setup.cmd';
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    note.textContent = 'Saved as Prism-Claude-Setup.cmd in your Downloads folder. Run it once, then press Test.';
  } catch (e) { note.textContent = 'Could not prepare the helper: ' + String((e && e.message) || e).slice(0, 120); }
};

// ---- model pickers: the recommended models first, then every model your key can use (Models API, newest first)
const MODEL_CHOICES = {
  essayModel: [['claude-opus-5-5', 'Claude Opus 5.5 — recommended'], ['claude-fable-5-2', 'Claude Fable 5.2 — most capable, twice the price'], ['claude-sonnet-5-5', 'Claude Sonnet 5.5 — faster, half the price']],
  mapModel: [['claude-haiku-5-5', 'Claude Haiku 5.5 — recommended: fastest, cheapest'], ['claude-sonnet-5-5', 'Claude Sonnet 5.5'], ['claude-opus-5-5', 'Claude Opus 5.5']],
  fastModel: [['claude-sonnet-5-5', 'Claude Sonnet 5.5 — recommended'], ['claude-haiku-5-5', 'Claude Haiku 5.5 — cheapest'], ['claude-opus-5-5', 'Claude Opus 5.5']]
};
let keyModels = null, modelsAsked = false;   // [{ id, name }] the models your key can use, or null when not known
function renderModelPickers() {
  const s = data.settings || {};
  const have = keyModels && keyModels.length ? new Set(keyModels.map(m => m.id)) : null;
  for (const [key, choices] of Object.entries(MODEL_CHOICES)) {
    const sel = document.getElementById(key); if (!sel) continue;
    const cur = s[key] || (key === 'mapModel' && s.fastModel && s.fastModel !== 'claude-sonnet-5-5' ? s.fastModel : choices[0][0]);
    sel.textContent = '';
    const add = (parent, value, label) => { const o = document.createElement('option'); o.value = value; o.textContent = label; parent.appendChild(o); };
    for (const [id, label] of choices) if (!have || have.has(id)) add(sel, id, label);
    if (have) {
      const g = document.createElement('optgroup'); g.label = 'All models your key can use';
      for (const m of keyModels) if (!choices.some(([id]) => id === m.id)) add(g, m.id, m.name && m.name !== m.id ? `${m.name} (${m.id})` : m.id);
      if (g.children.length) sel.appendChild(g);
    }
    if (cur && ![...sel.options].some(o => o.value === cur)) add(sel, cur, have ? `${cur} — not available to your key` : cur);   // an older choice stays visible
    sel.value = cur;
  }
}
async function loadKeyModels(force) {
  const s = data.settings || {};
  if (s.connection !== 'api' || !s.apiKey || /^vck_/.test(s.apiKey)) return;
  const r = await send({ type: 'claude.models', force: !!force });
  const list = r.ok && r.result && Array.isArray(r.result.list) ? r.result.list : [];
  keyModels = list.length ? list : null;
  if (!document.getElementById('claude').contains(document.activeElement) || document.activeElement === $('#testApi')) renderModelPickers();
}

// ---- usage this month and the last request's outcome (kept by the background worker)
const fmtTok = n => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1000 ? Math.round(n / 1000) + 'k' : String(n || 0));
const fmtUsd = x => (x == null ? '' : x > 0 && x < 0.01 ? 'under $0.01' : '$' + x.toFixed(2));
const ago = t => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
async function renderAiUsage() {
  if (!document.getElementById('aiUsage')) return;
  const r = await send({ type: 'ai.usage' }); if (!r.ok || !r.result) return;
  const m = r.result.month, last = r.result.last;
  $('#aiUsageTitle').textContent = m.label || 'This month';
  const unbilled = m.models.length && m.models.every(x => x.provider === 'ollama' || x.provider === 'claudecode');   // your local model and your Claude plan: no API bill
  $('#aiUsage').textContent = m.calls
    ? `${m.calls} AI request${m.calls === 1 ? '' : 's'} · ${fmtTok(m.input + m.cacheRead + m.cacheWrite)} tokens in${m.cacheRead ? ` (${fmtTok(m.cacheRead)} from cache)` : ''}, ${fmtTok(m.output)} out · ${unbilled ? 'no API cost' : `about ${fmtUsd(m.cost)}`}${m.unpriced ? ` + ${m.unpriced} not priced` : ''}`
    : 'No AI requests yet this month.';
  $('#aiUsageModels').textContent = m.models.length > 1 || (m.models[0] && m.models[0].provider !== 'anthropic') ? m.models.map(x => `${x.id}: ${x.calls} · ${x.provider === 'ollama' ? 'free (local)' : x.provider === 'claudecode' ? 'your Claude plan' : x.unpriced ? 'not priced' : fmtUsd(x.cost)}`).join('  ·  ') : '';
  $('#aiUsageReset').hidden = !m.calls;
  $('#aiLast').textContent = !last ? '' : last.ok ? `Last request: ${last.model} answered ${ago(last.at)}${last.ms ? ` in ${(last.ms / 1000).toFixed(1)} s` : ''}${last.note ? ` — ${last.note}` : ''}.` : `Last request failed ${ago(last.at)}: ${last.error}`;
  $('#aiLast').style.color = last && !last.ok ? 'var(--danger)' : '';
}
$('#aiUsageReset').onclick = async () => { if (!confirm('Reset the usage counts for this month?')) return; await send({ type: 'ai.usageReset' }); renderAiUsage(); };
let usageTimer = null;
chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && (ch.aiUsage || ch.aiStatus)) { clearTimeout(usageTimer); usageTimer = setTimeout(renderAiUsage, 300); } });

// ------------------------------------------------------------------ Profile form
const YN = [['', '—'], ['yes', 'Yes'], ['no', 'No']];
const PROFILE_SPEC = [
  { h: 'Identity', f: [
    { k: 'salutation', l: 'Salutation', t: 'select', o: [['', '—'], ['Mr.', 'Mr.'], ['Ms.', 'Ms.'], ['Mx.', 'Mx.'], ['Dr.', 'Dr.']] },
    { k: 'firstName', l: 'First name' }, { k: 'middleName', l: 'Middle name' }, { k: 'lastName', l: 'Last name' },
    { k: 'preferredName', l: 'Preferred name' }, { k: 'pronouns', l: 'Pronouns (optional)' }, { k: 'namePronunciation', l: 'How your name is pronounced (optional)', p: 'e.g. JAY-nuh DOH' }
  ] },
  { h: 'Contact', f: [
    { k: 'email', l: 'Email' }, { k: 'personalEmail', l: 'Personal email (optional)', p: 'not a school address — for forms that ask for a non-.edu email' }, { k: 'phone', l: 'Phone' }, { k: 'phoneCountryCode', l: 'Phone country code', p: 'United States (+1)' }, { k: 'phoneType', l: 'Phone type', t: 'select', o: [['Mobile', 'Mobile'], ['Home', 'Home'], ['Work', 'Work']] },
    { k: 'linkedin', l: 'LinkedIn URL' }, { k: 'github', l: 'GitHub URL' }, { k: 'website', l: 'Website / portfolio URL' }
  ] },
  { h: 'Address', f: [
    { k: 'address1', l: 'Street address' }, { k: 'address2', l: 'Apt / unit' }, { k: 'city', l: 'City' }, { k: 'state', l: 'State / province' }, { k: 'zip', l: 'ZIP / postal code' }, { k: 'country', l: 'Country' }, { k: 'permanentAddress', l: 'Permanent (home) address, if different (optional)', p: 'street, city, country — for forms that ask for a permanent address' },
    { k: 'location', l: 'Location as one line (for "Location (City)" fields)', p: 'e.g. Chicago, Illinois, United States' }
  ] },
  { h: 'Education', f: [
    { k: 'school', l: 'University' }, { k: 'schoolAliases', l: 'Other names for your university', p: 'Used when a list lacks the name above, e.g. UC Berkeley', arr: true },
    { k: 'schoolLocation', l: 'University location' }, { k: 'highSchool', l: 'High school' },
    { k: 'highSchoolGradYear', l: 'High school graduation year', p: 'e.g. 2024' }, { k: 'highSchoolLocation', l: 'High school city, country', p: 'e.g. Austin, United States' },
    { k: 'degree', l: 'Degree', p: 'Bachelor of Arts' }, { k: 'gpa', l: 'GPA (4.0 scale)', c: true, p: 'e.g. 3.8' },
    { k: 'startMonth', l: 'Start month' }, { k: 'startYear', l: 'Start year' }, { k: 'gradMonth', l: 'Graduation month' }, { k: 'gradYear', l: 'Graduation year' },
    { k: 'classYear', l: 'Current year', t: 'select', o: [['', 'Auto (from graduation year)'], ['Freshman', 'Freshman'], ['Sophomore', 'Sophomore'], ['Junior', 'Junior'], ['Senior', 'Senior']] },
    { k: 'educationCompleted', l: 'Highest education completed (as forms phrase it)', p: 'e.g. Some College' },
    { k: 'gpaScale', l: 'GPA scale', p: '4.0' },
    { k: 'satScore', l: 'SAT total (optional)', p: 'e.g. 1480' }, { k: 'actScore', l: 'ACT composite (optional)', p: 'e.g. 33' },
    { k: '__transcript', l: 'Transcript PDF (attached to "transcript" upload fields)', t: 'file' }
  ] },
  { h: 'Work eligibility', f: [
    { k: 'workAuthorized', l: 'Legally authorized to work in the US?', t: 'select', o: YN, c: true },
    { k: 'needSponsorship', l: 'Will require visa sponsorship (now or future)?', t: 'select', o: YN, c: true },
    { k: 'usCitizen', l: 'US citizen?', t: 'select', o: YN, c: true }, { k: 'permanentResident', l: 'US permanent resident?', t: 'select', o: YN, c: true },
    { k: 'visaType', l: 'Visa / status', p: 'F-1', c: true }, { k: 'citizenship', l: 'Country of citizenship', c: true },
    { k: 'citizenshipStatus', l: 'Citizenship status wording (if a form asks)', p: 'e.g. Non-U.S. Citizen' }
  ] },
  { h: 'Preferences & availability', f: [
    { k: 'targetTerm', l: 'Internship term', p: 'Summer 2028', c: true }, { k: 'availableStart', l: 'Available start date', p: 'June 2028', c: true },
    { k: 'summerOffer', l: 'An internship you accepted for the coming summer (optional)', p: 'e.g. Northwind Labs — Software Engineering Intern, Summer 2027' },
    { k: 'preferredLocations', l: 'Preferred locations (comma separated, first = favourite)', arr: true, c: true },
    { k: 'relocate', l: 'Willing to relocate?', t: 'select', o: YN }, { k: 'remotePreference', l: 'Work arrangement preference', p: 'Hybrid' },
    { k: 'salary', l: 'Salary expectation (text fields)', p: 'Negotiable' }, { k: 'hearAbout', l: 'How did you hear about us (default)', p: 'LinkedIn', c: true },
    { k: 'yearsExperience', l: 'Years of experience', p: '1' },
    { k: 'currentlyEmployed', l: 'Currently employed?', t: 'select', o: YN }, { k: 'currentCompany', l: 'Current employer' }, { k: 'currentTitle', l: 'Current title' },
    { k: 'otherLanguages', l: 'Languages other than English (blank = "None")', c: true }, { k: 'timezone', l: 'Time zone' },
    { k: 'weeksAvailable', l: 'Weeks available (if asked)', p: '12' }, { k: 'hoursPerWeek', l: 'Hours per week (if asked)', p: '40' }
  ] },
  { h: 'Voluntary self-identification (blank = "Decline to self-identify")', f: [
    { k: 'gender', l: 'Gender', t: 'select', o: [['', 'Decline'], ['Male', 'Male'], ['Female', 'Female'], ['Non-binary', 'Non-binary']] },
    { k: 'hispanic', l: 'Hispanic or Latino?', t: 'select', o: [['', 'Decline'], ['No', 'No'], ['Yes', 'Yes']] },
    { k: 'ethnicity', l: 'Race / ethnicity', t: 'select', o: [['', 'Decline'], ['Black or African American', 'Black or African American'], ['Asian', 'Asian'], ['White', 'White'], ['Hispanic or Latino', 'Hispanic or Latino'], ['American Indian or Alaska Native', 'American Indian or Alaska Native'], ['Native Hawaiian or Other Pacific Islander', 'Native Hawaiian or Other Pacific Islander'], ['Two or More Races', 'Two or More Races']] },
    { k: 'veteran', l: 'Veteran status', t: 'select', o: [['', 'Decline'], ['I am not a protected veteran', 'I am not a protected veteran'], ['I identify as one or more of the classifications of a protected veteran', 'Protected veteran']] },
    { k: 'disability', l: 'Disability status', t: 'select', o: [['', 'Decline'], ['No, I do not have a disability', 'No, I do not have a disability'], ['Yes, I have a disability (or previously had a disability)', 'Yes, I have a disability']] },
    { k: 'firstGen', l: 'First-generation college student?', t: 'select', o: YN }
  ] },
  { h: 'Activities & certifications', f: [
    { k: 'activitiesText', l: 'Student organizations / leadership (one line)', t: 'textarea' },
    { k: 'certifications', l: 'Certifications', t: 'textarea' },
    { k: 'honors', l: 'Honors and awards (one per line)', t: 'textarea', p: "e.g. Dean's List, Fall 2026" }
  ] }
];

function renderProfile() {
  const root = $('#profileForm'); root.innerHTML = '';
  const c = data.profiles.common;
  const miss = missingNote(); if (miss) { const card = el('div', 'card missing-card'); card.appendChild(miss); root.appendChild(card); }
  for (const group of PROFILE_SPEC) {
    const card = el('div', 'card');
    card.appendChild(el('h2', '', group.h));
    const grid = el('div', 'grid2');
    for (const f of group.f) {
      const lab = el('label'); lab.textContent = f.l;
      if (f.c && !(c.fieldTimes || {})[f.k]) lab.appendChild(el('span', 'pill warn', 'check'));   // a pre-filled default you haven't edited yet
      let input;
      if (f.t === 'file') {
        const box = el('div', 'file-box'); box.style.marginBottom = '0';
        const info = el('div');
        const tf = c.transcriptFile;
        info.appendChild(el('div', 'fname', tf && tf.base64 ? tf.name : 'No transcript uploaded'));
        info.appendChild(el('div', 'fmeta', tf && tf.base64 ? `${fmtBytes(tf.base64.length * 0.75)} · used for "Transcript" upload fields` : 'Upload your unofficial transcript to answer transcript upload fields automatically.'));
        box.appendChild(info);
        const acts = el('div', 'row'); acts.style.marginTop = '0';
        const up = el('button', 'btn small', tf && tf.base64 ? 'Replace…' : 'Upload PDF…'); const fi = el('input'); fi.type = 'file'; fi.accept = 'application/pdf,.pdf'; fi.hidden = true;
        up.dataset.k = f.k;                                                 // "Get started" and the settings search jump here
        up.onclick = () => fi.click();
        fi.onchange = async () => { const file = fi.files[0]; if (!file) return; const buf = await file.arrayBuffer(); const bytes = new Uint8Array(buf); let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); c.transcriptFile = { name: file.name, type: file.type || 'application/pdf', base64: btoa(bin) }; try { const t = await extractPdfText(buf); if (t && t.trim()) { c.transcriptText = t.trim(); const g = t.match(/Cum(?:ulative)?\s*GPA[:\s]*([0-4]\.\d{1,3})/i); if (g && !c.gpa) { c.gpa = (Math.round(parseFloat(g[1]) * 100) / 100).toFixed(2); c.gpaExact = g[1]; } } } catch (e) { /* ignore */ } save(['profiles']); renderProfile(); toast('Transcript saved'); };
        acts.appendChild(up); acts.appendChild(fi);
        if (tf && tf.base64) { const rm = el('button', 'btn small danger', 'Remove'); rm.onclick = () => { delete c.transcriptFile; delete c.transcriptText; save(['profiles']); renderProfile(); }; acts.appendChild(rm); }
        box.appendChild(acts);
        lab.appendChild(box); lab.style.gridColumn = '1 / -1';
        grid.appendChild(lab); continue;
      }
      if (f.t === 'select') { input = el('select'); f.o.forEach(([v, t]) => { const o = el('option', '', t); o.value = v; input.appendChild(o); }); input.value = c[f.k] || ''; }
      else if (f.t === 'textarea') { input = el('textarea'); input.value = c[f.k] || ''; input.rows = 3; if (f.p) input.placeholder = f.p; }
      else { input = el('input'); input.value = f.arr ? (Array.isArray(c[f.k]) ? c[f.k].join(', ') : (c[f.k] || '')) : (c[f.k] || ''); if (f.p) input.placeholder = f.p; }
      input.onchange = input.oninput = () => { c[f.k] = f.arr ? input.value.split(',').map(s => s.trim()).filter(Boolean) : input.value; touch(f.k); save(['profiles']); };
      input.dataset.k = f.k;
      lab.appendChild(input);
      if (f.t === 'textarea') lab.style.gridColumn = '1 / -1';
      grid.appendChild(lab);
    }
    card.appendChild(grid);
    if (group.h === 'Education') card.appendChild(educationHistory());
    root.appendChild(card);
  }
}

// ------------------------------------------------------------------ Modes & resumes
const MODE_FIELDS = [
  { k: 'major', l: 'Major / concentration (as you want it written)' },
  { k: 'majorOptions', l: 'Major options to try in dropdowns (comma separated, in order)', arr: true },
  { k: 'headline', l: 'Headline' },
  { k: 'targetRoles', l: 'Target roles' },
  { k: 'summary', l: 'Short summary (first person)', t: 'textarea' },
  { k: 'coursework', l: 'Relevant coursework for this mode (used for "relevant coursework" fields)', t: 'textarea' },
  { k: 'interests', l: 'Interests (for "Interests" and "Hobbies" boxes; a resume\'s Interests line fills it)' },
  { k: 'coverLetter', l: 'Base cover letter — {{company}}, {{role}}, {{date}} and {{name}} are filled from the application page (blank = built-in letter). Kept for good; letters written for one job are deleted after 24 hours', t: 'textarea', dflt: m => (globalThis.APCover && globalThis.APCover.builtInFor(data.profiles.common) ? (m === 'finance' ? globalThis.APCover.FINANCE : globalThis.APCover.TECH) : '') },
  { k: 'skills', l: 'Skills (comma separated)', t: 'textarea', arr: true },
  { k: 'skillsSkip', l: 'Skills to leave off applications (learned when you remove one from a site\'s skills list; comma separated)', t: 'textarea', arr: true }
];

function fmtBytes(b) { return b > 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.round(b / 1e3) + ' KB'; }

function renderModes() {
  document.querySelectorAll('.mode-card').forEach(card => {
    const mode = card.dataset.mode;
    const p = data.profiles[mode] = data.profiles[mode] || {};
    const body = card.querySelector('.mode-body'); body.innerHTML = '';

    // resume file box
    const fb = el('div', 'file-box');
    const info = el('div');
    if (p.resumeFile && p.resumeFile.base64) {
      info.appendChild(el('div', 'fname', p.resumeFile.name));
      info.appendChild(el('div', 'fmeta', `${fmtBytes(p.resumeFile.base64.length * 0.75)} · ${fileKind(p.resumeFile)} · used for "Resume/CV" upload fields${p.resumeUpdated ? ' · updated ' + new Date(p.resumeUpdated).toLocaleDateString() : ''}`));
    } else {
      info.appendChild(el('div', 'fname', 'No resume uploaded'));
      info.appendChild(el('div', 'fmeta', 'Upload or drop your resume (PDF, Word, OpenDocument, RTF or text) to fill "Resume/CV" fields and this mode\'s profile.'));
    }
    fb.appendChild(info);
    const actions = el('div', 'row'); actions.style.marginTop = '0';
    const up = el('button', 'btn small', p.resumeFile ? 'Replace resume…' : 'Upload resume…');
    const fileInput = el('input'); fileInput.type = 'file'; fileInput.accept = RESUME_ACCEPT; fileInput.hidden = true;
    up.onclick = () => fileInput.click();
    fileInput.onchange = () => { if (fileInput.files[0]) importResume(mode, fileInput.files[0], card); fileInput.value = ''; };
    dropTarget(fb, f => importResume(mode, f, card));
    actions.appendChild(up); actions.appendChild(fileInput);
    if (p.resumeFile && p.resumeFile.base64) {
      const dl = el('button', 'btn small', 'Download'); dl.onclick = () => { const a = document.createElement('a'); a.href = `data:${p.resumeFile.type || 'application/pdf'};base64,${p.resumeFile.base64}`; a.download = p.resumeFile.name; a.click(); };
      actions.appendChild(dl);
    }
    fb.appendChild(actions);
    body.appendChild(fb);
    const status = el('div', 'hint'); status.dataset.role = 'status'; status.textContent = lastImport[mode] || ''; body.appendChild(status);
    const diffBox = el('div'); diffBox.dataset.role = 'diff'; if (lastDiff[mode]) diffBox.appendChild(lastDiff[mode]); body.appendChild(diffBox);

    // simple fields
    const grid = el('div', 'grid2'); grid.style.gridTemplateColumns = '1fr';
    for (const f of MODE_FIELDS) {
      const lab = el('label'); lab.textContent = f.l;
      let input;
      if (f.t === 'textarea') { input = el('textarea'); input.rows = f.k === 'skills' ? 3 : (f.k === 'coursework' ? 3 : 4); }
      else input = el('input');
      input.value = f.arr ? (Array.isArray(p[f.k]) ? p[f.k].join(', ') : (p[f.k] || '')) : (p[f.k] || (f.dflt ? f.dflt(mode) : ''));
      if (f.k === 'coverLetter') input.rows = 14;
      input.oninput = () => { p[f.k] = f.arr ? input.value.split(',').map(s => s.trim()).filter(Boolean) : input.value; touch(f.k); save(['profiles']); };
      lab.appendChild(input); grid.appendChild(lab);
    }
    body.appendChild(grid);

    // resume text
    body.appendChild(el('h3', '', 'Resume text (sent to Claude for essays)'));
    const rtLab = el('label'); const rt = el('textarea'); rt.rows = 8; rt.value = p.resumeText || ''; rt.placeholder = 'Plain text of this resume. Filled automatically from the file you upload — or paste it here and click "Re-read fields".';
    rt.oninput = () => { p.resumeText = rt.value; save(['profiles']); };
    rtLab.appendChild(rt); body.appendChild(rtLab);
    const rrow = el('div', 'row');
    const reparse = el('button', 'btn small', 'Re-read fields from this text'); reparse.onclick = () => applyParsed(mode, R.parse(p.resumeText || ''), card, 'resume text');
    const claudeBtn = el('button', 'btn small', 'Build structured profile with claude.ai…'); claudeBtn.title = 'Opens claude.ai with the prompt ready. You press Send there; Prism puts the JSON Claude returns in the box below.';
    rrow.appendChild(reparse); rrow.appendChild(claudeBtn);
    if (((data.settings.connection === 'api' && data.settings.apiKey) || data.settings.connection === 'local' || data.settings.connection === 'claudecode')) {
      const apiBtn = el('button', 'btn small', data.settings.connection === 'claudecode' ? 'Extract with Claude Code' : 'Extract with Claude API'); apiBtn.onclick = async () => { status.textContent = 'Asking Claude…'; const r = await send({ type: 'claude.extractResume', file: p.resumeFile && p.resumeFile.base64 && /pdf/i.test(p.resumeFile.type || 'application/pdf') ? p.resumeFile : null, text: p.resumeText }); if (!r.ok) { status.textContent = 'Failed: ' + r.error; return; } const undo = []; const pm = data.profiles[mode]; if (r.result.resumeText && !(pm.resumeText || '').trim()) { remember(undo, mode, 'resumeText'); pm.resumeText = r.result.resumeText; } status.textContent = ''; applyParsed(mode, r.result.profile, card, 'Claude', mode, undo); };
      rrow.appendChild(apiBtn);
    }
    body.appendChild(rrow);
    const jsonLab = el('label'); jsonLab.textContent = 'Paste profile JSON from claude.ai';
    const jsonTa = el('textarea'); jsonTa.rows = 3; jsonTa.placeholder = '{"resumeText": "...", "profile": {...}}';
    jsonLab.appendChild(jsonTa); body.appendChild(jsonLab);
    const jrow = el('div', 'row'); const jbtn = el('button', 'btn small', 'Import JSON');
    jbtn.onclick = () => { const j = P.extractJson(jsonTa.value); if (!j) { toast('That is not valid JSON.', true); return; } const undo = []; const pm = data.profiles[mode]; if (j.resumeText && !(pm.resumeText || '').trim()) { remember(undo, mode, 'resumeText'); pm.resumeText = j.resumeText; } applyParsed(mode, j.profile || j, card, 'claude.ai JSON', mode, undo); jsonTa.value = ''; };
    jrow.appendChild(jbtn); body.appendChild(jrow);
    claudeAiJsonFlow({ button: claudeBtn, key: 'profile:' + mode, prompt: () => P.buildManualResumePrompt(p.resumeText || ''), box: jsonTa, importBtn: jbtn, after: rrow, meta: { mode, source: 'text' } });

    // experiences
    body.appendChild(el('h3', '', 'Experience (most recent first)'));
    const expList = el('div'); body.appendChild(expList);
    renderExperiences(mode, expList);
    const addExp = el('button', 'btn small', '+ Add experience'); addExp.onclick = () => { (p.experiences = p.experiences || []).unshift({ company: '', title: '', location: '', start: '', end: '', description: '' }); renderExperiences(mode, expList); save(['profiles']); };
    body.appendChild(addExp);

    // projects
    body.appendChild(el('h3', '', 'Projects'));
    const prjList = el('div'); body.appendChild(prjList);
    renderProjects(mode, prjList);
    const addPrj = el('button', 'btn small', '+ Add project'); addPrj.onclick = () => { (p.projects = p.projects || []).unshift({ name: '', tech: '', description: '' }); renderProjects(mode, prjList); save(['profiles']); };
    body.appendChild(addPrj);
  });
}

// Every school on your resume, most important first. Education 1 on a form is filled from the fields above; Education 2,
// 3 … from this list (so a second education block never gets your university again).
function educationHistory() {
  const c = data.profiles.common;
  const box = el('div', 'edu-history');
  box.appendChild(el('h3', '', 'Education history'));
  box.appendChild(el('div', 'hint', 'Used for a second (third …) education block on an application. Filled from your resume; the first entry is your main school above.'));
  const list = el('div'); box.appendChild(list);
  const draw = () => {
    list.innerHTML = '';
    (c.education || []).forEach((e, i) => {
      const row = el('div', 'exp');
      const head = el('div', 'exp-head'); head.appendChild(el('span', '', `${i + 1}. ${e.school || e.degree || 'New school'}`));
      const rm = el('button', 'btn small danger', 'Remove'); rm.onclick = () => { c.education.splice(i, 1); save(['profiles']); draw(); };
      head.appendChild(rm); row.appendChild(head);
      const g = el('div', 'grid3');
      for (const [k, l] of [['school', 'School'], ['degree', 'Degree'], ['major', 'Field of study'], ['start', 'Start (Mon YYYY)'], ['end', 'End / graduation (Mon YYYY)'], ['gpa', 'GPA']]) {
        const lab = el('label', '', l); const inp = el('input'); inp.value = e[k] || ''; inp.oninput = () => { e[k] = inp.value; save(['profiles']); }; lab.appendChild(inp); g.appendChild(lab);
      }
      row.appendChild(g); list.appendChild(row);
    });
  };
  draw();
  const add = el('button', 'btn small', '+ Add school'); add.onclick = () => { (c.education = c.education || []).push({ school: '', degree: '', major: '', start: '', end: '' }); save(['profiles']); draw(); };
  box.appendChild(add);
  return box;
}

function renderExperiences(mode, root) {
  const p = data.profiles[mode]; root.innerHTML = '';
  (p.experiences || []).forEach((e, i) => {
    const box = el('div', 'exp');
    const head = el('div', 'exp-head'); head.appendChild(el('span', '', e.company || e.title || 'New entry'));
    const rm = el('button', 'btn small danger', 'Remove'); rm.onclick = () => { p.experiences.splice(i, 1); renderExperiences(mode, root); save(['profiles']); };
    head.appendChild(rm); box.appendChild(head);
    const g = el('div', 'grid3');
    for (const [k, l] of [['company', 'Organization'], ['title', 'Title'], ['location', 'Location'], ['start', 'Start (Mon YYYY)'], ['end', 'End (Mon YYYY / Present)']]) {
      const lab = el('label', '', l); const inp = el('input'); inp.value = e[k] || ''; inp.oninput = () => { e[k] = inp.value; save(['profiles']); }; lab.appendChild(inp); g.appendChild(lab);
    }
    box.appendChild(g);
    const dl = el('label', '', 'Description (one bullet per line)'); const ta = el('textarea'); ta.rows = 3; ta.value = e.description || ''; ta.oninput = () => { e.description = ta.value; save(['profiles']); }; dl.appendChild(ta); box.appendChild(dl);
    root.appendChild(box);
  });
}

function renderProjects(mode, root) {
  const p = data.profiles[mode]; root.innerHTML = '';
  (p.projects || []).forEach((e, i) => {
    const box = el('div', 'exp');
    const head = el('div', 'exp-head'); head.appendChild(el('span', '', e.name || 'New project'));
    const rm = el('button', 'btn small danger', 'Remove'); rm.onclick = () => { p.projects.splice(i, 1); renderProjects(mode, root); save(['profiles']); };
    head.appendChild(rm); box.appendChild(head);
    const g = el('div', 'grid2');
    for (const [k, l] of [['name', 'Name'], ['tech', 'Technologies']]) { const lab = el('label', '', l); const inp = el('input'); inp.value = e[k] || ''; inp.oninput = () => { e[k] = inp.value; save(['profiles']); }; lab.appendChild(inp); g.appendChild(lab); }
    box.appendChild(g);
    const dl = el('label', '', 'Description'); const ta = el('textarea'); ta.rows = 2; ta.value = e.description || ''; ta.oninput = () => { e.description = ta.value; save(['profiles']); }; dl.appendChild(ta); box.appendChild(dl);
    root.appendChild(box);
  });
}

const KIND_NAME = { pdf: 'PDF', docx: 'Word', doc: 'Word 97–2003', odt: 'OpenDocument', rtf: 'RTF', txt: 'text', md: 'Markdown', html: 'web page' };
function fileKind(f) {
  const n = String((f && f.name) || '').toLowerCase(), t = String((f && f.type) || '');
  if (/pdf/.test(t) || n.endsWith('.pdf')) return 'PDF';
  if (/wordprocessingml/.test(t) || n.endsWith('.docx')) return 'Word';
  if (/msword/.test(t) || n.endsWith('.doc')) return 'Word 97–2003';
  if (/opendocument/.test(t) || n.endsWith('.odt')) return 'OpenDocument';
  if (/rtf/.test(t) || n.endsWith('.rtf')) return 'RTF';
  return 'text';
}
function toBase64(bytes) { let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(bin); }
function dropTarget(node, onFile) {
  node.addEventListener('dragover', e => { if ([...((e.dataTransfer && e.dataTransfer.types) || [])].includes('Files')) { e.preventDefault(); node.classList.add('drop'); } });
  node.addEventListener('dragleave', e => { if (!node.contains(e.relatedTarget)) node.classList.remove('drop'); });
  node.addEventListener('drop', e => { e.preventDefault(); node.classList.remove('drop'); const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; if (f) onFile(f); });
}
// When each profile field last changed (profiles.common.fieldTimes): an answer learned on a site before that no longer
// overrides it — after a new resume or a new phone number, the profile wins again.
function touch(...keys) { const c = data.profiles.common = data.profiles.common || {}; const t = c.fieldTimes = { ...(c.fieldTimes || {}) }; const now = Date.now(); for (const k of keys) t[k] = now; }
const modeName = m => (m === 'finance' ? 'Finance' : 'Tech');
// Is this resume someone else's? (another name and another email than the profile's)
function otherPerson(parsed) {
  const c = data.profiles.common || {};
  const n = x => String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z]/g, '');
  if (!c.firstName || !c.lastName || !parsed.firstName || !parsed.lastName) return false;
  const sameName = n(c.lastName) === n(parsed.lastName) || (n(c.firstName) === n(parsed.firstName) && n(c.lastName).slice(0, 4) === n(parsed.lastName).slice(0, 4));
  const sameEmail = !!(c.email && parsed.email && String(c.email).toLowerCase() === String(parsed.email).toLowerCase());
  return !sameName && !sameEmail;
}
const statusBox = key => document.querySelector(key === 'profile' ? '#resumeImport [data-role="status"]' : `.mode-card[data-mode="${key}"] [data-role="status"]`);
const diffBox = key => document.querySelector(key === 'profile' ? '#resumeImport [data-role="diff"]' : `.mode-card[data-mode="${key}"] [data-role="diff"]`);
// What a field held before an import changed it, so "Undo this import" can put it back (the first value wins).
function remember(undo, scope, ...keys) {
  const obj = data.profiles[scope] || {};
  for (const k of keys) if (!undo.some(u => u.scope === scope && u.k === k)) undo.push({ scope, k, had: Object.prototype.hasOwnProperty.call(obj, k), before: clone(obj[k]) });
}

// Read a resume file (any format), keep it for "Resume/CV" upload fields, refresh the mode's resume text and fill the
// profile from it. host: the element holding the [data-role=status] / [data-role=diff] boxes (a mode card, or the
// Profile page's import card); opts.key: whose status line it is (the mode, or 'profile'); opts.attach: false = only
// read it, don't keep the file for uploads.
const SIZE_WARN = 5 * 1024 * 1024, SIZE_MAX = 10 * 1024 * 1024;   // many application sites take uploads of up to 5 MB
const importSeq = {};                                                 // two files dropped in a row: only the last one is used
async function importResume(mode, file, host, opts = {}) {
  const key = opts.key || mode;
  const seq = importSeq[key] = (importSeq[key] || 0) + 1;
  const status = host.querySelector('[data-role="status"]');
  const say = t => { lastImport[key] = t; status.textContent = t; };
  lastDiff[key] = null; const oldDiff = host.querySelector('[data-role="diff"]'); if (oldDiff) oldDiff.replaceChildren();
  say(`Reading ${file.name}…`);
  try {
    const buf = await file.arrayBuffer();
    const r = await readResumeFile({ name: file.name, type: file.type, bytes: buf });
    if (seq !== importSeq[key]) return;                               // another file was chosen meanwhile
    const photo = r.kind === 'image' && imageType(new Uint8Array(buf));
    if (photo) {                                                    // a photo of a resume: Claude can read pictures
      say(`${file.name} is a picture, not a document — for "Resume/CV" uploads, upload the PDF or Word version. Claude can still read the picture to fill your profile:`);
      showScanHelp(mode, host, key, file, buf, { ...r, kind: 'image', type: photo }, []);
      return;
    }
    if (r.error) { say(`Could not read ${file.name}: ${r.error}`); return; }
    const p = data.profiles[mode] = data.profiles[mode] || {};
    const undo = [], pending = [];
    const mb = (buf.byteLength / 1048576).toFixed(1);
    let attach = opts.attach !== false, sizeNote = '';
    if (attach && buf.byteLength > SIZE_MAX) { attach = false; sizeNote = ` At ${mb} MB it is too big to attach to applications (most sites take files of up to 5 MB), so it was read but not kept for "Resume/CV" uploads — save a smaller PDF and upload that one for uploads.`; }
    else if (attach && buf.byteLength > SIZE_WARN) sizeNote = ` At ${mb} MB, some application sites will refuse it (many take files of up to 5 MB) — a smaller PDF avoids that.`;
    const readable = !(r.scanned || r.text.replace(/\s+/g, '').length < 60);
    const parsed = readable ? R.parse(r.text) : null;
    const other = !!(parsed && otherPerson(parsed));          // someone else's resume: their file and text are offered, never swapped in
    if (attach) {
      const f = { name: file.name, type: r.type, base64: toBase64(new Uint8Array(buf)) };
      if (!(p.resumeFile && p.resumeFile.base64 === f.base64 && p.resumeFile.name === f.name)) {
        if (other && p.resumeFile && p.resumeFile.base64) pending.push({ scope: mode, k: 'resumeFile', cur: p.resumeFile, next: f });
        else { remember(undo, mode, 'resumeFile', 'resumeUpdated'); p.resumeFile = f; p.resumeUpdated = Date.now(); }
      }
    }
    if (!readable) {
      save(['profiles']); renderModes();
      say(`${attach ? `Saved ${file.name} for "Resume/CV" uploads, but it` : file.name} has no text to read — it looks like a scan or a photo, so the fields could not be filled here.${sizeNote}`);
      showScanHelp(mode, host, key, file, buf, r, undo);
      return;
    }
    const sameText = p.resumeText === r.text;
    if (!sameText) {
      if (other && (p.resumeText || '').trim()) pending.push({ scope: mode, k: 'resumeText', cur: p.resumeText, next: r.text });
      else { remember(undo, mode, 'resumeText'); p.resumeText = r.text; }
    }
    const who = [parsed.firstName, parsed.lastName].filter(Boolean).join(' ');
    say(`Read ${r.text.length.toLocaleString()} characters from ${file.name} (${KIND_NAME[r.kind] || r.kind})${other ? ` — this looks like someone else's resume (${who}), so nothing of yours was replaced: tick below what to use` : sameText ? ` — the same as your ${modeName(mode)} resume text` : ` and refreshed the ${modeName(mode)} resume text`}.${r.warnings.length ? ' ' + r.warnings.join(' ') : ''}${sizeNote}`);
    applyParsed(mode, parsed, host, file.name, key, undo, { pending, other });
  } catch (e) {
    say('Could not read that file: ' + e.message);
  }
}

// A scan or a photo has no text to read here. Claude can read it: with your API key right away, or on claude.ai
// (you attach the file there and paste back the JSON it gives you).
const imageType = b => (b[0] === 0xFF && b[1] === 0xD8 ? 'image/jpeg' : b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47 ? 'image/png' : b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 ? 'image/gif' : b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 ? 'image/webp' : '');
function showScanHelp(mode, host, key, file, buf, r, undo) {
  const box = el('div', 'diff scan-help');
  box.appendChild(el('div', '', r.kind === 'image' ? 'Claude can read the picture and fill your profile from it:' : 'Claude can read a scanned resume and fill your profile from it:'));
  const row = el('div', 'row');
  const api = data.settings.connection === 'api' && data.settings.apiKey;   // reading a scan needs Claude itself (a local model can't see it)
  const media = r.kind === 'pdf' ? 'application/pdf' : r.kind === 'image' ? r.type : '';
  if (api && media) {
    const b = el('button', 'btn small primary', 'Read it with Claude');
    b.onclick = async () => {
      b.disabled = true; b.textContent = 'Reading…';
      const res = await send({ type: 'claude.extractResume', file: { name: file.name, type: media, base64: toBase64(new Uint8Array(buf)) } });
      if (!res.ok) { b.disabled = false; b.textContent = 'Read it with Claude'; toast('Claude could not read it: ' + res.error, true); return; }
      const p = data.profiles[mode] = data.profiles[mode] || {};
      if (res.result.resumeText) { remember(undo, mode, 'resumeText'); p.resumeText = res.result.resumeText; }
      applyParsed(mode, res.result.profile, host, `${file.name} (read by Claude)`, key, undo);
    };
    row.appendChild(b);
  }
  const ai = el('button', 'btn small' + (api && media ? '' : ' primary'), 'Read it on claude.ai…');
  row.appendChild(ai);
  box.appendChild(row);
  const ta = el('textarea'); ta.rows = 3; ta.placeholder = 'Paste the JSON claude.ai returns here';
  box.appendChild(ta);
  const r2 = el('div', 'row'); const imp = el('button', 'btn small', 'Import JSON');
  imp.onclick = () => {
    const j = P.extractJson(ta.value); if (!j) { toast('That is not valid JSON.', true); return; }
    const p = data.profiles[mode] = data.profiles[mode] || {};
    if (j.resumeText) { remember(undo, mode, 'resumeText'); p.resumeText = j.resumeText; }
    applyParsed(mode, j.profile || j, host, 'claude.ai', key, undo);
  };
  r2.appendChild(imp); box.appendChild(r2);
  claudeAiJsonFlow({ button: ai, key: 'profile:scan:' + key, prompt: () => P.buildManualResumePrompt(''), box: ta, importBtn: imp, after: row, meta: { mode, source: 'scan' }, attach: true });
  lastDiff[key] = box;
  const d = diffBox(key) || host.querySelector('[data-role="diff"]'); if (d) d.replaceChildren(box);
}

// claude.ai round trip for the two JSON flows above ("Build structured profile with claude.ai…", "Read it on
// claude.ai…"): Prism opens claude.ai with the prompt in its message box, the user presses Send there (Prism never does), and
// the JSON Claude returns lands in the box under the button. He reads it and clicks "Import JSON" himself, as before.
// The jobs live in session storage (claudeaiJobs), so a section redrawn or a Settings page reloaded finds its job again.
const jsonFlows = new Map();                             // job key -> repaint of its line and box on screen now
const jsonGot = {};                                      // job key -> { jobId, text, json, imported }: what went into the box
let aiJobs = {};
const aiJobsSince = Date.now() - 30 * 60e3;              // (an answer older than that, from before this page, stays out)
const JOB_LIVE = ['opening', 'waiting-send', 'writing'];
function aiJobFor(key) { let best = null; for (const j of Object.values(aiJobs || {})) if (j && j.key === key && (!best || (j.createdAt || 0) >= (best.createdAt || 0))) best = j; return best; }
function claudeAiJsonFlow({ button, key, prompt, box, importBtn, after, meta, attach }) {
  const line = el('div', 'hint ai-job'); line.setAttribute('aria-live', 'polite'); line.hidden = true;
  after.after(line);
  const paint = () => {
    if (!line.isConnected) return;
    const job = aiJobFor(key), st = job ? job.status : '', got = jsonGot[key];
    if (job && st === 'done' && (!got || got.jobId !== job.jobId) && (job.updatedAt || job.createdAt || 0) > aiJobsSince) {   // a new answer: into the box
      const j = job.json && typeof job.json === 'object' ? job.json : P.extractJson(job.text || '');
      jsonGot[key] = { jobId: job.jobId, text: j ? JSON.stringify(j, null, 2) : String(job.text || '').trim(), json: !!j, imported: false };
      box.value = jsonGot[key].text; flash(box); box.scrollIntoView({ block: 'nearest' });
      toast(j ? 'The JSON from claude.ai is in the box. Check it, then click Import JSON.' : 'claude.ai answered, but not with JSON. Look at the box before you import.', !j);
    } else if (got && !got.imported && job && got.jobId === job.jobId && !box.value.trim()) box.value = got.text;   // (the section was redrawn)
    const cur = jsonGot[key];
    let text = '';
    if (st === 'opening' || st === 'waiting-send') text = attach ? 'Attach your resume in the claude.ai tab and press Send. Prism brings the JSON back here.' : 'Press Send in the claude.ai tab. Prism brings the JSON back here.';
    else if (st === 'writing') text = 'Claude is writing…';
    else if (st === 'done') text = cur && cur.jobId === job.jobId && !cur.imported ? (cur.json ? 'The JSON from claude.ai is in the box below. Check it, then click Import JSON.' : 'claude.ai answered, but not with JSON: check the box below.') : '';
    else if (st === 'signin') text = 'claude.ai asked you to sign in. Sign in there, then click the button again.';
    else if (st === 'error') text = `claude.ai showed an error${job.error ? ': ' + String(job.error).slice(0, 160) : ''}. If Claude answered anyway, copy the JSON there and paste it below.`;
    else if (st === 'unreadable') text = 'Prism could not read the reply. Copy the JSON in claude.ai and paste it below.';
    else if (st === 'expired') text = 'Nothing came back from claude.ai in time. If Claude answered, copy the JSON there and paste it below.';
    else if (st === 'cancelled') text = 'Stopped waiting for claude.ai.';
    line.replaceChildren();
    if (text) line.appendChild(el('span', '', text));
    if (JOB_LIVE.includes(st)) {
      const c = el('button', 'btn small', 'Cancel'); c.style.marginLeft = '8px'; c.setAttribute('aria-label', 'Cancel: stop waiting for claude.ai');
      c.onclick = async () => { const r = await send({ type: 'claudeai.cancel', jobId: job.jobId }); if (!r || !r.ok) toast('Could not stop waiting: ' + ((r && r.error) || 'no answer'), true); };
      line.appendChild(c);
    }
    line.hidden = !text;
    button.disabled = JOB_LIVE.includes(st);
  };
  jsonFlows.set(key, paint);
  // Import JSON takes the box in (capture: before its own handler redraws the section)
  importBtn.addEventListener('click', () => { if (jsonGot[key]) jsonGot[key].imported = true; setTimeout(() => { const p = jsonFlows.get(key); if (p) p(); }, 0); }, true);
  button.onclick = async () => {
    const text = prompt();
    try { await navigator.clipboard.writeText(text); } catch (e) { /* the message box gets it anyway */ }
    let returnTabId; try { const t = await chrome.tabs.getCurrent(); returnTabId = t ? t.id : undefined; } catch (e) { /* not in a tab */ }
    const r = await send({ type: 'claudeai.run', kind: 'profile', key, prompt: text, returnTabId, meta });
    if (r && r.ok && r.result && r.result.jobId) return;                // the line under the button follows the job now
    if (r && r.error && !/port closed|receiving end/i.test(r.error)) { toast('Could not open claude.ai: ' + r.error, true); return; }
    await send({ type: 'claudeai.open', prompt: text });                  // a Prism without the round trip: paste it by hand
    toast(attach ? 'Opened claude.ai — attach your resume there and send; then paste the JSON it returns below.' : 'Opened claude.ai — send the prompt, then paste the JSON it returns below.');
  };
  paint();
}
try {
  const repaintFlows = () => { for (const p of jsonFlows.values()) p(); };
  chrome.storage.session.get('claudeaiJobs', r => { aiJobs = (r && r.claudeaiJobs) || {}; repaintFlows(); });
  chrome.storage.onChanged.addListener((ch, area) => { if (area === 'session' && ch.claudeaiJobs) { aiJobs = ch.claudeaiJobs.newValue || {}; repaintFlows(); } });
} catch (e) { /* no session storage here */ }

// Fields a resume can fill. Shared ones live in profiles.common, the rest belong to the mode.
const COMMON_KEYS = ['firstName', 'lastName', 'middleName', 'preferredName', 'pronouns', 'email', 'phone', 'phoneCountryCode', 'linkedin', 'github', 'website', 'address1', 'address2', 'city', 'state', 'zip', 'country', 'location', 'school', 'schoolLocation', 'highSchool', 'degree', 'educationLevel', 'gpa', 'gpaScale', 'satScore', 'actScore', 'gradMonth', 'gradYear', 'startMonth', 'startYear', 'minor', 'certifications', 'honors', 'activitiesText', 'currentCompany', 'currentTitle', 'otherLanguages', 'education'];
const MODE_KEYS = ['major', 'headline', 'summary', 'skills', 'experiences', 'projects', 'languages', 'interests', 'coursework'];
const FIELD_NAME = { firstName: 'First name', lastName: 'Last name', middleName: 'Middle name', preferredName: 'Preferred name', pronouns: 'Pronouns', namePronunciation: 'Name pronunciation', email: 'Email', personalEmail: 'Personal email', permanentAddress: 'Permanent address', summerOffer: 'Coming summer internship', phone: 'Phone', phoneCountryCode: 'Phone country code', linkedin: 'LinkedIn', github: 'GitHub', website: 'Website', address1: 'Street address', address2: 'Apt / unit', city: 'City', state: 'State / province', zip: 'ZIP / postal code', country: 'Country', location: 'Location', school: 'University', schoolLocation: 'University location', highSchool: 'High school', highSchoolGradYear: 'High school graduation year', highSchoolLocation: 'High school city, country', degree: 'Degree', educationLevel: 'Education level', gpa: 'GPA', gpaScale: 'GPA scale', satScore: 'SAT total', actScore: 'ACT composite', gradMonth: 'Graduation month', gradYear: 'Graduation year', startMonth: 'Start month', startYear: 'Start year', minor: 'Minor', certifications: 'Certifications', honors: 'Honors and awards', activitiesText: 'Activities', currentCompany: 'Current employer', currentTitle: 'Current title', otherLanguages: 'Other languages', education: 'Education history', resumeFile: 'Resume file for uploads', resumeText: 'Resume text (for essays and letters)', major: 'Major', headline: 'Headline', summary: 'Summary', skills: 'Skills', experiences: 'Experience', projects: 'Projects', languages: 'Languages', interests: 'Interests', coursework: 'Coursework' };
const isEmpty = v => v == null || v === '' || (Array.isArray(v) && !v.length);
function normValue(k, v) {
  if (Array.isArray(v)) return k === 'skills' || k === 'languages' ? v.map(x => String(x).toLowerCase().trim()).sort() : v.map(x => (x && typeof x === 'object' ? [x.company || x.name || x.school || '', x.title || x.degree || '', x.start || x.end || ''].join('|').toLowerCase().replace(/[^a-z0-9|]/g, '') : String(x).toLowerCase()));
  const t = String(v).trim();
  if (k === 'phone') return t.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  if (/^(linkedin|github|website)$/.test(k)) return t.toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/\/+$/, '');
  return t.toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, ' ').replace(/\.$/, '');
}
// Lists (experience, projects, schools, skills, languages): the resume's new entries can be added to yours instead of
// replacing them — the same job / project / school / skill is matched loosely.
const LIST_KEYS = new Set(['experiences', 'projects', 'education', 'skills', 'languages']);
const squash = s => String(s || '').toLowerCase().replace(/\b(inc|llc|ltd|corp|co|the|plc|gmbh)\b/g, '').replace(/[^a-z0-9]/g, '');
const words3 = s => new Set(String(s || '').toLowerCase().replace(/\([^)]*\)/g, ' ').split(/[^a-z0-9]+/).filter(w => w.length >= 3 && !/^(the|and|for|inc|llc|ltd|corp|plc|gmbh)$/.test(w)));
const overlap = (a, b) => { const A = words3(a), B = words3(b); if (!A.size || !B.size) return 0; let n = 0; for (const w of A) if (B.has(w)) n++; return n / Math.min(A.size, B.size); };
function sameItem(k, a, b) {
  if (k === 'experiences') {                     // "… Writing Center" and "… Campus Writing Center", "Fellow (SRF)" and "Fellow": the same job
    const ca = squash(a.company), cb = squash(b.company);
    const sameCo = ca === cb || (!!ca && !!cb && overlap(a.company, b.company) >= 0.75);
    if (!sameCo) return false;
    const ta = squash(String(a.title || '').replace(/\([^)]*\)/g, '')), tb = squash(String(b.title || '').replace(/\([^)]*\)/g, ''));
    return ta === tb || (!!ta && !!tb && (ta.includes(tb) || tb.includes(ta))) || (!!a.start && squash(a.start) === squash(b.start));
  }
  if (k === 'projects') {                        // "Atlas" and "Atlas — Course Planner App"
    const head = s => squash(String(s || '').split(/\s[—–-]\s|:|\(/)[0]);
    const na = squash(a.name), nb = squash(b.name);
    return na === nb || (!!head(a.name) && head(a.name) === head(b.name));
  }
  if (k === 'education') return squash(a.school || a.degree) === squash(b.school || b.degree);
  return squash(a) === squash(b);
}
const monthKey = s => { const t = String(s || ''); if (/present|current|now/i.test(t)) return 999999; const y = t.match(/\b(19|20)\d{2}\b/); if (!y) return null; const m = U.monthNumber((t.match(/[A-Za-z]{3,}/) || [''])[0]) || 0; return +y[0] * 100 + m; };
function mergeList(k, cur, fresh) {
  const out = (Array.isArray(cur) ? cur : []).concat(clone(fresh));
  if (k === 'experiences' && out.every(e => monthKey(e.end || e.start) != null)) out.sort((a, b) => (monthKey(b.end || b.start) - monthKey(a.end || a.start)) || ((monthKey(b.start) || 0) - (monthKey(a.start) || 0)));   // most recent first
  return out;
}
function describeItems(k, v) {
  const f = k === 'experiences' ? e => [e.title, e.company].filter(Boolean).join(', ') : k === 'projects' ? e => e.name : k === 'education' ? e => [e.school, e.degree].filter(Boolean).join(', ') : e => String(e);
  const n = k === 'skills' || k === 'languages' ? 8 : 3;
  return v.slice(0, n).map(f).join(k === 'skills' || k === 'languages' ? ', ' : '; ') + (v.length > n ? (k === 'skills' || k === 'languages' ? ', …' : '; …') : '');
}
function describe(k, v) {
  if (k === 'resumeFile') return v && v.name ? v.name : 'none';
  if (k === 'resumeText') return `${String(v || '').length.toLocaleString()} characters`;
  if (k === 'experiences') return v.length ? `${v.length} entr${v.length === 1 ? 'y' : 'ies'} (${describeItems(k, v.slice(0, 2))}${v.length > 2 ? '; …' : ''})` : 'none';
  if (k === 'education') return v.length ? `${v.length} (${describeItems(k, v)})` : 'none';
  if (k === 'projects') return v.length ? `${v.length} (${describeItems(k, v)})` : 'none';
  if (Array.isArray(v)) return `${v.length}: ${v.slice(0, 8).join(', ')}${v.length > 8 ? ', …' : ''}`;
  return U.clamp(String(v), 70);
}
// Claude's JSON (and older exports) in the shape the resume reader produces
function normalizeParsed(src) {
  const x = { ...src };
  for (const [k, v] of Object.entries(x)) if (typeof v === 'string') x[k] = v.trim();
  if (typeof x.languages === 'string') x.languages = x.languages.split(/\s*[,;]\s*/).map(s => s.replace(/\s*\(.*\)$/, '').trim()).filter(Boolean);
  if (Array.isArray(x.languages) && x.otherLanguages == null) x.otherLanguages = x.languages.filter(l => !/^english$/i.test(String(l))).join(', ');
  if (typeof x.skills === 'string') x.skills = x.skills.split(/\s*[,;]\s*/).filter(Boolean);
  if (Array.isArray(x.activities) && !x.activitiesText) x.activitiesText = x.activities.map(a => (a && typeof a === 'object' ? [a.organization || a.name, a.role || a.title].filter(Boolean).join(' — ') : String(a || ''))).filter(Boolean).join('; ');
  delete x.activities;
  for (const k of ['experiences', 'projects', 'education']) if (Array.isArray(x[k])) x[k] = x[k].filter(e => e && typeof e === 'object').map(e => Object.fromEntries(Object.entries(e).filter(([, b]) => b != null && b !== '').map(([a, b]) => [a, typeof b === 'string' ? b.trim() : b])));
  return x;
}
// What applications almost always ask that a resume can't tell: shown after an import, each a link to its field
const ASKED = [['email', 'Email'], ['phone', 'Phone'], ['city', 'City'], ['country', 'Country'], ['school', 'University'], ['degree', 'Degree'], ['gradYear', 'Graduation year'], ['workAuthorized', 'Authorized to work in the US?'], ['needSponsorship', 'Visa sponsorship'], ['citizenship', 'Country of citizenship', ['citizenshipCountry', 'nationality']], ['targetTerm', 'Internship term'], ['availableStart', 'Available start date']];
function missingNote() {
  const c = data.profiles.common || {};
  const miss = ASKED.filter(([k, , also]) => isEmpty(c[k]) && !(also || []).some(a => !isEmpty(c[a])));
  if (!miss.length) return null;
  const d = el('div', 'missing');
  d.appendChild(el('b', '', 'Still empty — most applications ask: '));
  miss.forEach(([k, l], i) => { const a = el('a', '', l); a.href = '#profile'; a.onclick = e => { e.preventDefault(); goField(k); }; d.appendChild(a); if (i < miss.length - 1) d.appendChild(document.createTextNode(' · ')); });
  return d;
}
function goField(k) {
  if (location.hash !== '#profile') location.hash = '#profile';
  setTimeout(() => {
    const inp = document.querySelector(`#profileForm [data-k="${k}"]`); if (!inp) return;
    inp.scrollIntoView({ block: 'center', behavior: 'smooth' }); inp.focus({ preventScroll: true });
    inp.classList.add('flash'); setTimeout(() => inp.classList.remove('flash'), 1800);
  }, 60);
}

// Things a reader can get wrong that are worth a second look (dates the wrong way round, a GPA above its scale)
function worthALook(x) {
  const out = [];
  const name = e => [e.title, e.company].filter(Boolean).join(', ') || e.school || e.name || 'an entry';
  for (const e of Array.isArray(x.experiences) ? x.experiences : []) {
    const a = monthKey(e.start), b = monthKey(e.end);
    if (a != null && b != null && b < a) out.push(`“${name(e)}” ends before it starts (${e.start} – ${e.end})`);
    else if (!e.start && !e.end) out.push(`“${name(e)}” has no dates`);
  }
  for (const e of Array.isArray(x.education) ? x.education : []) { const a = monthKey(e.start), b = monthKey(e.end); if (a != null && b != null && b < a) out.push(`${e.school || 'A school'}: ends before it starts`); }
  const g = parseFloat(x.gpa), sc = parseFloat(x.gpaScale) || 4;
  if (g && g > sc) out.push(`GPA ${x.gpa} is above its ${sc} scale`);
  const gy = parseInt(x.gradYear, 10), ny = new Date().getFullYear();
  if (gy && (gy > ny + 8 || gy < 1950)) out.push(`graduation year ${x.gradYear}`);
  return out;
}

// Merge what was read into the profile: empty fields are filled straight away; a field that already has a different
// value is never overwritten silently — it is listed, unticked, for the user to choose. Everything the import changes
// (and whatever is ticked later) can be undone in one click.
function applyParsed(mode, parsed, host, sourceName, key = mode, undo = [], extra = {}) {   // host: the card the import ran from (its diff box is re-found after re-render)
  if (!parsed || typeof parsed !== 'object') { toast('Nothing to import.', true); return; }
  parsed = normalizeParsed(parsed);
  const common = data.profiles.common = data.profiles.common || {}, p = data.profiles[mode] = data.profiles[mode] || {};
  if (parsed.education && parsed.education[0]) { const e0 = parsed.education[0]; for (const [k, v] of [['school', e0.school], ['degree', e0.degree], ['gpa', e0.gpa], ['major', e0.major]]) if (isEmpty(parsed[k]) && !isEmpty(v)) parsed[k] = v; }
  remember(undo, 'common', 'fieldTimes');
  const filled = [], review = [];
  const consider = (obj, scope, k) => {
    const v = parsed[k];
    if (isEmpty(v) || (typeof v === 'string' && !v.trim())) return;
    if (isEmpty(obj[k])) { remember(undo, scope, k); obj[k] = clone(v); filled.push(k); return; }
    if (JSON.stringify(normValue(k, obj[k])) === JSON.stringify(normValue(k, v))) return;
    const fresh = LIST_KEYS.has(k) && Array.isArray(v) && Array.isArray(obj[k]) ? v.filter(x => !obj[k].some(y => sameItem(k, x, y))) : null;
    review.push({ scope, k, cur: obj[k], next: v, fresh });
  };
  for (const k of COMMON_KEYS) consider(common, 'common', k);
  for (const k of MODE_KEYS) consider(p, mode, k);
  review.push(...(extra.pending || []));                               // someone else's file / resume text: offered, not swapped in
  if (filled.length) touch(...filled);
  if (parsed.major && (!p.majorOptions || !p.majorOptions.length)) { remember(undo, mode, 'majorOptions'); p.majorOptions = [parsed.major, ...String(parsed.major).split(/\s+(?:and|&)\s+/).map(s => s.trim()).filter(s => s && s !== parsed.major)]; }
  save(['profiles']);

  const box = el('div', 'diff');
  if (extra.other) box.appendChild(el('div', 'odd top', `This resume is for ${[parsed.firstName, parsed.lastName].filter(Boolean).join(' ')}, not ${[common.firstName, common.lastName].filter(Boolean).join(' ')} — only empty fields were filled; nothing of yours changes unless you tick it.`));
  if (filled.length) {
    box.appendChild(el('div', '', `Updated ${filled.length} field(s) from ${sourceName}:`));
    box.appendChild(el('div', 'filled', filled.map(k => `${FIELD_NAME[k] || k}${Array.isArray(parsed[k]) ? ` (${parsed[k].length})` : ''}`).join(' · ')));
  } else box.appendChild(el('div', '', `No empty fields to fill from ${sourceName} — profile unchanged.`));
  const odd = worthALook(parsed);
  if (odd.length) box.appendChild(el('div', 'odd', `Worth a look: ${odd.slice(0, 4).join(' · ')}${odd.length > 4 ? ' · …' : ''} — fix it under Resumes & modes if the resume says otherwise.`));
  const reattach = () => { const d = diffBox(key); if (d) d.replaceChildren(box); };
  const ur = el('div', 'row undo-row');
  if (review.length) {
    const rv = el('div', 'review');
    rv.appendChild(el('div', 'rv-head', `${review.length} field(s) in ${sourceName} differ from your profile — tick the ones to use:`));
    const boxes = review.map(item => {
      const lab = el('label', 'rv');
      const cb = el('input'); cb.type = 'checkbox'; lab.appendChild(cb);
      const txt = el('span'); txt.appendChild(el('b', '', (FIELD_NAME[item.k] || item.k) + ' '));
      let how = null;
      if (item.fresh && item.fresh.length) {                       // a list with entries you don't have: add them, or replace yours
        txt.appendChild(el('span', 'now', `${item.fresh.length} new: ${describeItems(item.k, item.fresh)}`));
        txt.appendChild(el('span', 'muted', ` (you have ${item.cur.length})`));
        how = el('select', 'rv-how');
        for (const [v, t] of [['add', `add the ${item.fresh.length} new`], ['replace', `replace yours with the resume's ${item.next.length}`]]) { const o = el('option', '', t); o.value = v; how.appendChild(o); }
        how.onchange = () => { cb.checked = true; };
      } else { txt.appendChild(el('span', 'was', describe(item.k, item.cur))); txt.appendChild(document.createTextNode(' → ')); txt.appendChild(el('span', 'now', describe(item.k, item.next))); }
      lab.appendChild(txt); if (how) lab.appendChild(how); rv.appendChild(lab);
      return { cb, item, how };
    });
    const row = el('div', 'row');
    const use = el('button', 'btn small primary', 'Use the ticked values');
    use.onclick = () => {
      const chosen = boxes.filter(b => b.cb.checked);
      for (const { item, how } of chosen) {
        const obj = data.profiles[item.scope] = data.profiles[item.scope] || {};   // data.profiles is replaced after each save
        remember(undo, item.scope, item.k);
        obj[item.k] = how && how.value === 'add' ? mergeList(item.k, obj[item.k], item.fresh) : clone(item.next);
        if (item.k === 'resumeFile') { remember(undo, item.scope, 'resumeUpdated'); obj.resumeUpdated = Date.now(); }
      }
      if (chosen.length) { touch(...chosen.map(b => b.item.k)); ur.hidden = false; }
      if (chosen.length) save(['profiles']);
      rv.replaceChildren(el('div', '', chosen.length ? `Updated ${chosen.length} field(s): ${chosen.map(b => (FIELD_NAME[b.item.k] || b.item.k) + (b.how && b.how.value === 'add' ? ` (+${b.item.fresh.length})` : '')).join(', ')}.` : 'Kept your values.'));
      renderProfile(); renderModes(); reattach();
      toast(chosen.length ? `Updated ${chosen.length} field(s)` : 'Kept your values');
    };
    const all = el('button', 'btn small', 'Tick all'); all.onclick = () => { const on = !boxes.every(b => b.cb.checked); boxes.forEach(b => { b.cb.checked = on; }); all.textContent = on ? 'Untick all' : 'Tick all'; };
    const keep = el('button', 'btn small', 'Keep mine'); keep.onclick = () => rv.replaceChildren(el('div', '', 'Kept your values.'));
    row.appendChild(use); row.appendChild(all); row.appendChild(keep); rv.appendChild(row);
    box.appendChild(rv);
  }
  const miss = missingNote(); if (miss) box.appendChild(miss);
  {
    ur.hidden = !undo.some(u => u.k !== 'fieldTimes');               // nothing changed yet (it shows once something is ticked)
    const ub = el('button', 'btn small', 'Undo this import');
    ub.onclick = () => {
      for (const u of [...undo].reverse()) { const obj = data.profiles[u.scope] = data.profiles[u.scope] || {}; if (u.had) obj[u.k] = clone(u.before); else delete obj[u.k]; }
      save(['profiles']);
      lastImport[key] = `Undid the import of ${sourceName} — your profile is back to how it was before.`;
      lastDiff[key] = null;
      renderProfile(); renderModes();
      const st = statusBox(key); if (st) st.textContent = lastImport[key];
      const d = diffBox(key); if (d) d.replaceChildren();
      toast('Import undone');
    };
    ur.appendChild(ub); box.appendChild(ur);
  }
  lastDiff[key] = box;
  renderProfile(); renderModes(); reattach();
  toast(filled.length ? `Profile updated (${filled.length} field${filled.length === 1 ? '' : 's'})` : (review.length ? `${review.length} field(s) to review` : 'Profile unchanged'));
}

// The Profile page's "Fill your profile from your resume" card: a file (chosen or dropped), or pasted text
function setupProfileImport() {
  const card = $('#resumeImport'); if (!card || card.dataset.ready) return;
  card.dataset.ready = '1';
  const input = $('#resumeImportFile'); input.accept = RESUME_ACCEPT;
  const modeSel = $('#resumeImportMode'); modeSel.value = (data.settings && data.settings.mode) || 'tech';
  $('#resumeImportBtn').onclick = () => input.click();
  const go = f => importResume(modeSel.value, f, card, { key: 'profile', attach: $('#resumeImportAttach').checked });
  input.onchange = () => { if (input.files[0]) go(input.files[0]); input.value = ''; };
  dropTarget(card, go);
  const pasteBtn = $('#resumePasteBtn');
  if (pasteBtn) pasteBtn.onclick = () => {
    const text = $('#resumePasteText').value.trim();
    const say = t => { lastImport.profile = t; card.querySelector('[data-role="status"]').textContent = t; };
    lastDiff.profile = null; card.querySelector('[data-role="diff"]').replaceChildren();
    if (text.replace(/\s+/g, '').length < 60) { say('Paste the whole resume — that is too short to read.'); return; }
    const mode = modeSel.value; const p = data.profiles[mode] = data.profiles[mode] || {};
    const undo = [];
    if (!p.resumeText || !p.resumeText.trim()) { remember(undo, mode, 'resumeText'); p.resumeText = text; }
    say(`Read ${text.length.toLocaleString()} characters of pasted text${undo.length ? ` and saved them as the ${modeName(mode)} resume text` : ` (your ${modeName(mode)} resume text was kept — replace it under Resumes & modes if this is newer)`}.`);
    applyParsed(mode, R.parse(text), card, 'the pasted text', 'profile', undo);
    $('#resumePasteText').value = '';
  };
}

// ------------------------------------------------------------------ Samples
function renderSamples() {
  const root = $('#sampleList'); root.innerHTML = '';
  $('#sampleCount').textContent = data.samples.length ? `${data.samples.length} sample(s), ${data.samples.reduce((a, s) => a + (s.text || '').split(/\s+/).length, 0)} words total.` : 'No samples yet.';
  data.samples.forEach((s, i) => {
    const card = el('div', 'card sample');
    const left = el('div'); left.appendChild(el('div', 't', s.title || 'Untitled')); left.appendChild(el('div', 'p', (s.text || '').slice(0, 400))); left.appendChild(el('div', 'hint', `${(s.text || '').split(/\s+/).length} words`));
    card.appendChild(left);
    const rm = el('button', 'btn small danger', 'Remove'); rm.onclick = () => { data.samples.splice(i, 1); save(['samples']); renderSamples(); };
    card.appendChild(rm); root.appendChild(card);
  });
}
$('#addSample').onclick = () => {
  const text = $('#sampleText').value.trim(); if (!text) { toast('Paste some text first.', true); return; }
  data.samples.push({ id: U.uid('s'), title: $('#sampleTitle').value.trim(), text, ts: Date.now() });
  $('#sampleText').value = ''; $('#sampleTitle').value = '';
  save(['samples']); renderSamples(); toast('Sample added');
};

// ------------------------------------------------------------------ Standard answers
function renderStandard() {
  const root = $('#standardList'); root.innerHTML = '';
  const q = ($('#stdFilter').value || '').toLowerCase();
  const table = el('table', 'table');
  table.innerHTML = '<thead><tr><th style="width:40px">On</th><th>Question</th><th>Default</th><th style="width:34%">Your override</th></tr></thead>';
  const tb = el('tbody');
  for (const e of S.list()) {
    if (q && !(e.q.toLowerCase().includes(q) || e.id.includes(q))) continue;
    const ov = data.overrides[e.id] || {};
    const tr = el('tr');
    const tdOn = el('td'); const cb = el('input'); cb.type = 'checkbox'; cb.checked = ov.enabled !== false; cb.onchange = () => { data.overrides[e.id] = { ...(data.overrides[e.id] || {}), enabled: cb.checked }; save(['standardOverrides']); }; tdOn.appendChild(cb); tr.appendChild(tdOn);
    const tdQ = el('td'); tdQ.appendChild(el('div', 'q', e.q)); if (e.confirm) tdQ.appendChild(el('span', 'pill warn', 'check')); if (e.note) tdQ.appendChild(el('div', 'd', e.note)); tr.appendChild(tdQ);
    const tdD = el('td', 'd', e.defaultAnswer); tdD.dataset.label = 'Default:'; tr.appendChild(tdD);   // (the label shows on a phone, where the table's headings are hidden)
    const tdO = el('td'); const inp = el('input'); inp.type = 'text'; inp.placeholder = 'Leave blank to use default'; inp.value = ov.answer || ''; inp.setAttribute('aria-label', 'Your answer to: ' + e.q); inp.oninput = () => { data.overrides[e.id] = { ...(data.overrides[e.id] || {}), answer: inp.value }; save(['standardOverrides']); }; tdO.appendChild(inp); tr.appendChild(tdO);
    tb.appendChild(tr);
  }
  table.appendChild(tb); const box = el('div', 'card tablecard'); box.appendChild(table); root.appendChild(box);
}
$('#stdFilter').oninput = renderStandard;

// ------------------------------------------------------------------ Learned answers
// A saved answer from before Prism 2.26 may be one Prism or the website wrote (see content.js, recordLearned): where
// Prism has an answer of its own it is no longer used. Here: which ones those are, what Prism answers instead, and a
// way to say "this one is mine" — or to drop the ones that only repeat Prism's own answer.
function learnedKind(e) {
  if (!e || e.by === 'you') return { kind: 'yours' };
  const M = globalThis.APMapper;
  let own = null;
  try { own = M && M.ownAnswer ? M.ownAnswer(e, { ...(data.profiles.common || {}), ...(data.profiles[e.mode === 'finance' ? 'finance' : 'tech'] || {}) }, data.overrides) : null; } catch (err) { own = null; }
  if (!own) return { kind: 'gap' };                               // Prism has no answer here: yours is used
  return { kind: M.sameAnswer(e, own) ? 'same' : 'unused', own: own.text };
}
function renderLearned() {
  const root = $('#learnedList'); root.innerHTML = '';
  const q = ($('#learnedFilter').value || '').toLowerCase();
  const kinds = new Map(Object.entries(data.learned).map(([k, e]) => [k, learnedKind(e)]));
  const same = [...kinds].filter(([, v]) => v.kind === 'same').map(([k]) => k), unused = [...kinds].filter(([, v]) => v.kind === 'unused').map(([k]) => k);
  const entries = Object.entries(data.learned).filter(([k, e]) => !q || (e.label || '').toLowerCase().includes(q) || String(e.optionText || e.value || '').toLowerCase().includes(q))
    .sort((a, b) => (kinds.get(b[0]).kind === 'unused') - (kinds.get(a[0]).kind === 'unused') || (b[1].ts || 0) - (a[1].ts || 0));   // the ones to check first
  const any = Object.keys(data.learned).length > 0;
  $('#exportLearned').disabled = $('#clearLearned').disabled = !any;
  if (!entries.length) {
    const box = el('div', 'card empty-state');
    if (any) { box.appendChild(el('p', '', `No learned answer matches “${$('#learnedFilter').value.trim()}”.`)); const clr = el('button', 'btn small', 'Clear the filter'); clr.onclick = () => { $('#learnedFilter').value = ''; renderLearned(); }; box.appendChild(clr); }
    else { box.appendChild(el('h2', '', 'Nothing learned yet')); box.appendChild(el('p', '', 'When an application asks something Prism can’t answer and you type the answer yourself, Prism keeps it here and fills it in next time a similar question comes up. You can also answer a question in the Prism card on the page.')); }
    root.appendChild(box); return;
  }
  if (same.length || unused.length) {
    const box = el('div', 'card learned-review');
    box.appendChild(el('h2', '', 'Saved by an older version'));
    box.appendChild(el('p', 'hint', 'Prism now saves an answer only when you click or type in the field yourself. Older versions also saved what Prism itself, or the website, had put there — so these can’t be told apart from your own answers.'));
    if (unused.length) box.appendChild(el('p', '', `${unused.length} saved answer${unused.length === 1 ? ' differs' : 's differ'} from what Prism answers by itself. ${unused.length === 1 ? 'It is' : 'They are'} no longer used until you say ${unused.length === 1 ? 'it is' : 'they are'} yours (marked “Not used” below).`));
    if (same.length) {
      const row = el('div', 'row'); row.style.marginTop = '8px';
      row.appendChild(el('span', '', `${same.length} saved answer${same.length === 1 ? ' only repeats' : 's only repeat'} what Prism answers by itself.`));
      const b = el('button', 'btn small', same.length === 1 ? 'Remove it' : `Remove these ${same.length}`); b.id = 'pruneLearned';
      b.onclick = () => { for (const k of same) delete data.learned[k]; save(['learned']); renderLearned(); toast(`Removed ${same.length} — Prism answers those by itself.`); };
      row.appendChild(b); box.appendChild(row);
    }
    root.appendChild(box);
  }
  const table = el('table', 'table'); table.innerHTML = '<thead><tr><th>Question</th><th>Answer</th><th>Mode</th><th>Site</th><th></th></tr></thead>';
  const tb = el('tbody');
  for (const [key, e] of entries) {
    const kd = kinds.get(key);
    const tr = el('tr'); if (kd.kind === 'unused') tr.className = 'unused';
    tr.appendChild(el('td', 'q', e.label));
    const tdA = el('td'); const inp = el('input'); inp.type = 'text'; inp.value = e.optionText || e.value || ''; inp.setAttribute('aria-label', 'Answer to: ' + (e.label || ''));
    inp.oninput = () => { e.value = inp.value; e.optionText = e.kind === 'select' || e.kind === 'radio' ? inp.value : ''; e.by = 'you'; save(['learned']); };   // (an answer you type here is yours)
    inp.onchange = () => { if (kd.kind === 'unused' || kd.kind === 'same') renderLearned(); };
    tdA.appendChild(inp);
    if (kd.kind === 'unused') {
      const note = el('div', 'd unused-note');
      note.appendChild(el('span', '', `Not used — Prism answers “${U.clamp(String(kd.own || ''), 60)}” by itself. `));
      const use = el('button', 'btn small', 'Use mine'); use.title = 'This saved answer is yours: use it instead of Prism’s own answer';
      use.onclick = () => { e.by = 'you'; e.ts = Date.now(); save(['learned']); renderLearned(); toast('Saved — Prism will use your answer.'); };
      note.appendChild(use); tdA.appendChild(note);
    }
    tr.appendChild(tdA);
    tr.appendChild(el('td', 'd', e.mode || ''));
    tr.appendChild(el('td', 'd', e.host || ''));
    const tdX = el('td'); const x = el('button', 'btn small danger', 'Forget'); x.onclick = () => { delete data.learned[key]; save(['learned']); renderLearned(); }; tdX.appendChild(x); tr.appendChild(tdX);
    tb.appendChild(tr);
  }
  table.appendChild(tb); const box = el('div', 'card tablecard'); box.appendChild(table); root.appendChild(box);
}
$('#learnedFilter').oninput = renderLearned;
$('#clearLearned').onclick = () => { if (confirm('Forget all learned answers?')) { data.learned = {}; save(['learned']); renderLearned(); } };
$('#exportLearned').onclick = () => download('applypilot-learned.json', JSON.stringify(data.learned, null, 2));

// ------------------------------------------------------------------ Backup & reset
function download(name, text) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' })); a.download = name; a.click(); }
// Backup: everything that is yours — settings (never the API key), profiles, samples, learned answers, standard-answer
// overrides, your application tracker, your memory, your AI documents and job alerts. Caches (job list, alert feed,
// Autopilot queue) are rebuilt by themselves and stay out.
const BACKUP_KEYS = ['tracker', 'brain', 'resumeVersions', 'watches'];
$('#exportAll').onclick = async () => {
  const { apiKey, ...settings } = data.settings;
  const more = await new Promise(res => chrome.storage.local.get(BACKUP_KEYS, res));
  const stamp = U.localDay(new Date());
  download(`prism-backup-${stamp}.json`, JSON.stringify({ app: 'ApplyPilot', version: 2, exportedAt: new Date().toISOString(), settings, profiles: data.profiles, samples: data.samples, learned: data.learned, standardOverrides: data.overrides, tracker: more.tracker || [], brain: more.brain || null, resumeVersions: more.resumeVersions || [], watches: more.watches || [] }, null, 2));
  toast(`Backup saved — ${(more.tracker || []).length} applications, ${((more.brain || {}).items || []).length} memories, ${(more.resumeVersions || []).length} AI documents`);
};
// merging keeps whatever is newer on each side, so importing an old backup never erases recent work
function mergeById(cur, inc, key = 'id', newer = x => x.updatedAt || x.ts || x.savedAt || x.createdAt || 0) {
  const map = new Map((cur || []).map(x => [x[key], x]));
  let added = 0;
  for (const x of inc || []) { if (!x || x[key] == null) continue; const have = map.get(x[key]); if (!have) { map.set(x[key], x); added++; } else if (newer(x) > newer(have)) map.set(x[key], x); }
  return { list: [...map.values()], added };
}
function mergeBrain(cur, inc) {
  if (!inc || !Array.isArray(inc.items)) return { brain: cur, added: 0 };
  const base = cur && Array.isArray(cur.items) ? cur : { version: 1, items: [], companies: {}, stats: {} };
  const seen = new Set(base.items.map(i => i.h || i.id));
  const fresh = inc.items.filter(i => i && !seen.has(i.h || i.id));
  const companies = { ...(inc.companies || {}), ...(base.companies || {}) };
  for (const [k, c] of Object.entries(inc.companies || {})) if (base.companies && base.companies[k]) companies[k] = { ...c, ...base.companies[k], roles: [...new Set([...(base.companies[k].roles || []), ...(c.roles || [])])], urls: [...new Set([...(base.companies[k].urls || []), ...(c.urls || [])])] };
  return { brain: { ...base, items: base.items.concat(fresh).sort((a, b) => (b.ts || 0) - (a.ts || 0)), companies }, added: fresh.length };
}
// A backup is a file anyone could send you, so it never brings the places Prism sends your key or your text to: the
// gateway and API addresses (Settings has no field for either) stay as they are here, the Ollama address comes along
// only when it points at this computer, no helper name or program path comes in, and a model name that isn't a plain
// name is left out (it reaches the Claude Code helper's command line). Everything else in it is restored as before.
const LOCAL_URL = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?(\/[^\s]*)?$/i;
const MODEL_NAME = /^[A-Za-z0-9][A-Za-z0-9._:/@-]{0,99}$/;
function importableSettings(inc) {
  if (!inc || typeof inc !== 'object' || Array.isArray(inc)) return {};
  const out = {};
  for (const [k, v] of Object.entries(inc)) {
    if (['apiKey', 'gatewayUrl', 'apiUrl', 'nativeHost', 'claudePath'].includes(k)) continue;
    if (k === 'ollamaUrl' && !LOCAL_URL.test(String(v || '').trim())) continue;
    if (/Model$/.test(k) && v && !MODEL_NAME.test(String(v))) continue;
    out[k] = v;
  }
  return out;
}
$('#importAll').onclick = () => $('#importFile').click();
$('#importFile').onchange = async () => {
  const f = $('#importFile').files[0]; if (!f) return;
  try {
    const j = JSON.parse(await f.text());
    if (!j || typeof j !== 'object' || !['profiles', 'settings', 'tracker', 'brain', 'learned', 'samples'].some(k => k in j)) throw new Error('this is not a Prism backup');
    const cur = await new Promise(res => chrome.storage.local.get(BACKUP_KEYS.concat(['settings']), res));
    if (j.profiles) data.profiles = j.profiles; if (j.samples) data.samples = j.samples; if (j.learned) data.learned = j.learned; if (j.standardOverrides) data.overrides = j.standardOverrides;
    if (j.settings) { const restored = importableSettings(j.settings); data.settings = {...DEFAULT_SETTINGS, ...(cur.settings || {}), ...restored, apiKey: (cur.settings || {}).apiKey || '' }; }   // the key is never in a backup: keep yours
    const trk = mergeById(cur.tracker, j.tracker), docs = mergeById(cur.resumeVersions, j.resumeVersions), alerts = mergeById(cur.watches, j.watches, 'url');
    const br = mergeBrain(cur.brain, j.brain);
    await put({ profiles: data.profiles, samples: data.samples, learned: data.learned, standardOverrides: data.overrides, settings: data.settings, tracker: trk.list, resumeVersions: docs.list, watches: alerts.list, ...(br.brain ? { brain: br.brain } : {}) });
    base.settings = clone(data.settings); base.profiles = clone(data.profiles); base.samples = clone(data.samples); base.learned = clone(data.learned); base.standardOverrides = clone(data.overrides);
    renderAll(); toast(`Imported — ${trk.added} applications, ${br.added} memories, ${docs.added} AI documents added (your API key was kept)`);
  } catch (e) { toast('Import failed: ' + e.message, true); }
  $('#importFile').value = '';
};
// The store package ships an empty bundled profile (data/seed.json): nothing to restore there, so no button.
let seedName = '';
fetch(chrome.runtime.getURL('data/seed.json')).then(r => r.json()).then(s => { seedName = String((((s || {}).profiles || {}).common || {}).firstName || '').trim(); }).catch(() => {})
  .then(() => { const b = $('#restoreSeed'); if (b && !seedName) (b.closest('.dz-row') || b).remove(); });
$('#restoreSeed').onclick = async () => {
  if (!confirm(`Replace the current profile and resumes with the bundled ones (${seedName}, Tech + Finance)? Learned answers and samples are kept.`)) return;
  const r = await send({ type: 'seed.restore' });
  if (!r.ok) { toast('Restore failed: ' + r.error, true); return; }
  await load(); renderAll(); toast('Bundled profile restored');
};
$('#clearAll').onclick = async () => { if (!confirm('Delete ALL Prism data in this browser? This cannot be undone.')) return; await new Promise(res => chrome.storage.local.clear(res)); await load(); renderAll(); toast('Cleared'); };

// ------------------------------------------------------------------ init
async function load() {
  const d = await store(['settings', 'profiles', 'samples', 'learned', 'standardOverrides']);
  data.settings = { ...DEFAULT_SETTINGS, ...(d.settings || {}) };
  data.profiles = d.profiles || { common: {}, tech: {}, finance: {} };
  data.profiles.common = data.profiles.common || {}; data.profiles.tech = data.profiles.tech || {}; data.profiles.finance = data.profiles.finance || {};
  data.samples = d.samples || []; data.learned = d.learned || {}; data.overrides = d.standardOverrides || {};
  base.settings = clone(data.settings); base.profiles = clone(data.profiles); base.samples = clone(data.samples); base.learned = clone(data.learned); base.standardOverrides = clone(data.overrides);
}
function renderAll() { renderSettings(); renderProfile(); renderModes(); renderSamples(); renderStandard(); renderLearned(); setupProfileImport(); renderStart(); }
(async () => {
  await load();
  if (!data.profiles.common.firstName) { const r = await send({ type: 'seed.ensure' }); if (r.ok && r.result && r.result.seeded) await load(); }
  renderAll();
  showSection(location.hash.slice(1) || 'start');
})();

// ------------------------------------------------------------------ Get started: what Prism still needs
// Every item is read from what is saved, so it ticks itself as soon as the resume, transcript or answer is in.
let startExtra = { watches: [], tracker: [] };                        // the dashboard's job alerts and applications
let setupOpen = false;                                                // "Show what Prism has" stays open across redraws
const filledIn = v => !isEmpty(v) && !(typeof v === 'string' && !v.trim());
const hasFile = f => !!(f && f.base64);
const shortDate = t => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const dayStart = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const daysTo = t => Math.round((dayStart(t) - dayStart(Date.now())) / 864e5);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
function flash(node) { if (!node) return; node.classList.remove('hit'); void node.offsetWidth; node.classList.add('hit'); setTimeout(() => node.classList.remove('hit'), 1900); }
function goMode(mode) {
  if (location.hash !== '#resumes') location.hash = '#resumes';
  setTimeout(() => {
    const box = document.querySelector(`.mode-card[data-mode="${mode}"] .file-box`); if (!box) return;
    box.scrollIntoView({ block: 'center', behavior: 'smooth' }); flash(box);
    const b = box.querySelector('button'); if (b) b.focus({ preventScroll: true });
  }, 60);
}
const KEY_NAME = { firstName: 'first name', lastName: 'last name', email: 'email', phone: 'phone', school: 'university', degree: 'degree', gradYear: 'graduation year', gpa: 'GPA', workAuthorized: 'work authorization', needSponsorship: 'sponsorship', targetTerm: 'internship term', availableStart: 'start date' };
function setupItems() {
  const c = data.profiles.common || {}, P = data.profiles;
  const missing = keys => keys.filter(k => !filledIn(c[k]));
  const missText = m => 'Missing: ' + m.map(k => KEY_NAME[k] || k).join(', ') + '.';
  const yn = v => (v === 'yes' ? 'yes' : v === 'no' ? 'no' : '—');
  const contact = missing(['firstName', 'lastName', 'email', 'phone']), edu = missing(['school', 'degree', 'gradYear', 'gpa']);
  const auth = missing(['workAuthorized', 'needSponsorship']), term = missing(['targetTerm', 'availableStart']);
  const resume = mode => {
    const p = P[mode] || {}, ok = hasFile(p.resumeFile);
    return { id: 'resume-' + mode, t: `${modeName(mode)} resume`, done: ok, act: ok ? 'Review' : 'Upload', go: () => goMode(mode),
      detail: ok ? `${p.resumeFile.name}${p.resumeUpdated ? ' · updated ' + shortDate(p.resumeUpdated) : ''}` : `The resume you send to ${mode === 'finance' ? 'banks and finance firms' : 'tech companies'} (PDF or Word). Prism attaches it to “Resume/CV” fields.` };
  };
  const n = data.samples.length, words = data.samples.reduce((a, s) => a + String(s.text || '').split(/\s+/).filter(Boolean).length, 0);
  const w = startExtra.watches.length;
  return [
    { id: 'contact', t: 'Name, email and phone', done: !contact.length, act: contact.length ? 'Add' : 'Review', go: () => goField(contact[0] || 'firstName'),
      detail: contact.length ? missText(contact) : [[c.preferredName || c.firstName, c.lastName].filter(Boolean).join(' '), c.email, c.phone].filter(Boolean).join(' · ') },
    resume('tech'), resume('finance'),
    { id: 'education', t: 'University, graduation year and GPA', done: !edu.length, act: edu.length ? 'Add' : 'Review', go: () => goField(edu[0] || 'gpa'),
      detail: edu.length ? missText(edu) : `${c.school} · class of ${c.gradYear} · GPA ${c.gpa}` },
    { id: 'transcript', t: 'Transcript (PDF)', done: hasFile(c.transcriptFile), act: hasFile(c.transcriptFile) ? 'Review' : 'Upload', go: () => goField('__transcript'),
      detail: hasFile(c.transcriptFile) ? c.transcriptFile.name : 'Many finance applications ask for an unofficial transcript. Upload it once and Prism attaches it for you.' },
    { id: 'auth', t: 'Work authorization and sponsorship', done: !auth.length, act: auth.length ? 'Answer' : 'Review', go: () => goField(auth[0] || 'workAuthorized'),
      detail: auth.length ? 'Almost every application asks both. ' + missText(auth) : `Authorized to work in the US: ${yn(c.workAuthorized)} · needs sponsorship: ${yn(c.needSponsorship)}` },
    { id: 'term', t: 'Internship term and start date', done: !term.length, act: term.length ? 'Add' : 'Review', go: () => goField(term[0] || 'targetTerm'),
      detail: term.length ? missText(term) : `${c.targetTerm} · available ${c.availableStart}` },
    { id: 'samples', t: 'Two or more essay samples', done: n >= 2, act: n >= 2 ? 'Review' : 'Add', go: () => { location.hash = '#samples'; setTimeout(() => { const t = $('#sampleText'); if (t) { t.focus(); flash(t); } }, 80); },
      detail: n ? `${plural(n, 'sample')} · ${words.toLocaleString()} words${n < 2 ? ' — add one more so essays sound like you' : ''}` : 'Paste 2–5 things you wrote (past essays, a cover letter) so Claude writes in your voice.' },
    { id: 'alerts', t: 'Job alerts for the companies you want', done: w > 0, act: w ? 'Open ↗' : 'Set up ↗', href: '../tracker/tracker.html#alerts',
      detail: w ? `Watching ${plural(w, 'career site')}.` : 'Banks and many firms post summer analyst programs only on their own career sites. Watch them and Prism tells you when a role opens.' }
  ];
}
function renderStart() {
  const box = $('#setup'); if (!box || !data.profiles) return;
  const items = setupItems(), done = items.filter(i => i.done).length, left = items.length - done;
  const pill = $('#startLeft'); if (pill) { pill.hidden = !left; pill.textContent = left; pill.title = `${left} to do`; }
  box.classList.toggle('all-done', !left);
  const head = el('div', 'setup-head');
  const ring = el('div', 'ring'); ring.style.setProperty('--p', Math.round((done / items.length) * 100)); ring.setAttribute('role', 'img'); ring.setAttribute('aria-label', `${done} of ${items.length} done`);
  ring.appendChild(el('span', '', `${done}/${items.length}`)); head.appendChild(ring);
  const ht = el('div'); ht.appendChild(el('h2', '', left ? `${plural(left, 'thing')} left to set up` : 'You’re all set'));
  ht.appendChild(el('div', 'hint', left ? 'Finish these and most applications fill in with one click.' : 'Prism has what most applications ask for. Got a new resume? Drop it under Resumes & modes and Prism re-reads it.'));
  head.appendChild(ht); box.replaceChildren(head);
  const list = el('ol', 'setup-list');
  const next = items.find(i => !i.done);                                // the next step gets the one primary button
  for (const it of items.filter(i => !i.done).concat(items.filter(i => i.done))) {     // what's missing first
    const li = el('li', 'setup-item' + (it.done ? ' done' : '')); li.dataset.item = it.id;
    li.appendChild(el('span', 'tick', it.done ? '✓' : ''));
    const tx = el('div', 'si-text'); tx.appendChild(el('b', '', it.t)); tx.appendChild(el('div', 'hint', it.detail)); li.appendChild(tx);
    const cls = 'btn small' + (it === next ? ' primary' : '');
    const b = it.href ? el('a', cls, it.act) : el('button', cls, it.act);
    if (it.href) b.href = it.href; else { b.type = 'button'; b.onclick = it.go; }
    b.setAttribute('aria-label', `${it.act.replace(' ↗', '')}: ${it.t}`);
    li.appendChild(b); list.appendChild(li);
  }
  if (left) box.appendChild(list);
  else {                                                                 // all done: the list folds away, one click to see it
    const more = el('details', 'setup-more'); more.open = setupOpen; more.ontoggle = () => { setupOpen = more.open; };
    more.appendChild(el('summary', '', `Show what Prism has (${items.length} items)`)); more.appendChild(list); box.appendChild(more);
  }
  renderWeek();
}
// "This week" from the tracker: saved jobs that close within 7 days and follow-ups due (the dashboard has the rest)
function renderWeek() {
  const box = $('#week'); if (!box) return;
  const list = startExtra.tracker || [], now = Date.now();
  box.hidden = false; box.replaceChildren();
  const head = el('div', 'week-head'); head.appendChild(el('h2', '', 'This week'));
  const open = el('a', 'btn small', 'Open dashboard ↗'); open.href = '../tracker/tracker.html#applications'; head.appendChild(open); box.appendChild(head);
  if (!list.length) { box.appendChild(el('p', 'hint', 'No applications tracked yet. Save a job from the Prism card on any posting, or browse Job matches on the dashboard.')); return; }
  const count = s => list.filter(i => i.status === s).length;
  const stats = [['Saved', count('Saved')], ['Applied', count('Applied') + count('Online assessment')], ['Interviewing', count('Interviewing')], ['Offers', count('Offer')]];
  const row = el('div', 'week-stats'); for (const [l, v] of stats) { const s = el('div', 'wstat'); s.appendChild(el('b', '', String(v))); s.appendChild(el('span', '', l)); row.appendChild(s); } box.appendChild(row);
  const due = list.filter(i => i.status === 'Saved' && i.deadline && i.deadline >= now && daysTo(i.deadline) <= 7).map(i => ({ i, t: i.deadline, what: 'closes' }));
  const fu = list.filter(i => i.followUp && !['Rejected', 'Withdrawn'].includes(i.status) && daysTo(i.followUp) <= 7).map(i => ({ i, t: i.followUp, what: 'follow up' }));
  const next = due.concat(fu).sort((a, b) => a.t - b.t).slice(0, 6);
  if (!next.length) { box.appendChild(el('p', 'hint', 'Nothing closes or needs a follow-up in the next 7 days.')); return; }
  const ul = el('ul', 'week-list');
  for (const { i, t, what } of next) {
    const d = daysTo(t), when = d < 0 ? `${what === 'follow up' ? 'overdue' : 'closed'} · ${shortDate(t)}` : d === 0 ? 'today' : d === 1 ? 'tomorrow' : `${shortDate(t)} · ${d} days`;
    const li = el('li', d <= 1 ? 'soon' : ''); const a = el('a'); a.href = '../tracker/tracker.html#applications';
    a.appendChild(el('b', '', i.company || 'A job')); a.appendChild(document.createTextNode(` — ${U.clamp(i.title || '', 48)}`));
    li.appendChild(a); li.appendChild(el('span', 'when', `${what === 'closes' ? 'Closes' : 'Follow up'} ${when}`)); ul.appendChild(li);
  }
  box.appendChild(ul);
}
chrome.storage.local.get(['watches', 'tracker'], d => { startExtra = { watches: d.watches || [], tracker: d.tracker || [] }; renderStart(); });
chrome.storage.onChanged.addListener((ch, area) => {
  if (area !== 'local') return;
  if (ch.watches) startExtra.watches = ch.watches.newValue || [];
  if (ch.tracker) startExtra.tracker = ch.tracker.newValue || [];
  if (ch.watches || ch.tracker || ch.profiles || ch.samples) setTimeout(renderStart, 0);   // after the page has folded the change in
});

// ------------------------------------------------------------------ Search settings (sidebar)
// Every label, switch and card title on this page, the standard-answer questions, and the settings that live on the
// dashboard. Choosing a result opens its section and highlights the field.
const DASH_SETTINGS = [
  ['Fields to autofill', 'Turn off groups you fill by hand: salary, demographics, cover letter…', 'ai'],
  ['Continuously autofill multi-page applications', '', 'ai'],
  ['Essay tone, length, what to emphasise or avoid', '', 'ai'],
  ['Log an application in the tracker when I press Submit', '', 'ai'],
  ['Job alerts: titles to include or skip, how often to check', '', 'alerts'],
  ['Desktop notifications and deadline reminders', '', 'alerts'],
  ['Watch investment banks (starter packs)', '', 'alerts'],
  ['Job matches filters: sponsorship, U.S. only, remote, term', '', 'jobs'],
  ['Export applications (CSV)', '', 'applications'],
  ['Memory: reuse answers I already wrote', '', 'brain']
];
function labelText(n) {
  if (n.tagName === 'BUTTON' && n.getAttribute('aria-label')) return n.getAttribute('aria-label');
  if (n.tagName !== 'LABEL') return n.textContent.replace(/\s+/g, ' ').trim();
  const c = n.cloneNode(true); c.querySelectorAll('input, select, textarea, .pill, .hint, .file-box').forEach(x => x.remove());
  return c.textContent.replace(/\s+/g, ' ').trim();
}
function searchEntries() {
  const out = [];
  for (const sec of document.querySelectorAll('main .sec')) {
    if (sec.id === 'start') continue;
    const where = ((sec.querySelector('h1') || {}).textContent || '').trim();
    out.push({ text: where, where: 'Section', sec: sec.id, hint: sec.dataset.keywords || '' });   // (words a section answers to: "analytics" finds Privacy & data)
    for (const n of sec.querySelectorAll('h2, h3, label:not(.inline), label.check, button[id]')) {
      if (n.closest('[hidden], #standardList, #learnedList, #apQueue, #sampleList, [data-role="diff"], .exp')) continue;   // long lists have their own filter
      const text = labelText(n); if (text.length < 2 || text === where) continue;
      const card = n.closest('.card'), h2 = card && card.querySelector('h2'), sub = h2 && h2 !== n ? h2.textContent.trim() : '';
      out.push({ text, where: where + (sub ? ' › ' + sub : ''), sec: sec.id, node: n });
    }
  }
  for (const e of S.list()) out.push({ text: e.q, where: 'Standard answers', sec: 'standard', std: e.q, weak: true });
  for (const [text, hint, h] of DASH_SETTINGS) out.push({ text, hint, where: 'Dashboard ↗', href: '../tracker/tracker.html#' + h });
  return out;
}
const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function searchScore(q, e) {
  const t = e.text.toLowerCase(), words = q.split(/\s+/).filter(Boolean);
  let s = t === q ? 100 : t.startsWith(q) ? 80 : words.every(x => new RegExp('(^|[^a-z0-9])' + reEsc(x)).test(t)) ? 60 : t.includes(q) ? 40
    : words.every(x => `${t} ${(e.where || '').toLowerCase()} ${(e.hint || '').toLowerCase()}`.includes(x)) ? 20 : 0;
  if (s && e.weak) s -= 15;
  return s;
}
const srch = { list: [], active: -1 };
function closeSearch() { const r = $('#setResults'); r.hidden = true; r.replaceChildren(); $('#setSearch').setAttribute('aria-expanded', 'false'); $('#setSearch').removeAttribute('aria-activedescendant'); srch.list = []; srch.active = -1; }
function markText(text, q) {
  const span = el('span'), i = text.toLowerCase().indexOf(q);
  if (i < 0 || !q) { span.textContent = text; return span; }
  span.append(text.slice(0, i), el('mark', '', text.slice(i, i + q.length)), text.slice(i + q.length));
  return span;
}
function runSearch() {
  const inp = $('#setSearch'), box = $('#setResults'), q = inp.value.trim().toLowerCase();
  if (!q) { closeSearch(); return; }
  const seen = new Set();
  srch.list = searchEntries().map(e => ({ e, s: searchScore(q, e) })).filter(x => x.s > 0)
    .sort((a, b) => b.s - a.s || a.e.text.length - b.e.text.length)
    .filter(x => { const k = x.e.text + '|' + x.e.where; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 8).map(x => x.e);
  srch.active = srch.list.length ? 0 : -1;
  box.replaceChildren();
  if (!srch.list.length) box.appendChild(el('div', 'sr-none', `No setting matches “${inp.value.trim()}”.`));
  srch.list.forEach((e, i) => {
    const o = el('div', 'sr'); o.id = 'sr-' + i; o.setAttribute('role', 'option');
    o.appendChild(markText(U.clamp(e.text, 90), q)); o.appendChild(el('small', '', e.where));
    o.onmousedown = ev => ev.preventDefault();                          // keep the focus in the box until the click lands
    o.onclick = () => openResult(e);
    o.onmousemove = () => { if (srch.active !== i) { srch.active = i; paintActive(); } };
    box.appendChild(o);
  });
  box.hidden = false; inp.setAttribute('aria-expanded', 'true'); paintActive();
}
function paintActive() {
  $('#setResults').querySelectorAll('.sr').forEach((o, i) => { o.classList.toggle('on', i === srch.active); o.setAttribute('aria-selected', String(i === srch.active)); });
  if (srch.active >= 0) $('#setSearch').setAttribute('aria-activedescendant', 'sr-' + srch.active); else $('#setSearch').removeAttribute('aria-activedescendant');
}
function openResult(e) {
  closeSearch(); $('#setSearch').value = '';
  if (e.href) { location.href = e.href; return; }
  if (e.std != null) { $('#stdFilter').value = e.std; renderStandard(); }
  if (location.hash !== '#' + e.sec) location.hash = e.sec;
  setTimeout(() => {
    let n = e.node && e.node.isConnected ? e.node : null;
    if (!n && e.node) n = [...document.querySelectorAll(`#${e.sec} h2, #${e.sec} h3, #${e.sec} label`)].find(x => labelText(x) === e.text) || null;   // the list was redrawn meanwhile
    if (!n && e.std != null) n = document.querySelector('#standardList tbody tr');
    if (!n) return;
    const target = n.matches('label') ? (n.querySelector('input, select, textarea, button') || n) : n;
    n.scrollIntoView({ block: 'center', behavior: 'smooth' });
    if (target.matches('input, select, textarea, button')) target.focus({ preventScroll: true });
    flash(n.matches('label') ? n : n.closest('.card') || n);
  }, 80);
}
{
  const inp = $('#setSearch');
  inp.addEventListener('input', runSearch);
  inp.addEventListener('focus', () => { if (inp.value.trim()) runSearch(); });
  inp.addEventListener('blur', () => setTimeout(closeSearch, 120));
  inp.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { if (!srch.list.length) return; e.preventDefault(); srch.active = (srch.active + (e.key === 'ArrowDown' ? 1 : -1) + srch.list.length) % srch.list.length; paintActive(); }
    else if (e.key === 'Enter') { e.preventDefault(); if (srch.list[srch.active]) openResult(srch.list[srch.active]); }
    else if (e.key === 'Escape') { if (!$('#setResults').hidden) closeSearch(); else { inp.value = ''; inp.blur(); } }
  });
  document.addEventListener('keydown', e => {                            // "/" or Ctrl/⌘+K: jump to the search box
    const typing = e.target.closest && e.target.closest('input, textarea, select, [contenteditable="true"]');
    if ((e.key === '/' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k')) { e.preventDefault(); inp.focus(); inp.select(); }
  });
}


// ------------------------------------------------------------------ Autopilot
const AP_DEF = { enabled: true, maxOpen: 5, intervalMinutes: 30, draftEssays: true, includeSignIn: false, allowUnclear: true, skipVideo: true, closeAfterSubmit: true, aiEligibility: true };
function apCfg() { return { ...AP_DEF, ...((data.settings || {}).autopilot || {}) }; }
function apSet(patch) { data.settings.autopilot = { ...apCfg(), ...patch }; save(['settings']); setTimeout(() => chrome.runtime.sendMessage({ type: 'autopilot.schedule' }, () => void chrome.runtime.lastError), 300); }
const esc2 = x => String(x == null ? '' : x).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function renderAutopilot() {
  if (!document.getElementById('apEnabled') || !data.settings) return;
  const c = apCfg();
  $('#apEnabled').checked = !!c.enabled; $('#apMaxOpen').value = c.maxOpen; $('#apInterval').value = c.intervalMinutes;
  if (!c.enabled && !$('#apStatus').textContent) $('#apStatus').textContent = data.settings.apPaused281 ? 'Paused — you asked to stop applications for now. Tick "Autopilot on" when you want it to resume; nothing opens until then.' : 'Off.';
  $('#apEssays').checked = c.draftEssays !== false; $('#apSignIn').checked = !!c.includeSignIn; $('#apUnclear').checked = c.allowUnclear !== false; { const v = $('#apVideo'); if (v) v.checked = c.skipVideo !== false; } $('#apClose').checked = c.closeAfterSubmit !== false; $('#apAiElig').checked = c.aiEligibility !== false; $('#apOnePer').checked = c.onePerCompany !== false;
  chrome.runtime.sendMessage({ type: 'ollama.models' }, r => {
    const s = data.settings;
    const api = s.connection === 'api' && s.apiKey;
    $('#apAi').textContent = s.connection === 'claudecode' ? `AI: Claude Code on this computer (your Claude plan) for eligibility checks; essays by ${s.autoEssaysClaudeCode ? 'Claude Code too' : 'your local model, if Ollama is running'}.` : api ? 'AI: your API key' + (s.ollamaBackup !== false ? ' (Ollama as backup)' : '') + '.' : (r && r.ok && r.result.length ? `AI: your local Ollama (${s.ollamaModel || (r.result.find(m => /^qwen3/.test(m)) || r.result[0])}).` : 'AI: none reachable — start Ollama (or add an API key) so essays and eligibility checks can use AI. Forms still fill without it.');
  });
  chrome.runtime.sendMessage({ type: 'autopilot.queue' }, r => {
    const q = (r && r.ok && r.result) || [];
    const label = { queued: 'Queued', filling: 'Filling…', ready: 'Ready — review & submit', 'needs-signin': 'Needs you to sign in', 'needs-you': 'Needs you', ineligible: 'Not eligible — skipped', closed: 'Closed', skipped: 'Skipped', submitted: 'Submitted' };
    const open = q.filter(x => ['filling', 'ready', 'needs-signin', 'needs-you'].includes(x.status));
    $('#apCounts').textContent = `${open.length} of ${apCfg().maxOpen} open · ${q.filter(x => x.status === 'submitted').length} submitted · ${q.filter(x => x.status === 'ineligible').length} skipped as not eligible`;
    const box = $('#apQueue'); box.innerHTML = '';
    if (!q.length) { box.innerHTML = '<p class="muted">Nothing prepared yet.</p>'; return; }
    const show = (q.filter(x => x.status !== 'ineligible').slice(0, 50)).concat(document.getElementById('apShowInelig').checked ? q.filter(x => x.status === 'ineligible').slice(0, 50) : []);
    for (const it of show) {
      const row = document.createElement('div'); row.className = 'card aprow'; row.style.cssText = 'display:flex;gap:10px;align-items:center;justify-content:space-between;padding:10px 14px';
      const el = it.eligibility || {};
      const why = (el.reasons && el.reasons.length ? el.reasons : el.notes || []).slice(0, 2).join(' ');
      const left = document.createElement('div');
      left.innerHTML = `<b>${esc2(it.company)}</b> — ${esc2(it.title)}<div class="muted">${label[it.status] || esc2(it.status)}${it.note ? ' · ' + esc2(it.note) : ''}${it.filled ? ` · ${it.filled} filled` : ''}${it.essays ? ` · ${it.essays} essay draft${it.essays > 1 ? 's' : ''}` : ''}</div>${why ? `<div class="muted" style="font-size:12px">${esc2(why)}</div>` : ''}`;
      const right = document.createElement('div'); right.style.cssText = 'display:flex;gap:6px;flex-shrink:0';
      if (!['submitted', 'skipped', 'ineligible'].includes(it.status)) {
        const o = document.createElement('button'); o.className = 'btn'; o.textContent = 'Open'; o.onclick = () => chrome.runtime.sendMessage({ type: 'autopilot.open', id: it.id }, renderAutopilot);
        const k = document.createElement('button'); k.className = 'btn'; k.textContent = 'Skip'; k.onclick = () => chrome.runtime.sendMessage({ type: 'autopilot.dismiss', id: it.id }, renderAutopilot);
        right.append(o, k);
      }
      row.append(left, right); box.appendChild(row);
    }
  });
}
if (document.getElementById('apEnabled')) {
  $('#apEnabled').onchange = e => apSet({ enabled: e.target.checked });
  $('#apMaxOpen').onchange = e => apSet({ maxOpen: Math.max(1, Math.min(10, +e.target.value || 5)) });
  $('#apInterval').onchange = e => apSet({ intervalMinutes: Math.max(15, Math.min(720, +e.target.value || 30)) });
  $('#apEssays').onchange = e => apSet({ draftEssays: e.target.checked });
  $('#apSignIn').onchange = e => apSet({ includeSignIn: e.target.checked });
  $('#apUnclear').onchange = e => apSet({ allowUnclear: e.target.checked });
  { const v = $('#apVideo'); if (v) v.onchange = e => apSet({ skipVideo: e.target.checked }); }
  $('#apClose').onchange = e => apSet({ closeAfterSubmit: e.target.checked });
  $('#apAiElig').onchange = e => apSet({ aiEligibility: e.target.checked });
  $('#apOnePer').onchange = e => apSet({ onePerCompany: e.target.checked });
  $('#apShowInelig').onchange = renderAutopilot;
  $('#apRun').onclick = () => { $('#apStatus').textContent = 'Running… checking eligibility and opening tabs in your Chrome window.'; chrome.runtime.sendMessage({ type: 'autopilot.run' }, r => { $('#apStatus').textContent = r && r.ok ? (r.result.busy ? 'Already running.' : r.result.note || `Read ${r.result.checked || 0} postings: opened ${r.result.added || 0}, ${r.result.ready || 0} ready, ${r.result.skipped || 0} not eligible.`) : 'Failed: ' + ((r && r.error) || ''); renderAutopilot(); }); };
  setInterval(() => { if (location.hash === '#autopilot') renderAutopilot(); }, 5000);
  setTimeout(renderAutopilot, 600);
}
