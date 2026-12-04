/* Fill again: every fixture is filled twice through the card. The second fill must leave every field as the first one
   left it — nothing emptied, toggled, duplicated (tags, experience blocks, uploads) or swapped for a look-alike.
   Run: node test/refill.mjs [page …] */
import { createRequire } from 'node:module';
import { EXT } from './ext.mjs';
const { chromium } = await import('./pw.mjs');
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
const PORT = Number(process.env.AP_PORT) || 8773;   // AP_PORT=… to run two suites at once

const root = path.resolve(new URL('..', import.meta.url).pathname);
const PAGES = process.argv.slice(2).length ? process.argv.slice(2) : [
  'form.html', 'greenhouse.html', 'greenhouse2.html', 'lever.html', 'ashby.html', 'ashby2.html', 'smart.html', 'taleo.html', 'oleeo.html',
  'workday_a.html', 'workday_b.html', 'workday_exp.html', 'jotform.html', 'gform.html', 'gform_types.html', 'msforms.html', 'linkedin.html',
  'widgets.html', 'radix.html', 'pills.html', 'phone.html', 'phone_cc.html', 'formats.html', 'webcomp.html', 'education2.html', 'edu_zoo.html',
  'select2.html', 'edu_add.html', 'libs/antd.html', 'libs/fluent.html', 'libs/mantine.html', 'libs/rac.html', 'libs/element.html',
  'libs/vuetify.html', 'libs/shoelace.html', 'libs/ui5.html', 'libs/angular.html', 'libs/masks.html', 'libs/richtext.html', 'libs/uploads.html',
  'oracle_ce.html', 'bank_campus.html', 'quant_apply.html', 'avature.html'
];
const server = http.createServer((req, res) => {
  const f = path.join(root, 'test', decodeURIComponent(req.url.split('?')[0]));
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('nope'); return; }
  res.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.json') ? 'application/json' : f.endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream' });
  res.end(fs.readFileSync(f));
});
await new Promise(r => server.listen(PORT, r));

const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'ap-refill-'));
const ctx = await chromium.launchPersistentContext(userData, {
  headless: true, channel: 'chromium',
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-first-run'],
  viewport: { width: 1200, height: 900 }
});
let sw = ctx.serviceWorkers()[0];
if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
await new Promise(r => setTimeout(r, 900));
for (const p of ctx.pages()) if (p.url().includes('options.html')) await p.close();
const skipBefore = await sw.evaluate(async () => { const { profiles } = await chrome.storage.local.get('profiles'); return Object.fromEntries(Object.entries(profiles || {}).map(([m, p]) => [m, (p && p.skillsSkip) || []])); });
// resume / transcript files so upload fields are exercised too (no AI: essays and letters come from your saved ones)
const pdf = fs.readFileSync(path.join(root, 'test', 'sample.pdf')).toString('base64');
await sw.evaluate(async pdf => {
  const { settings, profiles } = await chrome.storage.local.get(['settings', 'profiles']);
  for (const m of Object.keys(profiles || {})) if (m !== 'common' && profiles[m]) profiles[m].resumeFile = profiles[m].resumeFile || { name: 'Jordan_EllisMarlowe_Resume.pdf', type: 'application/pdf', base64: pdf };
  await chrome.storage.local.set({ profiles, settings: { ...settings, aiMapping: false, connection: 'claudeai', apiKey: '' } });
}, pdf);

// every field's state (light DOM, open shadow roots, same-origin frames) plus the page's own model
async function snapshot(pg) {
  const parts = [];
  for (const fr of pg.frames()) {
    const s = await fr.evaluate(() => {
      const out = {};
      const walk = (r, pre) => {
        const els = Array.from(r.querySelectorAll('input, select, textarea, [contenteditable="true"], [role="combobox"], [role="checkbox"], [role="radio"], [aria-pressed], button[aria-haspopup="listbox"]'));
        els.forEach((e, i) => {
          if (e.closest('[data-applypilot-ui]')) return;
          const k = `${pre}${e.tagName.toLowerCase()}#${e.id || ''}[${e.getAttribute('name') || ''}]@${i}`;
          let v;
          if (e.type === 'checkbox' || e.type === 'radio') v = e.checked;
          else if (e.type === 'file') v = Array.from(e.files || []).map(f => f.name).join('|');
          else if (e.tagName === 'SELECT') v = Array.from(e.selectedOptions || []).map(o => o.text).join('|');
          else if (e.isContentEditable && e.tagName !== 'INPUT' && e.tagName !== 'TEXTAREA') v = e.innerText.trim();
          else if (e.getAttribute('role') === 'checkbox' || e.getAttribute('role') === 'radio') v = e.getAttribute('aria-checked');
          else if (e.hasAttribute('aria-pressed')) v = e.getAttribute('aria-pressed');
          else if (e.tagName === 'BUTTON') v = e.textContent.trim();
          else v = e.value;
          out[k] = v;
        });
        for (const h of r.querySelectorAll('*')) if (h.shadowRoot && !h.matches('[data-applypilot-ui]')) walk(h.shadowRoot, pre + h.tagName.toLowerCase() + '>');
      };
      walk(document, '');
      let model = null;
      try {
        const m = {};
        for (const f of ['__read', '__files', '__answers']) if (typeof window[f] === 'function') m[f] = window[f]();
        for (const o of ['__model', '__rs']) if (window[o] && typeof window[o] === 'object') m[o] = window[o];
        model = Object.keys(m).length ? m : null;
      } catch (e) { model = String(e); }
      return { fields: out, model: model ? JSON.parse(JSON.stringify(model)) : null, count: Object.keys(out).length };
    }).catch(() => null);
    if (s) parts.push(s);
  }
  const fields = Object.assign({}, ...parts.map(p => p.fields));
  const model = parts.map(p => p.model).filter(Boolean);
  return { fields, model };
}
async function clickFill(pg) {
  const t0 = Date.now();
  await pg.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go').click());
  await pg.waitForFunction(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go.busy, .go[disabled]'), null, { timeout: 5000 }).catch(() => {});
  await pg.waitForFunction(() => { const g = document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go'); return g && !g.disabled && !g.classList.contains('busy'); }, null, { timeout: 150000 }).catch(() => {});
  await new Promise(r => setTimeout(r, 1200));
  return (Date.now() - t0) / 1000;
}
const diff = (a, b) => {
  const out = [];
  for (const k of new Set([...Object.keys(a.fields), ...Object.keys(b.fields)])) if (JSON.stringify(a.fields[k]) !== JSON.stringify(b.fields[k])) out.push([k, a.fields[k], b.fields[k]]);
  const ma = JSON.stringify(a.model), mb = JSON.stringify(b.model);
  if (ma !== mb) {
    const flat = list => { const o = {}; for (const m of list || []) if (m && typeof m === 'object') for (const [src, v] of Object.entries(m)) { if (v && typeof v === 'object' && !Array.isArray(v)) for (const [k, x] of Object.entries(v)) o[src + '.' + k] = x; else o[src] = v; } return o; };
    const A = flat(a.model), B = flat(b.model);
    for (const k of new Set([...Object.keys(A), ...Object.keys(B)])) if (JSON.stringify(A[k]) !== JSON.stringify(B[k])) out.push([k, A[k], B[k]]);
  }
  return out;
};

const report = [];
for (const url of PAGES) {
  const pg = await ctx.newPage();
  try {
    await pg.goto(`http://localhost:${PORT}/` + url); await pg.bringToFront();
    const up = await pg.waitForFunction(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot && h.shadowRoot.querySelector('.go'); }, null, { timeout: 15000 }).then(() => true).catch(() => false);
    if (!up) { report.push({ url, skipped: 'no card' }); console.log(`- ${url}: no card`); await pg.close(); continue; }
    // Prism never submits and never moves an application on by itself: record every click on a button that would
    await pg.evaluate(() => {
      window.__pressed = [];
      const RE = /^\s*(submit( (my |your |the )?application)?|send( my)? application|submit & finish|finish( and submit| application)?|complete( my)? application|submit now|apply and submit|next|continue|save and continue|save & continue|review( application)?|sign and submit|confirm)\s*[›»→]?\s*$/i;
      document.addEventListener('click', e => {
        const b = e.target && e.target.closest && e.target.closest('button, input[type=submit], input[type=button], [role="button"], a');
        if (!b || b.closest('[data-applypilot-ui]')) return;
        const t = (b.innerText || b.value || b.getAttribute('aria-label') || '').trim();
        if (RE.test(t)) window.__pressed.push(t);
      }, true);
    });
    const t1 = await clickFill(pg);
    const s1 = await snapshot(pg);
    const t2 = await clickFill(pg);
    const s2 = await snapshot(pg);
    const d = diff(s1, s2);
    const filled = await pg.evaluate(() => (document.querySelector('[data-applypilot-ui]').shadowRoot.textContent.match(/(\d+) filled/) || [])[1] || '?');
    const pressed = await pg.evaluate(() => window.__pressed || []).catch(() => []);
    report.push({ url, first: t1, second: t2, fields: Object.keys(s1.fields).length, filled, changed: d, pressed });
    if (pressed.length) console.log(`     PRESSED: ${pressed.join(' | ')}`);
    console.log(`${d.length ? '✗' : '✓'} ${url.padEnd(22)} ${String(Object.keys(s1.fields).length).padStart(3)} fields · ${filled} filled · 1st ${t1.toFixed(1)}s · again ${t2.toFixed(1)}s${d.length ? ' · CHANGED ' + d.length : ''}`);
    for (const [k, a, b] of d.slice(0, 8)) console.log(`     ${k}: ${JSON.stringify(a)} → ${JSON.stringify(b)}`.slice(0, 260));
  } catch (e) { report.push({ url, error: String(e).slice(0, 200) }); console.log(`! ${url}: ${String(e).slice(0, 160)}`); }
  await pg.close();
}
fs.mkdirSync(path.join(root, 'test', 'out'), { recursive: true });
fs.writeFileSync(path.join(root, 'test', 'out', 'refill-report.json'), JSON.stringify(report, null, 1));
// Nobody touched a field on any of these pages: nothing may have been learned as "your answer" (a site's resume parser
// rewriting School once was), no skill added to or dropped from your profile, no essay remembered as yours.
const stored = await sw.evaluate(async () => {
  const d = await chrome.storage.local.get(['learned', 'brain', 'profiles']);
  const skills = Object.fromEntries(Object.entries(d.profiles || {}).map(([m, p]) => [m, { skip: (p && p.skillsSkip) || [], n: ((p && p.skills) || []).length }]));
  return { learned: Object.values(d.learned || {}).map(e => `${e.label} = ${e.optionText || e.value}${e.blank ? ' (blank)' : ''} [${e.host}${new URL(e.url || 'http://x/').pathname}]`), yours: ((d.brain && d.brain.items) || []).filter(i => i.source === 'you').map(i => i.question), skills };
});
if (process.env.AP_DUMP) console.log('stored after the run:', JSON.stringify(stored, null, 1));
await ctx.close(); server.close();
const bad = report.filter(r => r.changed && r.changed.length);
console.log(bad.length ? `\n${bad.length} PAGE(S) CHANGED ON A SECOND FILL` : '\nALL PAGES UNCHANGED BY A SECOND FILL');
for (const [m, x] of Object.entries(stored.skills)) x.skip = x.skip.filter(k => !(skipBefore[m] || []).includes(k));   // (what the seed profile already leaves off)
const taught = stored.learned.length + stored.yours.length + Object.values(stored.skills).reduce((a, x) => a + x.skip.length, 0);
if (!process.argv.slice(2).length || process.env.AP_DUMP) {
  console.log(taught ? `\nLEARNED WITHOUT YOU TOUCHING ANYTHING (${taught}):` : 'NOTHING WAS LEARNED FROM PAGES NOBODY TOUCHED');
  for (const l of stored.learned.slice(0, 20)) console.log('   learned: ' + l);
  for (const q of stored.yours.slice(0, 10)) console.log('   essay remembered as yours: ' + q);
  for (const [m, x] of Object.entries(stored.skills)) if (x.skip.length) console.log(`   skills dropped (${m}): ${x.skip.join(', ')}`);
}
const pushed = report.filter(r => r.pressed && r.pressed.length);
console.log(pushed.length ? `\nA SUBMIT / NEXT BUTTON WAS PRESSED ON: ${pushed.map(r => `${r.url} (${r.pressed.join(', ')})`).join('; ')}` : 'NO SUBMIT, NEXT OR CONTINUE BUTTON WAS EVER PRESSED');
process.exit(bad.length || taught || pushed.length ? 1 : 0);
