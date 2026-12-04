/* Settings + dashboard pages (2.24): the "Get started" checklist, search in settings, the grouped sidebar, empty states
   and the danger zone; on the dashboard the Tech / Finance filter, sorting, "Move" on board cards, follow-up dates,
   "Up next", the drawer (scrim, Esc, styled status) and the add form. Then the Privacy & data section, and both pages
   on a phone (the sidebar strip keeps the open section's link in view, no sideways scrolling) and on a short window.
   Fictional people and companies only.
   Screenshots (light/dark, 1280 and 900 wide) → test/out/pages-*.png. No server needed.
   Run: node test/pages.mjs */
import { createRequire } from 'node:module';
import { EXT } from './ext.mjs';
const { chromium } = await import('./pw.mjs');
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const root = path.resolve(new URL('..', import.meta.url).pathname);
const outDir = path.join(root, 'test', 'out'); fs.mkdirSync(outDir, { recursive: true });
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'ap-pages-'));
const ctx = await chromium.launchPersistentContext(userData, {
  headless: true, channel: 'chromium', colorScheme: 'light', deviceScaleFactor: 2, acceptDownloads: true,
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-first-run'], viewport: { width: 1280, height: 860 }
});
let sw = ctx.serviceWorkers()[0];
if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
const extId = new URL(sw.url()).host;
const pause = ms => new Promise(r => setTimeout(r, ms));
for (let i = 0; i < 40; i++) { if (await sw.evaluate(async () => !!(((await chrome.storage.local.get('profiles')).profiles || {}).common || {}).firstName)) break; await pause(250); }
for (const p of ctx.pages()) if (p.url().includes('options.html')) await p.close();

const fails = [];
const check = (cond, msg, extra) => { if (cond) console.log('  ✓', msg); else { console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra) : ''); fails.push(msg); } };
const errors = [];
const IGN = /favicon|net::ERR_|Failed to load resource|ollama|localhost:11434|api\.anthropic|raw\.githubusercontent/i;
async function page(url, vp = { width: 1280, height: 860 }) {
  const pg = await ctx.newPage(); await pg.setViewportSize(vp);
  pg.on('console', m => { if (m.type() === 'error' && !IGN.test(m.text())) errors.push(m.text().slice(0, 300)); });
  pg.on('pageerror', e => errors.push(String(e).slice(0, 300)));
  await pg.goto(`chrome-extension://${extId}/${url}`); await pause(900);
  return pg;
}
const store = (pg, keys) => pg.evaluate(k => chrome.storage.local.get(k), keys);

// ------------------------------------------------------------------ fictional data: a profile with gaps, a tracker, alerts
const NOW = Date.now(), D = 864e5;
const noonIn = n => { const t = new Date(NOW); t.setHours(12, 0, 0, 0); t.setDate(t.getDate() + n); return t.getTime(); };
await sw.evaluate(async ({ NOW, D, fuToday, fuPast, fuLater }) => {
  const { profiles = {}, settings = {} } = await chrome.storage.local.get(['profiles', 'settings']);
  const pdf = { name: 'Jordan_Example_Resume.pdf', type: 'application/pdf', base64: 'JVBERi0xLjQK' };
  profiles.common = { firstName: 'Jordan', lastName: 'Example', email: 'jordan@example.com', phone: '617-555-0100', city: 'Cambridge', country: 'United States', school: 'Example University', degree: 'Bachelor of Arts', gradYear: '2029', gpa: '', workAuthorized: 'yes', needSponsorship: '', targetTerm: 'Summer 2027', availableStart: 'June 2027', fieldTimes: { hearAbout: NOW } };
  profiles.tech = { major: 'Computer Science', resumeFile: pdf, resumeText: 'Jordan Example\nSoftware projects' };
  profiles.finance = { major: 'Economics' };
  const hist = (s, n) => [{ status: s, at: NOW - n * D }];
  const it = (id, company, title, status, mode, extra = {}) => ({ id, company, title, url: `https://example.com/jobs/${id}`, urls: [], nurl: '', key: `${company.toLowerCase().replace(/[^a-z0-9]+/g, '')}|${title.toLowerCase().replace(/[^a-z0-9]+/g, '')}`, location: 'New York, NY', status, mode, score: null, notes: '', source: 'jobs', description: '', savedAt: NOW - 10 * D, appliedAt: status === 'Saved' ? null : NOW - 8 * D, updatedAt: NOW - D, history: hist(status, 3), ...extra });
  const tracker = [
    it('p1', 'Northwind Securities', 'Investment Banking Summer Analyst', 'Saved', 'finance', { score: 64, deadline: NOW + 2 * D, deadlineText: 'Applications close soon.', savedAt: NOW - 1 * D }),
    it('p2', 'Contoso Labs', 'Software Engineering Intern', 'Saved', 'tech', { score: 71, deadline: NOW + 5 * D, savedAt: NOW - 2 * D }),
    it('p3', 'Litware', 'Backend Engineering Intern', 'Applied', 'tech', { score: 77, followUp: fuToday, updatedAt: NOW - 5 * D }),
    it('p4', 'Tailspin Capital', 'Sales & Trading Summer Analyst', 'Applied', 'finance', { score: 58, followUp: fuPast, updatedAt: NOW - 3 * D }),
    it('p5', 'Coho Group', 'Quantitative Trading Intern', 'Interviewing', 'finance', { score: 66, followUp: fuLater, history: [{ status: 'Applied', at: NOW - 20 * D }, { status: 'Interviewing', at: NOW - 4 * D }] }),
    it('p6', 'Alpine Analytics', 'Software Engineer Intern', 'Offer', 'tech', { score: 80 }),
    it('p7', 'Blue Yonder Airlines', 'Corporate Finance Intern', 'Rejected', 'finance', { score: 41 }),
    it('p8', 'Adventure Works', 'Strategy Intern', 'Applied', '', { score: null })
  ];
  await chrome.storage.local.set({ profiles, tracker, samples: [{ id: 's1', title: 'A short essay', text: 'I like building things. '.repeat(40), ts: NOW }], learned: {}, watches: [], alertFeed: [],
    jobsCache: { fetchedAt: NOW, items: [], newIds: [] }, resumeVersions: [], settings: { ...settings, connection: 'claudeai', autopilot: { ...(settings.autopilot || {}), enabled: false } } });
  await chrome.alarms.clearAll();
}, { NOW, D, fuToday: noonIn(0), fuPast: noonIn(-3), fuLater: noonIn(5) });

// ------------------------------------------------------------------ 1. Settings: Get started
console.log('settings — get started:');
const op = await page('options/options.html');
const start = await op.evaluate(() => ({ active: (document.querySelector('.sec.active') || {}).id, nav: (document.querySelector('nav a.active') || {}).textContent, items: [...document.querySelectorAll('#setup .setup-item')].map(li => ({ id: li.dataset.item, done: li.classList.contains('done') })), left: document.querySelector('#startLeft').hidden ? '' : document.querySelector('#startLeft').textContent, head: document.querySelector('#setup h2').textContent }));
console.log('start:', JSON.stringify(start));
const notDone = start.items.filter(i => !i.done).map(i => i.id);
check(start.active === 'start' && /Get started/.test(start.nav || ''), 'settings open on "Get started" (no address fragment)', start);
check(['resume-finance', 'education', 'transcript', 'auth', 'samples', 'alerts'].every(id => notDone.includes(id)) && !notDone.includes('contact') && !notDone.includes('resume-tech') && !notDone.includes('term'), 'checklist: finance resume, GPA, transcript, sponsorship, a second essay sample and job alerts are missing; contact, tech resume and term are done', notDone);
check(start.items.slice(0, notDone.length).every(i => !i.done), 'what is missing comes first', start.items.map(i => i.id));
check(start.left === String(notDone.length) && /6 things left/.test(start.head), 'the sidebar shows how many are left; the heading says it in words', { left: start.left, head: start.head });
const edu = await op.evaluate(() => document.querySelector('#setup [data-item="education"] .hint').textContent);
check(/Missing: GPA/.test(edu), 'each missing item says what is missing ("Missing: GPA.")', edu);
await op.screenshot({ path: path.join(outDir, 'pages-start-light-1280.png') });
// the transcript item jumps to the transcript upload in Profile
await op.click('#setup [data-item="transcript"] .btn'); await pause(400);
const jumped = await op.evaluate(() => ({ sec: (document.querySelector('.sec.active') || {}).id, focus: document.activeElement && document.activeElement.dataset && document.activeElement.dataset.k }));
check(jumped.sec === 'profile' && jumped.focus === '__transcript', '"Upload" on the transcript item opens Profile at the transcript upload', jumped);
// it ticks itself when the answer is saved elsewhere (no reload)
await sw.evaluate(async () => { const { profiles } = await chrome.storage.local.get('profiles'); profiles.common.needSponsorship = 'no'; await chrome.storage.local.set({ profiles }); });
await op.goto(`chrome-extension://${extId}/options/options.html#start`); await pause(200);
await sw.evaluate(async () => { const { profiles } = await chrome.storage.local.get('profiles'); profiles.common.gpa = '3.70'; await chrome.storage.local.set({ profiles }); });
const until = (pg, fn, arg) => pg.waitForFunction(fn, arg, { timeout: 8000 }).catch(() => {});   // storage events can take a moment to arrive
await until(op, () => document.querySelector('#setup [data-item="auth"]').classList.contains('done') && document.querySelector('#setup [data-item="education"]').classList.contains('done'));
const live = await op.evaluate(() => ({ auth: document.querySelector('#setup [data-item="auth"]').classList.contains('done'), edu: document.querySelector('#setup [data-item="education"]').classList.contains('done') }));
check(live.auth && live.edu, 'items tick themselves as soon as the answer is saved (sponsorship, GPA)', live);
// all done: the list folds away under "You're all set"
await sw.evaluate(async () => { const { profiles, samples } = await chrome.storage.local.get(['profiles', 'samples']); const pdf = { name: 'f.pdf', type: 'application/pdf', base64: 'JVBERi0xLjQK' }; profiles.finance.resumeFile = pdf; profiles.common.transcriptFile = { ...pdf, name: 't.pdf' }; await chrome.storage.local.set({ profiles, samples: samples.concat({ id: 's2', title: 'Another', text: 'More writing. '.repeat(30) }), watches: [{ id: 'w1', url: 'https://job-boards.greenhouse.io/contosolabs', type: 'greenhouse', token: 'contosolabs', name: 'Contoso Labs' }] }); });
await until(op, () => !!document.querySelector('#setup.all-done'));
const done = await op.evaluate(() => ({ head: document.querySelector('#setup h2').textContent, folded: !!document.querySelector('#setup details.setup-more:not([open])'), pill: document.querySelector('#startLeft').hidden }));
check(/all set/.test(done.head) && done.folded && done.pill, 'everything in: "You’re all set", the checklist folds away and the sidebar count disappears', done);
const week = await op.evaluate(() => document.querySelector('#week').textContent.replace(/\s+/g, ' '));
check(/This week/.test(week) && /Northwind Securities/.test(week) && /Closes/.test(week) && /Litware/.test(week) && /Follow up/.test(week), '"This week" lists the saved job closing soon and the follow-ups due', week.slice(0, 200));

// ------------------------------------------------------------------ 2. Settings: search, navigation, empty states, danger zone
console.log('settings — search & navigation:');
await op.keyboard.press('Escape'); await op.click('#start h1'); await op.keyboard.press('/');
check(await op.evaluate(() => document.activeElement && document.activeElement.id === 'setSearch'), '"/" jumps to Search settings');
await op.keyboard.type('sponsor'); await pause(250);
const res = await op.evaluate(() => [...document.querySelectorAll('#setResults .sr')].map(o => o.textContent));
check(res.length && /Will require visa sponsorship/.test(res[0]) && /Profile › Work eligibility/.test(res[0]), 'typing "sponsor" lists the sponsorship question first, with where it lives', res.slice(0, 3));
await op.keyboard.press('Enter'); await pause(400);
const found = await op.evaluate(() => ({ sec: (document.querySelector('.sec.active') || {}).id, k: document.activeElement && document.activeElement.dataset && document.activeElement.dataset.k, hit: !!document.querySelector('label.hit'), q: document.querySelector('#setSearch').value }));
check(found.sec === 'profile' && found.k === 'needSponsorship' && found.hit && !found.q, 'Enter opens Profile with the sponsorship answer focused and highlighted', found);
await op.fill('#setSearch', 'fields to autofill'); await pause(250);
const dash = await op.evaluate(() => [...document.querySelectorAll('#setResults .sr')].map(o => o.textContent)[0] || '');
check(/Fields to autofill/.test(dash) && /Dashboard/.test(dash), 'settings that live on the dashboard are found too ("Fields to autofill" → Dashboard)', dash);
await op.fill('#setSearch', 'zzqx'); await pause(200);
check(/No setting matches/.test(await op.textContent('#setResults')), 'no match says so');
await op.fill('#setSearch', 'restore'); await pause(200); await op.keyboard.press('ArrowDown'); await op.keyboard.press('ArrowUp');
const restore = await op.evaluate(() => (document.querySelector('#setResults .sr.on') || {}).textContent || '');
check(/Restore/.test(restore), 'arrow keys move through the results', restore);
await op.keyboard.press('Escape'); await op.keyboard.press('Escape');
const navGroups = await op.$$eval('.side nav .nav-h', hs => hs.map(h => h.textContent));
check(JSON.stringify(navGroups) === JSON.stringify(['You', 'Answers', 'AI & automation', 'Data', 'Dashboard']), 'the sidebar is grouped (You, Answers, AI & automation, Data, Dashboard)', navGroups);
await op.goto(`chrome-extension://${extId}/options/options.html#backup`); await op.reload(); await pause(700);
check(await op.evaluate(() => (document.querySelector('.sec.active') || {}).id) === 'start', 'an unknown link (#backup) shows Get started instead of a blank page');
await op.goto(`chrome-extension://${extId}/options/options.html#claude`); await op.reload(); await pause(700);
check(await op.evaluate(() => (document.querySelector('.sec.active') || {}).id === 'claude' && !!document.getElementById('apiKey') && !!document.getElementById('testApi')), 'Claude connection still opens from its link, with its own controls');
// the "check" mark: on the label's line, and gone once you have edited the field
await op.goto(`chrome-extension://${extId}/options/options.html#profile`); await op.reload(); await pause(800);
const pills = await op.evaluate(() => { const lab = k => document.querySelector(`#profileForm [data-k="${k}"]`).closest('label'); const hs = lab('hearAbout'), ws = lab('workAuthorized'), pill = ws.querySelector('.pill'); const t = ws.firstChild; const r = document.createRange(); r.selectNodeContents(t); const tr = r.getBoundingClientRect(), pr = pill.getBoundingClientRect(); return { edited: !!hs.querySelector('.pill'), pill: !!pill, sameLine: Math.abs((tr.top + tr.bottom) / 2 - (pr.top + pr.bottom) / 2) < 6 }; });
check(!pills.edited && pills.pill && pills.sameLine, '"check" sits on the label’s line, and is gone on a field you have edited', pills);
await op.goto(`chrome-extension://${extId}/options/options.html#learned`); await op.reload(); await pause(700);
const learned = await op.evaluate(() => ({ empty: /Nothing learned yet/.test(document.querySelector('#learnedList').textContent), exp: document.querySelector('#exportLearned').disabled, clr: document.querySelector('#clearLearned').disabled }));
check(learned.empty && learned.exp && learned.clr, 'Learned answers, empty: explains how answers get learned; Export and Forget all are off', learned);
await op.goto(`chrome-extension://${extId}/options/options.html#data`); await op.reload(); await pause(700);
const dz = await op.evaluate(() => ({ clear: !!document.querySelector('.danger-zone #clearAll'), restore: !!document.querySelector('.danger-zone #restoreSeed'), exp: !document.querySelector('.danger-zone #exportAll') && !!document.querySelector('#exportAll') }));
check(dz.clear && dz.restore && dz.exp, 'Backup & reset: Clear all data and Restore sit apart in a danger zone; Export stays up top', dz);

// ------------------------------------------------------------------ 3. Dashboard
console.log('dashboard:');
const tk = await page('tracker/tracker.html#applications');
await tk.evaluate(() => { localStorage.setItem('ap-view', 'board'); localStorage.removeItem('ap-mode'); localStorage.removeItem('ap-sort'); }); await tk.reload(); await tk.waitForSelector('#board .kcard'); await pause(500);
const board = await tk.evaluate(() => [...document.querySelectorAll('#board .kcard')].map(k => ({ id: k.dataset.id, cls: k.className, text: k.textContent.replace(/\s+/g, ' ') })));
check(board.find(k => k.id === 'p1').cls.includes('m-finance') && board.find(k => k.id === 'p2').cls.includes('m-tech') && /^Northwind Securities/.test(board.find(k => k.id === 'p1').text), 'board cards carry their mode (Tech blue / Finance teal edge); a card’s text starts with the company', board.slice(0, 2));
const up = await tk.evaluate(() => ({ text: document.querySelector('#dueBar').textContent.replace(/\s+/g, ' '), groups: [...document.querySelectorAll('#dueBar .nlabel')].map(l => l.textContent), over: !!document.querySelector('#dueBar .nchip.fu.over') }));
const [closingTxt, followTxt] = up.text.split('Follow up');
check(up.groups.join('|') === 'Closing this week|Follow up' && /Northwind Securities/.test(closingTxt) && /Contoso Labs/.test(closingTxt) && /Tailspin Capital.*Litware.*Coho Group/.test(followTxt || '') && !/Alpine Analytics/.test(up.text) && up.over, '"Up next": saved jobs closing this week; follow-ups due in the next 7 days, overdue first (in red)', up);
const fuCard = board.find(k => k.id === 'p3').text;
check(/Follow up today/.test(fuCard), 'a card shows its follow-up ("Follow up today")', fuCard);
await tk.screenshot({ path: path.join(outDir, 'pages-board-light-1280.png') });
await tk.click('#applications h1'); await tk.keyboard.press('/');
check(await tk.evaluate(() => document.activeElement && document.activeElement.id === 'appFilter' && !document.activeElement.value), '"/" jumps to the search box on the dashboard too');
await tk.click('#applications h1');
// Move on a card (no dragging)
const hidden = await tk.evaluate(() => getComputedStyle(document.querySelector('#board .kcard[data-id="p2"] .kmove')).visibility);
await tk.hover('#board .kcard[data-id="p2"]');
const shown = await tk.evaluate(() => getComputedStyle(document.querySelector('#board .kcard[data-id="p2"] .kmove')).visibility);
check(hidden === 'hidden' && shown === 'visible', '"Move" appears on a card when you point at it (or tab to it)', { hidden, shown });
await tk.selectOption('#board .kcard[data-id="p2"] .kmove', 'Applied');
await until(tk, () => !!document.querySelector('#board .col[data-st="Applied"] .kcard[data-id="p2"]')); await pause(150);
const moved = await sw.evaluate(async () => ((await chrome.storage.local.get('tracker')).tracker || []).find(i => i.id === 'p2'));
const inCol = await tk.evaluate(() => !!document.querySelector('#board .col[data-st="Applied"] .kcard[data-id="p2"]'));
check(moved.status === 'Applied' && moved.appliedAt && moved.history.some(h => h.status === 'Applied') && inCol, '"Move" on a card moves it to Applied (status, applied date, timeline) — no dragging needed', { status: moved.status, inCol });
check(await tk.evaluate(() => document.activeElement && document.activeElement.dataset.id === 'p2'), 'after a move the card keeps the keyboard focus in its new column');
// Tech / Finance filter
await tk.click('#modeSeg [data-m="finance"]'); await pause(500);
const fin = await tk.evaluate(() => ({ ids: [...document.querySelectorAll('#board .kcard')].map(k => k.dataset.id), all: document.querySelector('#stats .stat[data-s=""] .ap-sr').textContent, stored: localStorage.getItem('ap-mode') }));
check(JSON.stringify(fin.ids.sort()) === JSON.stringify(['p1', 'p4', 'p5', 'p7', 'p8']) && fin.all === '5' && fin.stored === 'finance', 'Finance shows finance applications (and ones with no mode); the counts follow; the choice is remembered', fin);
await tk.click('#modeSeg [data-m=""]'); await pause(400);
// sorting (table)
await tk.click('#viewSeg [data-v="table"]'); await pause(300);
const before = await tk.$$eval('#appTable tbody tr', trs => trs.map(t => t.dataset.id));
check(before[0] === 'p1', 'default order is the tracker’s own (newest first) — the first row is the first application', before);
await tk.click('#appTable th[data-sort="company"]'); await pause(400);
const byCo = await tk.$$eval('#appTable tbody td.q', tds => tds.map(t => t.textContent));
check(JSON.stringify(byCo) === JSON.stringify(byCo.slice().sort((a, b) => a.localeCompare(b))) && await tk.evaluate(() => document.querySelector('#appSort').value === 'company' && document.querySelector('#appTable th[data-sort="company"]').classList.contains('sorted')), 'clicking "Company" sorts A–Z (and the Sort menu follows)', byCo);
await tk.selectOption('#appSort', 'due'); await pause(400);
const byDue = await tk.$$eval('#appTable tbody tr', trs => trs.map(t => t.dataset.id));
check(byDue.slice(0, 3).join(',') === 'p4,p3,p1', '"Deadline or follow-up": overdue follow-up, today’s follow-up, then the job closing in 2 days', byDue);
await tk.selectOption('#appSort', ''); await tk.click('#viewSeg [data-v="board"]'); await pause(300);
// keyboard: Enter on a card opens the drawer; the drawer
await tk.focus('#board .kcard[data-id="p5"]'); await tk.keyboard.press('Enter');
await tk.waitForSelector('#drawer:not([hidden]) #dStatus', { timeout: 5000 });
const dr = await tk.evaluate(() => { const s = getComputedStyle(document.querySelector('#dStatus')); return { scrim: !document.querySelector('#scrim').hidden, radius: parseFloat(s.borderTopLeftRadius), bg: s.backgroundColor, focus: document.activeElement.id, tl: document.querySelector('#drawer .tl').textContent, fu: document.querySelector('#dFollow').value }; });
check(dr.scrim && dr.radius >= 8 && dr.focus === 'dClose', 'Enter on a card opens the drawer: the page dims, focus moves to Close, the status menu is styled like the other fields', dr);
check(!/\d{1,2}:\d{2}:\d{2}/.test(dr.tl) && /Interviewing/.test(dr.tl), 'timeline dates are short (no seconds)', dr.tl);
// (the card may already have a follow-up, so its Clear button is no sign that the new one is saved: wait for the stored
// date itself to change — on a busy machine the old one was read back here)
const fuOf = () => sw.evaluate(async () => ((await chrome.storage.local.get('tracker')).tracker || []).find(i => i.id === 'p5').followUp);
const fuBefore = await fuOf();
await tk.click('#drawer [data-fu="7"]');
await until(tk, () => !!document.querySelector('#drawer #dFollowClear'));
let fu7 = await fuOf();
for (let i = 0; i < 50 && fu7 === fuBefore; i++) { await new Promise(r => setTimeout(r, 100)); fu7 = await fuOf(); }
const exp7 = (() => { const t = new Date(); t.setHours(12, 0, 0, 0); t.setDate(t.getDate() + 7); return t.getTime(); })();
check(fu7 === exp7 && await tk.evaluate(() => /Follow up/.test(document.querySelector('#drawer .dline .due.fu') ? document.querySelector('#drawer .dline .due.fu').textContent : '')), '"In 1 week" sets the follow-up a week out (shown next to it)', { fu7: new Date(fu7).toString(), exp7: new Date(exp7).toString() });
await tk.screenshot({ path: path.join(outDir, 'pages-drawer-light-1280.png') });
await tk.click('#dFollowClear');
await until(tk, () => !document.querySelector('#drawer #dFollowClear'));
check(!(await sw.evaluate(async () => ((await chrome.storage.local.get('tracker')).tracker || []).find(i => i.id === 'p5').followUp)), 'Clear removes the follow-up');
await tk.keyboard.press('Escape'); await pause(200);
const closed = await tk.evaluate(() => ({ drawer: document.querySelector('#drawer').hidden, scrim: document.querySelector('#scrim').hidden, focus: document.activeElement && document.activeElement.dataset.id }));
check(closed.drawer && closed.scrim && closed.focus === 'p5', 'Esc closes the drawer and the dimming; focus goes back to the card', closed);
await tk.click('#board .kcard[data-id="p1"]'); await tk.waitForSelector('#drawer:not([hidden])'); await tk.mouse.click(420, 300); await pause(300);
check(await tk.evaluate(() => document.querySelector('#drawer').hidden), 'clicking the dimmed page closes the drawer');
// add a job by hand: mode and your own deadline
await tk.click('#addJob'); await tk.fill('#nCompany', 'Fabrikam Partners'); await tk.fill('#nTitle', 'M&A Summer Analyst'); await tk.selectOption('#nMode', 'finance');
const dl = new Date(NOW + 9 * D), dlYmd = `${dl.getFullYear()}-${String(dl.getMonth() + 1).padStart(2, '0')}-${String(dl.getDate()).padStart(2, '0')}`;
await tk.fill('#nDeadline', dlYmd); await tk.click('#nSave'); await pause(900);
const added = await sw.evaluate(async () => ((await chrome.storage.local.get('tracker')).tracker || []).find(i => i.company === 'Fabrikam Partners'));
check(added && added.mode === 'finance' && added.deadlineBy === 'you' && new Date(added.deadline).toDateString() === dl.toDateString() && added.status === 'Saved', '+ Add job keeps the mode and a deadline you set (marked as yours)', added && { mode: added.mode, by: added.deadlineBy, d: new Date(added.deadline).toDateString() });
// CSV has the follow-up column
const [csvDl] = await Promise.all([tk.waitForEvent('download', { timeout: 8000 }).catch(() => null), tk.click('#exportCsv')]);
const csv = csvDl ? fs.readFileSync(await csvDl.path(), 'utf8') : '';
check(/^company,title,status,score,mode,savedAt,appliedAt,deadlineAt,url,notes,followUpAt/.test(csv) && csv.split('\n').length === 10, 'Export CSV keeps its columns and adds followUpAt', csv.split('\n')[0]);
// filters that match nothing, then an empty tracker
await tk.fill('#appFilter', 'zzqx'); await pause(400);
const none = await tk.evaluate(() => ({ es: !document.querySelector('#appEmptyState').hidden && /Nothing matches/.test(document.querySelector('#appEmptyState').textContent), board: document.querySelector('#board').hidden }));
await tk.click('#appEmptyState [data-act="clear"]'); await pause(400);
check(none.es && none.board && await tk.evaluate(() => !document.querySelector('#board').hidden && !document.querySelector('#appFilter').value), 'a search that matches nothing says so, and "Show all applications" clears it', none);
await sw.evaluate(async () => { await chrome.storage.local.set({ tracker: [] }); });
await until(tk, () => !document.querySelector('#appEmptyState').hidden && /No applications yet/.test(document.querySelector('#appEmptyState').textContent));
const first = await tk.evaluate(() => ({ es: !document.querySelector('#appEmptyState').hidden ? document.querySelector('#appEmptyState').textContent.replace(/\s+/g, ' ') : '', board: document.querySelector('#board').hidden, table: document.querySelector('#tableCard').hidden, bar: document.querySelector('#dueBar').hidden }));
check(/No applications yet/.test(first.es) && /Find internships/.test(first.es) && /Import/.test(first.es) && first.board && first.table && first.bar, 'an empty tracker: what lands here and three ways to start (Find internships, Import, Add)', first);
await tk.screenshot({ path: path.join(outDir, 'pages-empty-light-1280.png') });
await tk.goto(`chrome-extension://${extId}/tracker/tracker.html#nope`); await tk.reload(); await pause(500);
check(await tk.evaluate(() => (document.querySelector('.sec.active') || {}).id) === 'applications', 'an unknown dashboard link shows Applications instead of a blank page');
await tk.goto(`chrome-extension://${extId}/tracker/tracker.html#resumes`); await tk.reload(); await pause(700);
check(/No AI documents yet/.test(await tk.textContent('#versionList')), 'AI documents, empty: says what lands there (cover letters too, not just resumes)');

// ------------------------------------------------------------------ 4. narrow windows and dark mode (screenshots + layout)
console.log('layout:');
const narrow = await page('options/options.html#profile', { width: 900, height: 860 });
const bar = await narrow.evaluate(() => { const s = document.querySelector('.side').getBoundingClientRect(); return { h: Math.round(s.height), w: Math.round(s.width), hScroll: document.documentElement.scrollWidth > document.documentElement.clientWidth }; });
check(bar.h < 140 && !bar.hScroll, 'at 900px the sidebar is a slim bar at the top (not a screen of links), no sideways scrolling', bar);
await narrow.screenshot({ path: path.join(outDir, 'pages-profile-light-900.png') });
await narrow.goto(`chrome-extension://${extId}/options/options.html#learned`); await narrow.reload(); await pause(700);
const shortBar = await narrow.evaluate(() => Math.round(document.querySelector('.side').getBoundingClientRect().height));
check(shortBar < 140, 'on a short page the bar stays slim too (no stretching to fill the window)', shortBar);
const wide = await page('options/options.html#start');
const side = await wide.evaluate(() => { const s = document.querySelector('.side').getBoundingClientRect(); return { top: Math.round(s.top), bottom: Math.round(innerHeight - s.bottom) }; });
check(side.top === 12 && side.bottom === 12, 'the sidebar keeps a 12px margin top and bottom (it used to run off the bottom)', side);
for (const scheme of ['dark']) {
  await wide.emulateMedia({ colorScheme: scheme }); await wide.reload(); await pause(800);
  await wide.screenshot({ path: path.join(outDir, `pages-start-${scheme}-1280.png`) });
}

// ------------------------------------------------------------------ 5. Privacy & data; the sidebar on phones and short windows
console.log('privacy & data:');
{
  const pv = await page('options/options.html#start');
  const where = await pv.evaluate(() => { const a = document.querySelector('.side nav a[href="#privacy"]'); if (!a) return null; let h = a; while (h && !h.classList.contains('nav-h')) h = h.previousElementSibling; return { text: a.textContent.trim(), prev: a.previousElementSibling && a.previousElementSibling.getAttribute('href'), group: h && h.textContent }; });
  check(where && where.text === 'Privacy & data' && where.prev === '#data' && where.group === 'Data', 'the sidebar has "Privacy & data" in its Data group, right after Backup & reset', where);
  await pv.click('.side nav a[href="#privacy"]'); await pause(500);
  const priv = await pv.evaluate(() => { const s = document.getElementById('privacy'); return { active: !!s && s.classList.contains('active'), nav: (document.querySelector('.side nav a.active') || {}).textContent, heads: s ? [...s.querySelectorAll('h2')].map(h => h.textContent) : [], text: s ? s.textContent.replace(/\s+/g, ' ') : '', backup: !!(s && s.querySelector('a[href="#data"]')) }; });
  check(priv.active && priv.nav === 'Privacy & data', 'clicking it opens the Privacy & data section (and marks it in the sidebar)', { active: priv.active, nav: priv.nav });
  check(/no server/.test(priv.text) && /extension storage/.test(priv.text) && /Claude API/.test(priv.text) && /Ollama/.test(priv.text) && /No analytics, no tracking, no ads/.test(priv.text) && /Clear all data/.test(priv.text) && priv.backup,
    '…it says what is stored and where, what leaves the browser and when, what is never collected, and how to export or delete it all (with a link to Backup & reset)', priv.heads);
  await pv.click('#privacy a[href="#data"]'); await pause(400);
  check(await pv.evaluate(() => (document.querySelector('.sec.active') || {}).id === 'data'), '"Open Backup & reset" goes there');
  await pv.fill('#setSearch', 'privacy'); await pause(250);
  const byName = await pv.evaluate(() => (document.querySelector('#setResults .sr') || {}).textContent || '');
  await pv.fill('#setSearch', 'analytics'); await pause(250);
  const byTopic = await pv.evaluate(() => (document.querySelector('#setResults .sr') || {}).textContent || '');
  check(/^Privacy & data/.test(byName) && /^Privacy & data/.test(byTopic), 'Search settings finds it by name ("privacy") and by what it covers ("analytics")', { byName, byTopic });
  await pv.keyboard.press('Enter'); await pause(400);
  check(await pv.evaluate(() => (document.querySelector('.sec.active') || {}).id === 'privacy'), '…and Enter opens it');
  await pv.close();
}
console.log('phones and short windows:');
{
  // a learned answer and two applications, so the tables are there to be measured
  await sw.evaluate(async ({ NOW }) => {
    const it = (id, company, title, status, mode) => ({ id, company, title, url: `https://example.com/jobs/${id}`, urls: [], key: id, location: 'Boston, MA', status, mode, score: 66, notes: '', source: 'jobs', savedAt: NOW, appliedAt: status === 'Saved' ? null : NOW, updatedAt: NOW, history: [{ status, at: NOW }] });
    await chrome.storage.local.set({ learned: { l1: { id: 'l1', by: 'you', label: 'How did you hear about this position?', normLabel: 'how did you hear about this position', kind: 'select', value: 'Career fair', optionText: 'Career fair', host: 'boards.example.com', mode: 'tech', ts: NOW } },
      tracker: [it('n1', 'Northwind Securities', 'Investment Banking Summer Analyst', 'Saved', 'finance'), it('n2', 'Litware', 'Backend Engineering Intern', 'Applied', 'tech')] });
  }, { NOW });
  const ph = await page('options/options.html#data', { width: 390, height: 844 });
  const strip = () => ph.evaluate(() => { const n = document.querySelector('.side nav'), a = n.querySelector('a.active'), nr = n.getBoundingClientRect(), ar = a.getBoundingClientRect(); return { active: a.getAttribute('href'), inView: ar.left >= nr.left - 1 && ar.right <= nr.right + 1, sideways: n.scrollWidth > n.clientWidth, fade: n.classList.contains('fade-x'), left: n.style.getPropertyValue('--fade-start'), right: n.style.getPropertyValue('--fade-end') }; });
  const s1 = await strip();
  check(s1.active === '#data' && s1.sideways && s1.inView && s1.fade && s1.left !== '0px' && s1.right !== '0px', 'at 390px the sidebar is a strip that scrolls sideways: the open section’s link (Backup & reset) is in view, and both edges fade where links are hidden', s1);
  await ph.evaluate(() => { location.hash = '#profile'; }); await pause(600);
  const s2 = await strip();
  check(s2.active === '#profile' && s2.inView && s2.left === '0px' && s2.right !== '0px', 'another section (from the address): its link comes into view; nothing hidden on the left, so no fade there', s2);
  await ph.fill('#setSearch', 'forget all'); await pause(250); await ph.keyboard.press('Enter'); await pause(800);
  const s3 = await strip();
  check(s3.active === '#learned' && s3.inView, 'a search result in another section brings that section’s link into view too', s3);
  const note = async () => ph.evaluate(() => { const n = document.getElementById('saveState'), cs = getComputedStyle(n); return { shown: cs.display !== 'none' && cs.visibility !== 'hidden', cut: n.scrollWidth > n.clientWidth + 1 }; });
  const n390 = await note();
  check(!n390.shown, 'on a phone the "All changes save automatically" note is hidden, not cut off', n390);
  const wideSecs = [];
  for (const sec of ['start', 'profile', 'resumes', 'samples', 'standard', 'claude', 'autopilot', 'learned', 'data', 'privacy']) {
    await ph.evaluate(s => { location.hash = '#' + s; }, sec); await pause(350);
    const over = await ph.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (over > 0) wideSecs.push(`${sec} +${over}px`);
  }
  check(!wideSecs.length, 'no sideways scrolling at 390px in any Settings section (the learned answers table used to make the page 456px wide)', wideSecs);
  await ph.setViewportSize({ width: 768, height: 1024 }); await pause(500);
  const n768 = await note();
  check(n768.shown && !n768.cut, 'with room for it (768px) the note shows in full', n768);
  await ph.close();
  const tp = await page('tracker/tracker.html#applications', { width: 390, height: 844 });
  const overT = [];
  for (const [w, h] of [[390, 844], [360, 740]]) {
    await tp.setViewportSize({ width: w, height: h });
    for (const v of ['board', 'table']) {
      await tp.click(`#viewSeg [data-v="${v}"]`); await pause(350);
      const o = await tp.evaluate(() => ({ page: document.documentElement.scrollWidth - document.documentElement.clientWidth, buttons: [...document.querySelectorAll('.head-acts .btn')].filter(b => b.scrollWidth > b.clientWidth + 1 || b.getBoundingClientRect().right > innerWidth).map(b => b.textContent) }));
      if (o.page > 0 || o.buttons.length) overT.push({ w, v, ...o });
    }
  }
  check(!overT.length, 'the dashboard at 390px and 360px: no sideways scrolling (board or table), and "+ Add job", "Import applied…" and "Export CSV" are never cut off', overT);
  const tStrip = await tp.evaluate(() => { location.hash = '#alerts'; return new Promise(r => setTimeout(() => { const n = document.querySelector('.side nav'), a = n.querySelector('a.active'), nr = n.getBoundingClientRect(), ar = a.getBoundingClientRect(); r({ active: a.getAttribute('href'), inView: ar.left >= nr.left - 1 && ar.right <= nr.right + 1 }); }, 600)); });
  check(tStrip.active === '#alerts' && tStrip.inView, 'the dashboard’s strip does the same (Job alerts, off-screen at first, comes into view)', tStrip);
  await tp.close();
  const sh = await page('options/options.html#privacy', { width: 1024, height: 576 });
  const tall = await sh.evaluate(() => { const n = document.querySelector('.side nav'), a = n.querySelector('a.active'), nr = n.getBoundingClientRect(), ar = a.getBoundingClientRect(); return { active: a.getAttribute('href'), inView: ar.top >= nr.top - 1 && ar.bottom <= nr.bottom + 1, scrolls: n.scrollHeight > n.clientHeight, fade: n.classList.contains('fade-y'), bottom: Math.round(innerHeight - document.querySelector('.side').getBoundingClientRect().bottom) }; });
  check(tall.active === '#privacy' && tall.inView && (!tall.scrolls || tall.fade) && tall.bottom >= 0, 'a short window (1024×576): the open section’s link is in view, and if the links scroll their edge fades', tall);
  await sh.close();
  await sw.evaluate(async () => { await chrome.storage.local.set({ learned: {}, tracker: [] }); });
}
// several edits in one sitting: every one must reach storage. (After the first save the page used to swap its data for
// a fresh copy, so every later edit went to an orphan: "Saved ✓", and nothing stored.)
console.log('settings — every edit is saved, not just the first:');
{
  await op.goto(`chrome-extension://${extId}/options/options.html#profile`); await op.reload(); await pause(800);
  const edit = async (sel, v) => { await op.fill(sel, v); await pause(650); };            // (longer than the 300 ms save delay)
  await edit('#profileForm [data-k="pronouns"]', 'they/them');
  await edit('#profileForm [data-k="preferredName"]', 'Sam');
  await edit('#profileForm [data-k="city"]', 'Providence');
  await op.fill('#profileForm [data-k="middleName"]', ''); await op.focus('#profileForm [data-k="middleName"]');
  await op.keyboard.type('Quin'); await pause(650); await op.keyboard.type('cy'); await pause(650);   // a pause in the middle of a word
  // (the save is 300 ms behind the last key; on a busy machine give it a few seconds before judging)
  const settled = async (read, ok) => { let v; for (let i = 0; i < 25; i++) { v = await read(); if (ok(v)) break; await pause(200); } return v; };
  let st = await settled(() => sw.evaluate(async () => (await chrome.storage.local.get('profiles')).profiles), p => p.common.middleName === 'Quincy');
  check(st.common.pronouns === 'they/them' && st.common.preferredName === 'Sam' && st.common.city === 'Providence' && st.common.middleName === 'Quincy', 'four profile edits in a row, the last typed with a pause: all four are stored', { pronouns: st.common.pronouns, preferredName: st.common.preferredName, city: st.common.city, middleName: st.common.middleName });
  // the mode sections, an experience, a setting and a learned answer — after those saves
  await op.evaluate(() => { location.hash = '#resumes'; }); await pause(500);
  const modeEdits = await op.evaluate(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const card = document.querySelector('.mode-card[data-mode="tech"]');
    const set = async (inp, v) => { inp.value = v; inp.dispatchEvent(new Event('input', { bubbles: true })); await wait(650); };
    const labelled = t => Array.from(card.querySelectorAll('label')).find(l => l.firstChild && String(l.firstChild.textContent || '').trim().toLowerCase().startsWith(t));
    const head = labelled('headline'); if (head) await set(head.querySelector('input, textarea'), 'Data-minded builder');
    const add = Array.from(card.querySelectorAll('button')).find(b => /\+ Add experience/.test(b.textContent)); add.click(); await wait(650);
    const exp = card.querySelector('.exp'); const ins = exp.querySelectorAll('input');
    await set(ins[0], 'Tailspin Toys'); await set(ins[1], 'Research Assistant');
    await set(exp.querySelector('textarea'), 'Built a pricing dashboard');
    return { head: !!head };
  });
  await op.evaluate(() => { location.hash = '#claude'; }); await pause(400);
  await op.evaluate(() => { const c = document.getElementById('learnFromEdits'); c.click(); }); await pause(650);
  st = await settled(() => sw.evaluate(async () => (await chrome.storage.local.get(['profiles', 'settings']))), d => d.settings.learnFromEdits === false && ((d.profiles.tech.experiences || [])[0] || {}).description === 'Built a pricing dashboard');
  const e0 = (st.profiles.tech.experiences || [])[0] || {};
  check((!modeEdits.head || st.profiles.tech.headline === 'Data-minded builder') && e0.company === 'Tailspin Toys' && e0.title === 'Research Assistant' && e0.description === 'Built a pricing dashboard', '…then a headline, a new experience (three fields, one after another) and its description: all stored', { headline: st.profiles.tech.headline, e0 });
  check(st.settings.learnFromEdits === false, '…and a setting switched off after all that is stored too', st.settings.learnFromEdits);
  await op.evaluate(() => { document.getElementById('learnFromEdits').click(); }); await pause(650);
  // changes made elsewhere while the page is open are folded in without cutting the inputs loose
  await sw.evaluate(async () => { const { profiles } = await chrome.storage.local.get('profiles'); profiles.common.zip = '02912'; await chrome.storage.local.set({ profiles }); });
  await pause(500);
  await op.evaluate(() => { location.hash = '#profile'; }); await pause(400);
  await edit('#profileForm [data-k="state"]', 'RI');
  st = await settled(() => sw.evaluate(async () => (await chrome.storage.local.get('profiles')).profiles), p => p.common.state === 'RI');
  check(st.common.zip === '02912' && st.common.state === 'RI' && st.common.city === 'Providence', 'a change made elsewhere (the card, another tab) is kept, and the next edit here is still saved', { zip: st.common.zip, state: st.common.state, city: st.common.city });
  await op.reload(); await pause(900);
  const shown = await op.evaluate(() => ({ city: document.querySelector('#profileForm [data-k="city"]').value, state: document.querySelector('#profileForm [data-k="state"]').value, mid: document.querySelector('#profileForm [data-k="middleName"]').value }));
  check(shown.city === 'Providence' && shown.state === 'RI' && shown.mid === 'Quincy', 'after a reload the form shows what was typed', shown);
}
await narrow.close(); await wide.close(); await op.close(); await tk.close();

check(!errors.length, 'no console or page errors on the settings and dashboard pages', errors.slice(0, 5));
await ctx.close(); fs.rmSync(userData, { recursive: true, force: true });
if (fails.length) { console.log(`\n${fails.length} FAILED`); process.exit(1); }
console.log('\nALL PAGES CHECKS PASSED');
