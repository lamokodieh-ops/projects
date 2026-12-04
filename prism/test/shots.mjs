/* Screenshots of the popup (fill, import review, essays) and options in the glass UI.
   Run: node test/shots.mjs   (AP_PORT=… picks the port; default 8766) */
import { createRequire } from 'node:module';
import { EXT } from './ext.mjs';
const { chromium } = await import('./pw.mjs');
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
const root = path.resolve(new URL('..', import.meta.url).pathname);
const outDir = path.join(root, 'test', 'out');
const server = http.createServer((req, res) => { const f = path.join(root, 'test', req.url === '/' ? 'form.html' : req.url); if (!fs.existsSync(f)) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': 'text/html' }); res.end(fs.readFileSync(f)); });
const PORT = Number(process.env.AP_PORT) || 8766;   // AP_PORT=… so two suites can run at once
await new Promise(r => server.listen(PORT, r));
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'ap-shots-'));
const ctx = await chromium.launchPersistentContext(userData, { headless: true, channel: 'chromium', args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 400, height: 600 }, deviceScaleFactor: 2 });
let sw = ctx.serviceWorkers()[0]; if (!sw) sw = await ctx.waitForEvent('serviceworker');
const extId = new URL(sw.url()).host; await new Promise(r => setTimeout(r, 800));
for (const p of ctx.pages()) if (p.url().includes('options.html')) await p.close();
const form = await ctx.newPage(); await form.goto(`http://localhost:${PORT}/`); await form.bringToFront(); await new Promise(r => setTimeout(r, 400));
// pre-fill a couple of fields so the import review has content
await form.evaluate(() => { document.getElementById('gpa').value = '3.7 - 3.89'; document.getElementById('dept').value = 'Quantitative Trading'; document.getElementById('first_name').value = 'Jordan'; document.getElementById('race').value = 'Black or of African descent'; });
const popup = await ctx.newPage(); await popup.goto(`chrome-extension://${extId}/popup/popup.html`); await popup.waitForSelector('#scanBtn'); await new Promise(r => setTimeout(r, 500));
await popup.click('.mode-btn[data-mode="finance"]');
await popup.screenshot({ path: path.join(outDir, 'glass-popup-home.png') });
await popup.click('#importBtn'); await popup.waitForSelector('#importPanel .card', { timeout: 15000 }); await new Promise(r => setTimeout(r, 300));
await popup.screenshot({ path: path.join(outDir, 'glass-popup-import.png') });
await popup.evaluate(() => { document.querySelector('#importPanel .ghost').click(); });
await popup.click('#scanBtn'); await popup.waitForFunction(() => /Filled \d+/.test(document.querySelector('#status').textContent), null, { timeout: 30000 }); await new Promise(r => setTimeout(r, 400));
await popup.screenshot({ path: path.join(outDir, 'glass-popup-fill.png') });
await popup.click('.tab[data-tab="essays"]'); await new Promise(r => setTimeout(r, 300));
await popup.screenshot({ path: path.join(outDir, 'glass-popup-essays.png') });
await popup.click('.mode-btn[data-mode="tech"]'); await popup.click('.tab[data-tab="learned"]'); await new Promise(r => setTimeout(r, 300));
await popup.screenshot({ path: path.join(outDir, 'glass-popup-learned.png') });
const opts = await ctx.newPage(); await opts.setViewportSize({ width: 1280, height: 860 });
await opts.goto(`chrome-extension://${extId}/options/options.html#profile`); await opts.waitForSelector('#profileForm .card'); await new Promise(r => setTimeout(r, 400));
await opts.screenshot({ path: path.join(outDir, 'glass-options-profile.png') });
await opts.goto(`chrome-extension://${extId}/options/options.html#resumes`); await opts.waitForSelector('.mode-card .file-box'); await new Promise(r => setTimeout(r, 400));
await opts.screenshot({ path: path.join(outDir, 'glass-options-resumes.png') });
await ctx.close(); server.close(); fs.rmSync(userData, { recursive: true, force: true }); console.log('shots done');
