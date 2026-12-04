/* Limits a question sets on its own answers (2.30): "Select 1-3 from below" never gets more than three ticks, whatever
   the source of the answer (the rules, your memory, or the AI mapping, which ticked all five offices of a Palantir form).
   Fictional page: test/limits.html.   AP_PORT=… node test/limits.mjs */
import { createRequire } from 'node:module'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import http from 'node:http';
import { EXT } from './ext.mjs';
const require = createRequire(import.meta.url); const { chromium } = await import('./pw.mjs');
const root = path.resolve(new URL('..', import.meta.url).pathname), PORT = Number(process.env.AP_PORT) || 8791;
const server = http.createServer((req, res) => { let b; try { b = fs.readFileSync(path.join(root, 'test', decodeURIComponent(req.url.split('?')[0]))); } catch { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': 'text/html' }); res.end(b); });
await new Promise(r => server.listen(PORT, r));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ap-limits-'));
const ctx = await chromium.launchPersistentContext(dir, { headless: true, channel: 'chromium', args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-first-run', '--proxy-server=127.0.0.1:9'] });
const fails = [], check = (ok, msg, extra) => { console.log(ok ? '  ✓' : '  ✗', msg, ok || extra === undefined ? '' : JSON.stringify(extra)); if (!ok) fails.push(msg); };
try {
  let sw = ctx.serviceWorkers()[0]; if (!sw) sw = await ctx.waitForEvent('serviceworker'); await new Promise(r => setTimeout(r, 1200));
  for (const p of ctx.pages()) if (p.url().includes('options.html')) await p.close();
  const pg = await ctx.newPage(); await pg.goto(`http://localhost:${PORT}/limits.html`); await new Promise(r => setTimeout(r, 2500));
  const tabId = await sw.evaluate(async u => ((await chrome.tabs.query({})).find(t => t.url === u) || {}).id, pg.url());
  const yesToAll = () => sw.evaluate(async tabId => { const [s] = await chrome.scripting.executeScript({ target: { tabId }, func: async () => { const f = await window.__applyPilot.scan(); const boxes = (f.fields || f).filter(x => x.kind === 'checkbox'); return window.__applyPilot.fillValues(boxes.map(b => ({ id: b.id, value: 'yes' })), {}); } }); return s.result; }, tabId);
  let res = await yesToAll();
  let got = await pg.evaluate(() => window.__read());
  check(got.offices.length === 3 && got.offices[0] === 'New York, NY', '"Select 1-3": an answer of yes to all five offices ticks three, the first ones', got.offices);
  check(res.filter(r => /allows 3/.test(r.display || '')).length === 2, '…and the other two say why they were left', res.map(r => r.display));
  res = await yesToAll();
  got = await pg.evaluate(() => window.__read());
  check(got.offices.length === 3, 'a second fill adds nothing', got.offices);
  await pg.evaluate(() => { for (const c of document.querySelectorAll('input[type=checkbox]')) if (c.checked !== (c.value === 'Seattle, WA')) c.click(); });   // you tick Seattle alone
  await yesToAll();
  got = await pg.evaluate(() => window.__read());
  check(got.offices.length === 3 && got.offices.includes('Seattle, WA') && got.offices.includes('New York, NY'), 'with Seattle ticked by you, two more at most (yours stays)', got.offices);
} catch (e) { check(false, 'the suite crashed: ' + (e && e.message)); }
finally { await ctx.close().catch(() => {}); server.close(); fs.rmSync(dir, { recursive: true, force: true }); }
console.log(fails.length ? `\n${fails.length} FAILED` : '\nALL LIMIT CHECKS PASSED');
process.exit(fails.length ? 1 : 0);
