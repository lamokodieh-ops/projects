/* Live check (never submits): loads the extension, feeds Autopilot real current postings from test/out/livejobs.json,
   lets it open + fill them exactly as it would for you, then audits every opened form: which fields were filled with
   what, and which REQUIRED fields are still empty. Report: test/out/live-report.json
   Run: timeout 590 node test/live.mjs [maxJobs] */
import { createRequire } from 'node:module';
import { EXT } from './ext.mjs';
const { chromium } = await import('./pw.mjs');
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const root = path.resolve(new URL('..', import.meta.url).pathname);
const out = path.join(root, 'test', 'out');
const max = Number(process.argv[2]) || 12;
const jobs = JSON.parse(fs.readFileSync(path.join(out, 'livejobs.json'), 'utf8')).slice(0, max).map((j, i) => ({ ...j, posted: Date.now() - i * 1000 }));

const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'ap-live-'));
const ctx = await chromium.launchPersistentContext(userData, {
  headless: true, channel: 'chromium', ...(process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY } } : {}), args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-first-run'], viewport: { width: 1280, height: 1000 }
});
let sw = ctx.serviceWorkers()[0]; if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
const extId = new URL(sw.url()).host;
await new Promise(r => setTimeout(r, 1200));
for (const p of ctx.pages()) if (p.url().includes('options.html')) await p.close();

const sp = await ctx.newPage();
await sp.goto(`chrome-extension://${extId}/options/options.html`); await new Promise(r => setTimeout(r, 500));
// resume file so upload fields are exercised too
const pdf = fs.readFileSync(path.join(root, 'test', 'sample.pdf')).toString('base64');
const t0 = Date.now();
const res = await sp.evaluate(({ j, pdf }) => new Promise(res => chrome.storage.local.get(['settings', 'profiles'], d => {
  const profiles = d.profiles || {};
  for (const m of Object.keys(profiles)) if (m !== 'common' && profiles[m]) profiles[m].resumeFile = { name: 'Jordan_EllisMarlowe_Resume.pdf', type: 'application/pdf', base64: pdf };
  chrome.storage.local.set({ profiles, jobsCache: { fetchedAt: Date.now(), items: j, newIds: [] }, autopilotQueue: [],
    settings: { ...(d.settings || {}), connection: 'claudeai', apiKey: '', ollamaAuto: false, ollamaBackup: false, jobFilters: { terms: ['Summer 2027'], hideTracked: false },
      autopilot: { enabled: true, maxOpen: j.length, draftEssays: false, includeSignIn: true, allowUnclear: true, aiEligibility: false, usOnly: false } } },
  () => chrome.runtime.sendMessage({ type: 'autopilot.run' }, r => res(r)));
})), { j: jobs, pdf });
console.log('run', JSON.stringify(res), Math.round((Date.now() - t0) / 1000) + 's');
const q = await sp.evaluate(() => new Promise(res => chrome.storage.local.get('autopilotQueue', d => res(d.autopilotQueue || []))));

// audit each open tab (all frames) in the page's own world
const audit = () => {
  const vis = el => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return (r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none') || el.type === 'file'; };
  const txt = s => String(s || '').replace(/\s+/g, ' ').trim();
  const labelOf = el => {
    if (el.id) { const l = document.querySelector(`label[for="${CSS.escape(el.id)}"]`); if (l) return txt(l.innerText); }
    if (el.getAttribute('aria-labelledby')) return txt(el.getAttribute('aria-labelledby').split(/\s+/).map(i => (document.getElementById(i) || {}).innerText || '').join(' '));
    if (el.getAttribute('aria-label')) return txt(el.getAttribute('aria-label'));
    const l = el.closest('label'); if (l) return txt(l.innerText);
    const fs = el.closest('fieldset'); if (fs && fs.querySelector('legend')) return txt(fs.querySelector('legend').innerText);
    let n = el; for (let i = 0; i < 4 && n; i++) { n = n.parentElement; const t = n && txt(n.innerText); if (t && t.length < 300) return t; }
    return el.name || el.id || '';
  };
  const rows = []; const radios = new Set();
  for (const el of document.querySelectorAll('input, select, textarea')) {
    if (['hidden', 'submit', 'button', 'reset', 'image'].includes(el.type) || !vis(el)) continue;
    const label = labelOf(el).slice(0, 140);
    const req = el.required || el.getAttribute('aria-required') === 'true' || /\*\s*$|\*\s*\n|\(required\)/i.test(label) || / \*/.test(label);
    if (el.type === 'radio' || el.type === 'checkbox') {
      const key = el.name || label; if (radios.has(key)) continue; radios.add(key);
      const group = el.name ? [...document.querySelectorAll(`input[name="${CSS.escape(el.name)}"]`)] : [el];
      const on = group.filter(g => g.checked).map(g => labelOf(g).slice(0, 40));
      const fsl = el.closest('fieldset') && el.closest('fieldset').querySelector('legend'); const ql = fsl ? txt(fsl.innerText).slice(0, 140) : label;
      rows.push({ label: ql, type: el.type, value: on.join(', '), required: req || group.some(g => g.required) }); continue;
    }
    let value = el.type === 'file' ? [...(el.files || [])].map(f => f.name).join(', ') : el.tagName === 'SELECT' ? (el.selectedIndex > 0 ? txt(el.options[el.selectedIndex].text) : (el.value && el.options[el.selectedIndex] ? txt(el.options[el.selectedIndex].text) : '')) : el.value;
    // React-select style widgets: the visible value lives next to the input
    if (!value && el.getAttribute('role') === 'combobox') { const c = el.closest('[class*="container"], [class*="select"]'); const sv = c && c.querySelector('[class*="singleValue"], [class*="single-value"], [class*="multiValue"]'); if (sv) value = txt(sv.innerText); }
    if (el.type === 'file' && !value) { const c = el.closest('div'); const t = c && txt(c.parentElement && c.parentElement.innerText); if (/\.pdf\b/i.test(t || '')) value = '(uploaded) ' + (t.match(/[\w.-]+\.pdf/i) || [''])[0]; }
    rows.push({ label, type: el.type || el.tagName.toLowerCase(), value: String(value || '').slice(0, 80), required: req });
  }
  return rows;
};
const report = [];
for (const it of q) {
  const row = { company: it.company, title: it.title, url: it.applyUrl || it.url, status: it.status, note: it.note, filled: it.filled, need: it.need, eligibility: it.eligibility && it.eligibility.verdict };
  const page = it.tabId != null ? ctx.pages().find(p => p.url().split('#')[0] && (p.url().includes((it.applyUrl || '').split('?')[0].slice(0, 60)))) : null;
  const pg = page || ctx.pages().find(p => p !== sp && p.url().includes(new URL(it.applyUrl || it.url).pathname.slice(0, 40)));
  if (pg) {
    row.finalUrl = pg.url(); row.fields = [];
    for (const f of pg.frames()) { try { row.fields.push(...(await f.evaluate(audit))); } catch (e) { /* cross-origin/detached */ } }
    row.emptyRequired = row.fields.filter(f => f.required && !f.value).map(f => `${f.type}: ${f.label}`);
    row.filledCount = row.fields.filter(f => f.value).length; row.total = row.fields.length;
    try { await pg.screenshot({ path: path.join(out, `live-${it.company.replace(/\W+/g, '_')}.png`), fullPage: true }); } catch (e) { /* ignore */ }
  }
  report.push(row);
  console.log(`\n== ${it.company} — ${it.title} [${it.status}] ${it.note || ''}`);
  if (row.fields) { console.log(`   ${row.filledCount}/${row.total} fields have values; empty required: ${row.emptyRequired.length}`); for (const e of row.emptyRequired) console.log('   ✗', e.slice(0, 150)); }
}
fs.writeFileSync(path.join(out, 'live-report.json'), JSON.stringify(report, null, 1));
await ctx.close(); fs.rmSync(userData, { recursive: true, force: true });
process.exit(0);
