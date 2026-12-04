/* Builds the Chrome Web Store package of Prism. Nothing in the extension folder changes.
     node tools/build.mjs [--out <folder>] [--keep]   (or PRISM_DIST=<folder>; default: dist/ next to the extension folder)
   → <out>/prism-<version>/       the unpacked package (Load unpacked to try it)
     <out>/prism-<version>.zip    the file to upload
   What goes in is worked out from the code, not from a list: manifest.json, every file it names, every file those pages
   and scripts load (script / link / img / a tags, imports, chrome.runtime.getURL(...), notification icons and other
   path strings that name a file of the extension), and the licence next to vendored code. Tests, tools, docs, notes and
   the Windows helpers stay out. The Claude Code helper's scripts in bridge/ are the one exception: Settings reads them
   to build the installer you download, so each one that shipped code names goes in (plain ASCII, no user folder, no
   extension id written in), and the rest of bridge/ (notes, tests) stays out.
   The source carries the user's own data; the package carries none of it. In the copy (never in the source):
   - data/seed.json becomes an empty profile of the same shape (version, empty common / tech / finance, no samples, no
     learned answers), so a new user starts with a blank profile;
   - lines from a "// personal:begin" line to the next "// personal:end" line are dropped (data/coverLetters.js: the user's
     own cover letters and how to recognise his profile).
   The build fails, and says why, when a referenced file is missing, a file name starts with "_" or ".", a source map or a
   dev file would ship, a file is over 5 MB, the manifest is not valid for the store, a script no longer parses after the
   personal lines came out, or anything personal from the source seed is still somewhere in the package: e-mail address
   and its domain, phone number (any spacing), surname (any spelling), first name next to it, street address, high
   school, LinkedIn / GitHub / website handles, resume and transcript file names, the files themselves (base64 or
   decoded) and long passages of the resume, transcript and essay texts. Failures name the file and the kind of data,
   never the value.
   An earlier build of the same version is moved to <out>/previous/, never deleted. A build that fails is removed
   (it may hold what the check found); --keep leaves it in <out> to look at. */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAX_FILE = 5 * 1024 * 1024;
const TEXT_EXT = new Set(['.html', '.htm', '.js', '.mjs', '.cjs', '.css', '.json', '.svg', '.txt', '.xml', '.ps1', '.cmd', '.bat', '.sh', '.py']);
// Never shipped, even when something points at them: the dev side of the folder.
const DEV_DIRS = new Set(['test', 'tools', 'docs', 'dist', 'node_modules', '.git', '.github', '.vscode']);
const DEV_FILE = /\.(md|bat|cmd|ps1|sh|py|map|zip|crx|pem|log)$/i;
// …except the Claude Code helper's scripts: templates that Settings fetches (chrome.runtime.getURL) and fills in with the
// extension id to make the installer you download. They ship when shipped code names them; nothing else in bridge/ does.
const HELPER = /^bridge\/[^/]+\.(ps1|cmd|bat|sh|py)$/i;
const isDev = rel => !HELPER.test(rel) && (DEV_DIRS.has(rel.split('/')[0]) || DEV_FILE.test(rel) || /(^|\/)(readme|changelog|notes?)(\.[^/]*)?$/i.test(rel));

// ------------------------------------------------------------------ what the extension uses
// Paths the manifest names (relative to the extension folder). Globs in web_accessible_resources are matched later.
function manifestRefs(m) {
  const out = [];
  const add = v => { if (typeof v === 'string' && v) out.push(v.replace(/^\/+/, '')); };
  const icons = v => { if (typeof v === 'string') add(v); else if (v && typeof v === 'object') Object.values(v).forEach(add); };
  icons(m.icons);
  for (const k of ['action', 'browser_action', 'page_action']) if (m[k]) { add(m[k].default_popup); icons(m[k].default_icon); }
  add(m.options_page); if (m.options_ui) add(m.options_ui.page);
  if (m.background) { add(m.background.service_worker); add(m.background.page); (m.background.scripts || []).forEach(add); }
  for (const cs of m.content_scripts || []) { (cs.js || []).forEach(add); (cs.css || []).forEach(add); }
  for (const w of m.web_accessible_resources || []) (typeof w === 'string' ? [w] : (w.resources || [])).forEach(add);
  if (m.side_panel) add(m.side_panel.default_path);
  add(m.devtools_page);
  if (m.chrome_url_overrides) Object.values(m.chrome_url_overrides).forEach(add);
  if (m.sandbox) (m.sandbox.pages || []).forEach(add);
  if (m.declarative_net_request) (m.declarative_net_request.rule_resources || []).forEach(r => add(r && r.path));
  if (m.default_locale) add(`_locales/${m.default_locale}/messages.json`);
  return out;
}

const stripQuery = u => u.split('#')[0].split('?')[0];
const external = u => /^(?:[a-z][a-z0-9+.-]*:|\/\/|#|%23|\{\{|\$\{)/i.test(u.trim()) || !u.trim();

// The files a page, script or stylesheet loads. hard: the code cannot work without them (a missing one fails the build).
// soft: a string that names an existing file of the extension (a notification icon, a page opened in a tab…).
function refsOf(rel, text) {
  const dir = path.posix.dirname(rel), ext = path.extname(rel).toLowerCase();
  const hard = [], soft = [], modules = [], classic = [];
  const fromHere = u => path.posix.normalize(path.posix.join(dir, stripQuery(u)));
  const fromRoot = u => path.posix.normalize(stripQuery(u).replace(/^\/+/, ''));
  const local = u => (u.startsWith('/') ? fromRoot(u) : fromHere(u));
  if (ext === '.html' || ext === '.htm') {
    for (const m of text.matchAll(/<script\b[^>]*>/gi)) {
      const src = /\bsrc\s*=\s*(["'])(.*?)\1/i.exec(m[0]); if (!src || external(src[2])) continue;
      hard.push(local(src[2])); (/\btype\s*=\s*(["'])module\1/i.test(m[0]) ? modules : classic).push(local(src[2]));
    }
    for (const m of text.matchAll(/<(?:link|img|iframe|source|audio|video|embed|object|a)\b[^>]*?\b(?:href|src|data)\s*=\s*(["'])(.*?)\1/gi)) if (!external(m[2])) hard.push(local(m[2]));
  }
  if (ext === '.css' || ext === '.html' || ext === '.htm' || ext === '.svg') {
    for (const m of text.matchAll(/url\(\s*(["']?)([^"')]+)\1\s*\)/gi)) if (!external(m[2]) && !/^data:/i.test(m[2])) hard.push(local(m[2]));
    for (const m of text.matchAll(/@import\s+(?:url\()?\s*(["'])([^"']+)\1/gi)) if (!external(m[2])) hard.push(local(m[2]));
  }
  if (ext === '.js' || ext === '.mjs' || ext === '.cjs') {
    // ES imports (static at the start of a line, dynamic anywhere): relative to the script itself
    for (const re of [/^\s*import\s+(?:[^'"`;]*?\s+from\s+)?(["'])([^'"\n]+)\1/gm, /^\s*export\s+[^'"`;]*?\s+from\s+(["'])([^'"\n]+)\1/gm, /\bimport\(\s*(["'])([^'"\n]+)\1\s*\)/g]) {
      for (const m of text.matchAll(re)) if (/^\.{0,2}\//.test(m[2])) { hard.push(local(m[2])); modules.push(local(m[2])); }
    }
    // chrome.runtime.getURL('x'), notification icons and executeScript({ files: [...] }) are relative to the extension root.
    // getURL('bridge/' + name) names a folder: the file names this script mentions are then looked up in it as well.
    const bases = [];
    for (const m of text.matchAll(/getURL\(\s*(["'`])([^"'`$\n]+)\1/g)) { if (m[2].endsWith('/')) bases.push(fromRoot(m[2])); else hard.push(fromRoot(m[2])); }
    for (const m of text.matchAll(/iconUrl\s*:\s*(["'`])([^"'`$\n]+)\1/g)) if (!external(m[2])) hard.push(fromRoot(m[2]));
    for (const m of text.matchAll(/\bfiles\s*:\s*\[([^\]]*)\]/g)) for (const s of m[1].matchAll(/(["'`])([^"'`$\n]+)\1/g)) hard.push(fromRoot(s[2]));
    // any other string that names a file: from the root, from this script, or from a page folder that loads it
    for (const m of text.matchAll(/(["'`])((?:\\.|(?!\1)[^\\\n])*?)\1/g)) {
      const s = m[2];
      if (s.length > 200 || /\s|\$\{/.test(s) || !/\.[a-z0-9]{1,5}(?:[?#][^'"`]*)?$/i.test(s) || external(s)) continue;
      soft.push(fromRoot(s), fromHere(s), ...bases.map(b => path.posix.normalize(path.posix.join(b, stripQuery(s)))));
    }
  }
  return { hard, soft, modules, classic };
}

// Walk from the manifest to everything it needs. Returns the file list (relative paths) and what went wrong.
export function collect(src = SRC) {
  const errors = [], notes = [];
  const manifest = JSON.parse(fs.readFileSync(path.join(src, 'manifest.json'), 'utf8'));
  const exists = rel => { try { return fs.statSync(path.join(src, rel)).isFile(); } catch (e) { return false; } };
  const inside = rel => !rel.startsWith('../') && rel !== '..' && !path.posix.isAbsolute(rel);
  const all = listFiles(src).filter(f => !DEV_DIRS.has(f.split('/')[0]));
  const files = new Set(['manifest.json']), modules = new Set(), classic = new Set(), queue = [];
  const take = (rel, from, strong) => {
    if (!inside(rel)) { if (strong) errors.push(`${from} points outside the extension folder: ${rel}`); return; }
    if (rel.includes('*')) {                                                // a web_accessible_resources glob
      const re = new RegExp('^' + rel.split('*').map(x => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$');
      const hit = all.filter(f => re.test(f) && !isDev(f)); if (!hit.length) errors.push(`${from}: "${rel}" matches no file`);
      hit.forEach(f => take(f, from, true)); return;
    }
    if (!exists(rel)) { if (strong) errors.push(`${from} needs ${rel}, which does not exist`); return; }
    if (isDev(rel)) { if (strong) errors.push(`${from} needs ${rel}, a dev file that is never shipped — move it or stop loading it`); else notes.push(`${from} mentions ${rel} (a dev file): left out`); return; }
    if (!files.has(rel)) { files.add(rel); queue.push(rel); }
  };
  for (const r of manifestRefs(manifest)) take(r, 'manifest.json', true);
  // how each script is loaded decides how it must parse: as a module, as a classic script, or both (lib/util.js is
  // imported by the service worker and also injected into pages)
  if (manifest.background && manifest.background.service_worker) (manifest.background.type === 'module' ? modules : classic).add(manifest.background.service_worker);
  for (const cs of manifest.content_scripts || []) (cs.js || []).forEach(f => classic.add(f));
  while (queue.length) {
    const rel = queue.shift();
    if (!TEXT_EXT.has(path.extname(rel).toLowerCase())) continue;
    const r = refsOf(rel, fs.readFileSync(path.join(src, rel), 'utf8'));
    r.hard.forEach(x => take(x, rel, true));
    r.soft.forEach(x => take(x, rel, false));
    r.modules.forEach(x => modules.add(x)); r.classic.forEach(x => classic.add(x));
  }
  // the licence that comes with vendored code (pdf.js is Apache-2.0: its licence travels with it)
  for (const rel of [...files]) {
    const dir = path.posix.dirname(rel); if (dir.split('/')[0] !== 'vendor') continue;
    for (const f of all) if (path.posix.dirname(f) === dir && /^(LICEN[CS]E|COPYING|NOTICE|[A-Z0-9_-]*-?LICEN[CS]E)[^/]*$/i.test(path.posix.basename(f))) files.add(f);
  }
  return { manifest, files: [...files].sort(), modules: [...modules], classic: [...classic], errors, notes };
}

function listFiles(root, rel = '') {
  const out = [];
  for (const d of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
    const r = rel ? `${rel}/${d.name}` : d.name;
    if (d.isDirectory()) out.push(...listFiles(root, r)); else if (d.isFile()) out.push(r);
  }
  return out;
}

// ------------------------------------------------------------------ what is personal
// Read from the source seed (the user's profile) at build time, so the check follows his data when it changes. Each check
// has a label for the report; the value itself is never printed.
const esc = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const norm = s => String(s || '').replace(/\s+/g, ' ').trim();
const letters = s => String(s || '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
// "Smith-Jones" also as "Smith Jones", "SmithJones", "smith_jones"
const loose = s => letters(s).map(esc).join('[\\s\\-_.]?');
const GENERIC_MAIL = /^(gmail|googlemail|outlook|hotmail|live|yahoo|icloud|me|aol|proton|protonmail|example)\.[a-z.]+$/i;
const GENERIC_HOST = /(^|\.)(linkedin\.com|github\.com|github\.io|vercel\.app|netlify\.app|wixsite\.com|squarespace\.com|medium\.com|google\.com)$/i;

export function personalChecks(src = SRC) {
  let seed = null;
  try { seed = JSON.parse(fs.readFileSync(path.join(src, 'data', 'seed.json'), 'utf8')); } catch (e) { return { checks: [], hashes: [], payloads: [], error: `data/seed.json could not be read (${e.message}): nothing to check the package against` }; }
  const c = ((seed && seed.profiles) || {}).common || {};
  const checks = [];
  const warn = c.firstName || c.email ? '' : 'the source seed has no profile: the personal-data check has nothing to look for';
  const add = (label, re) => checks.push({ label, re });
  const word = (label, s, min = 4) => { s = norm(s); if (s.length >= min) add(label, new RegExp(`(?<![\\p{L}\\p{N}])${loose(s)}(?![\\p{L}\\p{N}])`, 'iu')); };
  // e-mail: the address, its user name and (unless it's a public mail service) its domain
  const mail = /^([^@\s]+)@([^@\s]+)$/.exec(norm(c.email));
  if (mail) {
    add('e-mail address', new RegExp(esc(mail[0]), 'i'));
    if (mail[1].length >= 5) add('e-mail user name', new RegExp(`(?<![A-Za-z0-9._%+-])${esc(mail[1])}(?![A-Za-z0-9])`, 'i'));
    if (!GENERIC_MAIL.test(mail[2])) add('e-mail domain', new RegExp(esc(mail[2]), 'i'));
  }
  // phone: the last ten digits, in any spacing ("617-…", "(617) …", "617.…", run together)
  const digits = String(c.phone || '').replace(/\D/g, '');
  if (digits.length >= 7) {
    const d = digits.slice(-10), groups = d.length === 10 ? [d.slice(0, 3), d.slice(3, 6), d.slice(6)] : [d.slice(0, d.length - 4), d.slice(-4)];
    add('phone number', new RegExp(`(?<!\\d)\\(?${groups.join('\\)?[\\s.\\-]{0,3}')}(?!\\d)`));
  }
  // names: the surname in any spelling; the first and preferred name next to it
  if (letters(c.lastName).join('').length >= 4) {
    word('surname', c.lastName);
    for (const first of [c.firstName, c.preferredName]) if (norm(first)) add('first name next to the surname', new RegExp(`${loose(first)}[\\s,._-]+${loose(c.lastName)}`, 'iu'));
  }
  word('street address', c.address1, 6);
  if (/\d/.test(String(c.address2 || '')) || norm(c.address2).length >= 8) word('second address line', c.address2, 6);
  word('high school', c.highSchool, 10);
  // honors and awards: each one by name (without its year)
  for (const h of String(c.honors || '').split(/\r?\n|\s*;\s*/)) word('honor or award', h.replace(/[\s,]*\b(19|20)\d\d\b\s*$/, ''), 12);
  // LinkedIn / GitHub handles and a personal site
  const handle = (label, url, re) => { const m = re.exec(String(url || '')); if (m && m[1] && m[1].length >= 3) add(label, new RegExp(`(?<![A-Za-z0-9_-])${esc(decodeURIComponent(m[1]))}(?![A-Za-z0-9_-])`, 'i')); };
  handle('LinkedIn handle', c.linkedin, /linkedin\.com\/in\/([^/?#\s]+)/i);
  handle('GitHub handle', c.github, /github\.com\/([^/?#\s]+)/i);
  if (!/github\.com|linkedin\.com/i.test(String(c.github || '')) && /^[A-Za-z0-9-]{3,}$/.test(norm(c.github))) handle('GitHub handle', c.github, /^([A-Za-z0-9-]+)$/);
  const site = /^(?:https?:\/\/)?(?:www\.)?([^/\s]+)(\/[^?#\s]*)?/i.exec(norm(c.website));
  if (site && site[1].includes('.')) {
    if (!GENERIC_HOST.test(site[1])) add('personal website', new RegExp(esc(site[1]), 'i'));
    else if (site[2] && site[2].length > 3) add('personal website', new RegExp(esc(site[1] + site[2].replace(/\/+$/, '')), 'i'));
  }
  // files: their names, their contents (base64 slices from the middle, where no two PDFs look alike) and their hashes
  const hashes = [], payloads = [];
  const walk = (v, where) => {
    if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${where}[${i}]`));
    else if (v && typeof v === 'object') {
      if (typeof v.base64 === 'string' && v.base64.length > 64) {
        payloads.push(where);
        if (norm(v.name).length >= 8) add(`file name (${where})`, new RegExp(esc(norm(v.name)), 'i'));
        const b = v.base64.replace(/\s+/g, ''), n = b.length;
        for (let k = 1; k <= 8; k++) { const at = Math.floor(Math.min(512, n / 4) + (n - Math.min(512, n / 4) - 64) * (k / 9)); add(`base64 of a seed file (${where})`, new RegExp(esc(b.slice(at, at + 64)))); }
        try { hashes.push({ label: `the seed file itself (${where})`, sha: crypto.createHash('sha256').update(Buffer.from(b, 'base64')).digest('hex') }); } catch (e) { /* not base64 */ }
      }
      for (const [k, x] of Object.entries(v)) if (k !== 'base64') walk(x, where ? `${where}.${k}` : k);
    }
  };
  walk(seed.profiles || {}, 'profiles');
  // long passages of what the user wrote (resume texts, transcript, essays): 60 characters from four places in each
  const passages = [];
  const texts = (v, where) => {
    if (typeof v === 'string') { if (v.length >= 200) passages.push([where, v]); }
    else if (Array.isArray(v)) v.forEach((x, i) => texts(x, `${where}[${i}]`));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) if (k !== 'base64') texts(x, `${where}.${k}`);
  };
  texts(seed.profiles || {}, 'profiles'); texts(seed.samples || [], 'samples'); texts(seed.learned || {}, 'learned');
  for (const [where, t] of passages) {
    const s = norm(t);
    for (const f of [0.1, 0.35, 0.6, 0.85]) {
      let at = Math.floor(s.length * f); const sp = s.indexOf(' ', at); if (sp > 0 && sp - at < 30) at = sp + 1;
      const piece = s.slice(at, at + 60); if (piece.length === 60 && /[a-z]{3}/i.test(piece)) add(`text from ${where.replace(/\[\d+\]/g, '[]')}`, new RegExp(piece.split(' ').map(esc).join('\\s+')));
    }
  }
  return { checks, hashes, payloads, warn };
}

// Every hit of a check in the folder: [{ file, label, at }] (the position, not the text).
export function scanFolder(dir, { checks, hashes }) {
  const hits = [];
  for (const rel of listFiles(dir)) {
    const buf = fs.readFileSync(path.join(dir, rel));
    const text = TEXT_EXT.has(path.extname(rel).toLowerCase()) ? buf.toString('utf8') : buf.toString('latin1');
    const flat = text.replace(/\s+/g, ' ');
    for (const ck of checks) {
      const m = ck.re.exec(text) || ck.re.exec(flat);
      if (m) hits.push({ file: rel, label: ck.label, at: m.index });
    }
    if (hashes && hashes.length) { const sha = crypto.createHash('sha256').update(buf).digest('hex'); for (const h of hashes) if (h.sha === sha) hits.push({ file: rel, label: h.label, at: 0 }); }
  }
  return hits;
}

// ------------------------------------------------------------------ the copy
// "// personal:begin" … "// personal:end" (also /* */ and <!-- --> comments): those lines and all between come out.
export function stripPersonal(text, rel) {
  const lines = text.split('\n'), out = []; let open = -1, blocks = 0;
  const mark = l => { const m = /^\s*(?:\/\/|\/\*|<!--|\*)\s*personal:(begin|end)\b/.exec(l); return m ? m[1] : null; };
  lines.forEach((l, i) => {
    const k = mark(l);
    if (k === 'begin') { if (open >= 0) throw new Error(`${rel}:${i + 1}: personal:begin inside another personal block (opened on line ${open + 1})`); open = i; return; }
    if (k === 'end') { if (open < 0) throw new Error(`${rel}:${i + 1}: personal:end without personal:begin`); open = -1; blocks++; return; }
    if (open < 0) out.push(l);
  });
  if (open >= 0) throw new Error(`${rel}:${open + 1}: personal:begin is never closed`);
  return { text: out.join('\n'), blocks };
}

// The seed a new user installs: the user's file with every personal part emptied, the shape kept.
export function blankSeed(seed) {
  return { version: (seed && seed.version) || 1, profiles: { common: {}, tech: {}, finance: {} }, samples: [], learned: {} };
}

function syntaxError(code, rel, isModule) {
  if (isModule) {
    const r = spawnSync(process.execPath, ['--input-type=module', '--check', '-'], { input: code, encoding: 'utf8' });
    return r.status === 0 ? '' : (r.stderr || '').split('\n').filter(l => /Error/.test(l))[0] || 'does not parse';
  }
  try { new vm.Script(code, { filename: rel }); return ''; } catch (e) { return String(e.message || e); }
}

// ------------------------------------------------------------------ build
export function build({ src = SRC, out = path.resolve(src, '..', 'dist'), log = console.log, keep = false } = {}) {
  const t0 = Date.now();
  const { manifest, files, modules, classic, errors, notes } = collect(src);
  const version = String(manifest.version || '');
  // the manifest as the Chrome Web Store reads it
  if (manifest.manifest_version !== 3) errors.push('manifest.json: manifest_version must be 3');
  if (!/^\d+(\.\d+){0,3}$/.test(version) || version.split('.').some(n => +n > 65535)) errors.push(`manifest.json: version "${version}" must be one to four numbers (0–65535) separated by dots`);
  if (!manifest.name || [...manifest.name].length > 75) errors.push('manifest.json: name is missing or longer than 75 characters');
  if (!manifest.description || [...manifest.description].length > 132) errors.push(`manifest.json: description is missing or longer than 132 characters (${[...(manifest.description || '')].length}) — the store rejects it`);
  if (manifest.update_url) errors.push('manifest.json: update_url must not be set for the Chrome Web Store');
  for (const f of files) {
    const parts = f.split('/');
    if (parts.some(p => p.startsWith('_') && !(p === '_locales' && manifest.default_locale))) errors.push(`${f}: names starting with "_" are reserved by Chrome`);
    if (parts.some(p => p.startsWith('.'))) errors.push(`${f}: hidden file`);
    if (/\.map$/i.test(f)) errors.push(`${f}: source map`);
    const size = fs.statSync(path.join(src, f)).size;
    if (size > MAX_FILE) errors.push(`${f}: ${mb(size)} — over the 5 MB limit`);
  }
  if (errors.length) return fail(errors, notes, log);

  // Built in a staging folder next to the output: only a package that passed every check becomes prism-<version>/ (an
  // earlier build of that version moves to previous/). A failed one is removed, since it may hold the very data a check
  // found, unless you ask to keep it (--keep) to look inside.
  const name = `prism-${version}`, dir = path.join(out, name), zip = path.join(out, `${name}.zip`);
  fs.mkdirSync(out, { recursive: true });
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const stage = fs.mkdtempSync(path.join(out, `${name}.building-`)), tmpZip = path.join(out, `${name}.${stamp}.zip`);
  fs.chmodSync(stage, 0o755);                                         // (a temporary folder starts private to you)
  const discard = () => {
    if (fs.existsSync(tmpZip)) fs.rmSync(tmpZip, { force: true });
    if (keep || path.dirname(stage) !== out || !path.basename(stage).startsWith(`${name}.building-`)) return stage;
    fs.rmSync(stage, { recursive: true, force: true }); return null;
  };
  let stripped = 0;
  for (const f of files) {
    const to = path.join(stage, f); fs.mkdirSync(path.dirname(to), { recursive: true });
    if (f === 'data/seed.json') { try { fs.writeFileSync(to, JSON.stringify(blankSeed(JSON.parse(fs.readFileSync(path.join(src, f), 'utf8')))) + '\n'); } catch (e) { errors.push(`data/seed.json: ${e.message}`); } continue; }
    // a "key" pins the id of an unpacked copy (the helper is registered for that id); the store gives the package its own
    if (f === 'manifest.json' && manifest.key) { const { key, ...m } = manifest; fs.writeFileSync(to, JSON.stringify(m, null, 2) + '\n'); notes.push('manifest.json: "key" left out of the package (the store gives the extension its own id)'); continue; }
    if (/\.(js|mjs|cjs|html|htm|css)$/i.test(f)) {
      let r; try { r = stripPersonal(fs.readFileSync(path.join(src, f), 'utf8'), f); } catch (e) { errors.push(e.message); continue; }
      stripped += r.blocks; fs.writeFileSync(to, r.text); continue;
    }
    fs.copyFileSync(path.join(src, f), to);
  }
  if (errors.length) return fail(errors, notes, log, discard());
  // the copy still loads: every script parses, and every file the copy refers to is in it
  for (const f of files.filter(x => /\.(js|mjs|cjs)$/i.test(x))) {
    const code = fs.readFileSync(path.join(stage, f), 'utf8'), asModule = modules.includes(f) || /\.mjs$/i.test(f);
    for (const m of asModule && !classic.includes(f) ? [true] : asModule ? [true, false] : [false]) {
      const err = syntaxError(code, f, m);
      if (err) errors.push(`${f}: does not parse as ${m ? 'a module' : 'a classic script'} in the package — ${err}`);
    }
  }
  const again = collect(stage);
  for (const e of again.errors) errors.push(`in the package: ${e}`);
  const extra = again.files.filter(f => !files.includes(f)); if (extra.length) errors.push(`in the package: unexpected files ${extra.join(', ')}`);
  // the helper's scripts run on Windows as they are: PowerShell 5.1 reads a .ps1 without a byte-order mark as ANSI and
  // cmd.exe reads a .cmd in the console's code page, so anything but plain ASCII comes out garbled there
  for (const f of files.filter(x => /\.(ps1|cmd|bat)$/i.test(x))) {
    const buf = fs.readFileSync(path.join(stage, f)), bom = /\.ps1$/i.test(f) && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf;
    const at = bom ? -1 : buf.findIndex(c => c > 0x7f);
    if (at >= 0) errors.push(`${f}: not plain ASCII (line ${buf.subarray(0, at).toString('latin1').split('\n').length}) — Windows would read it wrongly`);
  }
  // nothing from the computer it was made on: a path into someone's user folder, or a copy's extension id written in
  // (the store gives the package its own id; Settings fills the real one into the helper's installer)
  for (const rel of listFiles(stage)) {
    if (rel.startsWith('vendor/') || !TEXT_EXT.has(path.extname(rel).toLowerCase())) continue;
    const t = fs.readFileSync(path.join(stage, rel), 'utf8');
    for (const m of t.matchAll(/(?:\b[A-Za-z]:[\\/]{1,2}Users[\\/]{1,2}|(?<![\w.$~-])\/(?:home|Users)\/)([^\\/\s'"`<>%$]*)/gi)) {
      if (m[1] && !/^(you|your-?name|name|user|username|me|public|default|shared)$/i.test(m[1])) { errors.push(`${rel}: a path into someone's user folder (at character ${m.index})`); break; }
    }
    const id = /chrome-extension:\/\/[a-p]{32}/.exec(t) || (rel.startsWith('bridge/') ? /(?<![a-z])[a-p]{32}(?![a-z])/.exec(t) : null);
    if (id) errors.push(`${rel}: an extension id is written in (at character ${id.index}) — Settings fills in the real one`);
  }
  // nothing personal anywhere
  const pc = personalChecks(src);
  if (pc.error) errors.push(pc.error);
  if (pc.warn) notes.push(pc.warn);
  const hits = scanFolder(stage, pc);
  for (const h of hits) errors.push(`${h.file}: still holds personal data from data/seed.json — ${h.label} (at character ${h.at})`);
  const firstName = (() => { try { return norm(JSON.parse(fs.readFileSync(path.join(src, 'data/seed.json'), 'utf8')).profiles.common.firstName); } catch (e) { return ''; } })();
  if (firstName.length >= 4) for (const rel of listFiles(stage)) {
    if (!/\.(js|mjs|html|css|json|ps1|cmd|bat)$/i.test(rel)) continue;
    const n = (fs.readFileSync(path.join(stage, rel), 'utf8').match(new RegExp(`(?<![\\p{L}])${esc(firstName)}(?![\\p{L}])`, 'giu')) || []).length;
    if (n) notes.push(`${rel}: the bundled profile's first name, on its own, ${n}× (comments; not personal on its own)`);
  }
  if (errors.length) return fail(errors, notes, log, discard());

  // the zip: manifest.json at its root, files only
  try { execFileSync('zip', ['-q', '-r', '-X', '-9', '-D', tmpZip, '.'], { cwd: stage }); } catch (e) { return fail([`zip failed: ${e.message}`], notes, log, discard()); }
  const listed = execFileSync('unzip', ['-Z1', tmpZip], { encoding: 'utf8' }).split('\n').filter(Boolean).sort();
  const want = listFiles(stage).sort();
  if (listed.join('\n') !== want.join('\n')) return fail(['the zip does not hold exactly the package folder'], notes, log, discard());
  for (const p of [dir, zip]) if (fs.existsSync(p)) { const prev = path.join(out, 'previous'); fs.mkdirSync(prev, { recursive: true }); fs.renameSync(p, path.join(prev, `${path.basename(p, '.zip')}-${stamp}${p.endsWith('.zip') ? '.zip' : ''}`)); }
  fs.renameSync(stage, dir); fs.renameSync(tmpZip, zip);

  // size summary
  const sizes = want.map(f => [f, fs.statSync(path.join(dir, f)).size]);
  const total = sizes.reduce((a, [, s]) => a + s, 0), zipSize = fs.statSync(zip).size;
  const byDir = {}; for (const [f, s] of sizes) { const d = f.includes('/') ? f.split('/')[0] + '/' : f; byDir[d] = (byDir[d] || 0) + s; }
  log(`Prism ${version} — store package`);
  log(`  ${dir}`);
  log(`  ${zip}`);
  log(`  ${want.length} files, ${mb(total)} unpacked, ${mb(zipSize)} zipped (${pc.checks.length} personal-data checks, ${pc.payloads ? pc.payloads.length : 0} seed files: none found; ${stripped} personal block${stripped === 1 ? '' : 's'} removed)`);
  // what the install dialog will ask for: each one needs its reason in docs/store-listing.md
  const opt = manifest.optional_permissions || [];
  log(`  permissions: ${(manifest.permissions || []).join(', ')}${opt.length ? ` · optional: ${opt.join(', ')}` : ''} · hosts: ${(manifest.host_permissions || []).join(', ')}`);
  log('  by folder:');
  for (const [d, s] of Object.entries(byDir).sort((a, b) => b[1] - a[1])) log(`    ${d.padEnd(16)} ${mb(s).padStart(9)}`);
  log('  largest files:');
  for (const [f, s] of sizes.sort((a, b) => b[1] - a[1]).slice(0, 6)) log(`    ${f.padEnd(28)} ${mb(s).padStart(9)}`);
  for (const n of notes) log('  note: ' + n);
  log(`  done in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  return { ok: true, version, dir, zip, files: want, total, zipSize, notes };
}

function mb(n) { return n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(2)} MB` : `${(n / 1024).toFixed(1)} KB`; }
function fail(errors, notes, log, dir) {
  log('BUILD FAILED');
  for (const e of [...new Set(errors)]) log('  ✗ ' + e);
  for (const n of notes) log('  note: ' + n);
  if (dir) log(`  (the unfinished package is kept in ${dir}; it was not zipped)`);
  return { ok: false, errors: [...new Set(errors)], notes, dir };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const i = process.argv.indexOf('--out'), out = i > 0 && process.argv[i + 1] ? process.argv[i + 1] : process.env.PRISM_DIST;
  const r = build({ ...(out ? { out: path.resolve(out) } : {}), keep: process.argv.includes('--keep') });
  process.exit(r.ok ? 0 : 1);
}
