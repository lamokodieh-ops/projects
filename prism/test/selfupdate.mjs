/* A newer Prism copied into its folder: the card says so.
   The extension is copied to a temporary folder and loaded from there; its manifest is then given a higher version on
   disk (what an update does). A job page opened after that shows "Prism 99.0.0 is installed but not running yet" and
   where to reload it; the running version stays as it was. With no newer version on disk there is no notice.
   Run: node test/selfupdate.mjs   (AP_PORT=… picks the port; default 8853) */
import { createRequire } from 'node:module';
const { chromium } = await import('./pw.mjs');
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
const PORT = Number(process.env.AP_PORT) || 8853;

const root = path.resolve(new URL('..', import.meta.url).pathname);
const server = http.createServer((req, res) => {
  const f = path.join(root, 'test', req.url.split('?')[0]);
  if (!fs.existsSync(f)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': 'text/html' }); res.end(fs.readFileSync(f));
});
await new Promise(r => server.listen(PORT, r));
const fails = [];
const check = (cond, msg, extra) => { if (cond) console.log('  ✓', msg); else { console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 500) : ''); fails.push(msg); } };
const pause = ms => new Promise(r => setTimeout(r, ms));

// the extension as installed: a copy we can "update" (no tests, tools or docs — they are not part of what runs)
const ext = fs.mkdtempSync(path.join(os.tmpdir(), 'ap-selfupdate-ext-'));
fs.cpSync(root, ext, { recursive: true, filter: src => { const rel = path.relative(root, src); return !/^(test|tools|docs|node_modules)(\/|$)/.test(rel); } });
const manifestPath = path.join(ext, 'manifest.json');
const was = JSON.parse(fs.readFileSync(manifestPath, 'utf8')).version;

const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'ap-selfupdate-'));
const ctx = await chromium.launchPersistentContext(userData, { headless: true, channel: 'chromium', args: ['--enable-unsafe-extension-debugging', '--no-first-run'], ignoreDefaultArgs: ['--disable-extensions'], viewport: { width: 1200, height: 900 } });
const cdp = await ctx.browser().newBrowserCDPSession();
await cdp.send('Extensions.loadUnpacked', { path: ext });
await pause(2000);
const within = (pr, ms) => Promise.race([pr, new Promise(res => setTimeout(() => res(undefined), ms))]);
// (after a reload the old worker object can hang instead of failing: every question to a worker has a time limit, and
// the newest worker is asked first)
const workerNow = async () => { for (let i = 0; i < 60; i++) { for (const w of ctx.serviceWorkers().filter(x => /^chrome-extension:/.test(x.url()) && /background/.test(x.url())).reverse()) { const ok = await within(w.evaluate(() => 1).catch(() => undefined), 1500); if (ok === 1) return w; } await pause(250); } return null; };
const version = async () => { const w = await workerNow(); return w ? (await within(w.evaluate(() => chrome.runtime.getManifest().version).catch(() => ''), 1500)) || '' : ''; };
const waitCard = pg => pg.waitForFunction(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot && h.shadowRoot.querySelector('.go'); }, null, { timeout: 15000 }).then(() => true).catch(() => false);
const cards = pg => pg.evaluate(() => [...document.querySelectorAll('[data-applypilot-ui]')].filter(h => h.shadowRoot && h.shadowRoot.querySelector('.wrap')).length);
const notice = pg => pg.evaluate(() => { const h = [...document.querySelectorAll('[data-applypilot-ui]')].find(x => x.shadowRoot && x.shadowRoot.querySelector('.wrap')); const n = h && h.shadowRoot.querySelector('.note.upd'); return n ? n.innerText.replace(/\s+/g, ' ').trim() : ''; });

console.log('— a newer version in the folder');
let pg = await ctx.newPage(); await pg.goto(`http://localhost:${PORT}/form.html`);
check(await waitCard(pg), 'the card is there');
await pause(1200);
check(await notice(pg) === '', `no notice while the folder holds the running version (${was})`, await notice(pg));
// the update: the files in the folder change (here, only the version)
const m = JSON.parse(fs.readFileSync(manifestPath, 'utf8')); m.version = '99.0.0'; fs.writeFileSync(manifestPath, JSON.stringify(m, null, 2));
await pg.close(); pg = await ctx.newPage(); await pg.goto(`http://localhost:${PORT}/form.html`);
check(await waitCard(pg), 'a job page opened after the update: the card is there');
await pg.waitForFunction(() => { const h = [...document.querySelectorAll('[data-applypilot-ui]')].find(x => x.shadowRoot && x.shadowRoot.querySelector('.wrap')); return h && h.shadowRoot.querySelector('.note.upd'); }, null, { timeout: 8000 }).catch(() => {});
const said = await notice(pg);
check(/Prism 99\.0\.0 is installed but not running yet/.test(said) && /chrome:\/\/extensions/.test(said), 'the card says "Prism 99.0.0 is installed but not running yet" and where to reload it', said);
check(await version() === was, `…and the old version (${was}) keeps running until you reload it (Prism never reloads itself)`, await version());
await ctx.close(); server.close();
for (const d of [userData, ext]) { try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) { /* ignore */ } }
if (fails.length) { console.log(`\n${fails.length} FAILED`); process.exit(1); }
console.log('\nALL SELF-UPDATE CHECKS PASSED');
process.exit(0);
