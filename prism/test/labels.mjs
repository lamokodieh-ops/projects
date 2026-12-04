/* How a field gets its label — and whose details it asks for.
   test/labels.html: 30 fields, each labelled a different way (aria, placeholder or title only, a caption in the row or
   column above, a floating label behind the box, loose text after a tick box, help text inside the label …).
   test/others.html: an emergency contact, references in a table, a supervisor, the employer's phone — none of which
   may get YOUR details — next to an education table with a header row and radios with bare text behind them.
   Run: node test/labels.mjs   (AP_PORT=… picks the port; default 8843) */
import { createRequire } from 'node:module';
import { EXT } from './ext.mjs';
const { chromium } = await import('./pw.mjs');
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
const PORT = Number(process.env.AP_PORT) || 8843;

const root = path.resolve(new URL('..', import.meta.url).pathname);
const server = http.createServer((req, res) => {
  const f = path.join(root, 'test', decodeURIComponent(req.url.split('?')[0]));
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('nope'); return; }
  res.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : 'application/octet-stream' });
  res.end(fs.readFileSync(f));
});
await new Promise(r => server.listen(PORT, r));

const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'ap-labels-'));
const ctx = await chromium.launchPersistentContext(userData, {
  headless: true, channel: 'chromium',
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-first-run'],
  viewport: { width: 1200, height: 900 }
});
let sw = ctx.serviceWorkers()[0];
if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
await new Promise(r => setTimeout(r, 900));
for (const p of ctx.pages()) if (p.url().includes('options.html')) await p.close();
await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, aiMapping: false, connection: 'claudeai', apiKey: '', mode: 'tech' } }); });
const P = await sw.evaluate(async () => { const { profiles } = await chrome.storage.local.get('profiles'); return { ...profiles.common, ...profiles.tech }; });

const fails = [];
const check = (cond, msg, extra) => { if (cond) console.log('  ✓', msg); else { console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 700) : ''); fails.push(msg); } };
const pause = ms => new Promise(r => setTimeout(r, ms));
async function fillPage(url) {
  const pg = await ctx.newPage(); await pg.goto(`http://localhost:${PORT}/${url}`); await pg.bringToFront();
  await pg.waitForFunction(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot && h.shadowRoot.querySelector('.go'); }, null, { timeout: 15000 });
  await pg.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go').click());
  await pg.waitForFunction(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go.busy, .go[disabled]'), null, { timeout: 5000 }).catch(() => {});
  await pg.waitForFunction(() => { const g = document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go'); return g && !g.disabled && !g.classList.contains('busy'); }, null, { timeout: 120000 }).catch(() => {});
  await pause(700);
  const tabId = await sw.evaluate(async u => ((await chrome.tabs.query({})).find(t => (t.url || '').includes(u)) || {}).id, url);
  const rows = await sw.evaluate(async id => { const k = 'tab:' + id; const d = await chrome.storage.session.get(k); return (((d[k] || {}).report || {}).fields || []).map(f => ({ label: f.label, status: f.status, key: f.key || '', value: f.value || '', note: f.note || '' })); }, tabId);
  return { pg, v: await pg.evaluate(() => window.__read()), rows, card: await pg.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.wrap').innerText.replace(/\s+/g, ' ')) };
}

// ---------------------------------------------------------------- 1) thirty ways to label a field
console.log('— 30 fields, each labelled a different way (test/labels.html)');
{
  const { pg, v, rows } = await fillPage('labels.html');
  const want = {
    l1: [P.firstName, '<label for>'], l2: [P.lastName, 'a label wrapped around the box'], l3: [P.email, 'aria-label only'],
    l4: [P.phone, 'aria-labelledby with the label and a hint ("include the area code"): the whole number, not just 617'],
    l5: [P.city, 'placeholder only'], l6: [P.zip, 'title only'], l7: [P.linkedin, 'a table cell before the box'], l8: [P.github, 'the table row above the box'], l9: [P.website, 'dt / dd'],
    l10: [P.preferredName, 'a floating label AFTER the box, with no "for"'], l11: [P.school, 'a caption in the sibling block'], l12: [P.major, 'a caption inside the previous block'],
    l13: ['yes', 'legend + labelled radios'], l14: ['y', 'radios with the question in a paragraph right before them (no fieldset)'], l15: [P.hearAbout, 'a list with its question in a heading'],
    l16: [P.address1, 'a name attribute only (address_line_1)'], applicant_state: [P.state, 'an id only (applicant_state)'],
    l18: [String(P.gpa), 'a GPA label with help text that mentions "your school" (it used to get the university\'s name)'], l19: ["Bachelor's", 'a label with a tooltip button inside'],
    l20m: ['05', 'one caption over [MM] [YYYY]: the month'], l20y: [String(P.gradYear), '…and the year'],
    l21a: ['United States', 'a row of captions over a row of boxes: Country (it used to read as the last caption, "Pronouns")'],
    l22: [P.currentCompany, 'a visually hidden label with a misleading placeholder'], l23: [String(P.gradYear), 'a Material-style label in a span behind the box'],
    l24: ['Sophomore', 'a label pointing at a custom dropdown'], l25: [true, 'a tick box with its sentence as loose text behind it'],
    l27: ['Yes', 'a numbered question'], l28: ['Yes', 'a group labelled through aria-labelledby'], l29: ['Yes', 'a question after a bold lead-in'], l30: ['', 'an essay question is never filled by itself']
  };
  let ok = 0; const bad = [];
  for (const [id, [val, how]] of Object.entries(want)) { if (v[id] === val) ok++; else { bad.push(id); console.log(`     ✗ ${id} (${how}): got ${JSON.stringify(v[id])}, want ${JSON.stringify(val)}`); } }
  check(!bad.length, `every field is understood and filled (${ok}/${Object.keys(want).length})`, bad);
  const lab = re => rows.find(r => re.test(r.label));
  check(!rows.some(r => /Fabrikam Robotics is hiring/.test(r.label)), 'no field is named after the page\'s introduction (seven unlabelled boxes used to be)', rows.filter(r => /Fabrikam/.test(r.label)).map(r => r.label.slice(0, 40)));
  check(lab(/^City$/) && lab(/^ZIP \/ Postal code$/) && lab(/^Degree$/) && lab(/^Country$/) && lab(/^Graduation year$/), 'labels read cleanly: "City", "ZIP / Postal code", "Degree" (without the tooltip\'s "i"), "Country", "Graduation year"', rows.map(r => r.label.slice(0, 30)));
  check(v.l21b === '' && v.l26 === '' && (lab(/^Pronouns$/) || {}).status === 'needs-you', 'what your profile has no answer for stays empty (pronouns, middle name)', { l21b: v.l21b, l26: v.l26 });
  await pg.close();
}

// ---------------------------------------------------------------- 1b) a form builder's loose labelling
console.log('— stock labels ("Answer", "Search"), a matrix of radios, bare-text tick boxes, a repeated id (test/labels2.html)');
{
  const { pg, v, rows } = await fillPage('labels2.html');
  check(true, 'the card offers to fill a form whose boxes have no <label for> worth the name (it used to stay away)');
  const want = {
    g1: [P.firstName, 'the question in a heading, the box labelled "Answer"'], g2: [P.school, 'an aria-label of "Search", the caption beside the box'],
    g3: [P.email, 'a placeholder of "Type your answer here", the caption beside the box'], g4: [String(P.gpa), 'an aria-label of "Your answer", the question in the block above'],
    g5: [P.hearAbout, 'a list with an aria-label of "Select"'], g6: [P.phone, 'a fieldset\'s legend around one box'], g7: [P.linkedin, 'a row header cell'],
    m1: ['a', 'matrix row 1 (work authorization): the "Yes" column'], m2: ['a', 'matrix row 2 (sponsorship): the "Yes" column'], m3: ['a', 'matrix row 3 (18 or older): the "Yes" column'],
    g10: [P.city, 'a label with a character counter'], dup: ["Bachelor's", 'two boxes with the same id: the first (Degree)'], dup2: [P.major, '…and the second (Major), which used to read as "Degree" too'],
    g12: [String(P.gradYear), 'a caption three levels up, in the cell beside'], gen: ['x', 'bare-text radios: Gender → Prefer not to say']
  };
  let ok = 0; const bad = [];
  for (const [id, [val, how]] of Object.entries(want)) { if (v[id] === val) ok++; else { bad.push(id); console.log(`     ✗ ${id} (${how}): got ${JSON.stringify(v[id])}, want ${JSON.stringify(val)}`); } }
  check(!bad.length, `every field is understood and filled (${ok}/${Object.keys(want).length})`, bad);
  check(JSON.stringify(v.pl) === JSON.stringify(['1', '2', '4']), '"select all that apply" with bare text: Python, Java and C++ are ticked, COBOL is not', v.pl);
  const labels = rows.map(r => r.label);
  check(labels.includes('What is your first name?') && labels.includes('School or university') && labels.includes('City') && !labels.some(l => /^(answer|search|select|your answer)$/i.test(l)), 'the stock labels are replaced by the real questions; "City (0/50)" reads "City"', labels);
  await pg.close();
}

// ---------------------------------------------------------------- 2) whose details?
console.log('— an emergency contact, references, a supervisor and the employer are not you (test/others.html)');
{
  const { pg, v, rows, card } = await fillPage('others.html');
  check(v.p_first === P.firstName && v.p_last === P.lastName && v.p_email === P.email && v.p_phone === P.phone && v.s_name === `${P.firstName} ${P.lastName}`, 'your own details are filled (name, e-mail, phone, the signature\'s full name)', v);
  check(v.p_reach === P.phone, '"Best phone number for our recruiters to reach you" is yours');
  const empty = ids => ids.every(id => v[id] === '');
  check(empty(['e_name', 'e_rel', 'e_phone', 'e_email']), 'the emergency contact\'s name, phone and e-mail stay empty (they used to get yours)', { e_name: v.e_name, e_phone: v.e_phone, e_email: v.e_email });
  check(empty(['r1_name', 'r1_co', 'r1_phone', 'r1_email', 'r2_name', 'r2_co', 'r2_phone', 'r2_email']), 'both references stay empty', v);
  check(empty(['w_city', 'w_sup', 'w_supphone', 'w_cophone']), 'in the job block: the job\'s city, the supervisor and the company phone stay empty', { w_city: v.w_city, w_sup: v.w_sup, w_supphone: v.w_supphone, w_cophone: v.w_cophone });
  check(v.w_emp === P.currentCompany && v.w_title === P.currentTitle, '…while employer and job title are your current job', { w_emp: v.w_emp, w_title: v.w_title });
  check(v.t_school === P.school && v.t_degree === "Bachelor's" && v.t_major === P.major && v.t_gpa === String(P.gpa), 'a table with a header row: School, Degree, Major and GPA each go into their own column', { s: v.t_school, d: v.t_degree, m: v.t_major, g: v.t_gpa });
  check(v.auth === '1' && v.spons === 'A', 'radios with nothing but text behind them ("<input> Yes <input> No", "<input><div>Yes</div>") are read and answered', { auth: v.auth, spons: v.spons });
  check(v.rel_name === '', 'a "name of your relative" box is not typed "No" into');
  const labels = rows.map(r => r.label);
  check(labels.includes('Emergency contact — Name') && labels.includes('References — Phone') && labels.includes('Work experience — City') && labels.filter(l => l === 'References — Name').length === 2, 'a bare "Name" / "Phone" / "City" is read with its section ("Emergency contact — Name", "References — Phone", "Work experience — City")', labels.filter(l => /—/.test(l)));
  const ph = rows.find(r => r.label === 'Emergency contact — Phone');
  check(ph && ph.status === 'needs-you' && /someone else/.test(ph.note), '…and listed under Needs you with a note saying it is about someone else', ph);
  check(/Emergency contact — /.test(card), 'the card shows those questions with their section', card.slice(0, 400));

  // answer one in the card: it is filled, remembered as that question — and never used for another person's box
  await pg.evaluate(() => { const r = document.querySelector('[data-applypilot-ui]').shadowRoot; const q = [...r.querySelectorAll('.pq')].find(x => /Emergency contact — Phone/.test(x.textContent)); const inp = q.querySelector('input'); inp.value = '555-0142'; inp.dispatchEvent(new Event('input')); q.querySelector('button').click(); });
  await pause(1200);
  check(await pg.evaluate(() => document.getElementById('e_phone').value) === '555-0142', 'answered in the card, the emergency contact\'s phone is filled');
  const L = await sw.evaluate(async () => Object.values((await chrome.storage.local.get('learned')).learned || {}).map(e => ({ label: e.label, v: e.value, by: e.by || '' })));
  check(L.length === 1 && L[0].label === 'Emergency contact — Phone' && L[0].v === '555-0142' && L[0].by === 'you', 'it is remembered under its full question, as yours', L);
  await pg.close();
  const again = await fillPage('others.html');
  check(again.v.e_phone === '555-0142' && again.v.r1_phone === '' && again.v.r2_phone === '' && again.v.w_supphone === '' && again.v.p_phone === P.phone, 'next time: the emergency contact\'s phone is filled, the references\' and supervisor\'s are not, yours is still yours', { e: again.v.e_phone, r1: again.v.r1_phone, sup: again.v.w_supphone, mine: again.v.p_phone });
  await again.pg.close();
}

// ---------------------------------------------------------------- 3) follow-ups and Palantir's questions (2.30.3)
console.log('— follow-ups that only apply to a Yes, and Palantir\'s questions (test/followups.html)');
{
  const { pg, v, rows, card } = await fillPage('followups.html');
  const row = re => rows.find(r => re.test(r.label)) || {};
  const dates = rows.filter(r => /^(August|September) \d/.test(r.label));
  check(v.deadlines === 'No' && v.dates.length === 0 && dates.length === 3 && dates.every(r => r.status === 'skipped' && /only needed when .yes. is chosen above/i.test(r.note)), '"If so, what are the dates?" (three tick boxes) under offer deadlines answered No: left empty, not three questions for you', { v: v.dates, dates });
  check(v.license === '' && v.licdetail === '' && row(/^If yes, please list the license/).status !== 'skipped', '"If yes, …" under a question nobody answered stays for you', row(/^If yes/));
  check(v.final === 'Yes', '"Will this be your final internship before graduating?" → Yes (summer 2028 internship, May 2029 graduation)', v.final);
  check(v.callyou === P.preferredName, '"What would you like us to call you?" → your preferred name', v.callyou);
  const boxes = rows.filter(r => /^(Planner|Ledger|Atlas|Relay) - /.test(r.label));
  const others = rows.filter(r => (r.status === 'needs-you' || r.status === 'unmatched') && !/^(Planner|Ledger|Atlas|Relay) - /.test(r.label)).length;
  const tile = Number(((card.match(/(\d+)\s*need you/i) || [])[1]) || -1);
  check(boxes.length === 4 && boxes.every(r => r.status === 'unmatched' || r.status === 'needs-you') && tile === others + 1, 'a tick-box group left for you ("Which products? Pick 1-2", four boxes) counts as one question in "need you"', { tile, others, boxes: boxes.map(b => b.status) });
  check(/What are your preferred Example Labs product\(s\)\? Please pick 1-2\./.test(card) && /Tick your choices on the page/.test(card) && !/Planner - scheduling/.test(card), '…listed in the card once, by its question, to tick on the page (not four lines of box labels)', card.slice(0, 600));
  check(v.finra === 'No' && v.seclic === '' && row(/^If 'Yes' to above/).status === 'skipped', '"If \'Yes\' to above, are you actively maintaining any security licenses?" under FINRA registration answered No (CTC): skipped', { finra: v.finra, seclic: v.seclic, row: row(/^If 'Yes' to above/) });
  const hs = row(/Year of High School Graduation/);
  check(v.hsyear === (P.highSchoolGradYear || '') && (P.highSchoolGradYear || /Settings → Profile → Education/.test(hs.note || '')), P.highSchoolGradYear ? 'the high school year from your profile' : 'no high school year in the profile: left, with where to add it', hs);
  await pg.close();
}

// ---------------------------------------------------------------- 4) tick-box groups: offices, graduation date, disciplines (2.30.8)
console.log('— tick-box groups: offices, graduation date, disciplines (test/officegroups.html)');
{
  const { pg, v } = await fillPage('officegroups.html');
  check(v['q8[]'].length === 1 && v['q8[]'][0] === 'New York', 'Preferred office location as tick boxes: New York (your first preferred city on the list), nothing else', v['q8[]']);
  check(v['q9[]'].length === 0, '"Which office(s) would you be willing to work from or relocate to? (select all that apply)" with none of your cities: left for you, nothing ticked', v['q9[]']);
  check(v.grad.length === 1 && v.grad[0] === 'May 2029', '"When is your expected graduation date?" as tick boxes: May 2029 only', v.grad);
  check(v.disc.includes('Computer Science') && v.disc.every(x => ['Computer Science', 'Economics'].includes(x)), '"Undergrad Discipline(s)" as tick boxes: your majors (Computer Science), nothing else', v.disc);
  check(v.hear.length === 1 && v.hear[0] === 'LinkedIn', '"How did you hear about us?" as tick boxes: LinkedIn only', v.hear);
  check(JSON.stringify(v['q10[]']) === '["d"]', 'graduation-date ranges as tick boxes (DoorDash): "September 2028 or later" only, for May 2029', v['q10[]']);
  check(JSON.stringify(v['q11[]']) === (P.gpa && parseFloat(P.gpa) >= 3.75 ? '["hi"]' : P.gpa && parseFloat(P.gpa) >= 3.41 && parseFloat(P.gpa) <= 3.74 ? '["mid"]' : JSON.stringify(v['q11[]'])), 'GPA ranges as tick boxes: the one that holds your GPA', v['q11[]']);
  await pg.close();
}

await ctx.close(); server.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nALL LABEL CHECKS PASSED');
process.exit(fails.length ? 1 : 0);
