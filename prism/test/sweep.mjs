/* Console-error sweep: every extension page and section, plus the on-page card on each fixture, with a fresh profile.
   Fails on any page error, console error or worker error. Run: node test/sweep.mjs */
import { createRequire } from 'node:module';
import { EXT } from './ext.mjs';
const { chromium } = await import('./pw.mjs');
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import http from 'node:http';
const PORT = Number(process.env.AP_PORT) || 8766;   // AP_PORT=… to run two suites at once
const root = path.resolve(new URL('..', import.meta.url).pathname);
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'ap-sweep-'));
const srv = http.createServer((req, res) => { const f = path.join(root, 'test', decodeURIComponent(req.url.split('?')[0]).replace(/^\//, '') || 'form.html'); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.setHeader('content-type', f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : 'application/octet-stream'); res.end(fs.readFileSync(f)); }).listen(PORT);
const ctx = await chromium.launchPersistentContext(userData, { headless: true, channel: 'chromium', args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-first-run'], viewport: { width: 1200, height: 800 } });
let sw = ctx.serviceWorkers()[0]; if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
const extId = new URL(sw.url()).host;
const errors = [];
sw.on('console', m => { if (m.type() === 'error') errors.push(['worker', m.text()]); });
sw.on('pageerror', e => errors.push(['worker', String(e)]));
await new Promise(r => setTimeout(r, 1200));
for (const p of ctx.pages()) if (p.url().includes('options.html')) await p.close();
const IGN = /favicon|net::ERR_|Failed to load resource|ollama|localhost:11434|api\.anthropic|raw\.githubusercontent/i;
async function visit(url, label, act) {
  const pg = await ctx.newPage();
  const lib = /^card:libs\//.test(label);          // a component library's own CDN asset fetch (UI5's i18n) is not ours
  pg.on('console', m => { if (m.type() === 'error' && !IGN.test(m.text()) && !(lib && /Failed to fetch/i.test(m.text()))) errors.push([label, m.text().slice(0, 300)]); });
  pg.on('pageerror', e => errors.push([label, String(e).slice(0, 300)]));
  try { await pg.goto(url, { waitUntil: 'load' }); await new Promise(r => setTimeout(r, 900)); if (act) await act(pg); } catch (e) { errors.push([label, 'nav: ' + String(e).slice(0, 200)]); }
  await pg.close();
}
const pages = [
  ['popup', `chrome-extension://${extId}/popup/popup.html`, async pg => { for (const t of ['essays', 'learned', 'fill']) { await pg.click(`.tab[data-tab="${t}"]`); await new Promise(r => setTimeout(r, 250)); } await pg.click('.mode-btn[data-mode="finance"]'); await new Promise(r => setTimeout(r, 300)); }],
  ...['claude', 'autopilot', 'profile', 'resumes', 'samples', 'standard', 'learned', 'backup', 'data', 'privacy'].map(h => [`options#${h}`, `chrome-extension://${extId}/options/options.html#${h}`]),
  ...['applications', 'jobs', 'docs', 'brain', 'alerts', 'settings'].map(h => [`tracker#${h}`, `chrome-extension://${extId}/tracker/tracker.html#${h}`]),
  ['tracker board', `chrome-extension://${extId}/tracker/tracker.html#applications`, async pg => { const b = await pg.$('#viewBoard, [data-view="board"], button:has-text("Board")'); if (b) { await b.click(); await new Promise(r => setTimeout(r, 400)); } }]
];
for (const [label, url, act] of pages) await visit(url, label, act);
for (const f of fs.readdirSync(path.join(root, 'test')).filter(x => x.endsWith('.html'))) await visit(`http://localhost:${PORT}/${f}`, 'card:' + f, async pg => { await new Promise(r => setTimeout(r, 1500)); });
for (const f of fs.readdirSync(path.join(root, 'test', 'libs')).filter(x => x.endsWith('.html'))) await visit(`http://localhost:${PORT}/libs/${f}`, 'card:libs/' + f, async pg => { await new Promise(r => setTimeout(r, 1500)); });
await ctx.close(); srv.close(); fs.rmSync(userData, { recursive: true, force: true });
if (errors.length) { console.log('ERRORS:'); for (const [l, e] of errors) console.log(' ', l, '—', e); process.exit(1); }
console.log(`SWEEP CLEAN — ${pages.length} extension pages + fixtures, no console or page errors`);
