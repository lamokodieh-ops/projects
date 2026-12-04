/* Work authorization and sponsorship on a real page — the answers that must not be wrong.
   test/authorization.html: a New York posting. The same two facts (authorized to work in the U.S.; will need
   sponsorship — an F-1 student) asked directly, the other way round ("can you work WITHOUT sponsorship?"), with
   written-out options, as a list of statuses, as tick boxes, and about another country.
   test/authorization_uk.html: a London posting, where "are you legally authorized to work in the country in which this
   job is located?" is about the United Kingdom.
   Run: node test/authorization.mjs   (AP_PORT=… picks the port; default 8847) */
import { createRequire } from 'node:module';
import { EXT } from './ext.mjs';
const { chromium } = await import('./pw.mjs');
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
const PORT = Number(process.env.AP_PORT) || 8847;

const root = path.resolve(new URL('..', import.meta.url).pathname);
const server = http.createServer((req, res) => {
  const f = path.join(root, 'test', decodeURIComponent(req.url.split('?')[0]));
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('nope'); return; }
  res.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html' : 'application/octet-stream' });
  res.end(fs.readFileSync(f));
});
await new Promise(r => server.listen(PORT, r));

const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'ap-auth-')), {
  headless: true, channel: 'chromium',
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-first-run'],
  viewport: { width: 1200, height: 900 }
});
let sw = ctx.serviceWorkers()[0];
if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
await new Promise(r => setTimeout(r, 900));
for (const p of ctx.pages()) if (p.url().includes('options.html')) await p.close();
await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, aiMapping: false, connection: 'claudeai', apiKey: '', mode: 'finance' } }); });
const P = await sw.evaluate(async () => { const { profiles } = await chrome.storage.local.get('profiles'); return { ...profiles.common, ...profiles.finance }; });

const fails = [];
const check = (cond, msg, extra) => { if (cond) console.log('  ✓', msg); else { console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 700) : ''); fails.push(msg); } };
async function fillPage(url) {
  await sw.evaluate(async () => { await chrome.storage.local.set({ learned: {} }); });
  const pg = await ctx.newPage(); await pg.goto(`http://localhost:${PORT}/${url}`); await pg.bringToFront();
  await pg.waitForFunction(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot && h.shadowRoot.querySelector('.go'); }, null, { timeout: 15000 });
  await pg.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go').click());
  await pg.waitForFunction(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go.busy, .go[disabled]'), null, { timeout: 5000 }).catch(() => {});
  await pg.waitForFunction(() => { const g = document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go'); return g && !g.disabled && !g.classList.contains('busy'); }, null, { timeout: 120000 }).catch(() => {});
  await new Promise(r => setTimeout(r, 700));
  const tabId = await sw.evaluate(async u => ((await chrome.tabs.query({})).find(t => (t.url || '').includes(u)) || {}).id, url);
  const rows = await sw.evaluate(async id => { const k = 'tab:' + id; const d = await chrome.storage.session.get(k); return (((d[k] || {}).report || {}).fields || []).map(f => ({ label: String(f.label || ''), status: f.status, key: f.key || '', source: f.source || '', value: String(f.value || ''), confirm: !!f.confirm, note: String(f.note || '') })); }, tabId);
  return { pg, v: await pg.evaluate(() => window.__read()), rows, row: re => rows.find(r => re.test(r.label)) || {} };
}

console.log(`profile: authorized to work in the US = ${P.workAuthorized}, needs sponsorship = ${P.needSponsorship}, visa = ${P.visaType}, citizen of ${P.citizenshipCountry}`);
check(/^y/i.test(P.workAuthorized) && /^y/i.test(P.needSponsorship) && /f-?1/i.test(P.visaType), 'the test profile is an F-1 student: authorized to work, will need sponsorship');

console.log('— a New York posting (test/authorization.html)');
{
  const { pg, v, rows, row } = await fillPage('authorization.html');
  check(v.fn === P.firstName && v.em === P.email, 'the form is filled', [v.fn, v.em]);
  check(v.a1 === 'Yes', '"Are you legally authorized to work in the United States?" → Yes', v.a1);
  check(v.a2 === 'Yes', '"Will you now or in the future require sponsorship…?" → Yes', v.a2);
  check(v.a3 === 'No', '"Are you authorized to work in the United States WITHOUT sponsorship?" → No', v.a3);
  check(v.a4 === 'No', '"Can you work in the US without visa sponsorship, now and in the future?" → No (it was Yes)', v.a4);
  check(v.a5 === 'I require sponsorship', '"I do not require sponsorship | I require sponsorship | Not sure" → "I require sponsorship" (it was the first)', v.a5);
  check(v.a6 === 'I do not require sponsorship right now, but will in the future', 'three written-out radios → "not right now, but will in the future"', v.a6);
  check(v.a7 === 'Yes, in the future', '"Yes, now | Yes, in the future | No" → "Yes, in the future" (it was "Yes, now")', v.a7);
  check(v.a8 === 'F-1 Student (CPT/OPT)', '"Work authorization status" → the option that names your visa', v.a8);
  check(v.a9 === 'Visa Holder', '"Citizenship status: U.S. Citizen | Permanent Resident | Visa Holder | Other" → Visa Holder', v.a9);
  check(v.a10 === false, 'the tick box "I confirm that I do not require visa sponsorship…" is not ticked (it was)', v.a10);
  check(v.a11 === true, '…while "I am legally authorized to work in the United States" is', v.a11);
  check(v.a12 === 'No', '"Do you have unrestricted work authorization…?" → No', v.a12);
  check(v.a13 === 'No', '"Are you legally authorized to work in the United Kingdom?" → No (it was Yes)', v.a13);
  { const r = row(/United Kingdom/); check(r.key === 'auth_other_country' && r.source === 'standard' && r.confirm && /other than the United States/.test(r.note), '…a default flagged for you to check, with the reason', r); }
  check(v.a14 === 'Yes, I hold a visa', '"Yes, I am a U.S. citizen | Yes, I hold a visa | No" → "Yes, I hold a visa" (it was "Yes, I am a U.S. citizen")', v.a14);
  check(v.a15 === 'Visa Holder', '"Work status: U.S. Citizen | Permanent Resident | Visa Holder | Other" → Visa Holder (it was "U.S. Citizen")', v.a15);
  check(v.a16 === 'Not now, but I will in the future', '"Yes | No | Not now, but I will in the future" → the third', v.a16);
  check(v.a17 === '', 'two opposite questions under one Yes/No are left for you', v.a17);
  check(v.a18y === false && v.a18n === true, 'tick boxes "Yes" / "No" under "…authorized to work WITHOUT sponsorship?": only No is ticked', [v.a18y, v.a18n]);
  check(v.a19y === true && v.a19n === false && v.a19d === false, 'tick boxes "Yes" / "No" / "I do not wish to answer" under "Will you … require visa sponsorship?": only Yes is ticked (all three were)', [v.a19y, v.a19n, v.a19d]);
  check(rows.filter(r => r.status === 'filled').length >= 17, 'every other question is answered', rows.filter(r => r.status !== 'filled').map(r => `${r.status}: ${r.label.slice(0, 60)}`));
  // a second fill changes nothing
  await pg.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go').click());
  await pg.waitForFunction(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go.busy, .go[disabled]'), null, { timeout: 5000 }).catch(() => {});
  await pg.waitForFunction(() => { const g = document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go'); return g && !g.disabled && !g.classList.contains('busy'); }, null, { timeout: 120000 }).catch(() => {});
  await new Promise(r => setTimeout(r, 600));
  const v2 = await pg.evaluate(() => window.__read());
  check(JSON.stringify(v2) === JSON.stringify(v), 'filling again changes nothing', Object.keys(v).filter(k => v[k] !== v2[k]).map(k => `${k}: ${v[k]} → ${v2[k]}`));
  await pg.close();
}

console.log('— a London posting (test/authorization_uk.html)');
{
  const { pg, v, row } = await fillPage('authorization_uk.html');
  check(v.fn === P.firstName, 'the form is filled', v.fn);
  check(v.b1 === 'No', '"Are you legally authorized to work in the country in which this job is located?" → No (it was Yes)', v.b1);
  check(row(/country in which this job/).confirm === true, '…flagged for you to check', row(/country in which this job/));
  check(v.b2 === 'Yes', '"Will you … require sponsorship to work in this country?" → Yes', v.b2);
  check(v.b3 === 'Yes', '"Are you legally authorized to work in the United States?" is still about the United States → Yes', v.b3);
  check(v.b4 === 'No', '"Do you have the right to work in the UK?" → No', v.b4);
  check(v.b5 === 'No', '"Can you work in the UK without sponsorship?" → No', v.b5);
  check(v.b6 === 'Yes', '"Are you legally authorized to work in Ghana?" → Yes (your country of citizenship)', v.b6);
  await pg.close();
}

await ctx.close(); server.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nALL AUTHORIZATION PAGE CHECKS PASSED');
process.exit(fails.length ? 1 : 0);
