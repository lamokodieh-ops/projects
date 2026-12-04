/* The store package (tools/build.mjs), tried the way a new user gets it.
   1. The build passes. The package holds only what the extension loads (no test/, tools/, docs/, notes or .bat files),
      its seed is an empty profile, and nothing personal from the source seed is in any shipped file. Every permission
      has its reason in docs/store-listing.md; claudeai.js (when there) loads only on claude.ai; of bridge/ only the
      helper files Settings reads ship, as plain ASCII with Windows line ends and no extension id written in.
   2. Loaded unpacked from dist/prism-<version>/ in a fresh browser profile: the service worker starts; Settings opens by
      itself on "Get started" with an empty profile and no "Restore the bundled profile"; Autopilot is off; Settings,
      the popup and the dashboard (every section and tab) open with no console errors, and no text in them names Jo,
      Jordan or Harvard. The built-in cover letters are gone (a new user gets none) and the outreach prompt asks for an
      alum of "your school".
   3. test/form.html (served from the SOURCE test/ folder): the card appears and a fill with the blank profile completes
      without errors. The name, e-mail, phone, resume and cover letter are left for the user, nothing personal is on the
      page, and the card does not claim a cover letter was attached.
   4. The SOURCE folder still loads Jo's own data: his profile is installed from the bundled seed, the seed upgrade still
      recognises him (it fills back a field he had not set), his built-in letters are there, Settings still offers the
      restore, and Autopilot keeps its default.
   Nothing from Jo's profile is printed: only yes/no and counts. Outside requests are blocked (no AI, no job lists).
   Run: AP_PORT=9311 node test/build.mjs     (AP_PORT: the fixture server's port; PRISM_DIST: where the build goes) */
import { createRequire } from 'node:module';
const { chromium } = await import('./pw.mjs');
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { build, personalChecks, scanFolder, collect } from '../tools/build.mjs';

const PORT = Number(process.env.AP_PORT) || 9311;
const root = path.resolve(new URL('..', import.meta.url).pathname);
const fails = [];
const check = (cond, msg, extra) => { if (cond) console.log('  ✓', msg); else { console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 600) : ''); fails.push(msg); } };
const pause = ms => new Promise(r => setTimeout(r, ms));

// ------------------------------------------------------------------ 1. the build
console.log('build:');
const quiet = [];
const b = build({ out: process.env.PRISM_DIST ? path.resolve(process.env.PRISM_DIST) : undefined, log: l => quiet.push(l) });
check(b.ok, 'the build passes', b.errors);
if (!b.ok) { console.log(quiet.join('\n')); process.exit(1); }
console.log('    ' + quiet.find(l => /files, .* unpacked/.test(l)).trim());
const dir = b.dir;
const shipped = b.files;
check(!shipped.some(f => /^(test|tools|docs|dist)\//.test(f) || /\.(md|bat|map|py|sh)$/i.test(f) || /(^|\/)[_.]/.test(f)), 'no dev files, notes, .bat helpers, source maps or "_" / "." files in the package', shipped.filter(f => /^(test|tools|docs)\//.test(f) || /\.(md|bat|map)$/i.test(f)));
check(['manifest.json', 'background.js', 'content.js', 'panel.js', 'frame_probe.js', 'popup/popup.html', 'options/options.html', 'tracker/tracker.html', 'vendor/pdf.min.mjs', 'vendor/pdf.worker.min.mjs', 'vendor/PDFJS-LICENSE', 'icons/icon128.png', 'data/seed.json'].every(f => shipped.includes(f)), 'the pages, scripts, icons, pdf.js and its licence are in');
const again = collect(dir);
check(!again.errors.length, 'every file the package refers to is in it', again.errors);
const seed = JSON.parse(fs.readFileSync(path.join(dir, 'data/seed.json'), 'utf8'));
const src = JSON.parse(fs.readFileSync(path.join(root, 'data/seed.json'), 'utf8'));
check(seed.version === src.version && JSON.stringify(seed.profiles) === '{"common":{},"tech":{},"finance":{}}' && Array.isArray(seed.samples) && !seed.samples.length && JSON.stringify(seed.learned) === '{}', 'the shipped seed is an empty profile of the same shape (version, common / tech / finance, no samples, no learned answers)');
const pc = personalChecks(root);
// A public copy has no owner's profile in data/seed.json: nothing to look for, and part 4 has nothing to load.
const PERSONAL = !!(src.profiles && src.profiles.common && (src.profiles.common.firstName || src.profiles.common.email));
check(PERSONAL ? pc.checks.length > 20 : pc.checks.length === 0, `the personal-data checks come from the source seed (${pc.checks.length} checks)`);
const hits = scanFolder(dir, pc);
check(!hits.length, 'no personal data in any shipped file (e-mail, phone, names, address, handles, files, resume and essay texts)', hits.map(h => `${h.file}: ${h.label}`));
const zipList = execFileSync('unzip', ['-Z1', b.zip], { encoding: 'utf8' }).split('\n').filter(Boolean).sort();
check(zipList.includes('manifest.json') && zipList.join() === [...shipped].sort().join(), 'the zip holds exactly the package, manifest.json at its root');
check(fs.statSync(b.zip).size < 5 * 1024 * 1024, `the zip is small (${(fs.statSync(b.zip).size / 1024).toFixed(0)} KB)`);
// every permission the package asks for (at install or later) has its reason in the store listing, and no more
const man = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
const listing = fs.readFileSync(path.join(root, 'docs', 'store-listing.md'), 'utf8');
const perms = [...(man.permissions || []), ...(man.optional_permissions || [])];
const rows = [...listing.matchAll(/^\|\s*`([A-Za-z]+)`(?:\s*\(optional\))?\s*\|/gm)].map(m => m[1]);
check(perms.every(p => rows.includes(p)), `each permission has its reason in docs/store-listing.md (${perms.join(', ')})`, { missing: perms.filter(p => !rows.includes(p)) });
if (rows.some(p => !perms.includes(p))) console.log(`    note: the listing also explains ${rows.filter(p => !perms.includes(p)).join(', ')}, which this copy's manifest does not ask for`);
check(!perms.includes('activeTab') && !(man.permissions || []).includes('nativeMessaging'), 'no activeTab, and nativeMessaging (if any) is optional: an update adds no install warning', man.permissions);
// the claude.ai script: only on claude.ai, top frame, on its own
const ca = (man.content_scripts || []).filter(c => (c.js || []).includes('claudeai.js'));
if (ca.length) check(ca.length === 1 && JSON.stringify(ca[0].matches) === '["https://claude.ai/*"]' && !ca[0].all_frames && ca[0].js.length === 1 && shipped.includes('claudeai.js'), 'claudeai.js ships, and loads only on https://claude.ai/*, top frame, on its own', ca);
else console.log('    (no claudeai.js in this copy)');
// the Claude Code helper: only the files Settings reads, plain ASCII with Windows line ends, no extension id written in
const helper = shipped.filter(f => f.startsWith('bridge/'));
if (helper.length) {
  check(helper.every(f => /\.(cmd|ps1|js)$/.test(f)), `only the helper files Settings reads are in (${helper.join(', ')}); its sources, tests and the macOS/Linux version stay out`, helper);
  for (const f of helper.filter(x => /\.(cmd|ps1)$/.test(x))) {
    const t = fs.readFileSync(path.join(dir, f), 'latin1');
    check(!/[^\x00-\x7f]/.test(t) && !/(^|[^\r])\n/.test(t) && !/[a-p]{32}/.test(t), `${f}: plain ASCII, CRLF line ends, no extension id written in`);
  }
} else console.log('    (no Claude Code helper in this copy)');

// words no screen may show a new user: his names, his school, and every personal check
// the owner's first name, short name and school, read from the source profile (a copy without one has nothing to forbid)
const own = (() => { try { return JSON.parse(fs.readFileSync(path.join(root, 'data', 'seed.json'), 'utf8')).profiles.common || {}; } catch (e) { return {}; } })();
const rx = s => String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const FORBIDDEN = [own.firstName && new RegExp('\\b' + rx(own.firstName) + '\\b', 'i'), own.preferredName && String(own.preferredName).length >= 3 && new RegExp('\\b' + rx(own.preferredName) + '\\b'), own.school && new RegExp(rx(String(own.school).split(/\s+/)[0]), 'i')].filter(Boolean);
const personalIn = text => FORBIDDEN.filter(re => re.test(text)).map(String).concat(pc.checks.filter(c => c.re.test(text) || c.re.test(text.replace(/\s+/g, ' '))).map(c => c.label));

// ------------------------------------------------------------------ the fixture server (the SOURCE test/ folder)
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  if (u === '/favicon.ico') { res.writeHead(204); res.end(); return; }
  const f = path.join(root, 'test', u);
  if (!f.startsWith(path.join(root, 'test')) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('nope'); return; }
  res.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : 'application/octet-stream' });
  res.end(fs.readFileSync(f));
});
await new Promise(r => server.listen(PORT, r));

async function launch(ext, tag) {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), `prism-build-${tag}-`));
  const ctx = await chromium.launchPersistentContext(userData, { headless: true, channel: 'chromium', viewport: { width: 1280, height: 900 }, args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--no-first-run'] });
  // no AI, no job lists, no careers pages: only the extension and the fixture server
  await ctx.route(u => !/^(chrome-extension:|data:|blob:|about:|http:\/\/localhost[:/]|http:\/\/127\.0\.0\.1[:/])/.test(u.href), r => r.abort());
  const errors = [];
  // a failed load of an extension file is an error; one of an outside address (blocked above) is not
  const watch = pg => {
    pg.on('console', m => { if (m.type() !== 'error') return; const at = (m.location() || {}).url || ''; if (/Failed to load resource|net::ERR_/.test(m.text()) && !/^chrome-extension:/.test(at)) return; errors.push(`${(pg.url() || '').replace(/^chrome-extension:\/\/[a-z]+\//, '')}: ${m.text().slice(0, 300)}${at && /^chrome-extension:/.test(at) ? ' (' + at.replace(/^chrome-extension:\/\/[a-z]+\//, '') + ')' : ''}`); });
    pg.on('pageerror', e => errors.push(`${(pg.url() || '').replace(/^chrome-extension:\/\/[a-z]+\//, '')}: ${String(e).slice(0, 300)}`));
  };
  ctx.on('page', watch); ctx.pages().forEach(watch);
  let sw = ctx.serviceWorkers().find(w => /^chrome-extension:/.test(w.url()));
  if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 20000 }).catch(() => null);
  if (sw) sw.on('console', m => { if (m.type() === 'error' || (m.type() === 'warning' && /seed|sample|failed/i.test(m.text()) && !/fetch|network|internship list|returned \d/i.test(m.text()))) errors.push(`service worker: ${m.text().slice(0, 300)}`); });
  // the browser profile goes when the run ends (the source run's copy holds Jo's data)
  const close = async () => { await ctx.close().catch(() => {}); fs.rmSync(userData, { recursive: true, force: true }); };
  return { ctx, sw, errors, close, id: sw ? new URL(sw.url()).host : '' };
}
// everything a screen can show: its text, hints and labels, and what is in its boxes (Settings puts text in textareas)
const text = pg => pg.evaluate(() => document.documentElement.textContent + '\n' + [...document.querySelectorAll('[placeholder],[title],[aria-label],[alt],option,input,textarea')].map(e => [e.getAttribute('placeholder'), e.getAttribute('title'), e.getAttribute('aria-label'), e.getAttribute('alt'), e.type === 'password' ? '' : e.value].filter(Boolean).join(' | ')).join('\n'));
const storage = (sw, keys) => sw.evaluate(k => chrome.storage.local.get(k), keys);

// ------------------------------------------------------------------ 2. the package, as a new user installs it
console.log('the package, freshly installed:');
{
  const { ctx, sw, errors, close, id } = await launch(dir, 'pkg');
  check(!!sw && await sw.evaluate(() => chrome.runtime.getManifest().version).catch(() => '') === b.version, `the service worker starts (version ${b.version})`);
  // Settings opens by itself on install
  let op = null;
  for (let i = 0; i < 40 && !op; i++) { op = ctx.pages().find(p => p.url().includes('options/options.html')); if (!op) await pause(250); }
  check(!!op, 'Settings opens by itself after the install');
  for (let i = 0; i < 40; i++) { const s = await storage(sw, ['profiles', 'seedVersion']); if (s.profiles && s.seedVersion) break; await pause(250); }
  const st = await storage(sw, ['profiles', 'samples', 'learned', 'settings', 'seedVersion']);
  check(JSON.stringify(st.profiles) === JSON.stringify({ common: {}, tech: {}, finance: {} }) || (st.profiles && !Object.keys(st.profiles.common || {}).length && !Object.keys(st.profiles.tech || {}).length && !Object.keys(st.profiles.finance || {}).length), 'the profile starts empty (common, tech and finance)', st.profiles && Object.keys(st.profiles.common || {}));
  check(Array.isArray(st.samples) && !st.samples.length && !Object.keys(st.learned || {}).length, 'no writing samples and no learned answers');
  check(st.settings && st.settings.autopilot && st.settings.autopilot.enabled === false, 'Autopilot starts off (it opens tabs on its own: you turn it on)', st.settings && st.settings.autopilot);
  const alarms = await sw.evaluate(() => chrome.alarms.getAll().then(a => a.map(x => x.name)));
  check(!alarms.includes('ap-autopilot'), 'no Autopilot run is scheduled', alarms);
  // Settings: freshly opened (so every message is caught), on "Get started", nothing of Jo's
  if (op) await op.close();
  op = await ctx.newPage(); await op.goto(`chrome-extension://${id}/options/options.html`); await pause(1500);
  const start = await op.evaluate(() => ({ active: (document.querySelector('.sec.active') || {}).id, nav: (document.querySelector('nav a.active') || {}).textContent || '', items: [...document.querySelectorAll('#setup .setup-item')].map(li => ({ id: li.dataset.item, done: li.classList.contains('done') })), restore: !!document.querySelector('#restoreSeed') }));
  check(start.active === 'start' && /Get started/.test(start.nav), 'Settings opens on "Get started"', start);
  check(start.items.length >= 5 && start.items.every(i => !i.done) && start.items.some(i => i.id === 'contact'), `the checklist has everything still to do (${start.items.length} items, none ticked)`, start.items);
  check(!start.restore, 'no "Restore the bundled profile" button (the package has no bundled profile)');
  for (const sec of await op.evaluate(() => [...document.querySelectorAll('section.sec')].map(s => s.id))) { await op.evaluate(h => { location.hash = h; }, sec); await pause(120); }
  const optText = await text(op);
  check(!personalIn(optText).length, 'no text in Settings names Jo, Jordan or Harvard (or anything else personal)', personalIn(optText));
  // the scripts as shipped: no built-in letters, and prompts that don't assume his school
  const lib = await op.evaluate(() => ({ tech: globalThis.APCover.TECH, fin: globalThis.APCover.FINANCE, own: globalThis.APCover.builtInFor({}), letter: globalThis.APCover.forMode({}, 'tech', { company: 'Acme' }), outreach: globalThis.APPrompts.buildOutreachPrompt({ profile: {}, mode: 'tech', job: { company: 'Acme', title: 'Intern' } }).user }));
  check(lib.tech === '' && lib.fin === '' && lib.own === false && lib.letter === null, 'no built-in cover letters: a new user gets none (only their own, or one the AI writes)');
  check(/AN ALUM OF YOUR SCHOOL/.test(lib.outreach) && !personalIn(lib.outreach).length, 'the outreach prompt asks for an alum of "your school"');
  const voice = await op.evaluate(() => ({ guide: globalThis.APVoice.guide('', {}), reminder: globalThis.APVoice.REMINDER, box: document.getElementById('ollamaVoice') ? document.getElementById('ollamaVoice').value : null }));
  check(['HOW the candidate WRITES', 'SENTENCES', 'WORDS', 'SHAPE', 'NEVER WRITE', 'MACHINE HABITS', 'BEFORE YOU ANSWER'].every(h => voice.guide.includes(h)) && !/\b(he|his|him|himself)\b/i.test(voice.guide + ' ' + voice.reminder) && !/Bok|Cortex|Fortis/.test(voice.guide) && !/[—–]|!/.test(voice.guide.replace(/"[^"]*"/g, '')) && voice.guide.split(/\s+/).length < 1000, 'the local model\'s writing guide is the neutral one (same rules, nobody\'s own sentences, no "he")');
  if (voice.box !== null) check(voice.box.includes('NEVER WRITE') && !/\b(he|his)\b|Bok/.test(voice.box), 'Settings → Claude connection shows that neutral guide');
  // the popup and the dashboard (every tab)
  const pop = await ctx.newPage(); await pop.goto(`chrome-extension://${id}/popup/popup.html`); await pause(1500);
  const popText = await text(pop);
  check(!personalIn(popText).length, 'the popup opens; no text in it is personal', personalIn(popText));
  const tr = await ctx.newPage(); await tr.goto(`chrome-extension://${id}/tracker/tracker.html`); await pause(1200);
  const tabs = await tr.evaluate(() => [...document.querySelectorAll('nav a[href^="#"]')].map(a => a.getAttribute('href').slice(1)));
  let trText = '';
  for (const t of tabs) { await tr.evaluate(h => { location.hash = h; }, t); await pause(500); trText += await text(tr); }
  check(tabs.length >= 3 && !personalIn(trText).length, `the dashboard opens, every tab too (${tabs.join(', ')}); no text in it is personal`, personalIn(trText));
  await pop.close(); await tr.close();

  // ---------------------------------------------------------------- 3. the card and a fill with the blank profile
  console.log('the card on test/form.html, blank profile:');
  const pg = await ctx.newPage(); await pg.goto(`http://localhost:${PORT}/form.html`); await pg.bringToFront();
  const card = await pg.waitForFunction(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot && h.shadowRoot.querySelector('.go'); }, null, { timeout: 15000 }).then(() => true).catch(() => false);
  check(card, 'the card appears');
  if (card) {
    await pg.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go').click());
    const done = await pg.waitForFunction(() => /\d+ filled|Could not fill|nothing to fill/i.test(document.querySelector('[data-applypilot-ui]').shadowRoot.textContent), null, { timeout: 90000 }).then(() => true).catch(() => false);
    await pause(1500);
    const cardText = await pg.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.wrap').innerText.replace(/\s+/g, ' '));
    check(done && /\d+ filled/.test(cardText) && !/Could not fill/.test(cardText), 'the fill completes', cardText.slice(0, 200));
    const page = await pg.evaluate(() => ({
      left: ['first_name', 'last_name', 'email', 'phone', 'linkedin', 'website', 'cl'].filter(id => document.getElementById(id) && document.getElementById(id).value).map(id => id),
      files: ['resume', 'cover', 'transcript'].filter(id => document.getElementById(id) && document.getElementById(id).files.length),
      values: [...document.querySelectorAll('input, select, textarea')].map(e => (e.type === 'checkbox' || e.type === 'radio') ? '' : e.value).join('\n'),
      html: document.documentElement.outerHTML
    }));
    check(!page.left.length && !page.files.length, 'name, e-mail, phone, links, resume, transcript and cover letter are left for you', { filled: page.left, files: page.files });
    check(!personalIn(page.values).length && !pc.checks.some(c => c.re.test(page.html)), 'nothing personal anywhere on the page after the fill', personalIn(page.values));
    check(!personalIn(cardText).length && !/General cover letter attached/.test(cardText) && /Cover letter left for you/.test(cardText), 'the card names nothing personal and says the cover letter was left for you (not "General cover letter attached")', (cardText.match(/(General c|C)over letter [a-z ]+/) || [])[0]);
    const ses = await sw.evaluate(async () => Object.values(await chrome.storage.session.get(null)).map(v => JSON.stringify(v)).join('\n'));
    check(!personalIn(ses).length, 'the fill report kept for the popup is clean too');
  }
  // Autopilot run by hand with no profile: it says what it needs and opens nothing
  const tabsBefore = ctx.pages().length;
  const ap = await op.evaluate(() => new Promise(res => chrome.runtime.sendMessage({ type: 'autopilot.run' }, res)));
  await pause(500);
  check(ap && ap.ok && ap.result && ap.result.off && /profile/i.test(ap.result.note || '') && ctx.pages().length === tabsBefore, 'Autopilot (run by hand) waits for a profile and opens no tabs', ap && ap.result);
  // what you typed so far stays when Settings opens again, first name or not (the empty bundled profile never replaces it)
  await sw.evaluate(() => chrome.storage.local.set({ profiles: { common: { email: 'jordan@example.com', school: 'Example University' }, tech: { major: 'Computer Science' }, finance: {} } }));
  const op2 = await ctx.newPage(); await op2.goto(`chrome-extension://${id}/options/options.html`); await pause(1500);
  const kept = (await storage(sw, 'profiles')).profiles || {};
  check(kept.common && kept.common.email === 'jordan@example.com' && kept.common.school === 'Example University' && kept.tech.major === 'Computer Science', 'opening Settings again keeps a profile you have started (no first name yet)', kept);
  check(!errors.length, 'no console errors or page errors anywhere (Settings, popup, dashboard, the card, the service worker)', errors);
  await close();
}

// ------------------------------------------------------------------ 4. the SOURCE folder: Jo's own data still loads
console.log('the source folder (Jo\'s own profile):');
if (!PERSONAL) console.log('  (this copy has no bundled profile: nothing of the owner\'s to load)');
if (PERSONAL) {
  const { ctx, sw, errors, close, id } = await launch(root, 'src');
  check(!!sw, 'the service worker starts');
  let st = {};
  for (let i = 0; i < 60; i++) { st = await storage(sw, ['profiles', 'seedVersion', 'samples', 'settings']); if (st.profiles && st.profiles.common && st.profiles.common.firstName && st.seedVersion) break; await pause(250); }
  const sc = src.profiles.common;
  check(!!(st.profiles && st.profiles.common.email === sc.email && st.profiles.common.lastName === sc.lastName && st.profiles.tech.resumeFile && st.profiles.finance.resumeFile), 'his profile and both resumes are installed from the bundled seed');
  check(st.seedVersion === src.version && (st.samples || []).length >= (src.samples || []).length, `his writing samples are in (${(st.samples || []).length})`);
  check(st.settings && st.settings.autopilot && st.settings.autopilot.enabled === true, 'Autopilot keeps its default for him (on)');
  for (const p of ctx.pages()) if (p.url().includes('options.html')) await p.close();
  const op = await ctx.newPage(); await op.goto(`chrome-extension://${id}/options/options.html`); await pause(1500);
  check(await op.evaluate(() => !!document.querySelector('#restoreSeed')), 'Settings still offers "Restore the bundled profile"');
  const own = await op.evaluate(async () => { const { profiles } = await chrome.storage.local.get('profiles'); const p = { ...profiles.common, ...profiles.tech }; const r = globalThis.APCover.forMode(p, 'tech', { company: 'Acme', jobTitle: 'Software Engineering Intern' }); return { builtIn: globalThis.APCover.builtInFor(p), letter: !!(r && r.full.length > 500), named: !!(r && r.full.startsWith(p.firstName)) }; });
  check(own.builtIn && own.letter && own.named, 'his built-in cover letters are there, signed with his name', own);
  // an upgrade from an older seed: a field he never set is filled back in, his own values are kept
  const want = String(sc.voiceNotes || '').length;
  await sw.evaluate(async () => { const { profiles } = await chrome.storage.local.get('profiles'); delete profiles.common.voiceNotes; await chrome.storage.local.set({ profiles, seedVersion: 1 }); });
  const up = await op.evaluate(() => new Promise(res => chrome.runtime.sendMessage({ type: 'seed.upgrade' }, res)));
  const after = await storage(sw, ['profiles', 'seedVersion']);
  check(up && up.ok && up.result && up.result.upgraded === true && !up.result.otherPerson && String(after.profiles.common.voiceNotes || '').length === want && want > 0 && after.seedVersion === src.version && after.profiles.common.email === sc.email, 'the seed upgrade still recognises him (fills back a field he had not set)', up && up.result);
  check(!errors.length, 'no console errors (service worker, Settings)', errors);
  await close();
}

server.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nALL BUILD CHECKS PASSED');
process.exit(fails.length ? 1 : 0);
