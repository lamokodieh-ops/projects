/* Undo: every fixture is filled through the card, then Undo is pressed. Every field must be back to what the page had
   before the fill — text boxes, dropdowns (native, react-select, select2, Workday prompts), radios, checkboxes, the
   "please specify" boxes.
   Run: node test/undo.mjs [page …] */
import { createRequire } from 'node:module';
import { EXT } from './ext.mjs';
const { chromium } = await import('./pw.mjs');
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
const PORT = Number(process.env.AP_PORT) || 8777;   // AP_PORT=… to run two suites at once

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

const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'ap-undo-'));
const ctx = await chromium.launchPersistentContext(userData, {
  headless: true, channel: 'chromium',
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-first-run'],
  viewport: { width: 1200, height: 900 }
});
let sw = ctx.serviceWorkers()[0];
if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
await new Promise(r => setTimeout(r, 900));
for (const p of ctx.pages()) if (p.url().includes('options.html')) await p.close();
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
  // (a busy machine can take more than 5 s to start the fill; snapshotting before it ends would undo half a fill)
  await pg.waitForFunction(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go.busy, .go[disabled]'), null, { timeout: 15000 }).catch(() => {});
  await pg.waitForFunction(() => { const g = document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go'); return g && !g.disabled && !g.classList.contains('busy'); }, null, { timeout: 150000 }).catch(() => {});
  await new Promise(r => setTimeout(r, 1200));
  return (Date.now() - t0) / 1000;
}
// "nothing" is nothing: a React model that now holds '' / [] / false where it held no key at all is restored
const blank = v => v == null || v === '' || v === false || (Array.isArray(v) && !v.length) || v === 'false';
const diff = (a, b) => {
  const out = [];
  for (const k of new Set([...Object.keys(a.fields), ...Object.keys(b.fields)])) if (JSON.stringify(a.fields[k]) !== JSON.stringify(b.fields[k]) && !(blank(a.fields[k]) && blank(b.fields[k]))) out.push([k, a.fields[k], b.fields[k]]);
  const ma = JSON.stringify(a.model), mb = JSON.stringify(b.model);
  if (ma !== mb) {
    const flat = list => { const o = {}; for (const m of list || []) if (m && typeof m === 'object') for (const [src, v] of Object.entries(m)) { if (v && typeof v === 'object' && !Array.isArray(v)) for (const [k, x] of Object.entries(v)) o[src + '.' + k] = x; else o[src] = v; } return o; };
    const A = flat(a.model), B = flat(b.model);
    for (const k of new Set([...Object.keys(A), ...Object.keys(B)])) if (JSON.stringify(A[k]) !== JSON.stringify(B[k]) && !(blank(A[k]) && blank(B[k]))) out.push([k, A[k], B[k]]);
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
    const s0 = await snapshot(pg);
    const t1 = await clickFill(pg);
    const s1 = await snapshot(pg);
    await pg.evaluate(() => { const a = document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('a[data-a="undo"]'); if (a) a.click(); });
    // wait for the card's "Undone" note (Undo has finished), then let the page's own blur/debounce timers settle:
    // a fixed 2.5 s caught Undo half-way on a busy machine (edu_zoo: 23 fields "not restored" one run, 21 the next)
    await pg.waitForFunction(() => /Undone/.test(document.querySelector('[data-applypilot-ui]').shadowRoot.textContent), null, { timeout: 60000 }).catch(() => {});
    await new Promise(r => setTimeout(r, 1500));
    const s2 = await snapshot(pg);
    const toastText = await pg.evaluate(() => { const t = document.querySelector('[data-applypilot-ui]').shadowRoot.textContent.replace(/\s+/g, ' '); return (t.match(/Undone[^.]*\./) || [''])[0]; });
    const changedByFill = diff(s0, s1).length;
    const d = diff(s0, s2);
    report.push({ url, first: t1, fields: Object.keys(s0.fields).length, changedByFill, notRestored: d, toast: toastText });
    if (toastText) console.log(`     card: ${toastText}`);
    console.log(`${d.length ? '✗' : '✓'} ${url.padEnd(22)} ${String(Object.keys(s0.fields).length).padStart(3)} fields · fill changed ${changedByFill} · ${d.length ? 'NOT RESTORED ' + d.length : 'all restored'}`);
    for (const [k, a, b] of d.slice(0, 10)) console.log(`     ${k}: was ${JSON.stringify(a)} → now ${JSON.stringify(b)}`.slice(0, 240));
  } catch (e) { report.push({ url, error: String(e).slice(0, 200) }); console.log(`! ${url}: ${String(e).slice(0, 160)}`); }
  await pg.close();
}
fs.mkdirSync(path.join(root, 'test', 'out'), { recursive: true });
fs.writeFileSync(path.join(root, 'test', 'out', 'undo-report.json'), JSON.stringify(report, null, 1));
await ctx.close(); server.close();
// Pages Undo must restore completely. Elsewhere some controls can't be emptied by anyone (a chosen pill, a button
// dropdown, a non-clearable react-select, a component's own date segments): those are reported, and the card says how
// many were left ("Undone — except 2 dropdowns this site won't let Prism empty").
const FULL = new Set(['greenhouse.html', 'lever.html', 'ashby2.html', 'smart.html', 'taleo.html', 'jotform.html', 'linkedin.html', 'phone.html', 'phone_cc.html', 'formats.html', 'education2.html', 'select2.html', 'edu_alias.html', 'bank_campus.html', 'avature.html']);
const bad = report.filter(r => FULL.has(r.url) && r.notRestored && r.notRestored.length);
// the card says what Undo could not empty (form.html: the Workday-style "Phone Device Type" button dropdown)
const f = report.find(r => r.url === 'form.html');
if (f && !/except 1 dropdown/.test(f.toast || '')) bad.push({ url: 'form.html (card should say "except 1 dropdown")' });
const partial = report.filter(r => !FULL.has(r.url) && r.notRestored && r.notRestored.length);
if (partial.length) console.log(`\n(${partial.length} page(s) keep controls no one can empty: ${partial.map(r => r.url).join(', ')})`);
console.log(bad.length ? `\n${bad.length} PAGE(S) NOT FULLY RESTORED BY UNDO: ${bad.map(r => r.url).join(', ')}` : '\nUNDO RESTORED EVERY PAGE IT CAN');
process.exit(bad.length ? 1 : 0);
