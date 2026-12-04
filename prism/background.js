/* ApplyPilot background service worker (MV3, module).
   - Tracks the last real web tab so the popup can target it even when opened as a page.
   - Persists learned answers sent by the content script.
   - Talks to the Claude API when the user has chosen API mode (optional).
   - Opens claude.ai with a prefilled prompt for the no-API-key mode. */
import './lib/util.js';
import './lib/mapper.js';
import './lib/prompts.js';
import './lib/voice.js';
import './lib/answers.js';
import './lib/aiClient.js';
import './lib/keywords.js';
import './lib/jobs.js';
import './data/coverLetters.js';
import './lib/eligibility.js';
import './lib/brain.js';

const P = globalThis.APPrompts;
const U = globalThis.APUtil;
const K = globalThis.APKeywords;
const M = globalThis.APMapper;
const J = globalThis.APJobs;
const E = globalThis.APElig;
const B = globalThis.APBrain;
const A = globalThis.APAI;

const DEFAULT_SETTINGS = {
  connection: 'claudeai',        // 'claudeai' (no API key, prompts open in claude.ai) | 'api' | 'local' (Ollama) | 'claudecode' (Claude Code on this computer, through Prism's helper)
  autoEssaysClaudeCode: false,   // with Claude Code: automatic essays (after Fill, Autopilot) may use it too — your plan's limits, so off unless you tick it
  gatewayModel: 'google/gemini-2.5-flash',
  ollamaUrl: 'http://localhost:11434', ollamaModel: '', ollamaBackup: true, ollamaAuto: true, ollamaVoiceOn: true, ollamaVoice: '', autoEssays: true,   // autoEssays: after a fill, the local model writes the essay answers and puts them in their boxes   // ollamaAuto: with no API key, automatic tasks use your local Ollama
  autopilot: { enabled: true, maxOpen: 5, intervalMinutes: 30, draftEssays: true, includeSignIn: false, allowUnclear: true, closeAfterSubmit: true, aiEligibility: true, usOnly: true, onePerCompany: true },   // local model (connection 'local', or backup when the API fails)   // used when the key is a Vercel AI Gateway key (vck_…)
  apiKey: '',
  essayModel: 'claude-opus-5-5',     // essays, cover letters, tailoring
  fastModel: 'claude-sonnet-5-5',    // reading resumes (PDF scans too) and the eligibility check
  mapModel: 'claude-haiku-5-5',      // answering form fields the rules can't (Haiku: built for extraction, fastest, cheapest)
  learnFromEdits: true,
  panelEnabled: true,
  basicForms: true,
  aiMapping: true,
  overwrite: false,
  mode: 'tech',
  autoTrack: true,               // log applications when you press Submit
  autoCloseSubmitted: true,      // close the tab a few seconds after the confirmation page ("Keep open" on the card)
  memoryReuse: true,             // Brain: answer a question you've already answered from memory instead of generating it again
  aiStyle: { tone: 'natural', length: 'balanced', emphasize: '', avoid: '' },
  alerts: { enabled: true, intervalHours: 6, include: 'intern, internship, summer 2028, summer analyst, co-op, 2028', exclude: 'senior, staff, principal, manager, director, phd, ph.d, postdoc', notify: true }
};

// ------------------------------------------------------------------ storage helpers
async function getStore(keys) { return chrome.storage.local.get(keys); }
async function setStore(obj) { return chrome.storage.local.set(obj); }
// Content scripts get no access to Prism's storage. Chrome lets them read and write all of chrome.storage.local by
// default, so code running in Prism's world on any site (a compromised renderer, say) could read the profile and the
// API key, or plant an Ollama address, past the message gate (PAGE_TYPES). Everything the pages' scripts need goes through
// those messages; extension pages and this worker keep full access. Set on every start of the worker (and at browser
// start, onStartup), in case the setting does not outlive it.
function lockStorage() {
  try { const p = chrome.storage.local.setAccessLevel && chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' }); if (p && p.catch) p.catch(e => console.warn('storage access level', e)); }
  catch (e) { console.warn('storage access level', e); }
}
lockStorage();
if (chrome.runtime.onStartup) chrome.runtime.onStartup.addListener(lockStorage);

async function getSettings() {
  const { settings } = await getStore('settings');
  const s = { ...DEFAULT_SETTINGS, ...(settings || {}) };
  // Field mapping has its own model now (Nov 2026). If you had picked a model other than the old default for "field
  // mapping & resume", mapping keeps using your pick; otherwise it moves to the new default (Haiku 5.5).
  if (settings && !settings.mapModel && settings.fastModel && settings.fastModel !== DEFAULT_SETTINGS.fastModel) s.mapModel = settings.fastModel;
  return s;
}

// ------------------------------------------------------------------ one writer at a time per stored list
// Every update of a shared store is read → change → write. Two at once (Autopilot preparing tabs while you apply, two
// tabs filling, a memory being used while another is saved) overwrote each other: 25 simultaneous tracker saves kept 1,
// 25 memory saves kept 2. Updates of the same key now queue behind each other.
const _locks = new Map();
function withLock(key, fn) {
  const prev = _locks.get(key) || Promise.resolve();
  const run = prev.catch(() => {}).then(() => fn());
  _locks.set(key, run.catch(() => {}));
  return run;
}

// ------------------------------------------------------------------ Brain (memory of everything written / applied to)
let brainBuilding = null;
async function brainGet() {
  const { brain } = await getStore('brain');
  if (brain && brain.version) return B.ensure(brain);
  if (!brainBuilding) brainBuilding = (async () => {           // first run: index what the other stores already hold
    const { tracker = [], resumeVersions = [], learned = {} } = await getStore(['tracker', 'resumeVersions', 'learned']);
    const b = B.rebuild(B.empty(), { tracker, resumeVersions, learned });
    await setStore({ brain: b }); return b;
  })().finally(() => { brainBuilding = null; });
  return brainBuilding;
}
async function brainSet(b) { await setStore({ brain: b }); return b; }
// read → change → write the memory as one step; fn may return a replacement brain as { brain }
async function brainMutate(fn) { return withLock('brain', async () => { let b = await brainGet(); const r = await fn(b); if (r && r.brain && Array.isArray(r.brain.items)) b = r.brain; await brainSet(b); return r; }); }
async function brainRemember(item) { return brainMutate(b => B.remember(b, item)); }
async function brainCompany(info) { await brainMutate(b => { B.rememberCompany(b, info); }); }
async function brainTouch(ids) { const list = (ids || []).filter(Boolean); if (list.length) await brainMutate(b => { for (const id of list) B.touch(b, id); }); }
async function brainRebuild() {
  const { tracker = [], resumeVersions = [], learned = {} } = await getStore(['tracker', 'resumeVersions', 'learned']);
  const r = await brainMutate(b => ({ brain: B.rebuild(b, { tracker, resumeVersions, learned }) }));
  return B.stats(r.brain);
}

// ------------------------------------------------------------------ bundled seed (profile + resumes)
async function loadSeed() {
  const res = await fetch(chrome.runtime.getURL('data/seed.json'));
  const seed = await res.json();
  // The store package ships an empty seed (tools/build.mjs): every reader below can still count on the three profiles.
  const p = seed.profiles || {};
  seed.profiles = { ...p, common: p.common || {}, tech: p.tech || {}, finance: p.finance || {} };
  if (!Array.isArray(seed.samples)) seed.samples = [];
  return seed;
}
async function ensureSeed(force = false) {
  const { profiles } = await getStore('profiles');
  const hasProfile = profiles && profiles.common && profiles.common.firstName;
  if (hasProfile && !force) return { seeded: false };
  const seed = await loadSeed();
  // an empty bundled profile never replaces what you have typed so far (everything but your first name, say)
  if (profiles && !force && !seed.profiles.common.firstName) return { seeded: false };
  const patch = { profiles: seed.profiles };
  const cur = await getStore(['samples', 'standardOverrides']);
  if (!cur.samples) patch.samples = seed.samples || [];
  if (!cur.standardOverrides) patch.standardOverrides = {};
  patch.seedVersion = seed.version || 1;
  await setStore(patch);
  return { seeded: true };
}

// Non-destructive upgrade: when a newer bundled seed ships, fill in fields the user has not set.
const SEED_FILL_COMMON = ['school', 'degree', 'educationLevel', 'startMonth', 'startYear', 'gradMonth', 'gradYear', 'nationality', 'citizenshipCountry', 'voiceNotes', 'gpa', 'gpaExact', 'gpaScale', 'transcriptFile', 'transcriptText', 'courses', 'highSchool', 'location', 'salutation', 'address1', 'address2', 'zip', 'citizenshipStatus', 'weeksAvailable', 'hoursPerWeek', 'educationCompleted', 'activitiesText', 'certifications', 'honors', 'timezone', 'phoneCountryCode', 'summerOffer'];
const SEED_FILL_MODE = ['coursework', 'majorOptions', 'headline', 'summary', 'targetRoles', 'interests'];
async function upgradeSeed() {
  const { profiles, seedVersion } = await getStore(['profiles', 'seedVersion']);
  if (!profiles || !profiles.common || !profiles.common.firstName) return { upgraded: false };
  const seed = await loadSeed();
  if ((seedVersion || 1) >= (seed.version || 1)) return { upgraded: false };
  // The bundled profile is the owner's: never pour his details (school dates, transcript, salutation, nationality, writing
  // samples …) into someone else's profile — one read from their resume after "Clear all", say.
  const same = (a, b) => !!String(a || '').trim() && String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
  const sc = seed.profiles.common || {}, pc = profiles.common;
  if (!(same(pc.email, sc.email) || (same(pc.firstName, sc.firstName) && same(pc.lastName, sc.lastName)))) { await setStore({ seedVersion: seed.version || 1 }); return { upgraded: false, otherPerson: true }; }
  let changed = 0;
  const empty = v => v == null || v === '' || (Array.isArray(v) && !v.length) || (typeof v === 'object' && !Array.isArray(v) && !v.base64);
  for (const k of SEED_FILL_COMMON) if (empty(profiles.common[k]) && !empty(seed.profiles.common[k])) { profiles.common[k] = seed.profiles.common[k]; changed++; }
  for (const mode of ['tech', 'finance']) {
    profiles[mode] = profiles[mode] || {};
    for (const k of SEED_FILL_MODE) if (empty(profiles[mode][k]) && !empty(seed.profiles[mode][k])) { profiles[mode][k] = seed.profiles[mode][k]; changed++; }
  }
  // writing samples (voice matching): add the bundled ones that aren't there yet, never remove the user's own
  { const { samples = [] } = await getStore('samples'); const have = new Set(samples.map(x => x.title)); const add = (seed.samples || []).filter(x => !have.has(x.title)); if (add.length) { await setStore({ samples: samples.concat(add) }); changed += add.length; } }
  // v5: the skills you took off your TD application (finance) — leave them off finance applications from now on
  if ((seedVersion || 1) < 5) {
    const f = profiles.finance = profiles.finance || {};
    const skip = Array.isArray(f.skillsSkip) ? f.skillsSkip : [];
    for (const w of (seed.profiles.finance.skillsSkip || [])) if (!skip.some(x => String(x).toLowerCase() === w.toLowerCase())) { skip.push(w); changed++; }
    f.skillsSkip = skip;
  }
  // v7: your Learning Lab fellowship runs through Dec. 2026 (it was saved as ending Aug. 2026)
  if ((seedVersion || 1) < 7) {
    for (const mode of ['common', 'tech', 'finance']) {
      const pm = profiles[mode]; if (!pm) continue;
      for (const e of (Array.isArray(pm.experiences) ? pm.experiences : [])) if (/learning lab/i.test(`${e.title} ${e.company}`) && /aug/i.test(e.end || '') && /2026/.test(e.end || '')) { e.end = 'Dec. 2026'; changed++; }
      if (typeof pm.resumeText === 'string' && /Jan\. 2026 – Aug\. 2026/.test(pm.resumeText)) { pm.resumeText = pm.resumeText.replace(/Jan\. 2026 – Aug\. 2026/g, 'Jan. 2026 – Dec. 2026'); changed++; }
    }
  }
  // v8 (Nov. 2026): you're done with 2027 — your next internship is Summer 2028. The term and start date move a year
  // (only where they still say 2027), and your class year follows your graduation year from now on (Junior next fall)
  // instead of a fixed "Sophomore"
  if ((seedVersion || 1) < 8) {
    for (const mode of ['common', 'tech', 'finance']) {
      const pm = profiles[mode]; if (!pm) continue;
      if (/^\s*summer 2027\s*$/i.test(pm.targetTerm || '')) { pm.targetTerm = 'Summer 2028'; changed++; }
      if (/\b2027\b/.test(pm.availableStart || '')) { pm.availableStart = String(pm.availableStart).replace(/\b2027\b/g, '2028'); changed++; }
      if (/^\s*sophomore\s*$/i.test(pm.classYear || '')) { pm.classYear = ''; changed++; }
    }
  }
  // coursework used to live in common; move it under each mode if the modes have none
  if (profiles.common.coursework) { for (const mode of ['tech', 'finance']) if (empty(profiles[mode].coursework)) profiles[mode].coursework = seed.profiles[mode].coursework || profiles.common.coursework; delete profiles.common.coursework; changed++; }
  await setStore({ profiles, seedVersion: seed.version || 1 });
  return { upgraded: true, changed };
}
const seedUpgraded = upgradeSeed().catch(e => console.warn('seed upgrade failed', e));
// Your cover letters as writing samples (2.29): once, and only into your own profile — a sample you delete later stays
// deleted. (Not tied to the seed version, which would also refill profile fields you emptied on purpose.)
async function addLetterSamples() {
  const { profiles, samples = [], samplesSeeded = 0 } = await getStore(['profiles', 'samples', 'samplesSeeded']);
  if (samplesSeeded >= 2 || !profiles || !profiles.common || !profiles.common.firstName) return 0;
  const seed = await loadSeed();
  const sc = seed.profiles.common || {}, pc = profiles.common, same = (a, b) => !!String(a || '').trim() && String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
  if (!(same(pc.email, sc.email) || (same(pc.firstName, sc.firstName) && same(pc.lastName, sc.lastName)))) { await setStore({ samplesSeeded: 2 }); return 0; }
  const have = new Set(samples.map(x => x.title));
  const add = (seed.samples || []).filter(x => x.kind === 'application' && !have.has(x.title));
  await setStore({ samples: samples.concat(add), samplesSeeded: 2 });
  return add.length;
}
// Your Nov. 2026 transcript (2.30): replaces the bundled July one, once, and only in your own profile. A transcript you
// uploaded yourself in Settings stays. The course list follows the new transcript, and the course you dropped (Ethics in
// the Age of AI) leaves your tech coursework for the one you took instead. Like the letters above, not tied to the seed
// version, which would also bring back samples you deleted and refill fields you emptied on purpose.
async function updateTranscript() {
  const { profiles, transcriptSeeded = 0 } = await getStore(['profiles', 'transcriptSeeded']);
  if (transcriptSeeded >= 1 || !profiles || !profiles.common || !profiles.common.firstName) return 0;
  const seed = await loadSeed();
  const sc = seed.profiles.common || {}, pc = profiles.common, same = (a, b) => !!String(a || '').trim() && String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
  if (!sc.transcriptText || !(same(pc.email, sc.email) || (same(pc.firstName, sc.firstName) && same(pc.lastName, sc.lastName)))) { await setStore({ transcriptSeeded: 1 }); return 0; }
  let changed = 0;
  const mine = String(pc.transcriptText || '');
  const bundledOld = /Date Issued:\s*Jul 28, 2026/.test(mine) || (!mine.trim() && !(pc.transcriptFile && pc.transcriptFile.base64));
  if (bundledOld && mine !== sc.transcriptText) { pc.transcriptText = sc.transcriptText; pc.transcriptFile = sc.transcriptFile; changed++; }
  if (Array.isArray(pc.courses) && Array.isArray(sc.courses)) {
    const before = pc.courses.length;
    pc.courses = pc.courses.filter(x => !(x && x.code === 'GENED 1210' && /fall 2026/i.test(x.term || '')));
    const have = new Set(pc.courses.map(x => x && x.code));
    for (const x of sc.courses) if (!have.has(x.code)) { pc.courses.push(x); changed++; }
    if (pc.courses.length < before) changed++;
  }
  for (const mode of ['tech', 'finance']) {
    const pm = profiles[mode];
    if (pm && typeof pm.coursework === 'string' && pm.coursework.includes('Ethics in the Age of AI')) { pm.coursework = pm.coursework.replace('Ethics in the Age of AI', 'Visualization (CS1710)'); changed++; }
  }
  await setStore(changed ? { profiles, transcriptSeeded: 1 } : { transcriptSeeded: 1 });
  return changed;
}
// Automatic essays from your local model used to be kept in memory like answers you wrote, and Fill placed them on pages
// again from there (made-up sentences included: "I have spent time in New York during internships"). Once (2.30): the
// local model's drafts that you never put into a form or edited leave memory. (Memory now only reuses answers you wrote,
// edited or inserted yourself, and keeps no automatic drafts.)
async function dropAutoDrafts() {
  const { brainCleaned = 0, brain } = await getStore(['brainCleaned', 'brain']);
  if (brainCleaned >= 1) return 0;
  let n = 0;
  if (brain && Array.isArray(brain.items)) {
    await brainMutate(b => { const before = b.items.length; b.items = b.items.filter(it => !(it && it.type === 'essay' && it.source === 'ai' && !it.approved && /^ollama\//i.test(it.model || ''))); n = before - b.items.length; });
  }
  await setStore({ brainCleaned: 1 });
  return n;
}
seedUpgraded.then(addLetterSamples).then(updateTranscript).then(dropAutoDrafts).catch(e => console.warn('adding letter samples, the new transcript or cleaning memory failed', e));   // (after the seed upgrade: all three write the profile or the samples)

// ------------------------------------------------------------------ install / tabs
chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  const s = await getSettings();
  // 2.8.1: you asked to stop applications for now — Autopilot is paused once; turn it back on in Settings → Autopilot.
  if (reason === 'update' && !s.apPaused281) { s.autopilot = { ...apCfg(s), enabled: false }; s.apPaused281 = true; }
  // 2.16: job alerts also catch banks' "Summer Analyst" programs (the old default only matched "intern"/"2027")
  if (s.alerts && String(s.alerts.include || '').trim() === 'intern, internship, summer 2027, 2027') s.alerts = { ...s.alerts, include: DEFAULT_SETTINGS.alerts.include };
  // 2.31: you're done with 2027 — alerts and the job list look for Summer 2028 (only if you hadn't changed them)
  if (s.alerts && String(s.alerts.include || '').trim() === 'intern, internship, summer 2027, summer analyst, co-op, 2027') s.alerts = { ...s.alerts, include: DEFAULT_SETTINGS.alerts.include };
  if (s.jobFilters && Array.isArray(s.jobFilters.terms) && s.jobFilters.terms.length === 1 && s.jobFilters.terms[0] === 'Summer 2027') s.jobFilters = { ...s.jobFilters, terms: ['Summer 2028'] };
  // A new install: the one-time pause above is not for it. Without a bundled profile (the store package), Autopilot —
  // it opens application tabs on its own — starts off; you turn it on in Settings → Autopilot.
  if (reason === 'install') {
    s.apPaused281 = true;
    const seed = await loadSeed().catch(() => null);
    if (!(seed && seed.profiles.common.firstName)) s.autopilot = { ...apCfg(s), enabled: false };
  }
  await setStore({ settings: s });
  try { await ensureSeed(false); await upgradeSeed(); } catch (e) { console.warn('seed failed', e); }
  if (reason === 'install') { scheduleAutopilot().catch(() => {}); chrome.runtime.openOptionsPage(); }
  // Chrome doesn't put content scripts into tabs that were already open: after an install/update the card and
  // autofill would be missing there until a page reload (that is what happened on the Visa Workday tab).
  injectIntoOpenTabs().catch(e => console.warn('re-inject failed', e));
});
// A content-script entry of the manifest applies to a page the way Chrome applies it: one of its "matches" patterns and
// none of its "exclude_matches".
function matchPattern(p) {
  const m = /^(\*|https?):\/\/([^/]*)(\/.*)$/.exec(p || ''); if (!m) return null;
  const esc = x => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
  const host = m[2] === '*' ? '[^/]+' : m[2].startsWith('*.') ? '(?:[^/]+\\.)?' + esc(m[2].slice(2)) : esc(m[2]);
  return new RegExp('^' + (m[1] === '*' ? 'https?' : m[1]) + '://' + host + m[3].split('*').map(esc).join('.*') + '$');
}
function csMatches(cs, url) {
  const hit = list => (list || []).some(p => { const re = matchPattern(p); return !!re && re.test(url); });
  return hit(cs.matches) && !hit(cs.exclude_matches);
}
async function injectIntoOpenTabs() {
  const all = chrome.runtime.getManifest().content_scripts || []; if (!all.length || !chrome.scripting) return 0;
  const tabs = await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] });
  let n = 0;
  for (const t of tabs) {
    if (t.discarded) continue;
    let ok = false;
    for (const cs of all) {
      if (!csMatches(cs, t.url || '')) continue;                       // (claudeai.js only on claude.ai; the form bundle never there)
      try { await chrome.scripting.executeScript({ target: { tabId: t.id, allFrames: !!cs.all_frames }, files: cs.js }); ok = true; } catch (e) { /* chrome web store, PDFs, error pages */ }
    }
    if (ok) n++;
  }
  return n;
}
// Prism in the frames of a page: the probe (frame_probe.js) asks for it in a frame that has a form; a fill or the popup
// makes sure every frame with a form has it (one whose form appeared after the probe stopped looking, say).
const FRAME_FIELDS = 'input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=image]):not([type=reset]), textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="combobox"], [role="radiogroup"], [role="checkbox"]';
const bundleFiles = () => (((chrome.runtime.getManifest().content_scripts || [])[0] || {}).js || []);
async function loadIntoFrames(tabId, frameIds) {
  const ids = [...new Set(frameIds)].filter(x => x != null);
  if (!ids.length) return 0;
  try { await chrome.scripting.executeScript({ target: { tabId, frameIds: ids }, files: bundleFiles() }); return ids.length; }
  catch (e) {                                                            // a frame that went away takes the batch with it: one by one
    let n = 0;
    for (const f of ids) { try { await chrome.scripting.executeScript({ target: { tabId, frameIds: [f] }, files: bundleFiles() }); n++; } catch (e2) { /* gone, or not allowed */ } }
    return n;
  }
}
async function ensureFrames(tabId) {
  let rs = [];
  try { rs = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: sel => { const ok = !!(window.__applyPilot && window.__applyPilot.alive && window.__applyPilot.alive()); let form = false; try { form = !!document.querySelector(sel); } catch (e) { /* ignore */ } return { ok, form, top: window.top === window }; }, args: [FRAME_FIELDS] }); }
  catch (e) { return 0; }
  return loadIntoFrames(tabId, rs.filter(r => r && r.result && !r.result.ok && (r.result.top || r.result.form)).map(r => r.frameId));
}
// A site: the scheme and the registrable part of the host ("https://boards.greenhouse.io" → "https://greenhouse.io"). Two
// origins of one site may share your details; another site's frame must earn them (fillFrames). Without the public
// suffix list: two-part country endings and the common shared hosting domains are known, and an address or a one-word
// host ("localhost") is its own site.
const SECOND_LEVEL = /^(co|com|org|net|ac|gov|edu|ne|or|go|gob|nic)\.[a-z]{2}$/i;
const SHARED_HOSTS = /^(github\.io|gitlab\.io|netlify\.app|vercel\.app|pages\.dev|workers\.dev|web\.app|firebaseapp\.com|herokuapp\.com|azurewebsites\.net|cloudfront\.net|appspot\.com|blogspot\.com|wixsite\.com|myshopify\.com|glitch\.me|onrender\.com|fly\.dev|ngrok\.io|ngrok-free\.app|repl\.co|replit\.app|surge\.sh|carrd\.co|webflow\.io|framer\.website|notion\.site|squarespace\.com)$/i;
function siteOf(origin) {
  let u; try { u = new URL(origin); } catch (e) { return ''; }
  if (!/^https?:$/.test(u.protocol)) return '';
  const h = u.hostname.toLowerCase().replace(/\.$/, '');
  if (/^[\d.]+$/.test(h) || h.includes(':') || h.startsWith('[') || !h.includes('.')) return u.protocol + '//' + h;
  const parts = h.split('.'), two = parts.slice(-2).join('.');
  return u.protocol + '//' + parts.slice(-(SECOND_LEVEL.test(two) || SHARED_HOSTS.test(two) ? 3 : 2)).join('.');
}
// What each frame says about itself before a fill (runs in Prism's own world in every frame): its origin and its parent's,
// its size, whether it is a form of its own (panel.js detect), whether its own frame element can be seen (a frame of its
// parent's origin can look), and which of its own frames can be seen.
function framePeek() {
  const A = window.__applyPilot, P = window.__applyPilotPanel;
  const simple = el => { try { if (el.checkVisibility && !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false; } catch (e) { /* older Chrome */ } const w = (el.ownerDocument && el.ownerDocument.defaultView) || window, r = el.getBoundingClientRect(); return r.width >= 4 && r.height >= 4 && r.right + w.scrollX > 0 && r.bottom + w.scrollY > 0; };
  const shown = el => { try { return !!(A && A.shown ? A.shown(el) : simple(el)); } catch (e) { return false; } };
  let form = '';
  try { const d = P && P.detect ? P.detect() : null; form = d ? (d.relevant ? 'relevant' : d.basic ? 'basic' : '') : ''; } catch (e) { form = ''; }
  const kids = [];
  const walk = (root, depth) => {
    for (const f of root.querySelectorAll('iframe, frame')) { if (kids.length < 80) kids.push({ src: String(f.src || ''), seen: shown(f) }); }
    if (depth < 4) for (const el of root.querySelectorAll('*')) if (el.shadowRoot) walk(el.shadowRoot, depth + 1);
  };
  try { walk(document, 0); } catch (e) { /* ignore */ }
  let own = null;
  try { if (window.top !== window && window.frameElement) own = shown(window.frameElement); } catch (e) { own = null; }
  return { url: location.href, origin: location.origin, parent: (location.ancestorOrigins && location.ancestorOrigins[0]) || '', w: innerWidth, h: innerHeight, form, own, kids };
}
// Which frames of a tab a fill may write your details into. A fill used to reach every frame with a field: an ad's, a
// chat widget's, even a 1-pixel frame from another site. Now: the page itself; a frame of the same site; another site's
// frame only when it is an application form of its own (an embedded Greenhouse form; with "Fill my details", a sign-up
// form) and at least 200 × 150 px; and never a frame that the page holding it hides (transparent, a speck, off the page).
async function fillFrames(tabId, basics) {
  let rs = [];
  try { rs = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: framePeek }); } catch (e) { return [0]; }
  const all = (rs || []).filter(r => r && r.result && typeof r.result === 'object');
  const top = all.find(r => r.frameId === 0);
  const site = top ? siteOf(top.result.origin) : '';
  const ids = [0];
  for (const { frameId, result: f } of all) {
    if (frameId === 0) continue;
    const fsite = siteOf(f.origin);
    let seen = typeof f.own === 'boolean' ? f.own : null;
    if (seen == null && f.parent) {                                     // another origin's frame: what the page holding it says
      const kids = all.filter(p => p.result.origin === f.parent).flatMap(p => p.result.kids || []);
      let mine = kids.filter(k => k.src && k.src === f.url);           // its own frame element (by address; else its site's)
      if (!mine.length) mine = kids.filter(k => fsite && siteOf(webOrigin(k.src)) === fsite);
      if (mine.length) seen = mine.some(k => k.seen);
    }
    if (seen === false) continue;
    const form = f.form === 'relevant' || (!!basics && f.form === 'basic');
    if ((site && fsite === site) || (form && f.w >= 200 && f.h >= 150)) ids.push(frameId);
  }
  return ids;
}
// Runs func in these frames; a frame that went away (it takes a whole batch with it) is skipped, the page's own is not.
async function inFrames(tabId, frameIds, func, args) {
  try { return await chrome.scripting.executeScript({ target: { tabId, frameIds }, func, args }); }
  catch (e) {
    const out = [];
    for (const f of frameIds) { try { out.push(...await chrome.scripting.executeScript({ target: { tabId, frameIds: [f] }, func, args })); } catch (e2) { if (f === 0) throw e2; } }
    return out;
  }
}

let lastTabId = null;
function isWebUrl(url) { return /^https?:\/\//i.test(url || ''); }
chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  try { const t = await chrome.tabs.get(tabId); if (isWebUrl(t.url)) lastTabId = tabId; } catch (e) { /* ignore */ }
});
chrome.tabs.onUpdated.addListener((tabId, info, tab) => { if (tab.active && isWebUrl(tab.url)) lastTabId = tabId; });

// ------------------------------------------------------------------ learned answers
async function saveLearned(entry) {
  const settings = await getSettings();
  if (!settings.learnFromEdits) return { saved: false, reason: 'learning disabled' };
  if (!entry || !entry.normLabel) return { saved: false };
  return withLock('learned', async () => {
  const { learned = {} } = await getStore('learned');
  const key = `${entry.mode || 'any'}:${entry.normLabel}`;
  // Drop an identical entry from the other mode? No: keep per-mode answers, but reuse across modes at lookup time.
  const prev = learned[key];
  const same = prev && (prev.optionText || prev.value) === (entry.optionText || entry.value) && !!prev.blank === !!entry.blank;
  learned[key] = { ...entry, id: prev ? prev.id : entry.id || U.uid('l'), count: same ? (prev.count || 1) + 1 : 1,
    corrects: entry.corrects || (same && prev.corrects) || '', firstTs: prev ? prev.firstTs || prev.ts : entry.ts, history: [...((prev && prev.history) || []), { v: entry.optionText || entry.value, ts: entry.ts, host: entry.host }].slice(-8) };
  await setStore({ learned });
  return { saved: true, key };
  });
}

// Skills you removed from (or added to) a site's skills list while applying: removed ones are left off next time,
// added ones join your skills for the current mode.
async function learnSkills(m) {
  const settings = await getSettings();
  if (settings.learnFromEdits === false) return { saved: false };
  const mode = settings.mode || 'tech';
  return withLock('profiles', async () => {
  const { profiles = {} } = await getStore('profiles');
  const p = profiles[mode] = profiles[mode] || {};
  const lc = x => String(x).toLowerCase().trim();
  const skip = Array.isArray(p.skillsSkip) ? p.skillsSkip.slice() : [];
  for (const w of (m.removed || [])) if (w && !skip.some(x => lc(x) === lc(w))) skip.push(String(w).trim());
  p.skillsSkip = skip;
  const skills = Array.isArray(p.skills) ? p.skills.slice() : String(p.skills || '').split(/,\s*/).filter(Boolean);
  const have = new Set(skills.map(lc).concat(skip.map(lc)));
  for (const a of (m.added || [])) if (a && !have.has(lc(a))) { skills.push(String(a).trim()); have.add(lc(a)); }
  p.skills = skills;
  await setStore({ profiles });
  return { saved: true, mode, skip: p.skillsSkip, added: (m.added || []).length };
  });
}

// ------------------------------------------------------------------ Claude API
// Every AI request gets a deadline (a stuck request used to leave the card on "Writing a cover letter…" forever),
// and the service worker is kept awake while it waits (Chrome stops idle extension workers after ~30 s).
async function fetchT(url, opts, ms, what) {
  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), ms);
  const ka = setInterval(() => { try { chrome.runtime.getPlatformInfo(() => void chrome.runtime.lastError); } catch (e) { /* ignore */ } }, 20000);
  try { return await fetch(url, { ...opts, signal: ac.signal }); }
  catch (e) { if (e && e.name === 'AbortError') throw new Error(`${what || 'The AI'} took longer than ${Math.round(ms / 1000)} s and was stopped`); throw e; }
  finally { clearTimeout(t); clearInterval(ka); }
}
// Vercel AI Gateway keys (vck_…): OpenAI-compatible endpoint, one key for many providers. Its free monthly credit
// only covers a subset of models (not Claude), so a gateway key uses the "Gateway model" setting (free-tier by default).
const GATEWAY_URL = 'https://ai-gateway.vercel.sh/v1/chat/completions';
function isGatewayKey(k) { return /^vck_/.test(String(k || '').trim()); }
// The gateway key only ever goes to Vercel's own endpoint. settings.gatewayUrl has no field in Settings, but it can
// arrive in an imported backup: anything other than Vercel's https origin (or a test server on this computer, like
// aiBase allows for apiUrl) is ignored, so a planted address can't collect the key.
function gatewayEndpoint(s) {
  const want = String((s && s.gatewayUrl) || '').trim();
  try {
    const u = new URL(want);
    if (u.username || u.password) return GATEWAY_URL;
    if (u.protocol === 'https:' && u.origin === new URL(GATEWAY_URL).origin) return u.href;
    if (u.protocol === 'http:' && /^(localhost|127\.0\.0\.1)$/i.test(u.hostname)) return u.href;
  } catch (e) { /* empty or not a URL */ }
  return GATEWAY_URL;
}
async function callGateway({ apiKey, model, system, messages, maxTokens }) {
  const s = await getSettings();
  const gm = (/\//.test(model) ? model : (s.gatewayModel || 'google/gemini-2.5-flash'));
  const flat = c => (typeof c === 'string' ? c : (c || []).map(b => (b.type === 'text' ? b.text : (b.type === 'document' || b.type === 'image') ? '[attachment omitted]' : '')).join('\n'));
  const msgs = (system ? [{ role: 'system', content: typeof system === 'string' ? system : flat(system) }] : []).concat(messages.map(m => ({ role: m.role, content: flat(m.content) })));
  const res = await fetchT(gatewayEndpoint(s), { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + apiKey.trim() }, body: JSON.stringify({ model: gm, max_tokens: maxTokens, messages: msgs }) }, 75000, 'Vercel AI Gateway');
  if (!res.ok) {
    let detail = ''; try { const j = await res.json(); detail = (j.error && (j.error.message || j.error.type)) || JSON.stringify(j); } catch (e) { detail = await res.text().catch(() => ''); }
    const hint = res.status === 403 ? ' (Vercel may need a payment method on your team before the free credit works)' : res.status === 402 || /credit|balance/i.test(detail) ? ' (free monthly credit used up, or this model is not on the free tier)' : res.status === 429 ? ' (free-tier rate limit, try again in a minute)' : '';
    throw new Error(`AI Gateway error ${res.status}: ${String(detail).slice(0, 300)}${hint}`);
  }
  const data = await res.json();
  const text = (((data.choices || [])[0] || {}).message || {}).content || '';
  return { text: String(text).trim(), usage: data.usage || {}, stop: ((data.choices || [])[0] || {}).finish_reason, model: gm };
}

// Local model through Ollama (http://localhost:11434). Free and private; quality depends on the model you pulled.
// Ollama only answers browser-extension requests when it allows the extension's origin (OLLAMA_ORIGINS).
// Ollama can be "up" (answers /api/tags) yet unable to load a model — e.g. it picks a laptop's integrated AMD GPU
// and hangs. Remember a failed load for a few minutes so fills don't each wait minutes for it.
const ollamaHealth = { bad: 0, err: '' };
function ollamaKnownBad() { return ollamaHealth.bad && Date.now() - ollamaHealth.bad < 5 * 60e3; }
// (the owner's own copy points to the Windows helper on his Desktop; tools/build.mjs leaves those lines out of the package)
let OLLAMA_GPU_FIX = 'Make Ollama use the faster GPU, or pick a smaller model';
const OLLAMA_GPU_HINT = ` Ollama could not load the model in time — on a laptop with two GPUs it is usually using the integrated AMD/Intel one. ${OLLAMA_GPU_FIX}, then try again.`;
async function callOllama({ system, messages, maxTokens, force, voice }) {
  if (ollamaKnownBad() && !force) throw new Error('Ollama failed a few minutes ago: ' + ollamaHealth.err);
  try { const r = await callOllamaRaw({ system, messages, maxTokens, voice }); ollamaHealth.bad = 0; ollamaHealth.err = ''; return r; }
  catch (e) {
    let msg = String(e.message || e);
    if (/took longer|timed out|load/i.test(msg) && !/Could not reach/.test(msg)) msg = msg.replace(/\.?$/, '.') + OLLAMA_GPU_HINT;
    if (!/Could not reach|refused/.test(msg)) { ollamaHealth.bad = Date.now(); ollamaHealth.err = msg.slice(0, 300); }
    throw new Error(msg);
  }
}
// voice: a writing request (an essay, a cover letter, an outreach note). The local model then gets the background
// instructions of lib/voice.js behind its system prompt — how you write, from your own essays and letters — a slightly
// freer temperature, and its answer is tidied (no "Here is…", no dashes, no exclamation marks). Requests that must
// return data (field mapping, resume reading, eligibility) never get them.
async function callOllamaRaw({ system, messages, maxTokens, voice }) {
  const s = await getSettings();
  const V = globalThis.APVoice, asYou = !!(voice && V && s.ollamaVoiceOn !== false);
  const base = String(s.ollamaUrl || 'http://localhost:11434').replace(/\/+$/, '');
  const installed = s.ollamaModel ? [] : await ollamaModels().catch(() => []);
  // best that fits a laptop GPU first (qwen3 8B: good writing + reliable JSON); big models like glm-4.7-flash are slow on 8 GB
  const PREF = [/^qwen3:8b/, /^qwen3/, /^gemma3:12b/, /^llama3\.1/, /^gemma3/, /^llama3/, /^mistral/];
  const model = s.ollamaModel || PREF.map(re => installed.find(m => re.test(m))).find(Boolean) || installed[0];
  if (!model) throw new Error('Ollama is running but has no models. In a terminal run: ollama pull llama3.2');
  const flat = c => (typeof c === 'string' ? c : (c || []).map(b => (b.type === 'text' ? b.text : '')).join('\n'));
  let sys = system ? (typeof system === 'string' ? system : flat(system)) : '';
  if (asYou) { const { profiles = {} } = await getStore('profiles'); sys = V.forOllama(sys, { guide: s.ollamaVoice, profile: U.mergeProfile(profiles, s.mode || 'tech') }); }
  const msgs = (sys ? [{ role: 'system', content: sys }] : []).concat(messages.map(m => ({ role: m.role, content: flat(m.content) })));
  if (asYou) { const last = msgs.map(m => m.role).lastIndexOf('user'); if (last >= 0) msgs[last] = { ...msgs[last], content: `${msgs[last].content}\n\n${V.REMINDER}` }; }
  const options = asYou ? { num_predict: maxTokens, temperature: 0.65, top_p: 0.9, repeat_penalty: 1.07, num_ctx: 16384 } : { num_predict: maxTokens, temperature: 0.4, num_ctx: 16384 };
  let res;
  await ollamaOriginRule(base);
  try { res = await fetchT(base + '/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model, messages: msgs, stream: false, think: false, keep_alive: '15m', options }) }, Number(s.ollamaTimeoutSec || 240) * 1000, 'Ollama (' + model + ')'); }
  catch (e) { if (/took longer/.test(e.message)) throw e; throw new Error('Could not reach Ollama at ' + base + ' — is it running? (start the Ollama app, or run: ollama serve)'); }
  if (res.status === 403) throw new Error('Ollama refused the extension. Set the Windows environment variable OLLAMA_ORIGINS=chrome-extension://* and restart Ollama.');
  if (!res.ok) { const t = await res.text().catch(() => ''); throw new Error(`Ollama error ${res.status}: ${t.slice(0, 300)}`); }
  const data = await res.json();
  const text = String((data.message && data.message.content) || '').replace(/<think>[\s\S]*?<\/think>/g, '').trim();
  return { text: asYou ? V.tidy(text) : text, usage: { input_tokens: data.prompt_eval_count, output_tokens: data.eval_count }, stop: data.done_reason, model: 'ollama/' + model, voice: asYou };
}
async function ollamaModels() {
  const s = await getSettings();
  const base = String(s.ollamaUrl || 'http://localhost:11434').replace(/\/+$/, '');
  await ollamaOriginRule(base);
  const res = await fetchT(base + '/api/tags', {}, 8000, 'Ollama');
  if (res.status === 403) throw new Error('Ollama refused the extension (set OLLAMA_ORIGINS=chrome-extension://* and restart Ollama).');
  if (!res.ok) throw new Error('Ollama error ' + res.status);
  const d = await res.json();
  return (d.models || []).map(m => m.name);
}
// Ollama rejects requests whose Origin is a browser extension unless OLLAMA_ORIGINS allows it. Rewrite the Origin header
// of the extension's own requests to Ollama to Ollama's own address, so it works with a stock install (no env var).
let originRuleFor = '';
async function ollamaOriginRule(base) {
  if (originRuleFor === base || !chrome.declarativeNetRequest) return;
  try {
    const u = new URL(base);
    const rules = [u.host, u.hostname === 'localhost' ? '127.0.0.1:' + (u.port || '80') : 'localhost:' + (u.port || '80')].map((h, i) => ({
      id: 9101 + i, priority: 1,
      action: { type: 'modifyHeaders', requestHeaders: [{ header: 'origin', operation: 'set', value: `${u.protocol}//${h}` }] },
      condition: { urlFilter: `|${u.protocol}//${h}/`, initiatorDomains: [chrome.runtime.id], resourceTypes: ['xmlhttprequest', 'other'] }
    }));
    await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [9101, 9102], addRules: rules });
    originRuleFor = base;
  } catch (e) { console.warn('origin rule failed', e); }
}
async function ollamaUp() { try { const m = await ollamaModels(); return m.length > 0; } catch (e) { return false; } }

// ------------------------------------------------------------------ Claude Code on this computer (no API key)
// Prism's helper (bridge/, installed once by you) is a Chrome native-messaging host: Chrome starts it for each message, it
// runs `claude -p` with every tool switched off in an empty temporary folder, and sends the text back. No port is opened
// and no key is involved: Claude Code uses your own Claude login, so the work counts against your plan's usage limits,
// not API billing. The nativeMessaging permission is optional; Settings asks for it when you pick this connection.
const CC_HOST = 'com.prism.claude';
const CC_NOTE = 'through Claude Code: uses your Claude plan, not API billing';
const CC_TEXT = {
  'no-permission': 'Chrome has not allowed Prism to talk to its helper yet. In Settings → Claude connection, press Test and choose Allow.',
  'helper-missing': 'Prism’s helper is not installed on this computer. In Settings → Claude connection, download it and run it once (step 3).',
  'helper-forbidden': 'The helper on this computer was set up for another copy of Prism. Download it again in Settings → Claude connection and run it once.',
  'helper-broken': 'Prism’s helper stopped without answering. Download it again in Settings → Claude connection, run it once, then restart Chrome.',
  'not-installed': 'Claude Code is not installed on this computer. Install it (step 1 in Settings → Claude connection), then try again.',
  'not-signed-in': 'Claude Code is not signed in. Open a terminal, type claude, and sign in once (step 2 in Settings → Claude connection).',
  'no-access': 'This Claude account cannot use Claude Code (some school and team plans leave it out). Use claude.ai instead.',
  'limit': 'Your Claude plan’s usage limit is reached for now. Try again when it resets, or use claude.ai or your local model meanwhile.',
  'timeout': 'Claude Code took too long and was stopped. Try again.',
  'too-large': 'This request is too long for Claude Code. Shorten the resume or the job description, then try again.',
  'needs-text': 'Claude Code gets text only through Prism, so it cannot read a scan or a picture. Use “Read it on claude.ai…” or paste the resume text.',
  'empty': 'Claude Code sent back an empty answer. Try again.',
  'busy': 'Prism has sent Claude Code a lot of requests this minute, so it waits a minute before the next one.',
  'failed': 'Claude Code could not answer.'
};
function ccErr(kind, detail) {
  let msg = CC_TEXT[kind] || CC_TEXT.failed;
  if (kind === 'failed' && detail) msg = msg.replace(/\.$/, ': ') + String(detail).replace(/\s+/g, ' ').trim().slice(0, 200).replace(/\.?$/, '.');
  const when = kind === 'limit' && (String(detail || '').replace(/\s+/g, ' ').match(/[^.]*\bresets?\b[^.]*\d[^.]*/i) || [])[0];   // the host's own words carry the reset time
  if (when) msg = `Your Claude plan’s usage limit is reached. ${when.trim().slice(0, 140)}. Until then, use claude.ai or your local model.`;
  return Object.assign(new Error(msg), { kind, cc: true });
}
// What Chrome itself says when the helper is missing, set up for another extension id, or broken.
function ccChromeErr(m) {
  m = String(m || '');
  if (/not found|invalid native messaging host name/i.test(m)) return ccErr('helper-missing');
  if (/forbidden/i.test(m)) return ccErr('helper-forbidden');
  return ccErr('helper-broken');
}
// The host's own error codes (see board protocol): a few more read from its message, for accounts that cannot use Claude Code.
function ccHostErr(r) {
  const code = String((r && r.error) || 'failed'), m = String((r && r.message) || '');
  if (code === 'failed' && /usage limit|rate limit|limit reached|out of (usage|messages)/i.test(m)) return ccErr('limit', m);
  if (code === 'failed' && /(organization|org|plan|subscription|account).{0,60}(does not|doesn't|not) (have|include|enabled|allowed)|not enabled for claude code|no access to claude code/i.test(m)) return ccErr('no-access');
  if (code === 'failed' && /(log ?in|sign ?in|authenticat|credentials|\/login)/i.test(m)) return ccErr('not-signed-in');
  return ccErr(CC_TEXT[code] ? code : 'failed', m);
}
// One message to the helper over its own connection: Chrome starts the helper, we send one message and close the
// connection after its reply. An open connection keeps the service worker running while Claude Code writes (an essay
// takes a while), and closing it early (our deadline) tells the helper to stop Claude Code instead of letting it run on.
function ccSend(msg, ms) {
  return new Promise((resolve, reject) => {
    if (!chrome.runtime.connectNative) { reject(ccErr('no-permission')); return; }   // (the optional permission is not granted)
    let done = false, port = null;
    const ka = setInterval(() => { try { chrome.runtime.getPlatformInfo(() => void chrome.runtime.lastError); } catch (e) { /* ignore */ } }, 20000);
    const finish = (err, res) => { if (done) return; done = true; clearTimeout(t); clearInterval(ka); try { if (port) port.disconnect(); } catch (e) { /* already closed */ } if (err) reject(err); else resolve(res); };
    const t = setTimeout(() => finish(ccErr('timeout')), ms);
    try {
      port = chrome.runtime.connectNative(CC_HOST);
      port.onMessage.addListener(res => { if (res && typeof res === 'object' && msg.id && res.id && res.id !== msg.id) return; finish(res && typeof res === 'object' ? null : ccErr('helper-broken'), res); });
      port.onDisconnect.addListener(() => { const le = chrome.runtime.lastError; finish(ccChromeErr(le && le.message)); });
      port.postMessage(msg);
    } catch (e) { finish(ccChromeErr(e && e.message)); }
  });
}
// One Claude Code request at a time, and at most 12 started a minute: the card's buttons work on any page, so a page
// that kept pressing them could otherwise use up your plan.
let ccChain = Promise.resolve(); const ccStarts = [];
function ccQueued(fn) {
  const run = ccChain.then(() => {
    const now = Date.now(); while (ccStarts.length && now - ccStarts[0] > 60e3) ccStarts.shift();
    if (ccStarts.length >= 12) throw ccErr('busy');
    ccStarts.push(now);
    return fn();
  });
  ccChain = run.catch(() => {});
  return run;
}
// Is Claude Code set up? Asked again after 5 minutes when it was, after 30 s when it was not. A reached usage limit only
// shows up when a request fails; automatic tasks then leave Claude Code alone for 15 minutes.
const ccHealth = { at: 0, res: null, limitUntil: 0 };
function ccRemember(res) { ccHealth.at = Date.now(); ccHealth.res = res; return res; }
async function ccPing({ force = false } = {}) {
  const c = ccHealth.res;
  if (!force && c && Date.now() - ccHealth.at < (c.ok ? 5 * 60e3 : 30e3)) return c;
  let out;
  try {
    const r = await ccSend({ type: 'ping' }, 30000);
    if (r.ok === false || (r.error && CC_TEXT[r.error])) { const e = ccHostErr(r); out = { ok: false, state: e.kind, message: e.message, host: r.host || '', version: (r.claude && r.claude.version) || '' }; }   // (a pong can carry 'not-installed' / 'not-signed-in')
    else if (!r.claude || r.claude.found === false) out = { ok: false, state: 'not-installed', message: CC_TEXT['not-installed'], host: r.host || '' };
    else if (r.signedIn === false) out = { ok: false, state: 'not-signed-in', message: CC_TEXT['not-signed-in'], host: r.host || '', version: r.claude.version || '' };
    else out = { ok: true, state: 'ready', message: '', host: r.host || '', version: r.claude.version || '', signedIn: r.signedIn == null ? null : !!r.signedIn };
  } catch (e) { out = { ok: false, state: e.kind || 'failed', message: e.message }; }
  return ccRemember(out);
}
async function ccUp() { return Date.now() >= ccHealth.limitUntil && (await ccPing()).ok; }
function ccKnownOk() { const c = ccHealth.res; return !!(c && c.ok && Date.now() - ccHealth.at < 5 * 60e3) && Date.now() >= ccHealth.limitUntil; }
// Prism's model settings → Claude Code's --model: the family alias (opus, sonnet, haiku) is what a Claude plan offers,
// whichever version it is on; another Claude model goes by its full name; anything else gets Claude Code's default.
function ccModel(model, role) {
  const m = String(model || A.DEFAULT_MODELS[role] || '').toLowerCase().trim();
  if (/opus/.test(m)) return 'opus';
  if (/sonnet/.test(m)) return 'sonnet';
  if (/haiku/.test(m)) return 'haiku';
  return /^claude-[a-z0-9.-]{1,56}$/.test(m) ? m : '';
}
// How long a request may take: Claude Code starts up first, and an essay or a resume read by Opus takes a while.
function ccTimeoutSec(maxTokens) { return maxTokens <= 400 ? 90 : maxTokens <= 2000 ? 180 : 240; }
// Claude Code takes one prompt, as text. A conversation (a draft, then "revise it") is written out as one prompt;
// a PDF or a picture cannot be passed on.
function ccPrompt(messages) {
  const flat = c => (typeof c === 'string' ? c : (c || []).map(b => {
    if (b && (b.type === 'document' || b.type === 'image')) throw ccErr('needs-text');
    return b && b.type === 'text' ? b.text : '';
  }).join('\n\n'));
  const msgs = (messages || []).filter(m => m && m.content);
  if (msgs.length === 1) return flat(msgs[0].content);
  return msgs.map((m, i) => (m.role === 'assistant' ? `<your_earlier_answer>\n${flat(m.content)}\n</your_earlier_answer>` : i === msgs.length - 1 ? flat(m.content) : `<earlier_request>\n${flat(m.content)}\n</earlier_request>`)).join('\n\n');
}
let ccSeq = 0;
const ccSwapped = new Map();   // a model your plan doesn't offer in Claude Code → the one that answered instead (until the worker restarts)
async function callClaudeCode({ model, system, messages, maxTokens = 1600, role }) {
  // the same system text and prompt the API gets: the helper's --system-prompt-file replaces Claude Code's own
  const sys = system ? (typeof system === 'string' ? system : system.map(b => (b && b.type === 'text' ? b.text : '')).join('\n\n')) : '';
  const prompt = ccPrompt(messages);
  const sec = ccTimeoutSec(maxTokens);
  let alias = ccModel(model, role), modelNote = '';
  if (ccSwapped.has(alias)) { modelNote = `${alias} isn't available to your plan in Claude Code — used ${ccSwapped.get(alias)} instead.`; alias = ccSwapped.get(alias); }
  for (let pass = 0; pass < 2; pass++) {
    const id = 'p' + Date.now().toString(36) + (++ccSeq);
    let r;
    try { r = await ccQueued(() => ccSend({ type: 'run', id, system: sys, prompt, ...(alias ? { model: alias } : {}), timeoutSec: sec }, (sec + 20) * 1000)); }
    catch (e) { if (e.cc && /^(no-permission|helper-)/.test(e.kind)) ccRemember({ ok: false, state: e.kind, message: e.message }); throw e; }
    if (!r.ok) {
      // a plan without this model in Claude Code (Opus on some plans): Sonnet instead, said in the reply
      if (pass === 0 && alias && alias !== 'sonnet' && /model/i.test(r.message || '') && /(not[ _]found|not available|isn't available|invalid|not supported|no access|does not have access)/i.test(r.message || '')) { ccSwapped.set(alias, 'sonnet'); modelNote = `${alias} isn't available to your plan in Claude Code — used sonnet instead.`; alias = 'sonnet'; continue; }
      const e = ccHostErr(r);
      if (e.kind === 'limit') ccHealth.limitUntil = Date.now() + 15 * 60e3;
      if (/^(not-installed|not-signed-in|no-access)$/.test(e.kind)) ccRemember({ ok: false, state: e.kind, message: e.message });
      throw e;
    }
    const text = String(r.text || '').trim();
    if (!text) throw ccErr('empty');
    if (!ccKnownOk()) ccRemember({ ok: true, state: 'ready', message: '', host: (ccHealth.res && ccHealth.res.host) || '', version: (ccHealth.res && ccHealth.res.version) || '', signedIn: true });   // a run that worked proves the setup
    ccHealth.limitUntil = 0;
    const u = r.usage || {};
    return { text, usage: { input_tokens: Number(u.input_tokens) || 0, output_tokens: Number(u.output_tokens) || 0, cache_read_input_tokens: Number(u.cache_read_input_tokens) || 0, cache_creation_input_tokens: Number(u.cache_creation_input_tokens) || 0 }, model: 'claude-code/' + String(r.model || alias || 'default').slice(0, 60), ms: Number(r.ms) || 0, modelNote, stop: 'end_turn' };
  }
  throw ccErr('failed');
}
// Settings → Claude connection → Test: the helper, Claude Code, the sign-in, and one tiny request (the only way to see a
// reached usage limit or an account without Claude Code), each named plainly when it is the problem.
async function ccTest() {
  ccSwapped.clear(); ccHealth.limitUntil = 0;   // a manual test always tries again: your models, your limit
  const p = await ccPing({ force: true });
  if (!p.ok) return p;
  const t0 = Date.now();
  try {
    const r = await callClaudeCode({ model: 'haiku', role: 'map', messages: [{ role: 'user', content: 'Reply with the single word OK.' }], maxTokens: 16 });
    aiRecord({ ok: true, model: r.model, usage: r.usage, provider: 'claudecode', ms: r.ms || Date.now() - t0, note: CC_NOTE });
    return { ...p, ok: true, state: 'ready', reply: r.text.slice(0, 40), model: r.model, ms: r.ms || Date.now() - t0, modelNote: r.modelNote || '' };
  } catch (e) {
    aiRecord({ ok: false, model: 'claude-code/haiku', error: String(e.message || e).slice(0, 300) });
    return { ok: false, state: e.kind || 'failed', message: e.message, host: p.host, version: p.version };
  }
}
// Which route answers right now, in words the screens use ("Draft with Claude Code").
async function aiRoute() {
  const s = await getSettings();
  if (s.connection === 'claudecode') return { connection: 'claudecode', label: 'Claude Code', direct: true, ready: ccKnownOk() };
  if (s.connection === 'api' && s.apiKey) return { connection: 'api', label: isGatewayKey(s.apiKey) ? 'AI Gateway' : 'Claude API', direct: true, ready: true };
  if (s.connection === 'local') return { connection: 'local', label: 'Ollama', direct: true, ready: !ollamaKnownBad() };
  return { connection: s.connection || 'claudeai', label: 'claude.ai', direct: false, ready: true };
}

// Can automatic tasks (AI field mapping, essays, autopilot) run without you? API key, local mode, Claude Code that
// answers, or a running Ollama.
async function aiAvailable(s) { if (s.connection === 'local') return !ollamaKnownBad(); if (s.connection === 'claudecode' && await ccUp()) return true; return (s.connection === 'api' && !!s.apiKey) || (s.ollamaAuto !== false && !ollamaKnownBad() && await ollamaUp()); }
function aiReady(s) { return (s.connection === 'api' && !!s.apiKey) || s.connection === 'local' || (s.connection === 'claudecode' && ccKnownOk()); }

// Every AI request goes through here. Who answers: your API key (Claude, or a Vercel AI Gateway key) or your local
// Ollama (Local mode, no key, or the backup when the API fails). Each answer's tokens are added to this month's usage and
// the outcome of the last request is kept, both shown in Settings → Claude connection.
// Claude API only: effort 'low' for quick jobs, schema = the JSON the reply must match, role ('essay' | 'map' | 'fast')
// picks the stand-in when the configured model isn't available to the key. Content may be text blocks; a block marked
// { cache: true } is the cached part of the prompt (the other backends just get the text).
async function callClaude({ apiKey, model, system, messages, maxTokens = 1600, effort, schema, role, voice, local }) {   // local: your Ollama only, whatever the connection (automatic essays never spend API credit)
  const s = await getSettings();
  const t0 = Date.now();
  let r;
  // A writing request (essay, cover letter, outreach note) carries the guide to how you write, taken from your own essays
  // and cover letters (Settings → Claude connection), on every route: Claude Code and the Claude API get it here with the
  // longer list of what gives AI writing away (lib/voice.js MORE), your local model the guide alone in callOllama. Never
  // on field mapping, resume reading or eligibility checks.
  const asYou = async sys => {
    const V = globalThis.APVoice;
    if (!voice || !V || s.ollamaVoiceOn === false) return sys;
    const { profiles = {} } = await getStore('profiles');
    const g = (V.full || V.guide)(s.ollamaVoice, U.mergeProfile(profiles, s.mode || 'tech'));
    return Array.isArray(sys) ? [...sys, { type: 'text', text: g }] : [String(sys || '').trim(), g].filter(Boolean).join('\n\n');
  };
  try {
    // Claude Code (your Claude plan, no key). Automatic essays (local) use it only when you allowed that in Settings,
    // since they count against your plan's limits; otherwise they stay with your local model, as on every connection.
    if (s.connection === 'claudecode' && (!local || (s.autoEssaysClaudeCode === true && await ccUp()))) {
      try { r = await callClaudeCode({ model, system: await asYou(system), messages, maxTokens, role }); }
      catch (e) {
        if (!(local || s.ollamaBackup) || e.kind === 'needs-text') throw e;   // limit reached / not set up → your local model, said in the reply
        try { r = await callOllama({ system, messages, maxTokens, voice }); r.fallback = String(e.message || e).slice(0, 160); }
        catch (e2) { throw new Error(local ? e.message : `${e.message} — and the Ollama backup failed too: ${e2.message}`); }
      }
    }
    else if (s.connection === 'local' || local) r = await callOllama({ system, messages, maxTokens, voice });
    else if (!apiKey || s.connection !== 'api') {
      if (s.ollamaAuto !== false) r = await callOllama({ system, messages, maxTokens, voice });
      else throw new Error('No API key set. Open Settings → Claude connection.');
    } else {
      try { r = await callPrimary({ apiKey, model, system: await asYou(system), messages, maxTokens, effort, schema, role }); }
      catch (e) {
        if (!s.ollamaBackup) throw e;                       // out of credit / rate limited / offline → your local model
        try { r = await callOllama({ system, messages, maxTokens, voice }); r.fallback = String(e.message || e).slice(0, 160); }
        catch (e2) { throw new Error(`${e.message} — and the Ollama backup failed too: ${e2.message}`); }
      }
    }
    // Claude answered but declined ("I'm sorry, but I can't help write this…"): your local model writes it instead, when
    // the Ollama backup is on — Prism's own checks (nothing that is not in your profile, never a consent or an attestation,
    // nothing where the application asks for answers written without AI) apply to it as to any answer. The refusal itself
    // never comes back as an answer.
    const AN = globalThis.APAnswers;
    if (r && !/^ollama\//.test(r.model || '') && AN && AN.isRefusal && AN.isRefusal(r.text)) {
      if (s.ollamaBackup === false) throw aiErr('Claude declined to write this one. Turn on the Ollama backup (Settings → Claude connection) to have your local model write it, or write it yourself.', 'refusal');
      let o;
      try { o = await callOllama({ system, messages, maxTokens, voice }); }
      catch (e2) { throw aiErr(`Claude declined to write this one, and the Ollama backup failed too: ${e2.message}`, 'refusal'); }
      if (AN.isRefusal(o.text)) throw aiErr('Claude and your local model both declined to write this one. Write it yourself.', 'refusal');
      r = { ...o, fallback: 'Claude declined to write this one', declined: true };
    }
  } catch (e) { aiRecord({ ok: false, model, error: String((e && e.message) || e).slice(0, 300) }); throw e; }
  r.ms = r.ms || Date.now() - t0;
  const provider = /^ollama\//.test(r.model || '') ? 'ollama' : /^claude-code\//.test(r.model || '') ? 'claudecode' : isGatewayKey(apiKey) ? 'gateway' : 'anthropic';
  aiRecord({ ok: true, model: r.model || model, usage: r.usage, provider, ms: r.ms, note: r.modelNote || (r.fallback ? 'the Ollama backup answered: ' + r.fallback : provider === 'claudecode' ? CC_NOTE : '') });
  return r;
}

// Usage this month (tokens, estimated cost) and the outcome of the last request, for Settings → Claude connection.
function aiRecord(rec) {
  return withLock('aiUsage', async () => {
    const patch = { aiStatus: { at: Date.now(), ok: !!rec.ok, model: rec.model || '', ms: rec.ms || 0, error: rec.error || '', note: rec.note || '' } };
    if (rec.ok && rec.usage) { const { aiUsage } = await getStore('aiUsage'); patch.aiUsage = A.addUsage(aiUsage, { model: rec.model, usage: rec.usage, provider: rec.provider }); }
    await setStore(patch);
  }).catch(e => console.warn('AI usage not saved', e));
}
async function aiUsageReport() {
  const { aiUsage, aiStatus } = await getStore(['aiUsage', 'aiStatus']);
  return { month: A.usageSummary(aiUsage), last: aiStatus || null };
}

// The Claude API itself. Only the real API, or a test server on this computer: an imported settings file can never
// send your key anywhere else.
function aiBase(s) { const u = String((s && s.apiUrl) || '').trim().replace(/\/+$/, ''); return /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(u) ? u : A.API_HOST; }
function aiErr(message, kind, extra) { return Object.assign(new Error(message), { kind }, extra || {}); }
function sleepAwake(ms) {                                  // a wait that keeps the service worker from being stopped
  return new Promise(res => { const ka = setInterval(() => { try { chrome.runtime.getPlatformInfo(() => void chrome.runtime.lastError); } catch (e) { /* ignore */ } }, 10000); setTimeout(() => { clearInterval(ka); res(); }, ms); });
}
// One request with bounded retries: network errors, 408/409, rate limits (429, honoring retry-after), 5xx and 529
// "overloaded" are tried up to 3 times with backoff. A bad key, no credit, a spend cap or a missing model fail at once
// with a plain explanation. A slow answer (our own timeout) is not retried: that would only double the wait.
async function anthropicRequest(s, apiKey, path, { method = 'POST', body, timeoutMs = 90000, what = 'Claude API' } = {}) {
  const url = aiBase(s) + path;
  let version = A.API_VERSION, attempt = 0, last = null;
  while (attempt < A.MAX_ATTEMPTS) {
    attempt++;
    const t0 = Date.now(); let res;
    try {
      res = await fetchT(url, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), 'x-api-key': String(apiKey).trim(), 'anthropic-version': version, 'anthropic-dangerous-direct-browser-access': 'true' }, body: body ? JSON.stringify(body) : undefined }, timeoutMs, what);
    } catch (e) {
      if (/took longer/.test(String(e && e.message))) throw aiErr(e.message, 'timeout');
      last = A.classify({ network: true, offline: typeof navigator !== 'undefined' && navigator.onLine === false });
      if (attempt < A.MAX_ATTEMPTS) { await sleepAwake(A.retryDelay(attempt, last)); continue; }
      break;
    }
    if (res.ok) {
      let data; try { data = await res.json(); } catch (e) { throw aiErr("Claude's reply could not be read. Try again.", 'bad-reply'); }
      return { data, ms: Date.now() - t0, attempts: attempt };
    }
    let json = null, raw = '';
    try { raw = await res.text(); json = JSON.parse(raw); } catch (e) { /* not JSON */ }
    last = A.classify({ status: res.status, json, raw, retryAfter: res.headers.get('retry-after'), retryAfterMs: res.headers.get('retry-after-ms'), shouldRetry: res.headers.get('x-should-retry'), model: body && body.model });
    if (last.kind === 'version' && version !== A.API_VERSION_OLD) { version = A.API_VERSION_OLD; attempt--; continue; }
    if (last.retry && attempt < A.MAX_ATTEMPTS) { await sleepAwake(A.retryDelay(attempt, last)); continue; }
    break;
  }
  throw aiErr(attempt > 1 ? last.message.replace(/\.?$/, ` (tried ${attempt} times).`) : last.message, last.kind, { status: last.status });
}

// Messages API: effort and JSON-schema output where the model takes them (dropped and retried once if it doesn't),
// room for thinking on top of the answer, the stable part of the prompt cached, and a configured model the key can't
// use (404) replaced by the closest one it can — the reply says which (modelNote).
const aiNoFeature = { effort: new Set(), schema: new Set() };   // models that rejected output_config.effort / .format
const aiSwapped = new Map();                                     // key fingerprint + model it can't use → the stand-in that worked
async function callPrimary(o) {
  if (isGatewayKey(o.apiKey)) return callGateway(o);
  const s = await getSettings();
  let model = o.model || A.DEFAULT_MODELS[o.role] || A.DEFAULT_MODELS.fast, modelNote = '';
  const swapKey = m => A.keyPrint(o.apiKey) + '|' + m;
  if (aiSwapped.has(swapKey(model))) { const alt = aiSwapped.get(swapKey(model)); modelNote = `${model} isn't available to your API key — used ${alt} instead.`; model = alt; }
  const caps = (await cachedModels()).find(m => m.id === model);
  let noEffort = !!(caps && caps.caps.effort === false) || aiNoFeature.effort.has(model);
  let noSchema = !!(caps && caps.caps.structured === false) || aiNoFeature.schema.has(model);
  let maxTokens = o.maxTokens || 1600;
  for (let pass = 0; pass < 5; pass++) {
    const limit = (caps && caps.id === model && caps.maxTokens) || Infinity;   // the model's own output limit, when the Models API gave it
    const body = A.buildBody({ model, system: o.system, messages: o.messages, maxTokens: Math.min(A.withThinkingRoom(maxTokens, o.effort), limit), effort: o.effort, schema: o.schema, noEffort, noSchema });
    let res;
    try { res = await anthropicRequest(s, o.apiKey, '/v1/messages', { body, timeoutMs: maxTokens > 1000 ? 150000 : 60000, what: 'Claude API' }); }
    catch (e) {
      if (e.kind === 'unsupported' && o.effort && !noEffort && /effort/i.test(e.message)) { noEffort = true; aiNoFeature.effort.add(model); continue; }
      if (e.kind === 'unsupported' && o.schema && !noSchema) { noSchema = true; aiNoFeature.schema.add(model); continue; }
      if (e.kind === 'model' && !modelNote) {
        const alt = A.fallbackModel(model, o.role, await cachedModels());
        if (alt && alt !== model) { aiSwapped.set(swapKey(model), alt); modelNote = `${model} isn't available to your API key — used ${alt} instead.`; model = alt; continue; }
      }
      throw e;
    }
    const r = A.parseMessage(res.data);
    if (!r.text && r.stop === 'refusal') throw aiErr('Claude declined to write this one. With the Ollama backup on, your local model writes it; otherwise rephrase the question or write it yourself.', 'refusal');
    if (!r.text && r.stop === 'max_tokens' && maxTokens < 16000) { maxTokens = Math.min(16000, maxTokens * 4); continue; }   // thinking used the whole budget
    return { ...r, model: r.model || model, ms: res.ms, modelNote };
  }
  throw aiErr('Claude sent back an empty answer. Try again.', 'empty');
}

// Models API: the models your key can use (newest first), cached for 12 hours per key.
async function cachedModels() {
  const s = await getSettings();
  if (s.connection !== 'api' || !s.apiKey || isGatewayKey(s.apiKey)) return [];
  const { aiModels } = await getStore('aiModels');
  return aiModels && aiModels.fp === A.keyPrint(s.apiKey) && Array.isArray(aiModels.list) ? aiModels.list : [];
}
async function listModels({ force = false } = {}) {
  const s = await getSettings();
  if (s.connection !== 'api' || !s.apiKey || isGatewayKey(s.apiKey)) return [];
  const fp = A.keyPrint(s.apiKey);
  const { aiModels } = await getStore('aiModels');
  if (!force && aiModels && aiModels.fp === fp && Date.now() - aiModels.ts < 12 * 3600e3 && (aiModels.list || []).length) return aiModels.list;
  const list = []; let after = '';
  for (let page = 0; page < 3; page++) {
    const { data } = await anthropicRequest(s, s.apiKey, '/v1/models?limit=100' + (after ? '&after_id=' + encodeURIComponent(after) : ''), { method: 'GET', timeoutMs: 15000, what: 'Claude models list' });
    for (const m of (data && data.data) || []) if (m && m.id) list.push(A.slimModel(m));
    if (!data || !data.has_more || !data.last_id) break;
    after = data.last_id;
  }
  await setStore({ aiModels: { ts: Date.now(), fp, list } });
  return list;
}

// "Test connection": with a Claude key, check the key against the Models API (free) and that your three models are
// on it; then one tiny request to the essay model, timed.
async function testConnection() {
  const s = await getSettings();
  ollamaHealth.bad = 0; aiSwapped.clear();   // a manual test always tries again (your local model, your chosen models)
  const claudeKey = s.connection === 'api' && !!s.apiKey && !isGatewayKey(s.apiKey);
  let list = null, listError = '';
  if (claudeKey) {
    try { list = await listModels({ force: true }); }
    catch (e) {
      if (!s.ollamaBackup && /^(auth|billing|permission|network|spend-cap)$/.test(e.kind || '')) { aiRecord({ ok: false, model: s.essayModel, error: String(e.message || e).slice(0, 300) }); throw e; }
      listError = String(e.message || e);
    }
  }
  const model = claudeKey ? (s.essayModel || A.DEFAULT_MODELS.essay) : s.fastModel;
  const r = await callClaude({ apiKey: s.apiKey, model, messages: [{ role: 'user', content: 'Reply with the single word OK.' }], maxTokens: 16, effort: 'low', role: 'essay' });
  const has = id => (list || []).some(m => m.id === id || A.baseId(m.id) === A.baseId(id));
  const missing = list && list.length ? [...new Set([s.essayModel, s.mapModel, s.fastModel].filter(Boolean))].filter(id => !has(id)) : [];
  return { ok: true, reply: r.text, model: r.model || model, fallback: r.fallback || '', ms: r.ms, models: list ? list.length : null, missing, modelNote: r.modelNote || '', listError };
}

async function mapFields({ fields, profile, learnedExamples, description }) {
  // An application that says it must be completed without AI ("any use of GenAI is strictly prohibited when completing
  // this application", Point72): no model is asked about any of its questions. They stay with you.
  { const AN0 = globalThis.APAnswers, said = [String(description || ''), (fields || []).map(f => `${f.label || ''} ${f.question || ''} ${f.hint || ''}`).join('. ')];
    if (AN0 && AN0.noAiPolicy && said.some(t => AN0.noAiPolicy(t))) return { answers: [], noAi: true }; }
  const s = await getSettings();
  const built = P.buildMappingPrompt({ fields, profile, learnedExamples });
  const r = await callClaude({ apiKey: s.apiKey, model: s.mapModel || s.fastModel, system: built.system, messages: [{ role: 'user', content: built.blocks || built.user }], maxTokens: 2000, effort: 'low', schema: P.MAP_SCHEMA, role: 'map' });
  const json = P.extractJson(r.text) || {};
  return { answers: Array.isArray(json.answers) ? json.answers : [], usage: r.usage, model: r.model };
}

// The posting behind an application page, from the job board's public listing (Greenhouse, Lever, Ashby, Workday,
// Oracle). Kept for ten minutes, so the essays of one page read it once; '' for any other site, or after 8 seconds.
const listings = new Map();
async function jobListing(url) {
  const hit = listings.get(url);
  if (hit && Date.now() - hit.at < 600000) return hit.text;
  let timer;
  const text = await Promise.race([postingText({ url }, { listingOnly: true }).catch(() => ''), new Promise(res => { timer = setTimeout(() => res(''), 8000); })]).finally(() => clearTimeout(timer));
  listings.set(url, { text: String(text || ''), at: Date.now() });
  if (listings.size > 20) listings.delete(listings.keys().next().value);
  return String(text || '');
}

async function writeEssay(args) {
  const s = await getSettings();
  let ctx = args.context || {};
  // An application step often has no job description on it (Lever's /apply, a Workday step): the posting comes from the
  // job board's public listing instead, so the answer can speak to this role and not only to its title
  if (ctx.url && String(ctx.description || '').length < 400) { const t = await jobListing(ctx.url); if (t.length > 400) { ctx = { ...ctx, description: t }; args = { ...args, context: ctx }; } }
  // Claude Code has no link length to fit and no per-token bill: more of your own writing to match (16,000 characters of
  // samples instead of 9,000, so every piece is there at a useful length)
  if (s.connection === 'claudecode' && !args.samplesLimit) args = { ...args, samplesLimit: 16000 };
  const b = await brainGet();
  // Brain first: the same question already answered for this company (or, company-free, elsewhere) is reused, not regenerated.
  // (guidance typed for this answer is a request for a new one: an earlier answer from memory would ignore it — it did)
  const guided = !!String(args.guidance || '').trim();
  if (!args.fresh && !guided && s.memoryReuse !== false) {
    const d = B.decide(b, { question: args.question, company: ctx.company, mode: args.mode, maxlength: args.maxlength || 0, vettedOnly: true });   // (only answers you wrote, edited or put into a form yourself)
    if (d.reuse) { await brainTouch([d.item.id]); return { text: d.item.text, model: 'memory', reused: d.reuse, note: d.note, from: { id: d.item.id, company: d.item.company, ts: d.item.ts, source: d.item.source } }; }
  }
  { const AN0 = globalThis.APAnswers;
    if (AN0 && AN0.noAiPolicy && (AN0.noAiPolicy([args.question, args.hint, args.label].filter(Boolean).join(' ')) || AN0.noAiPolicy(String(ctx.description || ''))))
      throw aiErr('This application asks for answers written without AI, so no model writes this one. Write it yourself.', 'no-ai'); }
  const memory = B.forPrompt(b, { company: ctx.company, title: ctx.jobTitle, question: args.question, mode: args.mode });
  const built = P.buildEssayPrompt({ ...args, memory, style: args.style || s.aiStyle || null });
  const { system } = built, content = built.blocks || built.user;   // the profile/resume/samples part is cached on the Claude API
  const r = await callClaude({ apiKey: s.apiKey, model: args.model || s.essayModel, system, messages: [{ role: 'user', content }], maxTokens: 1800, role: 'essay', voice: true, local: !!args.local });
  // quality gate (lib/answers.js, the same finishing step as every other route): no chat around the answer, no
  // markdown, no placeholders, no other company's name (memory leakage), no blown limit, nothing that is not in your
  // profile, none of the machine habits — one repair pass, then the hard limit is applied by cutting at a sentence end.
  const others = Object.values(b.companies || {}).map(c => c.name).filter(Boolean);
  // What the answer may draw on: your profile and resume, your own writing samples, your earlier answers, this posting,
  // the question and your guidance. A number or a name in the answer that is in none of them was made up (a local model
  // wrote "At Goldman Sachs I led a team of 12 analysts…") — it is named for the revision, and if it is still there
  // afterwards the answer is flagged: automatic essays keep it off the page.
  const AN = globalThis.APAnswers;
  const prof = args.profile || {};
  const facts = !args.free && AN.hasFacts(prof, args.samples) ? AN.factSources({ ...args, memory }) : null;   // (nothing to check against: no check)
  // first pass: an answer over the limit is sent back to be shortened; the last pass cuts what is still over
  const check = (t, last) => AN.finish(t, { kind: 'essay', question: args.question, label: args.label || args.question, hint: args.hint, maxlength: args.maxlength || 0, guidance: args.guidance, facts, company: ctx.company, otherCompanies: others, cut: !!last, style: false });
  let chk = check(r.text, false);
  let text = chk.text;
  const tired = chk.tells;   // the stock phrases and machine habits: named for the revision, not a reason to hold the answer back
  if ((chk.warnings.length || tired.length) && text) {
    try {
      const fix = await callClaude({ apiKey: s.apiKey, model: args.model || s.essayModel, system, maxTokens: 1800, role: 'essay', voice: true, local: !!args.local, messages: [{ role: 'user', content }, { role: 'assistant', content: text }, { role: 'user', content: `Revise the answer. ${chk.warnings.map(w => /^not in your profile/.test(w) ? `These details are not in his profile, resume or earlier writing: ${w.replace(/^not in your profile or resume: /, '')}. Remove them, or replace them with facts that are; do not invent names, numbers or results.` : /placeholder/.test(w) ? 'Remove the bracketed placeholder and write around the missing detail using only the facts given.' : /mentions/.test(w) ? `This answer is for ${ctx.company || 'this company'} only — ${w}; rewrite that part for ${ctx.company || 'this company'}.` : /over the/.test(w) ? `Shorten it: ${w}.` : w).join(' ')} ${tired.length ? `Replace these stock phrases with plain, specific wording: ${tired.join('; ')}.` : ''} Keep everything else. Output only the answer.` }] });
      if (fix && fix.text && fix.text.trim().length > 40) { const c2 = check(fix.text, false); if (c2.warnings.length <= chk.warnings.length) { chk = c2; text = c2.text; } }
    } catch (e) { /* keep the first draft, flagged */ }
  }
  if (text) { chk = check(text, true); text = chk.text; }   // still over the hard limit: cut at a sentence end, and say so
  // (an automatic essay is a draft nobody has read yet: it is not kept in memory; it gets there once you insert or edit it)
  if (text.length > 60 && !args.free && !args.auto && !chk.warnings.length) await brainRemember({ type: 'essay', company: ctx.company, title: ctx.jobTitle, url: ctx.url, question: args.question, text, mode: args.mode, source: 'ai', model: r.model || args.model || s.essayModel });
  return { text, warnings: chk.warnings, safe: chk.safe !== false, usage: r.usage, model: r.model || args.model || s.essayModel, fallback: r.fallback || '', declined: !!r.declined, modelNote: r.modelNote || '' };
}

// The finishing step for writing that did not come through writeEssay or aiRun: a reply read from a claude.ai chat the user
// sent himself, a batch or a profile from Claude Code, or text he pasted ("Paste answer", "Paste all answers"). The same
// checks as an essay drafted here, with the facts read from storage, so a caller passes only the text and the job's
// meta ({ question|label, hint, maxlength, guidance, company, jobTitle, description, mode } for one answer; questions[]
// or labels[]/maxlengths[] for a batch; mode for a profile). tabId: the application tab, read for the job description
// when meta has none. Returns the fields of a finished job: { text, answers?, json?, warnings }. Never throws.
async function finishAi({ kind, text, meta, tabId } = {}) {
  const AN = globalThis.APAnswers, k = ['essay', 'batch', 'cover', 'profile', 'other'].includes(kind) ? kind : 'other';
  const m = meta && typeof meta === 'object' ? meta : {};
  if (!AN) return { text: String(text || '').trim(), warnings: [] };
  if (k === 'profile' || k === 'other') return AN.finishJob(k, text, {});
  try {
    const s = await getSettings();
    const mode = m.mode === 'tech' || m.mode === 'finance' ? m.mode : (s.mode || 'tech');
    const { profiles = {}, samples = [], learned = {} } = await getStore(['profiles', 'samples', 'learned']);
    const profile = U.mergeProfile(profiles, mode);
    let ctx = { company: m.company || '', jobTitle: m.jobTitle || '', description: m.description || '', url: m.url || '' };
    if (!ctx.description && Number.isInteger(tabId)) { const c = await topContext(tabId).catch(() => null); if (c) ctx = { ...ctx, description: c.description || '', company: ctx.company || c.company || '', jobTitle: ctx.jobTitle || c.jobTitle || '' }; }
    const b = await brainGet();
    const others = Object.values(b.companies || {}).map(c => c.name).filter(Boolean);
    if (k === 'cover') {
      const f = AN.finish(text, { kind: 'cover', facts: AN.coverFacts(profile, ctx), company: ctx.company, otherCompanies: others, mode });
      return { text: fixRoleLine(f.text), warnings: f.warnings, safe: f.safe };
    }
    // everything an answer may draw on, as for writeEssay; earlier answers in memory are true facts too
    const qs = k === 'batch' ? AN.questionsOf(m) : [{ question: m.question || m.label || '', label: m.label || m.question || '', hint: m.hint || '', maxlength: m.maxlength || 0, guidance: m.guidance || '' }];
    const learnedQA = Object.values(learned).filter(e => (e.optionText || e.value || '').length <= 120 && !e.blank).slice(0, 40).map(e => ({ q: e.label, a: e.optionText || e.value }));
    const memory = (b.items || []).filter(it => it && !it.block && it.text).map(it => it.text).join('\n').slice(0, 300000);
    const facts = AN.hasFacts(profile, samples) ? AN.factSources({ profile, profileCompact: M.profileForPrompt(profile, { resumeChars: 0 }), samples, memory, learnedQA, context: ctx, question: qs.map(q => q.question).join('\n'), hint: qs.map(q => q.hint).join('\n'), guidance: qs.map(q => q.guidance).join('\n') }) : null;
    return AN.finishJob(k, text, { ...qs[0], questions: qs, facts, company: ctx.company, otherCompanies: others, mode });
  } catch (e) {
    console.warn('finishing step failed', e);
    return AN.finishJob(k, text, k === 'batch' ? { questions: AN.questionsOf(m) } : m);
  }
}

async function extractResume({ file, text }) {
  const s = await getSettings();
  if (s.connection === 'claudecode' && file && text && String(text).trim().length > 200) file = null;   // Claude Code gets text only: the resume's own text, when there is one
  const { system, user } = P.buildResumeExtractionPrompt();
  const content = [{ type: 'text', text: user }];
  if (file && file.base64 && /pdf/i.test(file.type || 'application/pdf')) {         // Claude reads PDFs (scans too) and pictures; other formats go as their text
    content.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: file.base64 } });
  } else if (file && file.base64 && /^image\/(jpeg|png|gif|webp)$/i.test(file.type || '')) {
    content.push({ type: 'image', source: { type: 'base64', media_type: file.type.toLowerCase(), data: file.base64 } });
  } else if (text) {
    content.push({ type: 'text', text: `RESUME TEXT:\n${text}` });
  } else {
    throw new Error('No resume provided.');
  }
  const r = await callClaude({ apiKey: s.apiKey, model: s.fastModel, system, messages: [{ role: 'user', content }], maxTokens: 6000, effort: 'low', role: 'fast' });   // copying, not reasoning: low effort
  const json = P.extractJson(r.text);
  if (!json || !json.profile) throw new Error('Claude did not return valid JSON. Try again or paste the resume text instead.');
  return { resumeText: json.resumeText || '', profile: json.profile, usage: r.usage };
}

// ------------------------------------------------------------------ claude.ai (no API key) mode
// claude.ai fills a new chat's message box from ?q= (support.claude.com documents the same link for the Claude app and
// says the text is cut at about 14,000 characters). Longer prompts open an empty chat instead of a cut-off one: the
// page that asked has put the whole prompt on the clipboard, so you paste it (a round-trip job also has claudeai.js put
// it in the box for him; see below).
const CLAUDE_AI_PREFILL_MAX = 12000;
function claudeAiUrl(text) {
  const base = 'https://claude.ai/new';
  const prefilled = !!text && text.length <= CLAUDE_AI_PREFILL_MAX;
  return { url: prefilled ? `${base}?q=${encodeURIComponent(text)}` : base, prefilled };
}
async function openClaudeAi({ prompt }) {
  const text = String(prompt || '');
  const { url, prefilled } = claudeAiUrl(text);
  const tab = await chrome.tabs.create({ url, active: true });
  return { tabId: tab.id, prefilled, tooLong: !!text && !prefilled, chars: text.length,
    hint: prefilled ? 'Your prompt is in the claude.ai message box: press Send, then copy the answer.' : text ? 'Paste the prompt into the claude.ai message box (Ctrl+V, or Cmd+V on a Mac), press Send, then copy the answer.' : '' };
}

// ------------------------------------------------------------------ claude.ai round trip (jobs)
// Prism opens claude.ai with the prompt ready, the user presses Send himself (Prism never does: Anthropic's Consumer Terms
// forbid automated access), and claudeai.js reads Claude's finished reply from that tab and hands it back here. The
// result is kept under the job's key, so a popup that closed when the user switched tabs finds it when it reopens.
// Every job lives in chrome.storage.session 'claudeaiJobs': the worker can stop while the user reads, so nothing is kept only
// in memory. Deadlines are timestamps checked whenever the worker wakes, plus an alarm so they also pass on their own.
const CLAUDE_AI_SEND_MS = 15 * 60e3;          // from opening to the user's Send
const CLAUDE_AI_REPLY_MS = 10 * 60e3;         // from his Send to Claude's finished reply
const CLAUDE_AI_KEEP_MS = 24 * 3600e3;        // finished jobs are cleared after a day
const CLAUDE_AI_OPEN = ['opening', 'waiting-send', 'signin', 'writing'];
const CLAUDE_AI_FROM_PAGE = ['waiting-send', 'signin', 'writing', 'error', 'unreadable', 'expired'];
const CLAUDE_AI_KINDS = ['essay', 'batch', 'cover', 'profile', 'other'];

// who may ask: jobs are started and cancelled only by Prism's own pages (popup, drawer, Settings), never by a web page's
// content script; job updates come only from claudeai.js in the job's own claude.ai tab, top frame
function caFromExtension(sender) {
  return !!sender && sender.id === chrome.runtime.id && typeof sender.url === 'string' && sender.url.startsWith(chrome.runtime.getURL(''));
}
function caFromClaudeAi(sender) {
  return !!sender && sender.id === chrome.runtime.id && !!sender.tab && sender.frameId === 0 && typeof sender.url === 'string' &&
    sender.url.startsWith('https://claude.ai/') && (!sender.origin || sender.origin === 'https://claude.ai');
}
async function caJobs() { return chrome.storage.session ? ((await chrome.storage.session.get('claudeaiJobs')).claudeaiJobs || {}) : {}; }
// read-modify-write under one lock; deadlines are applied first, so a waking worker never hands out an expired job
function caMutate(fn) {
  return withLock('claudeaiJobs', async () => {
    const jobs = await caJobs(), before = JSON.stringify(jobs), now = Date.now(), ended = [];
    for (const j of Object.values(jobs)) {
      if (!j || typeof j !== 'object') continue;
      if (CLAUDE_AI_OPEN.includes(j.status)) {
        const sent = j.status === 'writing';
        if (now > (sent ? (j.sentAt || j.updatedAt) + CLAUDE_AI_REPLY_MS : j.createdAt + CLAUDE_AI_SEND_MS)) {
          Object.assign(j, { status: 'expired', reason: sent ? 'no-reply' : 'not-sent', updatedAt: now }); delete j.prompt; ended.push(j);
        }
      } else if (now - (j.updatedAt || 0) > CLAUDE_AI_KEEP_MS) delete jobs[j.jobId];
    }
    const r = await fn(jobs, now);
    if (JSON.stringify(jobs) !== before) await chrome.storage.session.set({ claudeaiJobs: jobs });
    for (const j of ended) caTell(j);
    caSchedule(jobs);
    return r;
  });
}
function caTell(j) { if (j && j.tabId) chrome.tabs.sendMessage(j.tabId, { target: 'claudeai', op: 'stop', jobId: j.jobId }, { frameId: 0 }).catch(() => {}); }
function caSchedule(jobs) {
  if (!chrome.alarms) return;
  const next = Object.values(jobs).filter(j => j && CLAUDE_AI_OPEN.includes(j.status))
    .map(j => j.status === 'writing' ? (j.sentAt || j.updatedAt) + CLAUDE_AI_REPLY_MS : j.createdAt + CLAUDE_AI_SEND_MS);
  if (!next.length) { chrome.alarms.clear('claudeai-expiry').catch(() => {}); return; }
  chrome.alarms.create('claudeai-expiry', { when: Math.max(Date.now() + 30e3, Math.min(...next) + 1000) });
}
function caCount(kind, meta, answers) {
  if (kind !== 'batch') return 1;
  if (Array.isArray(answers)) return answers.length;
  return Number(meta && meta.count) || ((meta && (meta.questions || meta.labels || meta.ids)) || []).length || 0;
}

async function claudeAiRun(m, sender) {
  if (!caFromExtension(sender)) throw new Error('Only Prism\'s own pages can start a claude.ai job.');
  if (!chrome.storage.session) throw new Error('This version of Chrome is too old for the claude.ai round trip.');
  const prompt = String(m.prompt || '');
  if (!prompt.trim()) throw new Error('There is no prompt to send.');
  const kind = CLAUDE_AI_KINDS.includes(m.kind) ? m.kind : 'other';
  let meta = {};
  try { const j = JSON.stringify(m.meta || {}); if (j.length <= 200000) meta = JSON.parse(j); } catch (e) { /* not plain data: dropped */ }
  const key = String(m.key || '').slice(0, 2048) || `${kind}:${Date.now()}`;
  const returnTabId = Number.isInteger(m.returnTabId) ? m.returnTabId : (sender.tab ? sender.tab.id : null);
  // the tab is created inside the lock, so claudeai.js's hello (which takes the same lock) always finds its job
  return caMutate(async (jobs, now) => {
    for (const old of Object.values(jobs)) if (old && old.key === key) { if (CLAUDE_AI_OPEN.includes(old.status)) caTell(old); delete jobs[old.jobId]; }
    const { url, prefilled } = claudeAiUrl(prompt);
    const tab = await chrome.tabs.create({ url, active: true });
    const jobId = 'ca' + now.toString(36) + Math.random().toString(36).slice(2, 8);
    jobs[jobId] = { jobId, key, kind, status: 'opening', tabId: tab.id, returnTabId, createdAt: now, updatedAt: now, prefilled, placed: false,
      prompt, meta, count: caCount(kind, meta), sentAt: null, chatPath: '' };
    return { jobId, tabId: tab.id, prefilled, chars: prompt.length,
      hint: prefilled ? 'Your prompt is in the claude.ai message box. Press Send there, and Prism brings the answer back here.'
        : 'Prism puts the prompt in the claude.ai message box. Press Send there, and Prism brings the answer back here. If the box stays empty, paste the prompt (Ctrl+V, or Cmd+V on a Mac).' };
  });
}
// claudeai.js on load: the job for this tab, or null (then it reads nothing)
async function claudeAiHello(sender) {
  if (!caFromClaudeAi(sender)) return null;
  return caMutate(jobs => {
    const j = Object.values(jobs).find(x => x && x.tabId === sender.tab.id && CLAUDE_AI_OPEN.includes(x.status));
    if (!j) return null;
    const before = j.status !== 'writing';
    return { jobId: j.jobId, kind: j.kind, status: j.status, prefilled: j.prefilled, placed: !!j.placed, chatPath: j.chatPath || '', sentAt: j.sentAt,
      prompt: before && !j.placed ? j.prompt : undefined, sendBy: j.createdAt + CLAUDE_AI_SEND_MS, replyMs: CLAUDE_AI_REPLY_MS };
  });
}
function caOwnJob(jobs, m, sender) {
  const j = m && jobs[m.jobId];
  return j && j.tabId === sender.tab.id && CLAUDE_AI_OPEN.includes(j.status) ? j : null;
}
async function claudeAiStatus(m, sender) {
  if (!caFromClaudeAi(sender)) throw new Error('Not allowed.');
  return caMutate((jobs, now) => {
    const j = caOwnJob(jobs, m, sender);
    if (!j) return { open: false };
    const st = String(m.status || '');
    if (!CLAUDE_AI_FROM_PAGE.includes(st) || (j.status === 'writing' && (st === 'waiting-send' || st === 'signin'))) return { open: true };
    if (m.placed === 'yes' || m.placed === 'no') j.placed = true;          // tried once: never put it in the box again
    if (st === 'writing') {
      if (!j.sentAt) j.sentAt = now;
      if (typeof m.chatPath === 'string' && /^\/chat\/[\w-]{1,80}$/.test(m.chatPath)) j.chatPath = m.chatPath;
      delete j.prompt;
    }
    if (st === 'error') j.error = String(m.error || 'claude.ai showed an error.').replace(/\s+/g, ' ').trim().slice(0, 300);
    if (st === 'unreadable' || st === 'expired') j.reason = String(m.reason || '').slice(0, 40);
    j.status = st; j.updatedAt = now;
    if (!CLAUDE_AI_OPEN.includes(st)) { delete j.prompt; return { open: false }; }
    return { open: true };
  });
}
async function claudeAiReply(m, sender) {
  if (!caFromClaudeAi(sender)) throw new Error('Not allowed.');
  const text = String(m.text || '').slice(0, 300000);
  const job = await caMutate(jobs => { const j = caOwnJob(jobs, m, sender); return j ? { ...j } : null; });
  if (!job) return { open: false };
  // writer's finishing step (lib/answers.js via finishAi): chat openers off, length, checks, batch split, profile JSON
  let fin = { text };
  try { if (typeof finishAi === 'function') fin = (await finishAi({ kind: job.kind, text, meta: job.meta || {}, tabId: job.returnTabId })) || { text }; }
  catch (e) { fin = { text, warnings: ['Prism could not check this answer. Read it before you use it.'] }; }
  if (job.kind === 'profile' && fin.json === undefined) fin = { ...fin, json: P.extractJson(text) || null };
  const done = await caMutate((jobs, now) => {
    const j = caOwnJob(jobs, m, sender);
    if (!j) return null;
    for (const f of ['text', 'answers', 'json', 'warnings']) if (fin[f] !== undefined) j[f] = fin[f];
    if (typeof j.text !== 'string') j.text = text;
    if (m.meta && m.meta.artifact) (j.warnings = Array.isArray(j.warnings) ? j.warnings : []).push('Part of the reply was in a claude.ai artifact. Check it there.');
    Object.assign(j, { status: 'done', updatedAt: now, count: caCount(j.kind, j.meta, j.answers) }); delete j.prompt;
    return { ...j };
  });
  if (done) await caReturn(done);
  return { open: false };
}
// the answer is in: back to the application tab (or Settings) that asked
async function caReturn(j) {
  if (!Number.isInteger(j.returnTabId)) return;
  try { const t = await chrome.tabs.get(j.returnTabId); await chrome.windows.update(t.windowId, { focused: true }); await chrome.tabs.update(t.id, { active: true }); } catch (e) { /* that tab is gone */ }
}
async function claudeAiCancel(m, sender, reason = 'you') {
  if (sender && !caFromExtension(sender)) throw new Error('Not allowed.');
  let hit = null;
  await caMutate((jobs, now) => { const j = jobs[m && m.jobId]; if (j && CLAUDE_AI_OPEN.includes(j.status)) { Object.assign(j, { status: 'cancelled', reason, updatedAt: now }); delete j.prompt; hit = { ...j }; } });
  if (hit) caTell(hit);
  return { ok: true, cancelled: !!hit };
}
// "Go to claude.ai" on the card (the application tab that asked) or in the popup
async function claudeAiFocus(m, sender) {
  const jobs = await caJobs(), j = jobs[m && m.jobId];
  if (!j || !(caFromExtension(sender) || (sender && sender.tab && sender.tab.id === j.returnTabId && sender.frameId === 0))) return { ok: false };
  try { const t = await chrome.tabs.get(j.tabId); await chrome.windows.update(t.windowId, { focused: true }); await chrome.tabs.update(t.id, { active: true }); return { ok: true }; } catch (e) { return { ok: false }; }
}
// closing the claude.ai tab cancels its job; so does leaving claude.ai in that tab while Claude writes
chrome.tabs.onRemoved.addListener(tabId => {
  caJobs().then(jobs => {
    const open = Object.values(jobs).filter(j => j && j.tabId === tabId && CLAUDE_AI_OPEN.includes(j.status));
    for (const j of open) claudeAiCancel({ jobId: j.jobId }, null, 'tab-closed').catch(() => {});
  }).catch(() => {});
});
chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (!info.url || info.url.startsWith('https://claude.ai/')) return;
  caJobs().then(jobs => {       // (before Send, leaving is fine: signing in with Google goes through accounts.google.com)
    for (const j of Object.values(jobs)) if (j && j.tabId === tabId && j.status === 'writing') claudeAiCancel({ jobId: j.jobId }, null, 'left').catch(() => {});
  }).catch(() => {});
});
if (chrome.alarms) chrome.alarms.onAlarm.addListener(a => { if (a.name === 'claudeai-expiry') caMutate(() => {}).catch(() => {}); });
caMutate(() => {}).catch(() => {});            // a worker that wakes applies the deadlines that passed while it slept

// ------------------------------------------------------------------ on-page card (panel.js)
// While Claude works for a page — an answer coming back from claude.ai (claudeaiJobs in session storage, written by the
// round trip) — the card on that page says so. Content scripts can't read session storage, so the card is told: on every
// change of a job whose answer goes back to its tab, and once when it asks (panel.ai). Status only, never the text: a
// page script can read what the card shows.
const panelAiSummary = j => ({ jobId: String(j.jobId), route: j.route === 'claudecode' ? 'claudecode' : 'claudeai', kind: j.kind, key: String(j.key || ''), status: j.status, count: Number(j.count) || (Array.isArray(j.answers) ? j.answers.length : 1), error: j.error ? String(j.error).slice(0, 200) : '', reason: j.reason ? String(j.reason).slice(0, 40) : '', updatedAt: j.updatedAt || j.createdAt || 0 });
async function panelAiJobs(tabId) {
  if (!chrome.storage.session || tabId == null) return [];
  const { claudeaiJobs } = await chrome.storage.session.get('claudeaiJobs');
  return Object.values(claudeaiJobs || {}).filter(j => j && j.jobId && j.returnTabId === tabId && /^(essay|batch|cover):/.test(j.key || '')).map(panelAiSummary);
}
if (chrome.storage.session) chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'session' || !changes.claudeaiJobs) return;
  const was = changes.claudeaiJobs.oldValue || {}, now = changes.claudeaiJobs.newValue || {}, tabs = new Set();
  for (const [id, j] of Object.entries(now)) if (j && j.returnTabId != null && (!was[id] || was[id].status !== j.status || was[id].count !== j.count)) tabs.add(j.returnTabId);
  for (const tabId of tabs) panelAiJobs(tabId).then(jobs => chrome.tabs.sendMessage(tabId, { target: 'panel', op: 'ai', jobs }, { frameId: 0 })).catch(() => { /* no card in that tab */ });
});
// ---- The autofill session of a tab (continuous fill). After a fill you started (the card, the shortcut, the popup) or
// an Autopilot fill, the next steps of that application fill themselves. The session used to live in the page's own
// sessionStorage, where any page could write one and have Prism fill it with no click. It is kept here instead, per tab
// and per top-frame origin (as sessionStorage was), and written only after such a fill or after "Apply & autofill";
// content scripts cannot read chrome.storage.session, so the card is told (panel.state, and op 'flow' on a change).
const FLOW_TTL = 45 * 60e3;
const flowKey = tabId => 'flow:' + tabId;
const webOrigin = u => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.origin : ''; } catch (e) { return ''; } };
async function tabOrigin(tabId, sender) {
  if (sender && sender.tab && sender.tab.id === tabId && sender.frameId === 0) return webOrigin(sender.url) || sender.origin || '';
  try { return webOrigin((await chrome.tabs.get(tabId)).url); } catch (e) { return ''; }
}
async function flowRecord(tabId, origin) {
  if (!chrome.storage.session || tabId == null || !origin) return null;
  const k = flowKey(tabId);
  return ((await chrome.storage.session.get(k))[k] || {})[origin] || null;
}
// what the card is told: the session while it lasts, and when a fill or a submit last happened in this tab on this site
function flowView(rec) {
  if (!rec) return null;
  const live = !!rec.mode && Date.now() - (rec.ts || 0) < FLOW_TTL;
  return { flow: live ? { mode: rec.mode, ts: rec.ts, company: rec.company || '', host: rec.host || '', basics: !!rec.basics, started: !!rec.started } : null, filledAt: rec.filledAt || 0, submittedAt: rec.submittedAt || 0 };
}
async function flowPut(tabId, origin, patch) {
  if (!chrome.storage.session || tabId == null || !origin) return null;
  const k = flowKey(tabId);
  const rec = await withLock(k, async () => {
    const all = (await chrome.storage.session.get(k))[k] || {};
    all[origin] = { ...(all[origin] || {}), ...patch };
    await chrome.storage.session.set({ [k]: all });
    return all[origin];
  });
  try { await chrome.tabs.sendMessage(tabId, { target: 'panel', op: 'flow', origin, flow: flowView(rec) }, { frameId: 0 }); } catch (e) { /* no card in that tab (yet) */ }
  return rec;
}
// after a fill: the session of this step (the next step fills itself, for 45 minutes)
const flowAfterFill = (tabId, origin, { mode, company, basics, started }) => flowPut(tabId, origin, { mode, ts: Date.now(), filledAt: Date.now(), company: String(company || '').toLowerCase(), host: (() => { try { return new URL(origin).hostname; } catch (e) { return ''; } })(), basics: !!basics, started: !!started });
chrome.tabs.onRemoved.addListener(tabId => { if (chrome.storage.session) chrome.storage.session.remove(flowKey(tabId)).catch(() => {}); });
async function panelState(host) {
  const s = await getSettings();
  const { panelDismissed = [], profiles = {} } = await getStore(['panelDismissed', 'profiles']);
  const dKey = host;   // host here is the scoped key built by the card (site or ATS company board)
  const school = String((profiles.common && profiles.common.school) || '').replace(/\s+(University|College)$/i, '').replace(/^University of\s+/i, '');   // (your school as LinkedIn people search knows it; none in the profile: no school)
  const hit = panelDismissed.find(d => d && typeof d === 'object' && d.key === dKey && (!d.until || d.until > Date.now()));
  return { disabled: s.panelEnabled === false, dismissedHere: !!hit, mode: s.mode || 'tech', school, continuous: s.continuousFill !== false, cardTop: s.cardTop || 16, basicForms: s.basicForms !== false };
}
async function panelDismiss(host) {
  let { panelDismissed = [] } = await getStore('panelDismissed');
  panelDismissed = panelDismissed.filter(d => d && typeof d === 'object' && d.key !== host && (!d.until || d.until > Date.now()));   // old host-wide entries are dropped
  panelDismissed.push({ key: host, until: Date.now() + 30 * 864e5, at: Date.now() });
  await setStore({ panelDismissed });
  return { ok: true };
}
async function panelFill(tabId, mode, auto, basics, origin) {
  origin = origin || await tabOrigin(tabId);
  // A fill that goes on by itself (the next step of an application) needs this tab's session on this site, which only a
  // fill you started (or Autopilot's) leaves: a page cannot have itself filled.
  if (auto) { const v = flowView(await flowRecord(tabId, origin)); if (!v || !v.flow) throw new Error('No autofill session in this tab: press Autofill.'); }
  else await flowPut(tabId, origin, { filledAt: Date.now() });     // (noted first: the page may move on while it fills)
  const data = await getStore(['settings', 'profiles', 'learned', 'standardOverrides']);
  const settings = { ...DEFAULT_SETTINGS, ...(data.settings || {}) };
  const profiles = data.profiles || {};
  const profile = U.mergeProfile(profiles, mode);
  // Cover letter: a letter written for THIS posting (only facts from this mode's resume) instead of the general one.
  // It is written WHILE the rest of the form fills (a local model can take a minute or two), then attached.
  let coverNote = '', coverTailored = false, covP = null;
  const skipList = skipKeys(settings);
  // "Fill my details" on a form that isn't a job application: your basics only — no resume, no letter, no AI
  if (basics) skipList.push('resumeFile', 'coverLetterFile', 'coverLetterText', 'transcriptFile');
  const coverOff = basics || skipList.includes('coverLetterFile');
  if (!coverOff) {
    const c0 = await topContext(tabId);
    const saved = c0 && await coverFor(c0.company, c0.jobTitle, c0.url, mode);
    if (saved) { profile.coverLetter = saved.text; coverTailored = true; }
    else if (c0 && !auto && await pageWantsCover(tabId)) {
      if (settings.tailorCover !== false && await aiAvailable(settings)) covP = writeCover(c0, mode).catch(e => { const m = String(e.message || e); return { note: /could not load the model|took longer/i.test(m) && /ollama/i.test(m) ? `General cover letter attached — Ollama couldn't load its model in time. ${OLLAMA_GPU_FIX.replace(' on your Desktop', '')}, then use Letter in the card.` : 'General cover letter attached — the AI letter failed (' + m.slice(0, 90) + ').' }; });
      else coverNote = 'General cover letter attached (no AI available) — use Letter in the card for one written for this job.';
    }
  }
  const pageCtx = settings.memoryReuse !== false ? await topContext(tabId).catch(() => null) : null;
  const brainList = settings.memoryReuse !== false ? B.compact(await brainGet(), { mode, company: pageCtx && pageCtx.company }) : [];
  const applied = await appliedCompanies();
  const payload = { mode, profile, learned: data.learned || {}, standardOverrides: data.standardOverrides || {}, brain: brainList, applied, options: { overwrite: !!settings.overwrite, skip: covP ? skipList.concat(['coverLetterFile', 'coverLetterText']) : skipList, onlyEmpty: !!auto, basicsOnly: !!basics } };
  { const { settings: now = {} } = await getStore(['settings']); await setStore({ settings: { ...now, mode } }); }   // fresh read: a fill can start seconds after `settings` was read
  await ensureFrames(tabId).catch(() => 0);                            // every frame with a form has Prism before the fill
  const frameIds = await fillFrames(tabId, basics);                    // …but only these get your details (finding: other sites' frames)
  const results = await inFrames(tabId, frameIds, p => (window.__applyPilot ? window.__applyPilot.scanAndFill(p) : null), [payload]);
  const fields = []; let context = null, started = '', startNote = '';
  const errs = (results || []).filter(r => r && r.error).map(r => String(r.error.message || r.error));
  if (!(results || []).some(r => r && r.result) && errs.length) throw new Error('Autofill hit an error on this page: ' + errs[0].slice(0, 160));
  for (const r of results || []) {
    if (!r || !r.result) continue;
    for (const f of r.result.fields || []) fields.push({ ...f, id: `${r.frameId}|${f.id}`, frameId: r.frameId });
    if (!context || r.frameId === 0) context = { ...r.result.context, isTop: r.frameId === 0 };
    if (r.frameId === 0 && r.result.started) { started = r.result.started; startNote = r.result.note || ''; }
  }
  // the session of this step: its next steps fill themselves (not when the page itself went away during the fill: then
  // "Apply" was pressed, and the session it noted stays)
  const topDone = (results || []).find(r => r && r.frameId === 0 && r.result);
  if (topDone) await flowAfterFill(tabId, origin, { mode, company: (topDone.result.context || (await topContext(tabId)) || {}).company, basics });
  if (started && !fields.length) return { counts: {}, total: 0, pending: [], started, note: startNote };
  if (covP) {
    try { await chrome.tabs.sendMessage(tabId, { target: 'panel', op: 'progress', text: 'Rest of the form is done — finishing your cover letter…' }, { frameId: 0 }); } catch (e) { /* ignore */ }
    const cov = await Promise.race([covP, new Promise(r => setTimeout(() => r({ note: 'General cover letter attached — the AI letter took too long.' }), Number(settings.coverWaitSec || 200) * 1000))]);
    const prof2 = cov.text ? { ...profile, coverLetter: cov.text } : profile;
    coverNote = cov.note || ''; coverTailored = !!cov.text;
    for (const f of fields.filter(f => /^coverLetter(File|Text)$/.test(f.key || '') && f.status === 'skipped')) {
      try {
        const [r] = await chrome.scripting.executeScript({ target: { tabId, frameIds: [f.frameId || 0] }, func: (items, pr) => (window.__applyPilot ? window.__applyPilot.fillValues(items, pr) : []), args: [[{ id: f.id.split('|').slice(1).join('|'), value: f.kind === 'file' ? '__COVER_LETTER_FILE__' : '__COVER_LETTER_TEXT__' }], prof2] });
        if (r && r.result && r.result[0] && r.result[0].ok) { f.status = 'filled'; f.value = r.result[0].display; f.note = ''; }
      } catch (e) { /* leave it for you */ }
    }
  }
  // a tick-box group left for you ("Which products? Pick 1-2": four boxes) is one question, not four (Palantir's card said
  // "27 need you", most of them boxes of two groups)
  const groupSeen = new Set();
  const counts = fields.reduce((a, f) => {
    if ((f.status === 'needs-you' || f.status === 'unmatched') && f.kind === 'checkbox' && f.question) { const k = `${f.frameId || 0}|${f.question}`; if (groupSeen.has(k)) return a; groupSeen.add(k); }
    a[f.status] = (a[f.status] || 0) + 1; return a;
  }, {});
  const fromMemory = fields.filter(f => f.source === 'brain');
  if (fromMemory.length) { counts.memory = fromMemory.length; try { await brainTouch(fromMemory.map(f => f.brainId)); } catch (e) { /* ignore */ } }
  const tab = await chrome.tabs.get(tabId);
  // hand the report to the toolbar popup so "Review & essays" opens with everything in place
  if (chrome.storage.session) {
    const sk = 'tab:' + tabId, was = (await chrome.storage.session.get(sk))[sk];     // drafts for this page outlive a second fill (they were dropped)
    await chrome.storage.session.set({ [sk]: { report: { fields, url: tab.url, ts: Date.now() }, essays: was && was.url === tab.url && was.essays ? was.essays : {}, context, mode, url: tab.url } });
  }
  const seenQ = new Set();
  // a tick-box group left for you is one line, its question, to tick on the page ("What are your preferred products?
  // Please pick 1-2."); before 2.30.3 it was not listed at all, only counted once per box
  const groups = new Map();
  for (const f of fields) if ((f.status === 'needs-you' || f.status === 'unmatched') && f.kind === 'checkbox' && f.question && f.question.length < 300) { const k = `${f.frameId || 0}|${f.question}`; if (!groups.has(k)) groups.set(k, { ...f, label: f.question, kind: 'manual', options: [], note: 'Tick your choices on the page.' }); else if (f.required) groups.get(k).required = true; }
  // one box in a list of choices ("Out 4 Undergrad (O4U)") is not a question — only show checkboxes that read like one
  const pending = fields.filter(f => (f.status === 'needs-you' || f.status === 'unmatched') && f.kind !== 'file' && f.label && f.label.length < 300 && !(f.kind === 'checkbox' && (f.question || (f.label.length < 60 && !/\?/.test(f.label)))))
    .concat([...groups.values()])
    .filter(f => { const k = `${String(f.question || f.label).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()}|${f.kind}`; if (seenQ.has(k)) return false; seenQ.add(k); return true; })   // the same question in two frames / a hidden twin: show once
    .sort((a, b) => (b.required ? 1 : 0) - (a.required ? 1 : 0))      // required questions first (in page order) — the ones that block Submit
    .slice(0, 12).map(f => ({ id: f.id, frameId: f.frameId, rawId: f.id.split('|').slice(1).join('|'), label: f.label, question: f.question || '', kind: f.kind, options: (f.options || []).map(o => o.text).filter(Boolean).slice(0, 40), required: !!f.required, attempted: f.attempted || '', wrong: f.wrong || '', note: f.note || '', leave: !!f.leave }));
  // "Autofill all fields with AI" (API mode): let Claude answer what the rules couldn't, from your profile only.
  let aiFilled = 0, aiNote = '';
  if (!basics && settings.aiMapping && pending.length && await aiAvailable(settings)) {
    try {
      try { await chrome.tabs.sendMessage(tabId, { target: 'panel', op: 'progress', text: 'Asking Claude about the remaining questions…' }, { frameId: 0 }); } catch (e) { /* ignore */ }
      const learnedExamples = Object.values(data.learned || {}).slice(0, 40).map(e => ({ q: e.label, a: e.optionText || e.value }));
      // never the questions only you answer: one the question bank left for you (criminal history, other processes, test
      // scores…), a consent, an attestation, a signature — whichever model would answer them (Claude, or your local
      // model when Claude declines)
      const yours = q => q.leave || /\b(certif(?:y|ies|ication)|attest\w*|consent\w*|i agree|agree to|acknowledg\w*|privacy (?:policy|notice|statement)|terms (?:and|&) conditions|terms of (?:use|service)|e-?signature|signature|sign(?:ed)? (?:here|below)|true,? (?:and|&) (?:correct|complete|accurate)|falsif\w*|misrepresent\w*|background (?:check|screening)|convict\w*|criminal|felon\w*|misdemeanou?r|arrest\w*|pending charges)\b/i.test(`${q.label} ${q.question || ''}`)
        // …nor a name your profile leaves empty (a model put "LA" in a Middle name box), nor a box confirming something
        // about your own materials ("you confirm that your resume and office preferences are updated in your profile")
        || /\b(middle (?:name|initials?)|initials|suffix|nick ?name|preferred (?:first |given )?name|maiden name|pronouns?)\b/i.test(String(q.label || ''))
        || (q.kind === 'checkbox' && /\bconfirm\w*\b/i.test(`${q.label} ${q.question || ''}`));
      const { answers, noAi } = await mapFields({ fields: pending.filter(q => q.kind !== 'manual' && !yours(q)).map(q => ({ id: q.id, label: q.label, question: q.question, kind: q.kind, options: q.options.map(t => ({ text: t })) })), profile: M.profileForPrompt ? M.profileForPrompt(profile, { resumeChars: 2500 }) : profile, learnedExamples, description: String((context && context.description) || '') });
      if (noAi) aiNote = 'This application asks to be completed without AI: no model was asked about the remaining questions.';
      for (const a of answers || []) {
        if (!(a.confidence >= 0.7)) continue;
        const q = pending.find(x => x.id === a.id); if (!q) continue;
        const [r] = await chrome.scripting.executeScript({ target: { tabId, frameIds: [q.frameId || 0] }, func: (items) => (window.__applyPilot ? window.__applyPilot.fillValues(items, {}) : []), args: [[{ id: q.rawId, value: a.value, optionText: a.optionText || '' }]] });
        if (r && r.result && r.result[0] && r.result[0].ok) { aiFilled++; q.done = true; }
      }
    } catch (e) { console.warn('AI answers failed', e); aiNote = 'The AI could not answer the remaining questions: ' + String((e && e.message) || e).slice(0, 160); }   // shown on the card
  }
  const left = pending.filter(q => !q.done);
  if (aiFilled) { counts.filled = (counts.filled || 0) + aiFilled; let n = aiFilled; for (const k of ['needs-you', 'unmatched']) { const d = Math.min(n, counts[k] || 0); counts[k] = (counts[k] || 0) - d; n -= d; } counts.ai = aiFilled; }
  // a prepared application whose form appeared later (after Apply / sign-in) is now ready for review
  try { if (fields.length >= 3) await apMutate(q => { const it = q.find(x => x.tabId === tabId && (x.status === 'needs-signin' || x.status === 'needs-you') && !x.filled); if (!it) return false; const need = left.length + (counts.essay || 0); Object.assign(it, { status: 'ready', filled: counts.filled || 0, need, note: need ? `Ready — ${need} question${need > 1 ? 's' : ''} need you` : 'Ready to review and submit', updatedAt: Date.now() }); }); } catch (e) { /* ignore */ }
  // Essay questions: your local model writes them while you look over the rest, and each goes into its box as it is done
  if (!basics && settings.autoEssays !== false && fields.some(essayToWrite)) autoEssays(tabId, mode).catch(e => console.warn('automatic essays failed', e));
  return { counts, total: fields.length, pending: left, note: [coverNoteFor(coverNote, profile, mode), aiNote].filter(Boolean).join(' ') || undefined, coverTailored };
}
// With no letter of your own yet (a new profile; the built-in letters are only for the bundled profile) nothing went into
// the cover letter field, so the note must not say "General cover letter attached".
function coverNoteFor(note, profile, mode) {
  const C = globalThis.APCover;
  return note && C && !C.forMode(profile || {}, mode, {}) ? note.replace(/^General cover letter attached/, 'Cover letter left for you') : note;
}
async function writeCover(c, mode) {
  { const AN0 = globalThis.APAnswers; if (AN0 && AN0.noAiPolicy && AN0.noAiPolicy(String((c && c.description) || ''))) return { note: 'This application asks for writing without AI — your general cover letter is attached instead of an AI letter.' }; }
  const r = await aiRun({ type: 'cover', mode, job: { company: c.company, jobTitle: c.jobTitle, url: c.url, description: c.description } });
  if (r && r.version && r.version.status === 'ready' && r.version.text && r.version.text.length > 400) return { text: r.version.text, note: (r.version.warnings || [])[0] || '' };
  return { note: 'General cover letter attached — the AI letter came back empty or too short.' };
}
async function coverForFill(tabId, mode, settings) {
  settings = settings || await getSettings();
  try {
    const c = await topContext(tabId); if (!c) return {};
    const saved = await coverFor(c.company, c.jobTitle, c.url, mode);
    if (saved) return { text: saved.text, saved: true };
    if (!(await pageWantsCover(tabId))) return {};
    if (settings.tailorCover !== false && await aiAvailable(settings)) {
      try { await chrome.tabs.sendMessage(tabId, { target: 'panel', op: 'progress', text: `Writing a cover letter for ${c.company || 'this job'}…` }, { frameId: 0 }); } catch (e) { /* card not there */ }
      try {
        const r = await aiRun({ type: 'cover', mode, job: { company: c.company, jobTitle: c.jobTitle, url: c.url, description: c.description } });
        if (r && r.version && r.version.status === 'ready' && r.version.text && r.version.text.length > 400) return { text: r.version.text, note: (r.version.warnings || [])[0] || '' };
      } catch (e) { console.warn('tailored cover letter failed', e); }
    }
    const note = (await aiAvailable(settings)) ? 'General cover letter attached (the AI letter didn\'t come through) — use Letter in the card to try again.' : 'General cover letter attached (no AI available) — use Letter in the card for one written for this job.';
    const { profiles = {} } = await getStore('profiles');
    return { note: coverNoteFor(note, U.mergeProfile(profiles, mode), mode) };
  } catch (e) { return {}; }
}
// Does the page ask for a cover letter (upload or text box)?
async function pageWantsCover(tabId) {
  try {
    const rs = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: () => Array.from(document.querySelectorAll('input[type=file], textarea')).some(el => { let n = el, t = ''; for (let i = 0; i < 4 && n; i++, n = n.parentElement) t += ' ' + (n.getAttribute && (n.getAttribute('aria-label') || '')) + ' ' + (n.id || '') + ' ' + (n.getAttribute && (n.getAttribute('name') || '')) + ' ' + (i ? (n.innerText || '').slice(0, 200) : ''); const lab = el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`); return /cover[\s_-]*letter/i.test(t + ' ' + (lab ? lab.textContent : '')); }) });
    return rs.some(r => r && r.result);
  } catch (e) { return false; }
}
async function panelAnswer(tabId, m) {
  const [r] = await chrome.scripting.executeScript({ target: { tabId, frameIds: [m.frameId || 0] }, func: (items) => (window.__applyPilot ? window.__applyPilot.fillValues(items, {}) : []), args: [[{ id: m.rawId, value: m.value, optionText: m.optionText || '' }]] });
  const res = (r && r.result && r.result[0]) || { ok: false };
  const { settings } = await getStore('settings');
  if (res.ok && m.label) await saveLearned({ id: U.uid('l'), by: 'you', label: m.label, normLabel: U.normalizeLabel(m.label), question: m.question || '', kind: m.kind, value: m.value, optionText: m.optionText || '', url: m.url || '', host: m.host || '', mode: (settings && settings.mode) || 'tech', ts: Date.now() });
  return res;
}
async function panelUndo(tabId) {
  const res = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: () => (window.__applyPilot ? window.__applyPilot.undo() : null) }).catch(() => []);
  const sum = k => (res || []).reduce((a, r) => a + ((r && r.result && r.result[k]) || 0), 0);
  return { ok: true, restored: sum('restored'), stuck: sum('stuck') };
}

// "Fields to autofill" (like Simplify): categories you'd rather fill by hand.
const FIELD_GROUPS = {
  linkedin: ['linkedin'], phone: ['phone', 'phoneType', 'phoneCountry', 'phoneExt'], location: ['location', 'city', 'state', 'zip', 'address1', 'country', 'residence_country', 'in_us_now'],
  education: ['school', 'degree', 'degreeCompleted', 'major', 'minor', 'majorMinor', 'gpa', 'gpa_bucket', 'gradDate', 'eduStart', 'edu_end_year', 'edu_end_month', 'degree_level', 'edu_completed', 'grad_window'],
  workAuth: ['workAuthorized', 'sponsorship', 'citizenship', 'auth_us', 'sponsor_now', 'sponsor_future', 'auth_other_country'],
  eeo: ['gender', 'hispanic', 'ethnicity', 'veteran', 'disability', 'sexualOrientation', 'pronouns', 'gender_identity', 'sexual_orientation', 'transgender', 'veteran_status', 'military_service', 'age_range'],
  salary: ['salary'], coverLetter: ['coverLetterFile', 'coverLetterText'], resume: ['resumeFile'], transcript: ['transcriptFile'], experience: ['currentCompany', 'currentTitle', 'yearsExperience']
};
function skipKeys(settings) { const off = (settings && settings.fieldsOff) || []; return off.flatMap(g => FIELD_GROUPS[g] || []); }

// ------------------------------------------------------------------ keyword match (like Simplify's Keywords Score)
async function panelMatch(tabId, { description, company, title, url }) {
  const key = 'jd:' + tabId;
  let jd = String(description || '');
  let fromCache = false;
  if (chrome.storage.session) {
    if (jd.length >= 400) await chrome.storage.session.set({ [key]: { description: jd, company, title, url, ts: Date.now() } });
    else {
      const c = (await chrome.storage.session.get(key))[key];
      if (c && Date.now() - c.ts < 3 * 3600e3) { jd = c.description; fromCache = true; }
    }
  }
  const { profiles = {} } = await getStore('profiles');
  const dl = jd.length >= 200 ? E.deadline(jd, Date.now()) : null;
  const out = { fromCache, deadline: dl ? { ts: dl.ts || null, text: dl.text || '', rolling: !!dl.rolling } : null };
  for (const mode of ['tech', 'finance']) {
    const prof = U.mergeProfile(profiles, mode);
    const r = K.score(jd, prof);
    out[mode] = { score: r.score, total: r.total, matched: r.matched.map(k => k.name), missing: r.missing.map(k => k.name) };
  }
  return out;
}

// ------------------------------------------------------------------ application tracker
const STATUSES = ['Saved', 'Applied', 'Online assessment', 'Interviewing', 'Offer', 'Rejected', 'Withdrawn'];
function normUrl(u) {
  try {
    const x = new URL(u);
    const keep = ['currentJobId', 'jk', 'gh_jid', 'jobId', 'job', 'id', 'for', 'token'];
    const q = new URLSearchParams();
    for (const k of keep) if (x.searchParams.get(k)) q.set(k, x.searchParams.get(k));
    let path = x.pathname.replace(/\/(apply|application|applications?\/new|login|signin)\/?$/i, '').replace(/\/+$/, '');
    return (x.hostname.replace(/^www\./, '') + path + (q.toString() ? '?' + q : '')).toLowerCase();
  } catch (e) { return String(u || '').toLowerCase(); }
}
const keyOf = (company, title) => `${String(company || '').toLowerCase().replace(/[^a-z0-9]+/g, '')}|${String(title || '').toLowerCase().replace(/[^a-z0-9]+/g, '')}`;
async function trackerAll() { const { tracker = [] } = await getStore('tracker'); return tracker; }
function findItem(list, { url, company, title }) {
  const nu = url ? normUrl(url) : '';
  const k = (company || title) ? keyOf(company, title) : '';
  const pid = url ? J.postingId(url) : '';
  return list.find(i => (nu && i.nurl === nu) || (k && title && i.key === k))
    || (pid ? list.find(i => [i.url].concat(i.urls || []).some(u => J.postingId(u) === pid)) : null)
    || (company && title ? list.find(i => J.companyKey(i.company) === J.companyKey(company) && J.roleSim(i.title, title) >= 0.8) : null)
    || null;
}
// "I already applied to these elsewhere": one line each — a link, or "Company — Role", "Company | Role", "Company, Role"
async function trackerImport(text, status) {
  // one job per line, a CSV/TSV export, or the pasted text of LinkedIn's / Handshake's "Applied" list (lib/jobs.js)
  const rows = J.parseAppliedList(text);
  let added = 0, updated = 0;
  for (const row of rows) {
    let { url, company, title } = row;
    if (!url && !company) continue;
    if (url && !company) { try { const u = new URL(url); const b = parseBoard(url); company = b ? await companyName(b.type, b.token) : U.humanize(u.hostname.replace(/^www\./, '').split('.')[0]); } catch (e) { company = url; } }
    const before = await trackerAll(); const existed = findItem(before, { url, company, title });
    await trackerSave({ url, company, title: title || 'Internship', status: STATUSES.includes(status) ? status : 'Applied', source: 'import', force: true });
    if (existed) updated++; else added++;
  }
  return { added, updated };
}
// The application deadline read from the posting ("Application deadline: Nov 15", "apply by 11/15", "rolling basis");
// a date you set yourself on the dashboard is never replaced.
function applyDeadline(it) {
  if (!it || it.deadlineBy === 'you') return it;
  const d = E.deadline(it.description || '', Date.now());
  it.deadline = d && d.ts ? d.ts : null; it.deadlineText = d && d.text ? d.text : ''; it.rolling = !!(d && d.rolling);
  return it;
}
async function trackerSave(item) {
  const cur = await withLock('tracker', () => trackerSaveLocked(item));
  try { await brainCompany({ company: cur.company, url: cur.url, title: cur.title, description: item.description || cur.description, status: cur.status }); } catch (e) { /* memory is best-effort */ }
  postingForTracker(cur).catch(() => {});
  return cur;
}
// A job saved from Job matches or an alert has only a link: read the posting (Greenhouse / Lever / Ashby / Workday API,
// else the page) in the background for its description and deadline. Once per job.
async function postingForTracker(it) {
  if (!it || it.description || it.textTried || it.status !== 'Saved' || !/^https?:\/\//.test(it.url || '')) return;
  await trackerUpdate(it.id, { textTried: Date.now() }, true);
  const text = await postingText({ url: it.url, company: it.company, title: it.title });
  if (String(text || '').length > 300) await trackerUpdate(it.id, { description: String(text).slice(0, 12000) }, true);
}
async function trackerSaveLocked(item) {
  const list = await trackerAll();
  const now = Date.now();
  let cur = findItem(list, item);
  const status = STATUSES.includes(item.status) ? item.status : 'Saved';
  if (cur) {
    const rank = s => STATUSES.indexOf(s);
    if (item.status && (rank(status) > rank(cur.status) || item.force)) { cur.status = status; cur.history = (cur.history || []).concat({ status, at: now }); if (status === 'Applied' && !cur.appliedAt) cur.appliedAt = now; }
    const hadText = !!cur.description;
    for (const f of ['company', 'title', 'location', 'mode', 'score', 'description']) if (item[f] != null && item[f] !== '' && (cur[f] == null || cur[f] === '' || f === 'score')) cur[f] = item[f];
    if (!hadText && cur.description) applyDeadline(cur);
    if (!cur.deadline && item.deadline && cur.deadlineBy !== 'you') { cur.deadline = item.deadline; cur.deadlineText = 'Posting end date on the career site'; }
    if (item.url && !cur.urls.includes(item.url)) cur.urls.push(item.url);
    cur.updatedAt = now;
  } else {
    cur = { id: U.uid('t'), company: item.company || '', title: item.title || '', url: item.url || '', urls: item.url ? [item.url] : [], nurl: item.url ? normUrl(item.url) : '', key: keyOf(item.company, item.title),
      location: item.location || '', status, mode: item.mode || '', score: item.score ?? null, notes: item.notes || '', source: item.source || 'manual', description: String(item.description || '').slice(0, 12000),
      savedAt: now, appliedAt: status === 'Applied' ? now : null, updatedAt: now, history: [{ status, at: now }] };
    if (cur.description) applyDeadline(cur);
    if (!cur.deadline && item.deadline) { cur.deadline = item.deadline; cur.deadlineText = 'Posting end date on the career site'; }
    list.unshift(cur);
  }
  await setStore({ tracker: list });
  return cur;
}
async function trackerUpdate(id, patch, quiet) { return withLock('tracker', () => trackerUpdateLocked(id, patch, quiet)); }
async function trackerUpdateLocked(id, patch, quiet) {
  const list = await trackerAll();
  const it = list.find(i => i.id === id); if (!it) throw new Error('not found');
  if (patch.status && patch.status !== it.status) { it.history = (it.history || []).concat({ status: patch.status, at: Date.now() }); if (patch.status === 'Applied' && !it.appliedAt) it.appliedAt = Date.now(); }
  Object.assign(it, patch, quiet ? {} : { updatedAt: Date.now() });
  // a deadline you set (or clear) yourself; a new description is read for its deadline
  if ('deadline' in patch && !('deadlineBy' in patch)) { if (patch.deadline) { it.deadlineBy = 'you'; it.deadlineText = ''; } else { it.deadlineBy = ''; applyDeadline(it); } }
  else if (patch.description != null) applyDeadline(it);
  if (patch.company != null || patch.title != null) it.key = keyOf(it.company, it.title);
  await setStore({ tracker: list });
  return it;
}
async function trackerDelete(id) { return withLock('tracker', async () => { const list = (await trackerAll()).filter(i => i.id !== id); await setStore({ tracker: list }); return { ok: true }; }); }
async function topContext(tabId) {
  try { const [r] = await chrome.scripting.executeScript({ target: { tabId, frameIds: [0] }, func: () => (window.__applyPilot ? window.__applyPilot.getContext() : { url: location.href, title: document.title, jobTitle: document.title, company: '' }) }); return r && r.result; } catch (e) { return null; }
}
async function trackerSubmitted(tabId, m, sender) {
  const s = await getSettings();
  if (s.autoTrack === false) return { tracked: false };
  // A confirmation page logs (and closes the tab) only after a fill or a submit in this tab, on this site, in the last
  // 3 hours: this tab's record here, which a page cannot write (it used to be the page's own sessionStorage).
  const origin = await tabOrigin(tabId, sender);
  if (m.source === 'confirmation') {
    const rec = await flowRecord(tabId, origin);
    if (!rec || !(Date.now() - Math.max(rec.filledAt || 0, rec.submittedAt || 0) < 3 * 3600e3)) return { tracked: false };
    await flowPut(tabId, origin, { filledAt: 0 });
  } else await flowPut(tabId, origin, { submittedAt: Date.now() });
  const ctx = (await topContext(tabId)) || {};
  const sess = chrome.storage.session ? ((await chrome.storage.session.get('tab:' + tabId))['tab:' + tabId] || {}) : {};
  const jd = chrome.storage.session ? ((await chrome.storage.session.get('jd:' + tabId))['jd:' + tabId] || {}) : {};
  try { await apMarkSubmitted(tabId, m.source); } catch (e) { /* ignore */ }
  const item = await trackerSave({ url: ctx.url || m.url, company: ctx.company || jd.company, title: ctx.jobTitle || jd.title, status: 'Applied', mode: m.mode || sess.mode || s.mode, score: m.score ?? null, source: 'auto', description: (ctx.description && ctx.description.length > 400) ? ctx.description : jd.description });
  try { await chrome.tabs.sendMessage(tabId, { target: 'panel', op: 'tracked', item }, { frameId: 0 }); } catch (e) { /* no card */ }
  if (m.source === 'confirmation') scheduleClose(tabId, s);
  return { tracked: true, item };
}
// After you submit (the site's "Thank you for applying" page), close the tab — with a few seconds to say "Keep open".
const pendingClose = new Map();
async function scheduleClose(tabId, s) {
  s = s || await getSettings();
  const q = await apQueue(); const ap = q.find(x => x.tabId === tabId);
  const on = ap ? apCfg(s).closeAfterSubmit !== false : s.autoCloseSubmitted !== false;
  if (!on || pendingClose.has(tabId)) return;
  const secs = Math.max(3, Number(s.autoCloseSec || 8));
  try { await chrome.tabs.sendMessage(tabId, { target: 'panel', op: 'closing', secs }, { frameId: 0 }); } catch (e) { /* no card: close anyway */ }
  pendingClose.set(tabId, setTimeout(() => { pendingClose.delete(tabId); chrome.tabs.remove(tabId).catch(() => {}); }, secs * 1000));
}
function keepOpen(tabId) { const t = pendingClose.get(tabId); if (t) clearTimeout(t); pendingClose.delete(tabId); return { kept: !!t }; }

// ------------------------------------------------------------------ resume tailoring (Simplify+ style, via Claude)
function splitTailored(text) {
  const t = String(text || '');
  const sec = name => { const m = t.match(new RegExp(name + '\\s*\\n([\\s\\S]*?)(?=\\n\\s*(TAILORED RESUME|CHANGES|NOT ADDED)\\s*\\n|$)')); return m ? m[1].trim() : ''; };
  return { resume: sec('TAILORED RESUME') || t.trim(), changes: sec('CHANGES'), notAdded: sec('NOT ADDED') };
}
async function saveVersion(v) {
  return withLock('resumeVersions', async () => {
    const { resumeVersions = [] } = await getStore('resumeVersions');
    const i = resumeVersions.findIndex(x => x.id === v.id);
    if (i >= 0) resumeVersions[i] = { ...resumeVersions[i], ...v }; else resumeVersions.unshift(v);
    await setStore({ resumeVersions: resumeVersions.slice(0, 100) });
    return v;
  });
}
async function tailorRun({ mode, kind, job, missing, matched }) {
  const s = await getSettings();
  const { profiles = {} } = await getStore('profiles');
  const profile = U.mergeProfile(profiles, mode);
  const { system, user } = P.buildTailorPrompt({ profile, mode, job, missing, matched, kind, style: s.aiStyle });
  const base = { id: U.uid('v'), mode, kind, company: (job && job.company) || '', title: (job && job.jobTitle) || '', url: (job && job.url) || '', missing: missing || [], createdAt: Date.now(), key: keyOf(job && job.company, job && job.jobTitle) };
  if (aiReady(s) || (s.connection === 'claudecode' && await ccUp())) {   // (Claude Code: once the helper has answered)
    const r = await callClaude({ apiKey: s.apiKey, model: s.essayModel, system, messages: [{ role: 'user', content: user }], maxTokens: 4000, role: 'essay' });
    const v = await saveVersion({ ...base, type: 'resume', ...splitTailored(r.text), status: 'ready', model: s.essayModel });
    return { version: v, api: true };
  }
  const prompt = `${system}\n\n${user}`;
  const v = await saveVersion({ ...base, type: 'resume', status: 'waiting', prompt });
  return { version: v, api: false, prompt };
}
async function versionPaste(id, text) {
  const { resumeVersions = [] } = await getStore('resumeVersions');
  const v = resumeVersions.find(x => x.id === id); if (!v) throw new Error('not found');
  return saveVersion({ ...v, ...splitTailored(text), status: 'ready', prompt: undefined });
}

// ------------------------------------------------------------------ more AI tools: cover letter, outreach, interview prep
const AI_TYPES = { cover: 'Cover letter', outreach: 'Outreach messages', interview: 'Interview prep' };
async function aiRun({ type, mode, job }) {
  if (!AI_TYPES[type]) throw new Error('unknown tool');
  const s = await getSettings();
  const { profiles = {}, samples = [] } = await getStore(['profiles', 'samples']);
  const profile = U.mergeProfile(profiles, mode);
  if (job && job.jobTitle) job = { ...job, jobTitle: U.cleanRole(job.jobTitle) };   // never "Job Application for X" / "Application: X"
  // Brain: outreach messages and interview prep for a company you already have them for are reused, not regenerated
  if (type !== 'cover' && s.memoryReuse !== false && job && job.company) {
    const { resumeVersions = [] } = await getStore('resumeVersions');
    const same = resumeVersions.find(x => x.type === type && x.status === 'ready' && x.text && x.key === keyOf(job.company, job.jobTitle) && (!x.mode || x.mode === mode)) || resumeVersions.find(x => x.type === type && x.status === 'ready' && x.text && B.companyKey(x.company) === B.companyKey(job.company) && (!x.mode || x.mode === mode));
    if (same) { const b = await brainGet(); const it = b.items.find(x => x.type === type && x.h && x.text === same.text); if (it) await brainTouch([it.id]); return { version: same, api: true, reused: true }; }
  }
  // a job saved from an application step may have no description: the job board's public listing has it
  if (job && job.url && String(job.description || '').length < 400) { const t = await jobListing(job.url); if (t.length > 400) job = { ...job, description: t }; }
  const memory = B.forPrompt(await brainGet(), { company: job && job.company, title: job && job.jobTitle, mode, type });
  let built;
  if (type === 'cover') {
    const C = globalThis.APCover;
    const template = C ? ((C.forMode(profile, mode, { company: job && job.company, jobTitle: job && job.jobTitle }) || {}).full || '') : '';
    built = P.buildCoverLetterPrompt({ profile, mode, job, template, samples, style: s.aiStyle, memory, samplesLimit: s.connection === 'claudecode' ? 9000 : 0 });   // (Claude Code: more of your writing, as for essays)
    if (P.buildManualCoverLetterPrompt) built.chat = () => P.buildManualCoverLetterPrompt({ profile, mode, job, template, samples, style: s.aiStyle, memory });   // claude.ai: fitted to the ?q= link
  } else if (type === 'outreach') built = P.buildOutreachPrompt({ profile, mode, job, style: s.aiStyle, memory });
  else built = P.buildInterviewPrompt({ profile, mode, job, memory });
  const base = { id: U.uid('v'), type, mode, company: (job && job.company) || '', title: (job && job.jobTitle) || '', url: (job && job.url) || '', createdAt: Date.now(), key: keyOf(job && job.company, job && job.jobTitle) };
  if (aiReady(s) || await aiAvailable(s)) {   // API key, local model, or Ollama running in the background
    const r = await callClaude({ apiKey: s.apiKey, model: s.essayModel, system: built.system, messages: [{ role: 'user', content: built.blocks || built.user }], maxTokens: type === 'cover' ? 1400 : 3000, role: 'essay', voice: type !== 'interview' });
    let text = r.text.trim(); let warnings = [];
    if (type === 'cover' && globalThis.APAnswers) {
      // Only facts from THIS mode's resume: one repair pass for anything the resume/posting doesn't support. The letter
      // goes through the same finishing step as every other route (lib/answers.js): no chat around it, tidied.
      const AN = globalThis.APAnswers;
      // another company's name leaking in from memory ("HP IQ" in a MongoDB letter — too short for the claims check)
      const others = Object.values(((await brainGet()) || {}).companies || {}).map(c => c.name).filter(Boolean);
      const fin = t => AN.finish(t, { kind: 'cover', facts: AN.coverFacts(profile, job), company: job && job.company, otherCompanies: others, mode, style: false });
      let chk = fin(text); text = chk.text || text;
      const leaksOf = c => c.warnings.filter(w => /^mentions /.test(w));
      if (chk.claims.length || chk.tells.length || leaksOf(chk).length) {
        const bad = chk.claims, leaks = leaksOf(chk), tired = chk.tells;
        try {
          const fix = await callClaude({ apiKey: s.apiKey, model: s.essayModel, system: built.system, maxTokens: 1400, role: 'essay', voice: true, messages: [{ role: 'user', content: built.blocks || built.user }, { role: 'assistant', content: text }, { role: 'user', content: `Revise the letter. ${bad.length ? `These details are not in the resume: ${bad.join(', ')} — remove or replace those sentences using only resume facts. ` : ''}${leaks.length ? `This letter is for ${(job && job.company) || 'this company'} only — it ${leaks.join('; ')}; remove those references. ` : ''}${tired.length ? `Replace these stock phrases with specific, plain wording: ${tired.join('; ')}. ` : ''}Keep everything else. Output only the letter.` }] });
          if (fix && fix.text && fix.text.trim().length > 200) { const c2 = fin(fix.text); if (c2.text.length > 200) { chk = c2; text = c2.text; } }
        } catch (e) { /* keep the first draft, flagged */ }
      }
      text = fixRoleLine(text);
      warnings = (chk.claims.length ? [`Check these — not found in your ${mode} resume: ${chk.claims.join(', ')}`] : []).concat(leaksOf(chk).map(w => `Check: ${w}`));
    }
    if (text.length > 100) await brainRemember({ type, company: base.company, title: base.title, url: base.url, text, mode, source: 'ai', model: r.model || s.essayModel });
    return { version: await saveVersion({ ...base, text, warnings, status: 'ready', model: r.model || s.essayModel }), api: true };
  }
  const prompt = built.chat ? built.chat() : `${built.system}\n\n${built.user}`;
  return { version: await saveVersion({ ...base, status: type === 'interview' ? 'chat' : 'waiting', prompt }), api: false };
}
// The role line under the date is just the role: drop "Re:", "Application:", "Job Application for ..." the model may add.
function fixRoleLine(text) {
  return String(text || '').split('\n').map(l => {
    const t = l.trim();
    if (t.length > 160 || !/^(re:|subject:|regarding:|position:|role:|(job |online )?application\b|apply(ing)? (for|to)\b)/i.test(t) || /^dear\b/i.test(t)) return l;
    if (/^(job |online )?applications?\s+(engineer|developer|support|analyst|specialist|security|architect)\b/i.test(t)) return l;
    const r = U.cleanRole(t.replace(/^(re|subject|regarding|position|role)\s*:\s*/i, ''));
    return r && r !== t ? r : l;
  }).join('\n');
}
async function docPaste(id, text) {
  const { resumeVersions = [] } = await getStore('resumeVersions');
  const v = resumeVersions.find(x => x.id === id); if (!v) throw new Error('not found');
  if (!v.type || v.type === 'resume') return versionPaste(id, text);
  if (String(text).trim().length > 100) await brainRemember({ type: v.type, company: v.company, title: v.title, url: v.url, text: String(text).trim(), mode: v.mode, source: 'you' });
  return saveVersion({ ...v, text: String(text).trim(), status: 'ready', prompt: undefined, ...(v.type === 'cover' ? { createdAt: Date.now() } : {}) });
}
// ------------------------------------------------------------------ deadlines: a reminder before a saved job closes
async function deadlineReminders() {
  const s = await getSettings();
  if (s.deadlineNotify === false || !chrome.notifications) return { sent: 0 };
  const { tracker = [], deadlineNotified = {} } = await getStore(['tracker', 'deadlineNotified']);
  const now = Date.now(), day = 864e5; let sent = 0;
  const dayStart = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
  for (const it of tracker) {
    if (it.status !== 'Saved' || !it.deadline || it.deadline < now) continue;
    const days = Math.round((dayStart(it.deadline) - dayStart(now)) / day);        // calendar days: Thu → Sat is 2
    if (days > 3) continue;
    const bucket = days <= 0 ? 'today' : days === 1 ? 'tomorrow' : 'soon';
    if (deadlineNotified[it.id] === bucket) continue;
    deadlineNotified[it.id] = bucket; sent++;
    const when = days <= 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`;
    chrome.notifications.create('ap-deadline:' + it.id, { type: 'basic', iconUrl: 'icons/icon128.png', title: `${it.company || 'A saved job'}: applications close ${when}`, message: `${it.title || 'Saved job'} — ${new Date(it.deadline).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}. You saved it but haven't applied yet.`, priority: 2 });
  }
  for (const id of Object.keys(deadlineNotified)) if (!tracker.some(i => i.id === id && i.status === 'Saved')) delete deadlineNotified[id];
  await setStore({ deadlineNotified });
  return { sent };
}
if (chrome.alarms) {
  chrome.alarms.get('ap-deadlines', a => { if (!a) chrome.alarms.create('ap-deadlines', { periodInMinutes: 180, delayInMinutes: 2 }); });
  chrome.alarms.onAlarm.addListener(a => { if (a.name === 'ap-deadlines') deadlineReminders().catch(() => {}); });
}
if (chrome.notifications) chrome.notifications.onClicked.addListener(id => { if (id.startsWith('ap-deadline:')) chrome.tabs.create({ url: chrome.runtime.getURL('tracker/tracker.html#applications') }); });

// ------------------------------------------------------------------ letters written for one job are kept for 24 hours
// A cover letter written for an application (by the AI, or pasted / edited by you in AI documents) is deleted a day after
// it was written — from AI documents and from the memory. Your base letter (Settings → Resumes & modes) is never touched.
const COVER_TTL = 24 * 3600e3;
const coverExpired = (t, now = Date.now()) => !t || now - t > COVER_TTL;
async function pruneCovers() {
  const now = Date.now();
  const { resumeVersions = [], brain } = await getStore(['resumeVersions', 'brain']);
  const old = v => v && v.type === 'cover' && coverExpired(v.createdAt || v.updatedAt, now);
  let removed = 0;
  if (resumeVersions.some(old)) {
    await withLock('resumeVersions', async () => { const { resumeVersions: cur = [] } = await getStore('resumeVersions'); const keep = cur.filter(v => !old(v)); removed += cur.length - keep.length; await setStore({ resumeVersions: keep }); });
  }
  const oldMem = it => it && it.type === 'cover' && coverExpired(it.created || it.ts, now);
  if (brain && Array.isArray(brain.items) && brain.items.some(oldMem)) {
    await brainMutate(bb => { const n = bb.items.length; bb.items = bb.items.filter(it => !oldMem(it)); removed += n - bb.items.length; });
  }
  return { removed };
}
if (chrome.alarms) {
  chrome.alarms.get('ap-covers', a => { if (!a) chrome.alarms.create('ap-covers', { periodInMinutes: 30, delayInMinutes: 1 }); });
  chrome.alarms.onAlarm.addListener(a => { if (a.name === 'ap-covers') pruneCovers().catch(() => {}); });
}
setTimeout(() => pruneCovers().catch(() => {}), 4000);
// The letters to show in the toolbar popup: the one written for the job in this tab (by posting, link or company) and
// the others written in the last 24 hours.
async function coversForPopup(tabId, mode) {
  await pruneCovers().catch(() => {});
  const { resumeVersions = [] } = await getStore('resumeVersions');
  const covers = resumeVersions.filter(v => v && v.type === 'cover' && v.status === 'ready' && v.text && !coverExpired(v.createdAt || v.updatedAt)).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  if (!covers.length) return { current: null, recent: [], base: await baseLetterFor(tabId, mode).catch(() => null) };
  const c = tabId != null ? await topContext(tabId).catch(() => null) : null;
  let tabUrl = ''; try { tabUrl = tabId != null ? ((await chrome.tabs.get(tabId)).url || '') : ''; } catch (e) { /* ignore */ }
  const k = c && (c.company || c.jobTitle) ? keyOf(c.company, c.jobTitle) : '', urls = [c && c.url, tabUrl].filter(Boolean).map(normUrl), ck = c && c.company ? J.companyKey(c.company) : '';
  const byMode = list => list.find(x => !mode || !x.mode || x.mode === mode) || list[0] || null;
  const cur = byMode(covers.filter(x => (k && x.key === k) || (x.url && urls.includes(normUrl(x.url))))) || (ck ? byMode(covers.filter(x => J.companyKey(x.company) === ck)) : null);
  const out = v => ({ id: v.id, text: v.text, company: v.company || '', title: v.title || '', mode: v.mode || '', url: v.url || '', createdAt: v.createdAt || 0, expiresAt: (v.createdAt || v.updatedAt || Date.now()) + COVER_TTL });
  return { current: cur ? out(cur) : null, recent: covers.filter(v => !cur || v.id !== cur.id).slice(0, 5).map(out), base: cur ? null : await baseLetterFor(tabId, mode).catch(() => null) };
}
// No letter written for this job yet, but the application asks for one: your base letter, filled in for it
async function baseLetterFor(tabId, mode) {
  const c = tabId != null ? await topContext(tabId).catch(() => null) : null;
  if (!c || !(c.company || c.jobTitle) || !(await pageWantsCover(tabId))) return null;
  const { profiles = {} } = await getStore('profiles');
  const m = mode === 'finance' ? 'finance' : 'tech';
  const f = globalThis.APCover && globalThis.APCover.forMode(U.mergeProfile(profiles, m), m, { company: c.company, jobTitle: c.jobTitle });
  return f && f.full ? { id: 'base', base: true, text: f.full, company: c.company || '', title: c.jobTitle || '', mode: m } : null;
}
// A ready tailored cover letter for this company + role replaces the general template when filling.
async function coverFor(company, title, url, mode) {
  const { resumeVersions = [] } = await getStore('resumeVersions');
  const k = keyOf(company, title), nu = url ? normUrl(url) : '';
  const same = x => x.type === 'cover' && x.status === 'ready' && x.text && !coverExpired(x.createdAt || x.updatedAt) && ((x.key && x.key === k) || (nu && x.url && normUrl(x.url) === nu));
  // a letter written from your Finance resume is not reused for a Tech application (and vice versa)
  const v = resumeVersions.find(x => same(x) && (!mode || !x.mode || x.mode === mode)) || (mode ? null : resumeVersions.find(same));
  return v ? { id: v.id, text: v.text } : null;
}

// ------------------------------------------------------------------ job matches (SimplifyJobs internship list + your watched boards)
async function jobsRefresh(notify = false) {
  // the Summer 2028 list once SimplifyJobs starts it (mid-2027), the 2027 one until then
  let res = await fetch(J.SOURCES.simplify, { cache: 'no-store' });
  if (!res.ok && J.SOURCES.simplifyPrev) res = await fetch(J.SOURCES.simplifyPrev, { cache: 'no-store' });
  if (!res.ok) throw new Error('Internship list returned ' + res.status);
  const items = J.fromSimplify(await res.json());
  const { jobsCache } = await getStore('jobsCache');
  const prev = new Set(((jobsCache && jobsCache.items) || []).map(j => j.id));
  const fresh = jobsCache ? items.filter(j => !prev.has(j.id)).map(j => j.id) : [];
  const newIds = new Set([...(((jobsCache && jobsCache.newIds) || [])), ...fresh]);
  await setStore({ jobsCache: { fetchedAt: Date.now(), items, newIds: [...newIds].filter(id => items.some(j => j.id === id)).slice(-500) } });
  if (notify && fresh.length) {
    const s = await getSettings();
    const ctx = await jobsCtx(s);
    const hits = items.filter(j => fresh.includes(j.id) && J.matches(j, s.jobFilters, ctx));
    if (hits.length && chrome.notifications && (s.alerts || {}).notify !== false) {
      chrome.notifications.create('ap-jobs:' + Date.now(), { type: 'basic', iconUrl: 'icons/icon128.png', title: `${hits.length} new internship${hits.length > 1 ? 's' : ''} match your filters`, message: hits.slice(0, 3).map(j => `${j.company} — ${j.title}`).join('\n'), priority: 1 });
    }
  }
  return { count: items.length, fresh: fresh.length };
}
// companies you already applied to (tracker keys): "Have you applied to Visa before?" is answered truthfully
async function appliedCompanies() {
  const { tracker = [] } = await getStore(['tracker']);
  return [...new Set(tracker.filter(i => J.APPLIED.test(String(i.status || ''))).map(i => J.companyKey(i.company)).filter(Boolean))];
}
async function jobsCtx(s) {
  const { tracker = [], profiles = {} } = await getStore(['tracker', 'profiles']);
  const mode = (s && s.mode) || 'tech';
  return { tracked: new Set(tracker.map(i => i.key)), trackedIdx: J.trackedIndex(tracker), mode, profile: U.mergeProfile(profiles, mode) };
}
async function starterPack(kind) {
  const list = J.STARTER[kind] || [];
  const added = [], failed = [];
  for (const it of list) {
    const u = typeof it === 'string' ? it : it.url, name = typeof it === 'string' ? '' : it.name;
    try { const w = await alertsAdd(u, name); added.push(w.name); if (w.lastError) failed.push(w.name); } catch (e) { failed.push(name || u); }
  }
  return { added, failed };
}

// ------------------------------------------------------------------ job alerts (watch company boards)
function parseBoard(url) {
  let x; try { x = new URL(url); } catch (e) { return null; }
  const h = x.hostname.toLowerCase(), seg = x.pathname.split('/').filter(Boolean);
  if (/greenhouse\.io$/.test(h)) { const t = x.searchParams.get('for') || (seg[0] === 'embed' ? '' : seg[0]); return t ? { type: 'greenhouse', token: t } : null; }
  if (/(^|\.)lever\.co$/.test(h) && seg[0]) return { type: 'lever', token: seg[0] };
  if (/ashbyhq\.com$/.test(h)) { const t = h.startsWith('jobs.') ? seg[0] : h.split('.')[0]; return t ? { type: 'ashby', token: t } : null; }
  if (/smartrecruiters\.com$/.test(h) && seg[0]) return { type: 'smartrecruiters', token: seg[0] };
  // Workday career sites (most banks): https://hl.wd1.myworkdayjobs.com/en-US/Campus, https://wd1.myworkdaysite.com/recruiting/wf/WellsFargoJobs
  let m;
  if ((m = h.match(/^([a-z0-9-]+)\.(?:wd\d+\.)?myworkdayjobs\.com$/))) { const site = seg.filter(x => !/^[a-z]{2}-[a-z]{2}$/i.test(x))[0]; return site && !/^(wday|job|jobs)$/i.test(site) ? { type: 'workday', token: `${h}/${m[1]}/${site}` } : null; }
  if (/^wd\d+\.myworkdaysite\.com$/.test(h)) { const sg = seg.filter(x => !/^[a-z]{2}-[a-z]{2}$/i.test(x)); return sg[0] === 'recruiting' && sg[1] && sg[2] ? { type: 'workday', token: `${h}/${sg[1]}/${sg[2]}` } : null; }
  // Oracle Recruiting Cloud (J.P. Morgan and others): https://jpmc.fa.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1001
  if (/\.oraclecloud\.com$/.test(h) && /^hcmUI$/i.test(seg[0] || '')) { const i = seg.indexOf('sites'); const site = i >= 0 ? seg[i + 1] : ''; return site ? { type: 'oracle', token: `${h}/${site}` } : null; }
  return null;
}
// Oracle's candidate-experience API (what the career site itself calls): recruitingCEJobRequisitions, 25 a page; each
// posting carries its PostingEndDate — the application deadline.
let orRuleOn = false;
async function oracleRule() {
  if (orRuleOn || !chrome.declarativeNetRequest) return;
  try {
    await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [9202], addRules: [{ id: 9202, priority: 1, action: { type: 'modifyHeaders', requestHeaders: [{ header: 'origin', operation: 'remove' }] }, condition: { regexFilter: '^https://[^/]+\\.oraclecloud\\.com/hcmRestApi/', initiatorDomains: [chrome.runtime.id], resourceTypes: ['xmlhttprequest', 'other'] } }] });
    orRuleOn = true;
  } catch (e) { console.warn('oracle rule failed', e); }
}
async function fetchOracle(token) {
  const [host, site] = String(token).split('/');
  await oracleRule();
  const found = new Map(); let complete = true;
  // the shape the career site's own page sends; a site that refuses the short form gets that one
  const req = (q, offset, full) => `https://${host}/hcmRestApi/resources/latest/recruitingCEJobRequisitions?onlyData=true&expand=${full ? 'requisitionList.secondaryLocations,flexFieldsFacet.values' : 'requisitionList'}&finder=findReqs;siteNumber=${encodeURIComponent(site)},${full ? 'facetsList=LOCATIONS%3BWORK_LOCATIONS%3BTITLES%3BCATEGORIES%3BPOSTING_DATES,' : ''}keyword=${full ? '%22' + encodeURIComponent(q) + '%22' : encodeURIComponent(q)},limit=25,offset=${offset},sortBy=POSTING_DATES_DESC`;
  let full = false;
  for (const q of ['summer', 'intern', 'insight']) {
    let total = 0;
    for (let offset = 0; ; offset += 25) {
      if (offset >= 200) { complete = false; break; }
      let r = await fetch(req(q, offset, full), { credentials: 'omit', headers: { Accept: 'application/json' } });
      if (!r.ok && !found.size && !full && q === 'summer' && !offset) { full = true; r = await fetch(req(q, offset, full), { credentials: 'omit', headers: { Accept: 'application/json' } }); }
      if (!r.ok) { if (!found.size && q === 'summer' && !offset) throw new Error(`Oracle site "${site}" returned ${r.status}`); complete = false; break; }
      const j = await r.json().catch(() => ({}));
      const it = (Array.isArray(j.items) && j.items[0]) || {};
      const list = Array.isArray(it.requisitionList) ? it.requisitionList : [];
      if (!offset) total = Number(it.TotalJobsCount) || 0;
      for (const x of list) if (x && x.Id != null && !found.has(String(x.Id))) found.set(String(x.Id), x);
      if (list.length < 25 || (total && offset + 25 >= total)) break;
    }
  }
  const out = [...found.values()]; out.complete = complete;
  return out;
}
// "2026-11-30" or "2026-11-30T00:00:00+00:00" → the end of that day where you are (not 7 pm the evening before)
const endOfDay = d => { const m = /^(\d{4}-\d{2}-\d{2})/.exec(String(d || '')); if (!m) return null; const t = Date.parse(`${m[1]}T23:59:00`); return Number.isFinite(t) ? t : null; };
// Workday's career-site API (what the site itself calls): POST …/wday/cxs/<tenant>/<site>/jobs, 20 postings a page.
// Searched for summer / intern / insight roles only — a bank's site lists thousands of jobs.
let wdRuleOn = false;
async function workdayRule() {
  if (wdRuleOn || !chrome.declarativeNetRequest) return;
  try {
    await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [9201], addRules: [{ id: 9201, priority: 1, action: { type: 'modifyHeaders', requestHeaders: [{ header: 'origin', operation: 'remove' }] }, condition: { regexFilter: '^https://[^/]+\\.(myworkdayjobs|myworkdaysite)\\.com/wday/cxs/', initiatorDomains: [chrome.runtime.id], resourceTypes: ['xmlhttprequest', 'other'] } }] });
    wdRuleOn = true;
  } catch (e) { console.warn('workday rule failed', e); }
}
async function fetchWorkday(token) {
  const [host, tenant, site] = String(token).split('/');
  const api = `https://${host}/wday/cxs/${encodeURIComponent(tenant)}/${encodeURIComponent(site)}/jobs`;
  await workdayRule();
  const found = new Map(); let complete = true;
  for (const q of ['summer', 'intern', 'insight']) {
    let total = 0;                                   // Workday reports the total on the first page only (later pages say 0)
    for (let offset = 0; ; offset += 20) {
      if (offset >= 200) { complete = false; break; }
      const r = await fetch(api, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'Accept-Language': 'en-US' }, body: JSON.stringify({ appliedFacets: {}, limit: 20, offset, searchText: q }) });
      if (!r.ok) { if (!found.size && q === 'summer' && !offset) throw new Error(`Workday site "${site}" returned ${r.status}`); complete = false; break; }
      const j = await r.json().catch(() => ({}));
      const list = Array.isArray(j.jobPostings) ? j.jobPostings : [];
      if (!offset) total = Number(j.total) || 0;
      for (const x of list) if (x && x.externalPath && !found.has(x.externalPath)) found.set(x.externalPath, x);
      if (list.length < 20 || (total && offset + 20 >= total)) break;
    }
  }
  const out = [...found.values()]; out.complete = complete;
  return out;
}
// "Posted Today", "Posted Yesterday", "Posted 3 Days Ago", "Posted 30+ Days Ago" → a date
function wdPosted(s) {
  const t = String(s || '').toLowerCase(); const day = 864e5; let d = null;
  if (/today/.test(t)) d = 0; else if (/yesterday/.test(t)) d = 1; else { const m = t.match(/(\d+)\+?\s*days?/); if (m) d = Number(m[1]); }
  return d == null ? '' : new Date(Date.now() - d * day).toISOString();
}
const BOARD_API = {
  greenhouse: t => `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(t)}/jobs`,
  lever: t => `https://api.lever.co/v0/postings/${encodeURIComponent(t)}?mode=json`,
  ashby: t => `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(t)}`,
  smartrecruiters: t => `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(t)}/postings?limit=100`
};
function normJobs(type, token, j) {
  if (type === 'greenhouse') return (j.jobs || []).map(x => ({ id: String(x.id), title: x.title, location: (x.location && x.location.name) || '', url: x.absolute_url, postedAt: x.updated_at || x.first_published || '' }));
  if (type === 'lever') return (Array.isArray(j) ? j : []).map(x => ({ id: String(x.id), title: x.text, location: (x.categories && x.categories.location) || '', url: x.hostedUrl, postedAt: x.createdAt ? new Date(x.createdAt).toISOString() : '' }));
  if (type === 'ashby') return (j.jobs || []).map(x => ({ id: String(x.id || x.jobUrl), title: x.title, location: x.location || '', url: x.jobUrl || x.applyUrl, postedAt: x.publishedAt || '' }));
  if (type === 'smartrecruiters') return (j.content || []).map(x => ({ id: String(x.id), title: x.name, location: [x.location && x.location.city, x.location && x.location.country].filter(Boolean).join(', '), url: `https://jobs.smartrecruiters.com/${token}/${x.id}`, postedAt: x.releasedDate || '' }));
  if (type === 'page') return Array.isArray(j) ? j : [];
  if (type === 'oracle') {
    const [host, site] = String(token).split('/');
    return (Array.isArray(j) ? j : []).map(x => ({ id: String(x.Id), title: x.Title || '', location: x.PrimaryLocation || '', url: `https://${host}/hcmUI/CandidateExperience/en/sites/${site}/job/${x.Id}`, postedAt: x.PostedDate || '', deadline: endOfDay(x.PostingEndDate) }));
  }
  if (type === 'workday') {
    const [host, tenant, site] = String(token).split('/');
    const base = /myworkdaysite\.com$/.test(host) ? `https://${host}/recruiting/${tenant}/${site}` : `https://${host}/${site}`;
    return (Array.isArray(j) ? j : []).map(x => ({ id: String(x.externalPath), title: x.title || '', location: x.locationsText || '', url: base + x.externalPath, postedAt: wdPosted(x.postedOn) }));
  }
  return [];
}
function alertFilter(title, cfg, gradYear, targetTerm) {
  const t = ` ${String(title || '').toLowerCase()} `;
  const list = s => String(s || '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean);
  const inc = list(cfg.include), exc = list(cfg.exclude);
  if (exc.some(w => t.includes(w))) return false;
  if (J.otherYear && J.otherYear(title, [], targetTerm)) return false;              // another summer's internship: you have Summer 2027 already
  if (J.otherClass(title, gradYear)) return false;                                 // "Class of 2027 Full Time Analyst" is not for the class of 2029
  if (/\b(full[- ]time|new grad(uate)?s?|experienced hire)\b/.test(t) && !inc.some(w => /full|new grad/.test(w))) return false;
  // banks call internships "Summer Analyst" / "Summer Financial Analyst", and sophomore programs "Insight" or "Discovery" weeks
  const program = /\bsummer (financial |investment banking )?analyst\b|\b(insight|discovery|explore|early insights?) (week|day|days|program(me)?|series)\b/.test(t) || (J.EARLY_PROGRAM && J.EARLY_PROGRAM.test(t)) || (gradYear && t.includes('class of ' + gradYear));
  return !inc.length || inc.some(w => t.includes(w)) || !!program;
}
async function companyName(type, token) {
  if (type === 'greenhouse') { try { const r = await fetch(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(token)}`); if (r.ok) { const j = await r.json(); if (j.name) return j.name; } } catch (e) { /* ignore */ } }
  if (type === 'oracle') { const t = String(token).split('.')[0]; return t.length <= 4 ? t.toUpperCase() : U.humanize(t).replace(/(^|\s)([a-z])/g, (x, a, b) => a + b.toUpperCase()); }   // jpmc.fa.oraclecloud.com → JPMC
  if (type === 'workday') {
    const [, tenant, site] = String(token).split('/');
    const core = String(site || '').replace(/[_-]+/g, ' ').replace(/\b(external|internal|global|us|usa)?\s*(careers?|career site|jobs?|site|portal|opportunities|early careers|campus|search)\b/gi, ' ').replace(/\s+/g, ' ').trim();
    const name = core.length >= 3 ? U.humanize(core) : (String(tenant || '').length <= 4 ? String(tenant || '').toUpperCase() : U.humanize(tenant));
    return name.replace(/(^|\s)([a-z])/g, (x, a, b) => a + b.toUpperCase());
  }
  return U.humanize(token);
}
async function fetchBoard(w) {
  if (w.type === 'workday') return fetchWorkday(w.token);
  if (w.type === 'oracle') return fetchOracle(w.token);
  if (w.type === 'page') return fetchPage(w.token);
  const res = await fetch(BOARD_API[w.type](w.token));
  if (!res.ok) throw new Error(`${w.type} board "${w.token}" returned ${res.status}`);
  return res.json();
}
async function checkWatch(w, cfg, notify) {
  const data = await fetchBoard(w);
  const { profiles = {} } = await getStore('profiles');
  const gradYear = ((profiles && profiles.common) || {}).gradYear || '', targetTerm = ((profiles && profiles.common) || {}).targetTerm || '';
  const all = normJobs(w.type, w.token, data).filter(j => j.url && j.id);
  const jobs = all.filter(j => alertFilter(j.title, cfg, gradYear, targetTerm));
  w.lastTotal = all.length; w.lastMatches = jobs.length;
  const { alertFeed: feed0 = [], alertSeen = {} } = await getStore(['alertFeed', 'alertSeen']);
  // a posting no longer on the board has closed: it leaves the feed (and Job matches) — only when the board was read in full
  const onBoard = new Set(all.map(j => j.id)), full = data.complete !== false && all.length > 0;
  const alertFeed = full ? feed0.filter(j => j.watchId !== w.id || onBoard.has(String(j.id))) : feed0;
  w.lastClosed = feed0.length - alertFeed.length;
  const seen = new Set(alertSeen[w.id] || []);
  const first = !alertSeen[w.id];
  const fresh = jobs.filter(j => !seen.has(j.id));
  for (const j of fresh) { seen.add(j.id); alertFeed.unshift({ ...j, key: w.id + ':' + j.id, watchId: w.id, company: w.name, foundAt: Date.now(), isNew: !first, read: first }); }
  alertSeen[w.id] = [...seen].slice(-2000);
  await setStore({ alertFeed: alertFeed.slice(0, 600), alertSeen });
  if (notify && !first && fresh.length && cfg.notify !== false && chrome.notifications) {
    const top = fresh[0];
    chrome.notifications.create('ap-job:' + top.url, { type: 'basic', iconUrl: 'icons/icon128.png', title: `${fresh.length} new ${w.name} job${fresh.length > 1 ? 's' : ''}`, message: fresh.slice(0, 3).map(j => j.title).join('\n'), priority: 1 });
  }
  return fresh.length;
}
async function alertsCheckAll(notify = true) {
  const s = await getSettings();
  const { watches = [] } = await getStore('watches');
  let found = 0;
  for (const w of watches) {
    try { found += await checkWatch(w, s.alerts || {}, notify); w.lastChecked = Date.now(); w.lastError = ''; } catch (e) { w.lastError = String(e.message || e); w.lastChecked = Date.now(); }
  }
  await setStore({ watches });
  await updateBadge();
  return { found, watches };
}
// ------------------------------------------------------------------ any careers page (no ATS feed): the job links on it
// Boutique banks, campus pages, a search-results page on a bank's own site… Prism reads the page's links that look like
// roles ("2027 Summer Analyst – Investment Banking") and tells you when a new one appears. A page that builds its list in
// the browser has no links to read here — the watch says so.
function pageBoard(url) {
  let x; try { x = new URL(url); } catch (e) { return null; }
  if (!/^https?:$/.test(x.protocol)) return null;
  x.hash = '';
  return { type: 'page', token: x.href };
}
const PAGE_ROLE = /\b(intern(ship)?s?|summer|analysts?|associates?|program(me)?s?|engineer(ing)?|developer|traders?|trading|fellow(ship)?s?|co-?op|apprentice(ship)?s?|scientists?|researchers?|graduates?|insight|externships?|rotational|off-?cycle)\b/i;
const PAGE_NAV = /^(home|about( us)?|contact( us)?|log ?in|sign ?in|sign ?up|register|privacy|terms|cookies?|search|menu|back|next|previous|more|view all|see all|apply|apply now|learn more|read more|careers?|jobs?|students?|early careers?|faq|our people|events)$/i;
function pageJobs(html, base) {
  const out = new Map();
  for (const m of String(html || '').matchAll(/<a\b([^>]*?)href\s*=\s*(["'])(.*?)\2([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const href = m[3].trim(); if (!href || /^(#|javascript:|mailto:|tel:)/i.test(href)) continue;
    const text = E.htmlToText(m[5]).replace(/\s+/g, ' ').trim();
    if (text.length < 6 || text.length > 160 || PAGE_NAV.test(text) || !PAGE_ROLE.test(text)) continue;
    let u; try { u = new URL(href.replace(/&amp;/g, '&'), base); } catch (e) { continue; }
    if (!/^https?:$/.test(u.protocol) || /(^|\.)(linkedin|facebook|twitter|x|instagram|youtube|glassdoor|tiktok)\.com$/i.test(u.hostname)) continue;
    u.hash = ''; for (const k of [...u.searchParams.keys()]) if (/^(utm_|src$|source$|ref$|gh_src$)/i.test(k)) u.searchParams.delete(k);
    if (u.href === new URL(base).href) continue;
    if (!out.has(u.href)) out.set(u.href, { id: u.href, title: text, location: '', url: u.href, postedAt: '' });
  }
  return [...out.values()];
}
async function fetchPage(token) {
  const r = await fetch(token, { credentials: 'omit' });
  if (!r.ok) throw new Error(`Page returned ${r.status}`);
  const html = await r.text();
  const jobs = pageJobs(html, r.url || token);
  if (!jobs.length) throw new Error('No job links on this page right now. If it does list jobs, it builds the list in the browser, which Prism can\'t read in the background — watch the site\'s job board (Workday, Greenhouse, Oracle…) instead.');
  jobs.complete = true;
  return jobs;
}
// "Students | Centerview Partners" → Centerview Partners; else the site's name from its address
async function pageName(url) {
  let title = '';
  try { const r = await fetch(url, { credentials: 'omit' }); if (r.ok) { const h = await r.text(); const m = h.match(/<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']+)/i) || h.match(/<title[^>]*>([\s\S]*?)<\/title>/i); title = m ? E.htmlToText(m[1]) : ''; } } catch (e) { /* ignore */ }
  const parts = title.split(/\s+[|–—·-]\s+|\s*:\s+/).map(x => x.replace(/\s*(careers?|jobs)\s*$/i, '').replace(/^(careers?|jobs)\s+(at|@)\s+/i, '').trim()).filter(x => x && x.length <= 50 && !PAGE_NAV.test(x) && !PAGE_ROLE.test(x) && !/^(join us|students?( (&|and) graduates)?|early careers?|open (positions|roles)|opportunities|campus|university|work with us)$/i.test(x));
  if (parts.length) return parts[parts.length - 1];
  try { const h = new URL(url).hostname.replace(/^(www|careers?|jobs)\./, '').split('.')[0]; return h.charAt(0).toUpperCase() + h.slice(1); } catch (e) { return 'Careers page'; }
}
async function alertsAdd(url, name) {
  const b = parseBoard(url) || pageBoard(url);
  if (!b) throw new Error('Paste a careers link — a Greenhouse, Lever, Ashby, SmartRecruiters, Workday or Oracle board, or any page that lists jobs (e.g. https://job-boards.greenhouse.io/janestreet or https://hl.wd1.myworkdayjobs.com/en-US/Campus).');
  const { watches = [] } = await getStore('watches');
  let w = watches.find(x => x.type === b.type && x.token.toLowerCase() === b.token.toLowerCase());
  if (!w) { w = { id: U.uid('w'), ...b, name: name || (b.type === 'page' ? await pageName(b.token) : await companyName(b.type, b.token)), url, addedAt: Date.now() }; watches.push(w); await setStore({ watches }); }
  const s = await getSettings();
  try { await checkWatch(w, s.alerts || {}, false); w.lastChecked = Date.now(); w.lastError = ''; } catch (e) { w.lastError = String(e.message || e); }
  const all = (await getStore('watches')).watches || []; const i = all.findIndex(x => x.id === w.id); if (i >= 0) { all[i] = { ...all[i], ...w }; await setStore({ watches: all }); }
  await updateBadge();
  return w;
}
async function alertsRemove(id) {
  const { watches = [], alertFeed = [], alertSeen = {} } = await getStore(['watches', 'alertFeed', 'alertSeen']);
  delete alertSeen[id];
  await setStore({ watches: watches.filter(w => w.id !== id), alertFeed: alertFeed.filter(j => j.watchId !== id), alertSeen });
  await updateBadge();
  return { ok: true };
}
async function updateBadge() {
  const { alertFeed = [] } = await getStore('alertFeed');
  const n = alertFeed.filter(j => j.isNew && !j.read).length;
  try { await chrome.action.setBadgeText({ text: n ? String(Math.min(n, 99)) : '' }); await chrome.action.setBadgeBackgroundColor({ color: '#5a5ad8' }); } catch (e) { /* ignore */ }
}
async function scheduleAlerts() {
  const s = await getSettings();
  if (!chrome.alarms) return;
  await chrome.alarms.clear('ap-alerts');
  if (s.alerts && s.alerts.enabled !== false) chrome.alarms.create('ap-alerts', { periodInMinutes: Math.max(30, (Number(s.alerts.intervalHours) || 6) * 60), delayInMinutes: 1 });
  await chrome.alarms.clear('ap-jobs');
  if (s.alerts && s.alerts.enabled !== false) chrome.alarms.create('ap-jobs', { periodInMinutes: 12 * 60, delayInMinutes: 2 });
}
if (chrome.alarms) chrome.alarms.onAlarm.addListener(a => { if (a.name === 'ap-alerts') alertsCheckAll(true).catch(() => {}); if (a.name === 'ap-jobs') jobsRefresh(true).catch(() => {}); });
if (chrome.notifications) chrome.notifications.onClicked.addListener(id => { if (id.startsWith('ap-job:')) chrome.tabs.create({ url: chrome.runtime.getURL('tracker/tracker.html#alerts') }); if (id.startsWith('ap-jobs:')) chrome.tabs.create({ url: chrome.runtime.getURL('tracker/tracker.html#jobs') }); });
scheduleAlerts().catch(() => {});
if (chrome.commands) chrome.commands.onCommand.addListener(async cmd => {
  if (cmd !== 'autofill-page') return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab && /^https?:/.test(tab.url || '')) { try { await chrome.tabs.sendMessage(tab.id, { target: 'panel', op: 'autofill' }, { frameId: 0 }); } catch (e) { /* no card script */ } }
});

// ------------------------------------------------------------------ Autopilot
// While Chrome is open: finds internships you are ELIGIBLE for (reads each posting first: sponsorship, citizenship,
// graduation window / class year, degree level), opens each application as a tab in your Chrome window (grouped as
// "Prism · review & submit"), fills it, drafts essays in your voice with your AI (local Ollama works), and waits.
// At most `maxOpen` (default 5) are open at once; when you submit one (or close its tab) the next one is prepared.
// It never presses Submit and never creates accounts.
// Job boards that take applications without an account. The listing's HOST must be one of them, over https: the name
// anywhere else in the address (https://apply.example.net/?src=greenhouse.io, https://lever.co.example.net/) is not.
const NO_LOGIN_ATS = /(^|\.)(greenhouse\.io|lever\.co|ashbyhq\.com|smartrecruiters\.com|workable\.com|bamboohr\.com|jobvite\.com|rippling\.com|recruitee\.com|breezy\.hr)$/i;
function noLoginAts(url) {
  try { const u = new URL(url); return u.protocol === 'https:' && NO_LOGIN_ATS.test(u.hostname); } catch (e) { return false; }
}
const AP_OPEN = ['filling', 'ready', 'needs-signin', 'needs-you'];
function applyUrlFor(url) {
  try {
    const u = new URL(url);
    if (/jobs\.lever\.co$/.test(u.hostname) && !/\/apply\/?$/.test(u.pathname)) u.pathname = u.pathname.replace(/\/?$/, '/apply');
    else if (/jobs\.ashbyhq\.com$/.test(u.hostname) && !/\/application\/?$/.test(u.pathname)) u.pathname = u.pathname.replace(/\/?$/, '/application');
    return u.toString();
  } catch (e) { return url; }
}
function modeForJob(j) {
  const t = String(j.title || '');
  const tech = /\b(software|engineer\w*|developer|swe|sde|full[- ]?stack|front[- ]?end|back[- ]?end|data scien\w*|machine learning|\bml\b|\bai\b|devops|platform|infrastructure|mobile)\b/i.test(t);
  const fin = /\b(financ\w*|banking|investment|trader|trading|analyst|equit(y|ies)|credit|capital markets|wealth|asset management|private equity|accounting|actuar\w*)\b/i.test(t);
  if (tech && !fin) return 'tech'; if (fin && !tech) return 'finance';
  return /Finance|Quant|Banking|Consulting/.test(j.category || '') ? 'finance' : 'tech';
}
function apCfg(s) { return { ...DEFAULT_SETTINGS.autopilot, ...((s && s.autopilot) || {}) }; }
async function apQueue() { const { autopilotQueue = [] } = await getStore('autopilotQueue'); return autopilotQueue; }
async function apSave(q) { await setStore({ autopilotQueue: q.slice(0, 400) }); }
// read → change → write the queue as one step (a run holds it for a minute while it reads postings; a tab closed or an
// application submitted meanwhile used to be undone when the run saved its old copy)
async function apMutate(fn) { return withLock('autopilotQueue', async () => { const q = await apQueue(); const r = await fn(q); if (r !== false) await apSave(q); return r; }); }
async function apUpdate(id, patch) { let hit = null; await apMutate(q => { const it = q.find(x => x.id === id); if (!it) return false; Object.assign(it, patch, { updatedAt: Date.now() }); hit = it; }); return hit; }
function waitTabLoaded(tabId, ms = 45000) {
  return new Promise(resolve => {
    let done = false; const fin = ok => { if (done) return; done = true; chrome.tabs.onUpdated.removeListener(on); clearTimeout(t); resolve(ok); };
    const on = (id, info) => { if (id === tabId && info.status === 'complete') fin(true); };
    chrome.tabs.onUpdated.addListener(on);
    const t = setTimeout(() => fin(false), ms);
    chrome.tabs.get(tabId).then(tb => { if (tb && tb.status === 'complete') fin(true); }).catch(() => fin(false));
  });
}
// The posting text, from the ATS's public API when there is one (faster and complete), else the page itself.
async function postingText(job, o = {}) {   // o.listingOnly: only a job board's public listing, never the page itself
  const get = async (u, json) => { const r = await fetch(u, { credentials: 'omit', headers: json ? { Accept: 'application/json' } : {} }); if (!r.ok) throw new Error(String(r.status)); return json ? r.json() : r.text(); };
  try {
    const u = new URL(job.url);
    let m;
    if (/greenhouse\.io$/.test(u.hostname) && (m = u.pathname.match(/^\/([^/]+)\/jobs\/(\d+)/))) { const d = await get(`https://boards-api.greenhouse.io/v1/boards/${m[1]}/jobs/${m[2]}`, true); return [d.title, d.location && d.location.name, d.content].join('\n'); }
    if (/greenhouse\.io$/.test(u.hostname) && u.searchParams.get('gh_jid') && (m = u.pathname.match(/^\/([^/]+)/))) { const d = await get(`https://boards-api.greenhouse.io/v1/boards/${m[1]}/jobs/${u.searchParams.get('gh_jid')}`, true); return [d.title, d.content].join('\n'); }
    if (/jobs\.lever\.co$/.test(u.hostname) && (m = u.pathname.match(/^\/([^/]+)\/([0-9a-f-]{20,})/))) { const d = await get(`https://api.lever.co/v0/postings/${m[1]}/${m[2]}`, true); return [d.text, d.descriptionPlain, (d.lists || []).map(l => l.text + '\n' + l.content).join('\n'), d.additionalPlain].join('\n'); }
    if (/jobs\.ashbyhq\.com$/.test(u.hostname) && (m = u.pathname.match(/^\/([^/]+)\/([0-9a-f-]{20,})/))) { const d = await get(`https://api.ashbyhq.com/posting-api/job-board/${m[1]}`, true); const jb = (d.jobs || []).find(x => x.id === m[2] || String(x.jobUrl || '').includes(m[2])); if (jb) return [jb.title, jb.descriptionPlain || E.htmlToText(jb.descriptionHtml)].join('\n'); }
    // Workday: the page is an empty shell; its JSON endpoint has the posting (tested on Visa's and Salesforce's sites)
    if (/\.oraclecloud\.com$/.test(u.hostname) && (m = u.pathname.match(/\/sites\/([^/]+)\/job\/([\w-]+)/))) {
      await oracleRule();
      const d = await get(`https://${u.hostname}/hcmRestApi/resources/latest/recruitingCEJobRequisitionDetails?expand=all&onlyData=true&finder=ById;Id=%22${encodeURIComponent(m[2])}%22,siteNumber=${encodeURIComponent(m[1])}`, true);
      const it = d && Array.isArray(d.items) && d.items[0];
      if (it) return [it.Title, it.PrimaryLocation].concat(Object.keys(it).filter(k => /description|qualification|responsibilit/i.test(k) && typeof it[k] === 'string').map(k => E.htmlToText(it[k])), it.PostingEndDate ? `Application deadline: ${String(it.PostingEndDate).slice(0, 10)}` : '').filter(Boolean).join('\n');
    }
    // (…/recruiting/<tenant>/<site>/job/… on myworkdaysite.com; an /apply/… step points at the same posting)
    if (/myworkdayjobs\.com$|myworkdaysite\.com$/.test(u.hostname) && (m = u.pathname.match(/^(?:\/[a-z]{2}-[A-Za-z]{2})?(?:\/recruiting\/([^/]+))?\/([^/]+)\/job\/(.+?)(?:\/apply(?:\/.*)?)?\/?$/))) {
      const tenant = m[1] || u.hostname.split('.')[0];
      await workdayRule();
      const d = await get(`https://${u.hostname}/wday/cxs/${tenant}/${m[2]}/job/${m[3]}`, true);
      const info = d && d.jobPostingInfo; if (info) return [info.title, info.location, E.htmlToText(info.jobDescription || '')].join('\n');
    }
  } catch (e) { /* fall back to the page */ }
  if (o.listingOnly) return '';
  try { return E.htmlToText(await get(job.url, false)); } catch (e) { return ''; }
}
const ELIG_SCHEMA = { type: 'object', additionalProperties: false, required: ['eligible', 'quote', 'reason'], properties: { eligible: { type: 'string', enum: ['yes', 'no', 'unclear'] }, quote: { type: 'string' }, reason: { type: 'string' } } };
async function aiEligibility(job, text, profile) {
  const system = 'You decide whether a student is eligible to apply to a job posting. Reply with JSON only: {"eligible":"yes"|"no"|"unclear","quote":"the exact sentence from the posting that decides it, copied word for word, or empty","reason":"one short sentence"}. Say "no" only when a sentence in the posting clearly excludes the student, and copy that sentence into quote. If no sentence decides it, answer "unclear".';
  const user = `STUDENT: ${profile.classYear || ''} at ${profile.school || ''}, graduating ${profile.gradMonth || ''} ${profile.gradYear || ''}, ${profile.degree || "Bachelor's"} in ${profile.major || ''}. Citizenship: not a U.S. citizen (${profile.visaType || 'student visa'}). For an internship the student works on CPT/OPT, which is NOT employer sponsorship; the student WILL need employer visa sponsorship for a future full-time job. Wants: ${profile.targetTerm || 'Summer 2027'} internship.\n\nPOSTING: ${job.company} — ${job.title}\n${String(text).slice(0, 6000)}`;
  const s = await getSettings();
  const r = await callClaude({ apiKey: s.apiKey, model: s.fastModel, system, messages: [{ role: 'user', content: user }], maxTokens: 300, effort: 'low', schema: ELIG_SCHEMA, role: 'fast' });
  const j = P.extractJson(r.text) || {};
  if (j.eligible) j.eligible = String(j.eligible).toLowerCase();   // structured outputs don't promise the enum's capitalization
  return j;
}
async function checkEligibility(job, cfg, s) {
  const { profiles = {} } = await getStore('profiles');
  const profile = U.mergeProfile(profiles, modeForJob(job));
  const text = await postingText(job);
  const r = E.check(text, profile, job);
  // Only a strong model (your Claude API key) gets a say. Tested Oct 2026: qwen3:8b on Ollama answered "no" for 10 of 10
  // postings — quoting real but irrelevant sentences ("we are primarily an in-office environment") — so a local
  // model would wrongly skip jobs you can apply to. With Ollama/Vercel only, "unclear" postings stay open for you to check.
  const strongAI = (s.connection === 'api' && s.apiKey && !isGatewayKey(s.apiKey)) || (s.connection === 'claudecode' && await ccUp());   // Claude Code is Claude too
  if (r.verdict === 'unclear' && cfg.aiEligibility && strongAI && text.length > 300) {
    // A small local model invents reasons (qwen3:8b said Pure Storage "requires sponsorship" — it doesn't), so an AI
    // verdict only counts when it quotes a sentence that is really in the posting.
    try {
      const a = await aiEligibility(job, text, profile);
      const norm = x => String(x || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      const q = norm(a.quote), hay = norm(text);
      const quoted = q.length >= 25 && hay.includes(q.slice(0, Math.min(q.length, 160))) && /sponsor|visa|citizen|clearance|itar|export|graduat|class of|sophomore|junior|senior|year|degree|enrolled|authoriz/i.test(a.quote);
      if (a.eligible === 'no' && quoted) { r.verdict = 'ineligible'; r.reasons.push('AI check: ' + (a.reason || '') + ` (posting: "${String(a.quote).slice(0, 120)}")`); }
      else if (a.eligible === 'yes' && quoted) { r.verdict = 'eligible'; r.notes.push('AI check: ' + (a.reason || 'eligible')); }
      else if (a.eligible) r.notes.push('AI check (unverified, ignored): ' + String(a.reason || a.eligible).slice(0, 140));
    } catch (e) { /* keep rules verdict */ }
  }
  if (r.verdict === 'unclear') {
    if (/offers sponsorship/i.test(job.sponsorship || '') && (!(job.degrees || []).length || (job.degrees || []).includes("Bachelor's")) && text.length > 300) { r.verdict = 'eligible'; r.notes.unshift('Listed as "Offers Sponsorship" and open to bachelor\'s students; no class-year rule in the posting.'); }
    else if (text.length < 300) r.notes.unshift('Could not read the posting text — check the page itself.');
  }
  r.description = text.slice(0, 12000);
  return r;
}
let apGroupId = null;
async function apTargetWindow() {
  if (!chrome.windows) return undefined;                           // a phone browser has no windows: tabs open in the only one
  try { const w = await chrome.windows.getLastFocused({ windowTypes: ['normal'] }); if (w && w.id != null && !w.incognito) return w.id; } catch (e) { /* none */ }
  try { const w = await chrome.windows.create({ focused: false }); return w.id; } catch (e) { return undefined; }   // (iOS: windows cannot be created)
}
async function apGroup(tabId, winId) {
  if (!chrome.tabs.group || !chrome.tabGroups) return;
  try {
    if (apGroupId != null) { try { const g = await chrome.tabGroups.get(apGroupId); if (g.windowId === winId) { await chrome.tabs.group({ tabIds: [tabId], groupId: apGroupId }); return; } } catch (e) { apGroupId = null; } }
    apGroupId = await chrome.tabs.group({ tabIds: [tabId], createProperties: { windowId: winId } });
    await chrome.tabGroups.update(apGroupId, { title: 'Prism · review & submit', color: 'green', collapsed: false });
  } catch (e) { /* grouping is cosmetic */ }
}
// ---- Automatic essays (Settings → Claude connection). After a fill from the card, the essay questions that are still
// empty are written by your LOCAL model — never by the API, so it costs nothing and nothing leaves your computer — and
// put into their boxes one by one, each marked "check": you read them before you submit. A draft with something to
// fix (a placeholder left in it, another company's name) is not put on the page; it waits in Review & essays with the
// reason. A box you started typing in meanwhile is left alone, and a question is tried once per page, not on every fill.
const essayToWrite = f => f && f.status === 'essay' && (f.kind === 'textarea' || f.kind === 'contenteditable' || f.kind === 'text') && f.label && !f.currentValue;
const essayRuns = new Set();
const catchAll = label => /\b(?:any|anything|further|additional|other|more)\b[^?.]{0,25}\b(?:context|information|info|comments?|details?|thoughts|else)\b|\banything else\b|\bis there anything\b/i.test(String(label || '')) && String(label || '').length < 140;
const tellPanel = async (tabId, msg) => { try { await chrome.tabs.sendMessage(tabId, { target: 'panel', ...msg }, { frameId: 0 }); } catch (e) { /* the page moved on */ } };
async function autoEssays(tabId, mode) {
  if (essayRuns.has(tabId) || !chrome.storage.session) return 0;
  essayRuns.add(tabId);
  let done = 0, kept = 0, total = 0, firstErr = '', via = 'ollama';
  try {
    const { settings: st, profiles = {}, samples = [], learned = {} } = await getStore(['settings', 'profiles', 'samples', 'learned']);
    const s = { ...DEFAULT_SETTINGS, ...(st || {}) };
    const viaCC = s.connection === 'claudecode' && s.autoEssaysClaudeCode === true && await ccUp();   // you let Claude Code write them (Settings → Claude connection)
    if (!viaCC && (ollamaKnownBad() || !(await ollamaUp()))) return 0;   // no local model running: essays stay yours, silently
    via = viaCC ? 'claudecode' : 'ollama';
    const key = 'tab:' + tabId, triedKey = 'essayTried:' + tabId;
    const ses0 = (await chrome.storage.session.get([key, triedKey]));
    const url0 = (ses0[key] || {}).url || '';
    const tried = new Set(ses0[triedKey] && ses0[triedKey].url === url0 ? ses0[triedKey].ids : []);
    // Required questions first (a form cannot be sent without them), then optional ones, each group in page order. An
    // optional catch-all ("Provide any further context", "Anything else?") is an invitation, not a question: left to
    // you. Claude Code writes up to six (Palantir asks five), your local model four (slower, and on your computer).
    // (Before 2.30.3 the first four in page order were written, so a required one could be left out.)
    const open = ((ses0[key] && ses0[key].report && ses0[key].report.fields) || []).filter(f => essayToWrite(f) && !tried.has(f.id) && (f.required || !catchAll(f.label)));
    const todo = open.map((f, i) => ({ f, i })).sort((a, b) => (!!b.f.required - !!a.f.required) || a.i - b.i).map(x => x.f).slice(0, viaCC ? 6 : 4);
    total = todo.length; if (!total) return 0;
    const ctx = (await topContext(tabId)) || {};
    const profile = U.mergeProfile(profiles, mode);
    const learnedQA = Object.values(learned).filter(e => (e.optionText || e.value || '').length <= 120 && !e.blank).slice(0, 15).map(e => ({ q: e.label, a: e.optionText || e.value }));
    for (let i = 0; i < todo.length; i++) {
      const f = todo[i];
      await tellPanel(tabId, { op: 'essays', phase: 'writing', i: i + 1, total, via: viaCC ? 'claudecode' : 'ollama' });
      let r = null, err = '';
      try { r = await writeEssay({ question: f.label, hint: f.hint || '', maxlength: f.maxlength || 0, label: f.label, context: ctx, profile, profileCompact: M.profileForPrompt(profile, { resumeChars: 0 }), samples, mode, learnedQA, style: s.aiStyle || null, local: true, auto: true }); }
      catch (e) { err = String((e && e.message) || e); }
      tried.add(f.id);
      await chrome.storage.session.set({ [triedKey]: { url: url0, ids: [...tried] } });
      let text = r ? String(r.text || '').trim() : '';
      if (text.length < 40 || text.split(/\s+/).length < 8) text = '';       // "OK", a refusal, half a line: not an answer to put in a form
      const warn = r && r.warnings && r.warnings.length ? r.warnings.join(' · ') : '';
      let ok = false;
      if (text && !warn) {
        try {
          const [res] = await chrome.scripting.executeScript({ target: { tabId, frameIds: [f.frameId || 0] }, func: items => (window.__applyPilot ? window.__applyPilot.fillValues(items, {}) : []), args: [[{ id: f.id.split('|').slice(1).join('|'), value: text, ifEmpty: true }]] });
          ok = !!(res && res.result && res.result[0] && res.result[0].ok);
        } catch (e) { ok = false; }
      }
      // what the review shows: the row as filled (to check), or the draft waiting with its reason
      const cur = (await chrome.storage.session.get(key))[key];
      if (cur && cur.url === url0 && cur.report) {
        const row = (cur.report.fields || []).find(x => x.id === f.id);
        const model = (r && r.model) || '';
        if (row && ok) Object.assign(row, { status: 'filled', value: text.length > 400 ? text.slice(0, 399) + '…' : text, key: 'essay', source: r.reused ? 'brain' : 'ai', model, confirm: true, note: r.reused ? (r.note || 'From your memory') : /^claude-code\//.test(model) ? 'Written by Claude Code. Read it before you submit.' : 'Written by your local model. Read it before you submit.' });
        cur.essays = cur.essays || {};
        if (text) cur.essays[f.id] = { ...(cur.essays[f.id] || {}), draft: text, ai: text, question: '', guidance: (cur.essays[f.id] || {}).guidance || '', reused: r && r.reused ? (r.note || 'Reused from your memory') : '', auto: true, warn };
        await chrome.storage.session.set({ [key]: cur });
      }
      if (ok) done++; else if (text) kept++;
      else if (!firstErr) firstErr = err || 'the answer came back empty';   // (the card says why: it used to say nothing)
      if (err && /Could not reach|refused|no models|usage limit|not signed in|not installed|helper/i.test(err)) break;   // Ollama (or Claude Code) went away: stop asking
      if (err && /took (longer|too long)|timed out/i.test(err)) break;   // out of time once: the next ones would wait minutes each, and fail too
    }
    const fin = (await chrome.storage.session.get(key))[key];
    const counts = ((fin && fin.report && fin.report.fields) || []).reduce((a, f) => { a[f.status] = (a[f.status] || 0) + 1; return a; }, {});
    await tellPanel(tabId, { op: 'essays', phase: 'done', done, kept, total, failed: Math.max(0, total - done - kept), error: firstErr ? String(firstErr).slice(0, 300) : '', counts: fin && fin.url === url0 ? counts : null, via: viaCC ? 'claudecode' : 'ollama' });
    return done;
  } catch (e) {                                                       // (never a card left saying "Writing essay 2 of 4…")
    if (total) await tellPanel(tabId, { op: 'essays', phase: 'done', done, kept, total, failed: Math.max(0, total - done - kept), error: String((e && e.message) || e).slice(0, 300), via });
    throw e;
  } finally { essayRuns.delete(tabId); }
}
async function draftEssays(tabId, mode) {
  const { settings: st, profiles = {}, samples = [], learned = {} } = await getStore(['settings', 'profiles', 'samples', 'learned']);
  const s = { ...DEFAULT_SETTINGS, ...(st || {}) };
  const ses = chrome.storage.session ? (await chrome.storage.session.get('tab:' + tabId))['tab:' + tabId] : null;
  const fields = ((ses && ses.report && ses.report.fields) || []).filter(f => f.status === 'essay' && (f.kind === 'textarea' || f.kind === 'contenteditable' || f.kind === 'text') && f.label && !f.currentValue).slice(0, 4);
  if (!fields.length) return 0;
  const ctx = (await topContext(tabId)) || {};
  const profile = U.mergeProfile(profiles, mode);
  const learnedQA = Object.values(learned).filter(e => (e.optionText || e.value || '').length <= 120 && !e.blank).slice(0, 15).map(e => ({ q: e.label, a: e.optionText || e.value }));
  let n = 0;
  for (const f of fields) {
    try {
      const r = await writeEssay({ question: f.label, hint: f.hint || '', maxlength: f.maxlength || 0, label: f.label, context: ctx, profile, profileCompact: M.profileForPrompt(profile, { resumeChars: 0 }), samples, mode, learnedQA, style: s.aiStyle || null, local: s.connection === 'claudecode' });   // (with Claude Code these are automatic essays: your local model, unless you let Claude Code write them)
      const text = String(r.text || '').trim(); if (!text) continue;
      if (r.warnings && r.warnings.length) { console.warn('essay left for review:', f.label, r.warnings); continue; }   // placeholder / another company's name: you decide, not Autopilot
      const [res] = await chrome.scripting.executeScript({ target: { tabId, frameIds: [f.frameId || 0] }, func: items => (window.__applyPilot ? window.__applyPilot.fillValues(items, {}) : []), args: [[{ id: f.id.split('|').slice(1).join('|'), value: text }]] });
      if (res && res.result && res.result[0] && res.result[0].ok) n++;
    } catch (e) { console.warn('essay draft failed', e); }
  }
  return n;
}
async function apProcess(item) {
  const s = await getSettings();
  const cfg = apCfg(s);
  const winId = await apTargetWindow();
  await apUpdate(item.id, { status: 'filling', note: 'Opening the application…' });
  const tab = await chrome.tabs.create({ windowId: winId, url: item.applyUrl, active: false });
  try { await chrome.tabs.update(tab.id, { autoDiscardable: false }); } catch (e) { /* older Chrome */ }
  await apGroup(tab.id, winId);
  await apUpdate(item.id, { tabId: tab.id });
  const loaded = await waitTabLoaded(tab.id);
  await new Promise(r => setTimeout(r, 4000));                       // let the form render (React boards)
  const t = await chrome.tabs.get(tab.id).catch(() => null);
  if (!t) return apUpdate(item.id, { status: 'closed', note: 'Tab was closed.' });
  if (!loaded) return apUpdate(item.id, { status: 'needs-you', note: 'The page was slow to load — open it and press Autofill on the card.' });
  if (/login|signin|sign-in|sign_in|register|createaccount|auth/i.test(t.url || '') && !noLoginAts(t.url || '')) return apUpdate(item.id, { status: 'needs-signin', note: 'Sign in (or create your account) — it fills itself after.' });
  let r;
  try { r = await panelFill(tab.id, item.mode, false); } catch (e) { return apUpdate(item.id, { status: 'needs-you', note: 'Could not fill: ' + String(e.message || e).slice(0, 120) }); }
  if (r && r.started) return apUpdate(item.id, { status: 'needs-signin', note: r.note || `Pressed “${r.started}” — sign in on the page if it asks; it fills itself after.` });
  if (!r || (r.total || 0) < 3) return apUpdate(item.id, { status: 'needs-you', note: 'No form yet — click Apply on the page; it fills itself after.' });
  let essays = 0;
  if (cfg.draftEssays !== false && await aiAvailable(s)) { await apUpdate(item.id, { note: 'Drafting essays in your voice…' }); essays = await draftEssays(tab.id, item.mode); }
  const need = (r.counts['needs-you'] || 0) + (r.counts.unmatched || 0) + Math.max(0, (r.counts.essay || 0) - essays);
  await trackerSave({ company: item.company, title: item.title, url: item.url, location: item.location, mode: item.mode, status: 'Saved', source: 'autopilot', description: item.description || '', notes: 'Filled by Autopilot — review and submit' });
  try { await chrome.tabs.sendMessage(tab.id, { target: 'panel', op: 'autopilot', note: item.eligNote || '' }, { frameId: 0 }); } catch (e) { /* card not there */ }
  return apUpdate(item.id, { status: 'ready', filled: r.counts.filled || 0, essays, need, note: need ? `Ready — ${need} question${need > 1 ? 's' : ''} need you` : 'Ready to review and submit' });
}
async function apOpenCount() {
  const snap = await apQueue(); let n = 0; const gone = [];
  for (const it of snap.filter(x => AP_OPEN.includes(x.status))) {
    const alive = it.tabId != null && await chrome.tabs.get(it.tabId).then(() => true).catch(() => false);
    if (alive) n++; else if (it.status !== 'filling' || Date.now() - (it.updatedAt || 0) > 10 * 60e3) gone.push(it.id);
  }
  if (gone.length) await apMutate(q => { let changed = false; for (const it of q) if (gone.includes(it.id) && AP_OPEN.includes(it.status)) { it.status = 'closed'; it.note = 'Tab closed'; it.updatedAt = Date.now(); changed = true; } return changed; });
  return n;
}
let apRunning = false;
async function runAutopilot({ manual = false } = {}) {
  if (apRunning) return { busy: true };
  const s = await getSettings();
  const cfg = apCfg(s);
  if (!cfg.enabled && !manual) return { off: true };
  // nothing to fill applications with yet (a new install, or after "Clear all data")
  const { profiles: own } = await getStore('profiles');
  if (!(own && own.common && own.common.firstName)) return { off: true, note: 'Add your profile in Settings → Profile first: Autopilot fills applications from it.' };
  apRunning = true;
  try {
    const open = await apOpenCount();
    let room = Math.max(0, (Number(cfg.maxOpen) || 5) - open);
    if (!room) return { added: 0, open, note: `${open} applications are open and waiting for you (max ${cfg.maxOpen}).` };
    let { jobsCache } = await getStore('jobsCache');
    if (!jobsCache || Date.now() - jobsCache.fetchedAt > 6 * 3600e3) { try { await jobsRefresh(false); ({ jobsCache } = await getStore('jobsCache')); } catch (e) { /* use what we have */ } }
    const { alertFeed = [] } = await getStore('alertFeed');
    const all = ((jobsCache && jobsCache.items) || []).concat(J.fromFeed(alertFeed.filter(j => j.isNew !== false)));
    const ctx = await jobsCtx(s);
    const q = await apQueue();
    const seen = new Set(q.map(x => x.jobId)); const seenUrl = new Set(q.map(x => normUrl(x.url)));
    const seenPid = new Set(q.map(x => J.postingId(x.url)).filter(Boolean));
    const qIdx = J.trackedIndex(q.map(x => ({ id: x.id, company: x.company, title: x.title, url: x.url, status: x.status === 'submitted' ? 'Applied' : 'Saved' })));
    const onePer = cfg.onePerCompany !== false;
    const perCompany = {}; for (const x of q.filter(x => AP_OPEN.includes(x.status) || x.status === 'submitted')) perCompany[J.companyKey(x.company)] = (perCompany[J.companyKey(x.company)] || 0) + 1;
    const poolPids = new Set();
    const pool = J.filterAndRank(all, { ...(s.jobFilters || {}), hideTracked: true, onePerCompany: onePer }, ctx)
      .filter(j => !seen.has(j.id) && !seenUrl.has(normUrl(j.url)) && !seenPid.has(J.postingId(j.url)) && !J.findTracked(j, qIdx) && (cfg.includeSignIn || noLoginAts(j.url)) && (cfg.usOnly === false || E.usLocation(j.locations)))
      .filter(j => { const pid = J.postingId(j.url) || normUrl(j.url); if (poolPids.has(pid)) return false; poolPids.add(pid); return true; });   // the same posting listed twice (Salesforce lists each role on two Workday sites)
    const ready = [], added = []; let checked = 0, skipped = 0;
    for (const j of pool) {
      if (!room || checked >= 40) break;                       // read at most 40 postings per run
      if ((perCompany[J.companyKey(j.company)] || 0) >= (onePer ? 1 : 2)) continue;
      checked++;
      const el = await checkEligibility(j, cfg, s);
      const base = { id: U.uid('ap'), jobId: j.id, company: j.company, title: j.title, url: j.url, applyUrl: applyUrlFor(j.url), location: (j.locations || []).join(' · '), mode: modeForJob(j), createdAt: Date.now(), eligibility: { verdict: el.verdict, reasons: el.reasons, notes: el.notes } };
      if (el.verdict === 'ineligible' || (el.verdict === 'unclear' && !cfg.allowUnclear)) { added.push({ ...base, status: 'ineligible', note: el.reasons[0] || 'Eligibility unclear' }); skipped++; continue; }
      // (an application that asks you to record a video of yourself is left out, unless Settings say otherwise)
      { const AN1 = globalThis.APAnswers; if (cfg.skipVideo !== false && AN1 && AN1.asksForVideo && AN1.asksForVideo(String(el.description || ''))) { added.push({ ...base, status: 'ineligible', note: 'Asks for a video of you' }); skipped++; continue; } }
      const it = { ...base, status: 'queued', note: 'Waiting', description: el.description, eligNote: el.verdict === 'unclear' ? 'Check eligibility: no class-year rule found in the posting.' : (el.notes[0] || '') };
      added.push(it); ready.push(it); room--; perCompany[J.companyKey(j.company)] = (perCompany[J.companyKey(j.company)] || 0) + 1;
    }
    if (added.length) await apMutate(cur => { for (const it of added) cur.unshift(it); });   // into the queue as it is NOW
    for (const it of ready) { try { await apProcess(it); } catch (e) { await apUpdate(it.id, { status: 'needs-you', note: String(e.message || e).slice(0, 140) }); } }
    const done = (await apQueue()).filter(x => ready.some(i => i.id === x.id) && x.status === 'ready');
    if (done.length && chrome.notifications) chrome.notifications.create('ap-autopilot:' + Date.now(), { type: 'basic', iconUrl: 'icons/icon128.png', title: `${done.length} application${done.length > 1 ? 's' : ''} ready for you to submit`, message: done.slice(0, 3).map(x => `${x.company} — ${x.title}`).join('\n'), priority: 2 });
    return { added: ready.length, ready: done.length, skipped, checked };
  } finally { apRunning = false; }
}
async function scheduleAutopilot() {
  if (!chrome.alarms) return;
  const cfg = apCfg(await getSettings());
  await chrome.alarms.clear('ap-autopilot');
  if (cfg.enabled) chrome.alarms.create('ap-autopilot', { periodInMinutes: Math.max(15, Number(cfg.intervalMinutes) || 30), delayInMinutes: 15 });
}
function apSoon(minutes = 1) { if (chrome.alarms) chrome.alarms.create('ap-autopilot-soon', { delayInMinutes: minutes }); }
if (chrome.alarms) chrome.alarms.onAlarm.addListener(a => { if (a.name === 'ap-autopilot' || a.name === 'ap-autopilot-soon') runAutopilot().catch(e => console.warn('autopilot', e)); });
if (chrome.notifications) chrome.notifications.onClicked.addListener(id => { if (id.startsWith('ap-autopilot:')) chrome.tabs.create({ url: chrome.runtime.getURL('options/options.html#autopilot') }); });
// a prepared tab you closed frees a slot: prepare the next one
chrome.tabs.onRemoved.addListener(async tabId => {
  try { const hit = await apMutate(q => { const it = q.find(x => x.tabId === tabId && AP_OPEN.includes(x.status)); if (!it) return false; it.status = 'closed'; it.note = 'You closed the tab'; it.updatedAt = Date.now(); return true; }); if (hit) { const s = await getSettings(); if (apCfg(s).enabled) apSoon(2); } } catch (e) { /* ignore */ }
});
scheduleAutopilot().catch(() => {});
// you submitted a prepared application: mark it, close the tab after the confirmation page (if you want), fill the slot
async function apMarkSubmitted(tabId, source) {
  const hit = await apMutate(q => { const it = q.find(x => x.tabId === tabId && AP_OPEN.includes(x.status)); if (!it) return false; it.status = 'submitted'; it.note = 'Submitted'; it.updatedAt = Date.now(); return true; });
  if (!hit) return;
  const cfg = apCfg(await getSettings());
  if (cfg.enabled) apSoon(2);
}

// ------------------------------------------------------------------ company names you corrected (content.js setCompany)
// Per site or company board (content.js fixScope). Content scripts cannot read storage, so they ask here: a frame only
// for a scope of its own site, never the whole list.
function ownScope(scope, sender) {
  const sc = String(scope || '').toLowerCase().slice(0, 400);
  let host = ''; try { host = new URL(sender && sender.url).hostname.toLowerCase(); } catch (e) { return ''; }
  return sc && (sc === host || sc.startsWith(host + '/') || sc.startsWith(host + '?')) ? String(scope).slice(0, 400) : '';
}
async function companyGet(scope, sender) {
  const sc = ownScope(scope, sender); if (!sc) return '';
  const { companyNames = {} } = await getStore('companyNames');
  return typeof companyNames[sc] === 'string' ? companyNames[sc] : '';
}
async function companySet(scope, name, sender) {
  const sc = ownScope(scope, sender); if (!sc) throw new Error('not this page');
  const n = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  return withLock('companyNames', async () => {
    const { companyNames = {} } = await getStore('companyNames');
    delete companyNames[sc]; if (n) companyNames[sc] = n;
    const keys = Object.keys(companyNames); for (const k of keys.slice(0, Math.max(0, keys.length - 400))) delete companyNames[k];
    await setStore({ companyNames });
    return n;
  });
}

// ------------------------------------------------------------------ message router
// ---- A newer Prism in its folder. Files copied over an unpacked extension only run after it is reloaded (the ↻ on
// chrome://extensions), and nothing said so: a fixed version could sit unused for days. Chrome reads an unpacked
// extension's files from its folder on every request, so the manifest there names the version that is installed; when
// that is newer than the one running, the card says so and tells you where to reload. (Prism does not reload itself:
// in testing, an extension that reloaded itself after its files changed did not always come back.)
function verCmp(a, b) { const x = String(a).split('.').map(n => parseInt(n, 10) || 0), y = String(b).split('.').map(n => parseInt(n, 10) || 0); for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0 ? 1 : -1; } return 0; }
async function updateWaiting() {
  const running = chrome.runtime.getManifest().version;
  try {
    const r = await fetch(chrome.runtime.getURL('manifest.json') + '?t=' + Date.now(), { cache: 'no-store' });
    const installed = String((await r.json()).version || '');
    return { running, installed, newer: /^\d+(\.\d+){0,3}$/.test(installed) && verCmp(installed, running) > 0 };
  } catch (e) { return { running, installed: '', newer: false }; }
}
const handlers = {
  'update.check': () => updateWaiting(),
  'learn.save': m => saveLearned(m.entry),
  'skills.learn': m => learnSkills(m),
  'ollama.models': () => ollamaModels(),
  'ai.available': async () => aiAvailable(await getSettings()),
  'autopilot.run': () => runAutopilot({ manual: true }),
  'autopilot.queue': () => apQueue(),
  'autopilot.schedule': () => scheduleAutopilot(),
  'autopilot.open': async m => { const q = await apQueue(); const it = q.find(x => x.id === m.id); if (!it) return null; if (it.tabId) { try { const t = await chrome.tabs.get(it.tabId); await chrome.windows.update(t.windowId, { focused: true }); await chrome.tabs.update(t.id, { active: true }); return true; } catch (e) { /* closed */ } } const t = await chrome.tabs.create({ url: it.applyUrl }); await apUpdate(it.id, { tabId: t.id, status: 'needs-you', note: 'Reopened — press Autofill on the card' }); return true; },
  'autopilot.dismiss': async m => { const it = await apUpdate(m.id, { status: 'skipped', note: 'Skipped by you' }); if (it && it.tabId) chrome.tabs.remove(it.tabId).catch(() => {}); return it; },
  'autopilot.eligibility': async m => checkEligibility(m.job, apCfg(await getSettings()), await getSettings()),
  'settings.get': () => getSettings(),
  'tabs.last': () => ({ tabId: lastTabId }),
  'claude.test': () => testConnection(),
  'cc.ping': m => ccPing({ force: !!(m && m.force) }),         // Claude Code on this computer: is it set up? (Settings)
  'cc.test': () => ccTest(),                                    // …and one tiny request through it (Settings → Test)
  'ai.route': () => aiRoute(),                                  // which route answers: labels for the popup and the card
  'claude.models': async m => ({ list: await listModels({ force: !!(m && m.force) }) }),
  'ai.usage': () => aiUsageReport(),
  'ai.usageReset': () => withLock('aiUsage', async () => { await setStore({ aiUsage: { v: 1, months: {} } }); return { ok: true }; }),
  'claude.map': m => mapFields(m),
  'claude.essay': m => writeEssay(m),
  // the finishing step for text from a chat or pasted by you; only Prism's own pages (popup, drawer, Settings) ask
  'ai.finish': (m, sender) => { if (!sender || !String(sender.url || '').startsWith(chrome.runtime.getURL(''))) throw new Error('not allowed'); return finishAi({ kind: m.kind, text: m.text, meta: m.meta, tabId: m.tabId }); },
  'brain.get': async () => { const b = await brainGet(); return { stats: B.stats(b), items: b.items, companies: b.companies }; },
  'brain.stats': async () => B.stats(await brainGet()),
  'brain.compact': async m => B.compact(await brainGet(), { mode: m.mode, company: m.company }),
  'brain.search': async m => B.search(await brainGet(), m.q || '', { type: m.type, company: m.company }),
  'brain.remember': async (m, sender) => brainRemember({ ...m.item, url: (m.item && m.item.url) || (sender && sender.tab && sender.tab.url) || '' }),
  'brain.update': async m => brainMutate(b => B.update(b, m.id, m.patch || {})),
  'brain.delete': async m => { await brainMutate(b => { B.remove(b, m.id); }); return { ok: true }; },
  'brain.rebuild': () => brainRebuild(),
  'brain.clear': async () => withLock('brain', async () => { await setStore({ brain: B.empty() }); return { ok: true }; }),
  'brain.import': async m => { const inc = B.ensure(m.brain || {}); let stats = null; await brainMutate(b => { for (const it of inc.items) B.remember(b, { ...it, ts: it.ts }); for (const c of Object.values(inc.companies || {})) B.rememberCompany(b, { company: c.name, title: '', url: '' }); stats = B.stats(b); }); return stats; },
  'brain.decide': async m => { const b = await brainGet(); return B.decide(b, m); },
  'claude.extractResume': m => extractResume(m),
  'claudeai.open': (m, sender) => { if (!caFromExtension(sender)) throw new Error('Not allowed.'); return openClaudeAi(m); },
  'claudeai.run': (m, sender) => claudeAiRun(m, sender),
  'claudeai.hello': (m, sender) => claudeAiHello(sender),
  'claudeai.status': (m, sender) => claudeAiStatus(m, sender),
  'claudeai.reply': (m, sender) => claudeAiReply(m, sender),
  'claudeai.cancel': (m, sender) => claudeAiCancel(m, sender),
  'claudeai.focus': (m, sender) => claudeAiFocus(m, sender),
  'seed.ensure': () => ensureSeed(false),
  'seed.restore': () => ensureSeed(true),
  'panel.state': async (m, sender) => ({ ...(await panelState(m.host)), flow: sender && sender.tab ? flowView(await flowRecord(sender.tab.id, await tabOrigin(sender.tab.id, sender))) : null }),   // (flow: this tab's autofill session on this site)
  'panel.dismiss': m => panelDismiss(m.host),
  'panel.undismiss': async m => { const { panelDismissed = [] } = await getStore('panelDismissed'); await setStore({ panelDismissed: panelDismissed.filter(d => d && typeof d === 'object' && d.key !== m.host) }); return { ok: true }; },
  'panel.position': async m => { const st = await getSettings(); st.cardTop = Math.max(8, Math.min(800, Number(m.top) || 16)); await setStore({ settings: st }); return { ok: true }; },
  'panel.scrollTo': async (m, sender) => { await chrome.scripting.executeScript({ target: { tabId: sender.tab.id, frameIds: [m.frameId || 0] }, func: id => (window.__applyPilot ? window.__applyPilot.scrollTo(id) : false), args: [m.rawId] }); return { ok: true }; },
  'fill.progress': async (m, sender) => { try { await chrome.tabs.sendMessage(sender.tab.id, { target: 'panel', op: 'progress', text: m.text }, { frameId: 0 }); } catch (e) { /* no card */ } return { ok: true }; },
  'panel.fill': async (m, sender) => panelFill(sender.tab.id, m.mode === 'finance' ? 'finance' : 'tech', !!m.auto, !!m.basics, await tabOrigin(sender.tab.id, sender)),
  // "Apply & autofill" pressed Apply (content.js startApplication, top frame): the step that comes next fills itself
  'flow.started': async (m, sender) => { if (!sender.tab || sender.frameId !== 0) return false; const origin = await tabOrigin(sender.tab.id, sender); if (!origin) return false; await flowPut(sender.tab.id, origin, { mode: m.mode === 'finance' ? 'finance' : 'tech', ts: Date.now(), company: String(m.company || '').toLowerCase().slice(0, 120), host: new URL(origin).hostname, basics: false, started: true }); return true; },
  // the popup filled this tab (its own fill, not through panel.fill): the next steps continue as after the card's
  'flow.filled': async m => { if (!m || m.tabId == null) return false; const origin = await tabOrigin(m.tabId); if (!origin) return false; await flowAfterFill(m.tabId, origin, { mode: m.mode === 'finance' ? 'finance' : 'tech', company: String(m.company || '').slice(0, 120), basics: false }); return true; },
  'panel.undo': (m, sender) => panelUndo(sender.tab.id),
  'panel.answer': (m, sender) => panelAnswer(sender.tab.id, m),
  'panel.openOptions': () => chrome.runtime.openOptionsPage(),
  'panel.openPopup': async m => {
    if (!chrome.action.openPopup) throw new Error('unsupported');
    if (chrome.storage.session) await chrome.storage.session.set({ popupTab: m && m.tab ? { tab: m.tab, at: Date.now() } : null });   // which tab it opens on
    await chrome.action.openPopup(); return { ok: true };
  },
  // the popup shown inside the card ("Review & essays"): only for a card that has it open, and the card hears when it is up
  'essays.auto': m => { if (m && m.tabId) autoEssays(m.tabId, m.mode === 'finance' ? 'finance' : 'tech').catch(e => console.warn('automatic essays failed', e)); return { started: true }; },   // after the popup's own fill
  'ai.localStatus': async () => { const s = await getSettings(); if (ollamaKnownBad() || (s.connection !== 'local' && s.ollamaAuto === false)) return { up: false }; const m = await ollamaModels().catch(() => []); return { up: m.length > 0 }; },
  'embed.close': async (m, sender) => { try { if (sender.tab) await chrome.tabs.sendMessage(sender.tab.id, { target: 'panel', op: 'embedClose' }, { frameId: 0 }); } catch (e) { /* card gone */ } return { ok: true }; },
  'frame.load': async (m, sender) => ({ loaded: sender.tab && sender.frameId ? await loadIntoFrames(sender.tab.id, [sender.frameId]) : 0 }),
  'frames.ensure': async m => ({ loaded: m && m.tabId ? await ensureFrames(m.tabId) : 0, fill: m && m.tabId ? await fillFrames(m.tabId, false) : [0] }),   // fill: the frames the popup's fill may write to
  'embed.check': async (m, sender) => { if (!sender.tab || !sender.frameId) return { open: false }; let n = ''; try { n = new URL(sender.url).searchParams.get('n') || ''; } catch (e) { /* no address */ } try { const r = await chrome.tabs.sendMessage(sender.tab.id, { target: 'panel', op: 'embedOpen', n, frameId: sender.frameId }, { frameId: 0 }); return { open: !!(r && r.open) }; } catch (e) { return { open: false }; } },   // (n: the card's one-time code in the frame's address, see panel.js openDrawer)
  'embed.ready': async (m, sender) => { try { if (sender.tab) await chrome.tabs.sendMessage(sender.tab.id, { target: 'panel', op: 'embedReady' }, { frameId: 0 }); } catch (e) { /* card gone */ } return { ok: true }; },
  // the Tech / Finance switch: the card's (per page) and the one in its review frame stay the same, whichever is pressed
  'embed.mode': async (m, sender) => { if (!sender.tab || !sender.frameId || !String(sender.url || '').startsWith(chrome.runtime.getURL('popup/popup.html')) || !/^(tech|finance)$/.test(m.mode)) return false; try { await chrome.tabs.sendMessage(sender.tab.id, { target: 'panel', op: 'mode', mode: m.mode }, { frameId: 0 }); } catch (e) { /* card gone */ } return true; },
  'panel.ai': (m, sender) => (sender.tab && !sender.frameId ? panelAiJobs(sender.tab.id) : []),
  'panel.mode': async (m, sender) => { if (!sender.tab || sender.frameId || !/^(tech|finance)$/.test(m.mode)) return false; try { await chrome.runtime.sendMessage({ target: 'embed', op: 'mode', mode: m.mode, tabId: sender.tab.id }); } catch (e) { /* no review frame open */ } return true; },
  'frame.detected': async (m, sender) => { try { await chrome.tabs.sendMessage(sender.tab.id, { target: 'panel', op: 'frameDetected', detect: m.detect, url: m.url }, { frameId: 0 }); } catch (e) { /* top frame not ready */ } return { ok: true }; },
  'seed.upgrade': () => upgradeSeed(),
  'panel.match': (m, sender) => panelMatch(sender.tab ? sender.tab.id : m.tabId, m),
  'company.get': (m, sender) => companyGet(m.scope, sender),
  'company.set': (m, sender) => companySet(m.scope, m.name, sender),
  'tracker.list': () => trackerAll(),
  'tracker.find': async m => findItem(await trackerAll(), m) || null,
  'tracker.save': m => trackerSave(m.item || {}),
  'tracker.update': m => trackerUpdate(m.id, m.patch || {}),
  'tracker.deadlines': () => deadlineReminders(),
  'tracker.delete': m => trackerDelete(m.id),
  'tracker.import': m => trackerImport(m.text, m.status),
  'tracker.applied': () => appliedCompanies(),
  'tracker.submitted': (m, sender) => trackerSubmitted(sender.tab.id, m, sender),
  'tab.keepOpen': (m, sender) => keepOpen(sender.tab.id),
  'tracker.statuses': () => STATUSES,
  'settings.skipKeys': async () => skipKeys(await getSettings()),
  'tailor.run': m => tailorRun(m),
  'tailor.paste': m => versionPaste(m.id, m.text),
  'tailor.list': async () => (await getStore('resumeVersions')).resumeVersions || [],
  'tailor.delete': m => withLock('resumeVersions', async () => { const { resumeVersions = [] } = await getStore('resumeVersions'); await setStore({ resumeVersions: resumeVersions.filter(v => v.id !== m.id) }); return { ok: true }; }),
  'alerts.add': m => alertsAdd(m.url, m.name),
  'alerts.remove': m => alertsRemove(m.id),
  'alerts.check': () => alertsCheckAll(false),
  'alerts.reschedule': () => scheduleAlerts(),
  'alerts.parse': m => parseBoard(m.url),
  'alerts.watching': async m => { const b = parseBoard(m.url); if (!b) return null; const { watches = [] } = await getStore('watches'); return { board: b, watch: watches.find(w => w.type === b.type && w.token.toLowerCase() === b.token.toLowerCase()) || null }; },
  'alerts.markRead': async () => { const { alertFeed = [] } = await getStore('alertFeed'); alertFeed.forEach(j => { j.read = true; }); await setStore({ alertFeed }); await updateBadge(); return { ok: true }; },
  'ai.run': m => aiRun({ mode: m.mode, job: m.job, type: m.tool }),
  'docs.paste': m => docPaste(m.id, m.text),
  'docs.coverFor': m => coverFor(m.company, m.title, m.url),
  'docs.coverForFill': m => coverForFill(m.tabId, m.mode),
  'docs.coversForPopup': m => coversForPopup(m.tabId, m.mode),
  'docs.pruneCovers': () => pruneCovers(),
  'jobs.refresh': () => jobsRefresh(false),
  'jobs.starter': m => starterPack(m.kind),
  'dashboard.open': m => chrome.tabs.create({ url: chrome.runtime.getURL('tracker/tracker.html' + (m.hash ? '#' + m.hash : '')) })
};

// Content scripts run in every web page, so a page that fools one (or a compromised renderer, which can send anything a
// content script can) must not reach settings, imports, Autopilot, claude.ai jobs or AI runs with its own prompt. A
// content script gets only the messages the fill engine, the card and the claude.ai reader send; everything else
// answers extension pages only (popup, the card's drawer, Settings, dashboard). A new message sent from a content
// script goes in this list. The claudeai.* handlers also check the tab and the job themselves.
const PAGE_TYPES = new Set([
  'learn.save', 'skills.learn', 'brain.remember', 'fill.progress', 'flow.started',                    // content.js
  'company.get', 'company.set',                                                                      // content.js: company names you corrected
  'frame.load',                                                                                       // frame_probe.js
  'ai.run', 'alerts.add', 'alerts.watching', 'dashboard.open', 'frame.detected', 'panel.answer', 'panel.dismiss', 'panel.fill',
  'panel.match', 'panel.openOptions', 'panel.openPopup', 'panel.position', 'panel.scrollTo', 'panel.state', 'panel.undismiss',
  'panel.undo', 'tab.keepOpen', 'tailor.run', 'tracker.find', 'tracker.save', 'tracker.submitted',      // panel.js
  'panel.ai', 'panel.mode',                                                                          // panel.js: claude.ai / Claude Code status, mode switch
  'update.check',                                                                                    // panel.js: is a newer version waiting in the folder?
  'claudeai.hello', 'claudeai.status', 'claudeai.reply',                                             // claudeai.js
  'claudeai.focus'                                                                                   // panel.js: back to the claude.ai tab of its job
]);
const EXT_BASE = chrome.runtime.getURL('');
function fromExtensionPage(sender) { return !!sender && sender.id === chrome.runtime.id && typeof sender.url === 'string' && sender.url.startsWith(EXT_BASE); }

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const h = msg && typeof msg.type === 'string' && Object.hasOwn(handlers, msg.type) ? handlers[msg.type] : null;
  if (!h) return false;
  if (!PAGE_TYPES.has(msg.type) && !fromExtensionPage(sender)) { sendResponse({ ok: false, error: 'Not available to web pages' }); return false; }
  Promise.resolve().then(() => h(msg, sender)).then(result => sendResponse({ ok: true, result })).catch(err => sendResponse({ ok: false, error: String(err && err.message || err) }));
  return true;
});
