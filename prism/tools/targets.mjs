/* Packages for other browsers, made from the Chrome package (tools/build.mjs). Only manifest.json differs.
     node tools/targets.mjs [--from <unpacked Chrome package>] [--out <folder>]
   → <out>/prism-<version>-firefox/   Firefox on desktop and on Android (load with web-ext, publish on addons.mozilla.org)
     <out>/prism-<version>-safari/    the folder Apple's packager takes: xcrun safari-web-extension-packager <folder>
   Without --from it builds the Chrome package first. These two targets are EXPERIMENTAL: the manifests are written
   and checked here, but the extension has only been run and tested in Chromium. See README → "Phones and other
   browsers" for what each browser lacks and how to try it. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// What each browser cannot use. The code already checks for every one of these before calling it (chrome.tabGroups,
// chrome.notifications, chrome.commands, chrome.declarativeNetRequest, native messaging), so leaving the permission out
// only removes a warning at install time.
const DROP = {
  firefox: { permissions: ['tabGroups'], optional_permissions: [] },
  safari: { permissions: ['tabGroups', 'notifications'], optional_permissions: ['nativeMessaging'] },
};
export const TARGETS = Object.keys(DROP);
export const GECKO_ID = '{6d2f3c0a-8b1e-4c57-9a43-5f2e7d1b90c4}';
const FIREFOX_MIN = '128.0';

// The manifest for one browser, from the Chrome one. Nothing in the input object is changed.
export function manifestFor(target, chromeManifest) {
  if (!DROP[target]) throw new Error(`unknown target "${target}" (one of: ${TARGETS.join(', ')})`);
  const m = JSON.parse(JSON.stringify(chromeManifest));
  delete m.minimum_chrome_version;
  for (const key of ['permissions', 'optional_permissions']) {
    if (!Array.isArray(m[key])) continue;
    m[key] = m[key].filter(p => !DROP[target][key].includes(p));
    if (!m[key].length) delete m[key];
  }
  const worker = m.background && m.background.service_worker;
  if (target === 'firefox') {
    // Firefox runs the background as an event page, not a service worker; the same file works as a module script
    if (worker) m.background = { scripts: [worker], ...(m.background.type ? { type: m.background.type } : {}) };
    if (m.options_page) { m.options_ui = { page: m.options_page, open_in_tab: true }; delete m.options_page; }
    m.browser_specific_settings = { gecko: { id: GECKO_ID, strict_min_version: FIREFOX_MIN }, gecko_android: { strict_min_version: FIREFOX_MIN } };
  }
  if (target === 'safari') {
    // Safari keeps the service worker; its settings page opens from Safari's own extension settings
    if (m.options_page && !m.options_ui) m.options_ui = { page: m.options_page, open_in_tab: true };
  }
  return m;
}

export function writeTarget(target, from, outRoot) {
  const manifest = JSON.parse(fs.readFileSync(path.join(from, 'manifest.json'), 'utf8'));
  const dir = path.join(outRoot, `prism-${manifest.version}-${target}`);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.cpSync(from, dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifestFor(target, manifest), null, 2) + '\n');
  return dir;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const opt = (name, dflt) => { const i = args.indexOf(name); return i >= 0 && args[i + 1] ? args[i + 1] : dflt; };
  const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const out = path.resolve(opt('--out', path.join(src, '..', 'dist')));
  let from = opt('--from', '');
  if (!from) {
    const { build } = await import('./build.mjs');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-targets-'));
    const r = build({ src, out: tmp, log: () => {} });
    if (!r || r.ok === false || !r.dir) { console.error('The Chrome package did not build: run node tools/build.mjs to see why.'); process.exit(1); }
    from = r.dir;
  }
  fs.mkdirSync(out, { recursive: true });
  for (const t of TARGETS) console.log(`${t.padEnd(8)} ${writeTarget(t, path.resolve(from), out)}`);
  console.log('Experimental: run and tested in Chromium only. README → "Phones and other browsers" says how to try each one.');
}
