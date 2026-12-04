// The Firefox and Safari manifests made from the Chrome one (tools/targets.mjs).
// Run: node test/unit/targets.test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { manifestFor, TARGETS, GECKO_ID } from '../../tools/targets.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const chrome = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
const before = JSON.stringify(chrome);
let failed = 0;
const check = (ok, name, got) => { console.log(ok ? '  ✓' : '  ✗', name); if (!ok) { failed++; if (got !== undefined) console.log('      got:', JSON.stringify(got).slice(0, 300)); } };

const ff = manifestFor('firefox', chrome), sf = manifestFor('safari', chrome);
check(TARGETS.join() === 'firefox,safari', 'two targets: firefox and safari', TARGETS);
check(JSON.stringify(chrome) === before, 'the Chrome manifest is not changed');
check(ff.manifest_version === 3 && ff.version === chrome.version && ff.name === chrome.name, 'Firefox: same name, version and manifest version');
check(!ff.background.service_worker && Array.isArray(ff.background.scripts) && ff.background.scripts[0] === chrome.background.service_worker && ff.background.type === 'module', 'Firefox: the background is a module script (an event page), not a service worker', ff.background);
check(ff.options_ui && ff.options_ui.page === chrome.options_page && ff.options_ui.open_in_tab === true && !ff.options_page, 'Firefox: options_ui in a tab takes the place of options_page', ff.options_ui);
check(ff.browser_specific_settings.gecko.id === GECKO_ID && /^\d+\.\d+$/.test(ff.browser_specific_settings.gecko.strict_min_version) && !!ff.browser_specific_settings.gecko_android.strict_min_version, 'Firefox: an add-on id and a minimum version for desktop and Android', ff.browser_specific_settings);
check(!ff.permissions.includes('tabGroups') && ff.permissions.includes('storage') && ff.permissions.includes('scripting') && ff.permissions.includes('notifications'), 'Firefox: tabGroups is left out, the rest stays', ff.permissions);
check(!('minimum_chrome_version' in ff) && !('minimum_chrome_version' in sf), 'no minimum_chrome_version outside Chrome');
check(sf.background.service_worker === chrome.background.service_worker && sf.background.type === chrome.background.type, 'Safari: the service worker stays', sf.background);
check(!sf.permissions.includes('tabGroups') && !sf.permissions.includes('notifications') && sf.permissions.includes('storage'), 'Safari: tabGroups and notifications are left out', sf.permissions);
check(!sf.optional_permissions, 'Safari: no optional native messaging (it talks to the containing app only)', sf.optional_permissions);
check(JSON.stringify(ff.content_scripts) === JSON.stringify(chrome.content_scripts) && JSON.stringify(sf.content_scripts) === JSON.stringify(chrome.content_scripts), 'the content scripts are the same everywhere');
check(JSON.stringify(ff.host_permissions) === JSON.stringify(chrome.host_permissions), 'host permissions are the same');
let threw = false; try { manifestFor('opera', chrome); } catch (e) { threw = /unknown target/.test(e.message); }
check(threw, 'an unknown target is an error');
// every API a target lacks is checked for in the background script before it is used
const bg = fs.readFileSync(path.join(root, 'background.js'), 'utf8');
for (const api of ['tabGroups', 'notifications', 'commands', 'declarativeNetRequest']) {
  const uses = bg.split('\n').filter(l => new RegExp(`chrome\\.${api}\\.`).test(l) && !/^\s*\/\//.test(l));
  const guarded = new RegExp(`(!|if \\(|&& )chrome\\.${api}\\b(?!\\.)`).test(bg);
  check(uses.length === 0 || guarded, `background.js checks for chrome.${api} before using it (${uses.length} use${uses.length === 1 ? '' : 's'})`);
}
console.log(failed ? `\n${failed} FAILED` : '\nALL PASSED');
process.exit(failed ? 1 : 0);
