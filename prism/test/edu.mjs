/* Education zoo: School and Degree in every shape job sites use them (test/edu_zoo.html + test/edu.bundle.js) — long
   school lists with Harvard's own graduate schools and look-alike names, lists with only "Harvard College", typeaheads
   that empty themselves unless you pick a suggestion, Workday prompts, Oracle-style comboboxes, react-select (async),
   MUI, Headless UI, and degree lists from "BS / BA" to "A.B." to "4 Year Degree" — filled through the real card.
   Run: node test/edu.mjs */
import { createRequire } from 'node:module';
import { EXT } from './ext.mjs';
const { chromium } = await import('./pw.mjs');
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
const PORT = Number(process.env.AP_PORT) || 8767;   // AP_PORT=… to run two suites at once

const root = path.resolve(new URL('..', import.meta.url).pathname);
const server = http.createServer((req, res) => {
  const f = path.join(root, 'test', req.url.split('?')[0]);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('nope'); return; }
  res.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : 'application/octet-stream' });
  res.end(fs.readFileSync(f));
});
await new Promise(r => server.listen(PORT, r));

const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'ap-edu-'));
const ctx = await chromium.launchPersistentContext(userData, {
  headless: true, channel: 'chromium',
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-first-run'],
  viewport: { width: 1200, height: 900 }
});
let sw = ctx.serviceWorkers()[0];
if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
await new Promise(r => setTimeout(r, 900));
for (const p of ctx.pages()) if (p.url().includes('options.html')) await p.close();
await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, aiMapping: false, connection: 'claudeai', apiKey: '' } }); });

const fails = [];
const check = (cond, msg, extra) => { if (cond) console.log('  ✓', msg); else { console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra) : ''); fails.push(msg); } };

async function fill(url) {
  const pg = await ctx.newPage(); await pg.goto(`http://localhost:${PORT}/` + url); await pg.bringToFront();
  if (/zoo/.test(url)) await pg.waitForFunction(() => window.__model && document.querySelector('#react-root input'), null, { timeout: 15000 }).catch(() => {});
  const up = await pg.waitForFunction(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot && h.shadowRoot.querySelector('.go'); }, null, { timeout: 15000 }).then(() => true).catch(() => false);
  const t0 = Date.now();
  if (up) {
    await pg.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go').click());
    await pg.waitForFunction(() => /\d+ filled|Could not fill/.test(document.querySelector('[data-applypilot-ui]').shadowRoot.textContent), null, { timeout: 180000 }).catch(() => {});
    await new Promise(r => setTimeout(r, 900));
  }
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  const card = up ? await pg.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.wrap').innerText.replace(/\s+/g, ' ')) : '';
  return { pg, up, secs, card, data: await pg.evaluate(() => window.__read()) };
}

const { pg, up, secs, card, data: D } = await fill('edu_zoo.html');
console.log('card up:', up, '· fill took', secs + 's');
console.log(JSON.stringify(D, null, 1));
const want = {
  // school: dropdowns
  selSchool: 'Harvard University', selSchoolCollege: 'Harvard College', selSchoolLoc: 'Harvard University - Cambridge, MA', selSchoolAbbr: 'Harvard Univ.',
  selSchoolOther: 'other', selSchoolOtherText: 'Harvard University',
  // school: text, typeaheads, comboboxes
  txtEnrolled: 'Harvard University', txtAttend: 'Harvard University', taSchool: 'Harvard University', taSchool2: 'Harvard College', ocSchool: 'Harvard University',
  wdSchool: 'Harvard University', wdSchool2: 'Harvard College',
  ghSchool: 'Harvard University', ghSchool2: 'Harvard College', muiSchool: 'Harvard College', createSchool: 'Harvard University',
  // degree
  degAbbr: 'BA', degDots: 'B.A.', degHarvard: 'A.B.', degCombo: 'BA/BS', degFull: 'Bachelor of Arts', degParen: 'Bachelor of Arts (BA)', deg4yr: '4 Year Degree',
  degUG: 'Undergraduate', degBachelors: 'Bachelors', degScienceOnly: '', degGenericBS: "Bachelor's Degree", degStatus: "Bachelor's Degree - In Progress", degLevel: "Bachelor's",
  ocDegree: "Bachelor's Degree", wdDegree: 'Bachelor of Arts (B.A.)', wdDegreePrompt: 'Bachelor of Arts', degRadio: "Bachelor's", ghDegree: "Bachelor's Degree", rsDegreeAbbr: 'BA', hlDegree: 'Bachelor of Arts',
  // education level (truthful: still studying)
  eduCompleted: 'Some College', eduHighestDegree: 'High School', eduHighest: 'Some College', eduCurrent: "Undergraduate (currently pursuing a Bachelor's)", levelStudy: 'Undergraduate',
  // next to School and Degree
  degMajor: 'Bachelor of Arts in Economics and Computer Science', secondMajor: 'Computer Science', schoolCity: 'Cambridge', uniCountry: 'United States', ugRadio: 'Undergraduate',
  hsGradYear: '', hsGpa: '',
  // an education entry: "Degree Obtained" next to an expected graduation date is the degree you're earning there
  blkSchool: 'Harvard University', blkDegree: "Bachelor's Degree"
};
const bad = [];
for (const [k, v] of Object.entries(want)) {
  const got = D[k] == null ? '' : String(D[k]);
  const ok = got === v;
  if (!ok) bad.push(k);
  console.log(`  ${ok ? '✓' : '✗'} ${k.padEnd(20)} ${JSON.stringify(got)}${ok ? '' : '   (want ' + JSON.stringify(v) + ')'}`);
}
check(up, 'the card offers to fill the education zoo');
check(!bad.length, `every School / Degree / education-level field right (${Object.keys(want).length - bad.length}/${Object.keys(want).length})`, bad);
check(D.first_name === 'Jordan' && /\.edu$/.test(D.email || ''), 'name and email filled too', { first: D.first_name, email: D.email });
check(/Degree program Your degree \(Bachelor of Arts\) isn't in this list/.test(card), 'the card says why the Bachelor-of-Science-only list was left for you', card.slice(0, 900));
// Fill again: everything already right is kept as it is (Harvard College, A.B., "Other" + its box …), nothing is emptied
{
  const t1 = Date.now();
  await pg.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go').click());
  // the button turns into "Filling…" (disabled) and back to "Fill again" when the pass is over
  await pg.waitForFunction(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go.busy, .go[disabled]'), null, { timeout: 5000 }).catch(() => {});
  await pg.waitForFunction(() => { const g = document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go'); return g && !g.disabled && !g.classList.contains('busy'); }, null, { timeout: 120000 }).catch(() => {});
  await new Promise(r => setTimeout(r, 800));
  const D2 = await pg.evaluate(() => window.__read());
  const moved = Object.keys(want).filter(k => String(D2[k] == null ? '' : D2[k]) !== String(D[k] == null ? '' : D[k]));
  check(!moved.length, `a second fill keeps every School / Degree answer as it was (${((Date.now() - t1) / 1000).toFixed(1)}s)`, moved.map(k => [k, D[k], D2[k]]));
}
fs.mkdirSync(path.join(root, 'test', 'out'), { recursive: true });
await pg.screenshot({ path: path.join(root, 'test', 'out', 'edu-zoo.png'), fullPage: true });
console.log("card:", process.env.FULLCARD ? card : card.slice(0, 600));

// Settings → Profile → "Other names for your university": a name typed there is used by a list that only knows that one
{
  const op = await ctx.newPage(); await op.goto(`chrome-extension://${new URL(sw.url()).host}/options/options.html`); await new Promise(r => setTimeout(r, 900));
  const typed = await op.evaluate(async () => {
    const lab = Array.from(document.querySelectorAll('label')).find(l => /Other names for your university/i.test(l.textContent));
    const inp = lab && (lab.control || lab.parentElement.querySelector('input') || (lab.nextElementSibling && lab.nextElementSibling.matches('input') ? lab.nextElementSibling : null));
    if (!inp) return { found: false };
    inp.value = 'Crimson U'; inp.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise(r => setTimeout(r, 700));
    const { profiles } = await chrome.storage.local.get('profiles');
    return { found: true, saved: profiles.common.schoolAliases };
  });
  check(typed.found && JSON.stringify(typed.saved) === '["Crimson U"]', 'Settings has "Other names for your university" and saves it as a list', typed);
  await op.close();
  const { pg: ap, up: up2, data: A } = await fill('edu_alias.html');
  check(up2 && A.uni === 'Crimson U (Cambridge)', 'a list that only has your university under the other name you added → that one', A);
  await ap.close();
}

// select2 (jQuery): School searched on the server after two letters (the <select> starts empty), Degree, Country
{
  const { pg: sp2, up: up4, data: Q } = await fill('select2.html');
  console.log('select2:', JSON.stringify(Q));
  check(up4 && Q.school === 'Harvard University' && Q.college === 'Harvard College', 'select2 with a server search: School typed into its search box, the right result picked (Harvard College where there is no Harvard University)', Q);
  check(Q.degree === 'BA' && Q.country === 'United States', 'select2 over a plain list: Degree BA (not BS, listed first), Country', Q);
  check(JSON.stringify(Q.shown) === JSON.stringify(['Harvard University', 'Harvard College', 'BA', 'United States']), 'each select2 shows its choice (not just the hidden <select>)', Q.shown);
  await sp2.close();
}

// An Education section that is empty until "+ Add" is pressed (Workable / SmartRecruiters): opened once, filled, and a
// second fill doesn't add another school
{
  const { pg: ep, up: up3, data: E } = await fill('edu_add.html');
  check(up3 && E.entries === 1 && E.school === 'Harvard University' && E.degree === 'Bachelor of Arts' && /economics|computer science/i.test(E.fos), 'a collapsed Education section ("+ Add") is opened and filled', E);
  await ep.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go').click());
  await ep.waitForFunction(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go.busy, .go[disabled]'), null, { timeout: 5000 }).catch(() => {});
  await ep.waitForFunction(() => { const g = document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go'); return g && !g.disabled && !g.classList.contains('busy'); }, null, { timeout: 60000 }).catch(() => {});
  const E2 = await ep.evaluate(() => window.__read());
  check(E2.entries === 1 && E2.school === 'Harvard University', 'filling again doesn\'t add a second education entry', E2);
  await ep.close();
}

// A learned "School" that is another school — a site's resume parser's guess that Prism 2.24 and earlier could learn as
// your answer ("Aalto University", the first school on Greenhouse's list) — never replaces yours on a later application
{
  await sw.evaluate(async () => {
    const { learned = {} } = await chrome.storage.local.get('learned');
    learned['tech:school'] = { id: 'l_parser', label: 'School*', normLabel: 'school', question: '', kind: 'custom-select', value: 'Aalto University', optionText: '', blank: false, corrects: 'school', wasValue: 'Harvard University', options: [], ats: 'greenhouse', url: 'https://job-boards.greenhouse.io/acme/jobs/1', host: 'job-boards.greenhouse.io', mode: 'tech', ts: Date.now(), count: 1 };
    await chrome.storage.local.set({ learned });
  });
  const wp = await ctx.newPage(); await wp.goto(`http://localhost:${PORT}/widgets.html`); await wp.bringToFront();
  const up5 = await wp.waitForFunction(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot && h.shadowRoot.querySelector('.go'); }, null, { timeout: 15000 }).then(() => true).catch(() => false);
  if (up5) {
    await wp.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go').click());
    await wp.waitForFunction(() => /\d+ filled|Could not fill/.test(document.querySelector('[data-applypilot-ui]').shadowRoot.textContent), null, { timeout: 120000 }).catch(() => {});
  }
  const school = await wp.evaluate(() => (window.__model || {}).school);
  check(up5 && school === 'Harvard University', 'a learned "School: Aalto University" (another school) is ignored: the list gets Harvard University', school);
  await wp.close();
}

await ctx.close(); server.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nALL PASSED');
process.exit(fails.length ? 1 : 0);
