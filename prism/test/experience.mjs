/* A work-history section whose blocks are numbered in their field names, not in a heading.
   test/named_blocks.html is built like one firm's own application form: "Employment History" with
   employment.0.title · employment.0.company · employment.0.from · employment.0.to, a Description box that has no name,
   and an "Add Experience" button that adds employment.1.… Prism had no "Work Experience 1" heading to go by and left
   the whole section empty.
   Run: node test/experience.mjs   (AP_PORT=… picks the port; default 8849) */
import { createRequire } from 'node:module';
import { EXT } from './ext.mjs';
const { chromium } = await import('./pw.mjs');
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
const PORT = Number(process.env.AP_PORT) || 8849;
const root = path.resolve(new URL('..', import.meta.url).pathname);
const server = http.createServer((req, res) => {
  const f = path.join(root, 'test', decodeURIComponent(req.url.split('?')[0]));
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('nope'); return; }
  res.writeHead(200, { 'content-type': 'text/html' }); res.end(fs.readFileSync(f));
});
await new Promise(r => server.listen(PORT, r));
const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'ap-exp-')), { headless: true, channel: 'chromium', args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-first-run'], viewport: { width: 1200, height: 900 } });
let sw = ctx.serviceWorkers()[0]; if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
await new Promise(r => setTimeout(r, 900));
for (const p of ctx.pages()) if (p.url().includes('options.html')) await p.close();
await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ learned: {}, settings: { ...settings, aiMapping: false, connection: 'claudeai', apiKey: '', mode: 'finance' } }); });
const P = await sw.evaluate(async () => { const { profiles } = await chrome.storage.local.get('profiles'); return { ...profiles.common, ...profiles.finance }; });
const exps = (P.experiences || []).filter(e => e && (e.company || e.title));

const fails = [];
const check = (cond, msg, extra) => { if (cond) console.log('  ✓', msg); else { console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 900) : ''); fails.push(msg); } };
const fill = async pg => {
  await pg.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go').click());
  await pg.waitForFunction(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go.busy, .go[disabled]'), null, { timeout: 5000 }).catch(() => {});
  await pg.waitForFunction(() => { const g = document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go'); return g && !g.disabled && !g.classList.contains('busy'); }, null, { timeout: 150000 }).catch(() => {});
  await new Promise(r => setTimeout(r, 700));
  return pg.evaluate(() => window.__read());
};
const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const iso = s => { const m = String(s || '').match(/([A-Za-z]{3})[a-z]*\.?\s+(\d{4})/); return m ? `${m[2]}-${String(MON[m[1].toLowerCase()]).padStart(2, '0')}-01` : ''; };
const now = new Date(), current = e => { const m = String(e.end || '').match(/([A-Za-z]{3})[a-z]*\.?\s+(\d{4})/); return !m || +m[2] > now.getFullYear() || (+m[2] === now.getFullYear() && MON[m[1].toLowerCase()] >= now.getMonth() + 1); };

console.log(`profile: ${exps.length} experiences — ${exps.map(e => e.company).join(' · ')}`);
const pg = await ctx.newPage(); await pg.goto(`http://localhost:${PORT}/named_blocks.html`); await pg.bringToFront();
await pg.waitForFunction(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot && h.shadowRoot.querySelector('.go'); }, null, { timeout: 15000 });
const v = await fill(pg);
check(v.first === P.firstName && v.email === P.email, 'the personal details are filled', [v.first, v.email]);
check(v.jobs.length === exps.length && v.adds === exps.length - 1, `"Add Experience" was pressed until there is a block for each of your ${exps.length} experiences`, { blocks: v.jobs.length, adds: v.adds });
check(v.jobs.every((j, i) => exps[i] && j.title === exps[i].title && j.company === exps[i].company), 'every block has its job title and company, in your order', v.jobs.map(j => `${j.title} @ ${j.company}`));
check(v.jobs.every((j, i) => exps[i] && j.from === iso(exps[i].start)), 'every "From" date is that job\'s start', v.jobs.map((j, i) => `${j.from} / ${exps[i] && exps[i].start}`));
check(v.jobs.every((j, i) => exps[i] && (current(exps[i]) ? j.to === '' : j.to === iso(exps[i].end))), '"To" is the end date — and left empty for a job you still hold ("Leave empty if currently employed")', v.jobs.map((j, i) => `${j.to || '(empty)'} / ${exps[i] && exps[i].end}`));
check(v.jobs.every((j, i) => exps[i] && j.description.length > 20 && j.description.replace(/\s+/g, ' ').includes(String(exps[i].description || '').split('\n')[0].replace(/^[\s•*-]+/, '').replace(/\s+/g, ' ').slice(0, 40))), 'the Description box (it has no name of its own) gets that job\'s description', v.jobs.map(j => j.description.slice(0, 50)));
check(v.school && /harvard/i.test(v.school) && v.gpa && v.eduTo, 'the education fields beside it are still filled', [v.school, v.gpa, v.eduFrom, v.eduTo]);
check(v.submits === 0, '"Submit Application" was not pressed', v.submits);
const v2 = await fill(pg);
check(v2.jobs.length === v.jobs.length && v2.adds === v.adds && JSON.stringify(v2.jobs) === JSON.stringify(v.jobs), 'filling again adds no block and changes nothing', { blocks: v2.jobs.length, adds: v2.adds });
await pg.close();

await ctx.close(); server.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nALL EXPERIENCE BLOCK CHECKS PASSED');
process.exit(fails.length ? 1 : 0);
