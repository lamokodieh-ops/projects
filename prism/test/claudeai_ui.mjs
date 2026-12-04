/* The claude.ai round trip, as Jo sees it (no API key): "Write in claude.ai" on an essay card or the all-at-once card
   starts a job; the card says what to do and what is happening ("Press Send in the claude.ai tab…", "Claude is
   writing…"); the answer lands in its box tagged "claude.ai · check" with any warnings, and goes on the page only when
   Jo presses "Insert into form". A reply Prism could not read, an error or a timeout makes "Paste answer" the way
   back. The toolbar popup closes when Jo clicks into claude.ai, so a popup opened again shows the answer that came back
   meanwhile; the drawer in the card follows every step live and starts in the card's Tech/Finance choice. Settings:
   "Build structured profile with claude.ai…" puts the JSON in the box, and Jo still clicks "Import JSON".
   This suite tests the screens: it drives the job states in session storage (claudeaiJobs) the way the background
   does. Without the background's round trip (an older build) it stands in for claudeai.run / claudeai.cancel.
   Fictional profile only. Run: node test/claudeai_ui.mjs   (AP_PORT=… picks the port; default 8871) */
import { createRequire } from 'node:module';
import { EXT } from './ext.mjs';
const { chromium } = await import('./pw.mjs');
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
const PORT = Number(process.env.AP_PORT) || 8871;
const root = path.resolve(new URL('..', import.meta.url).pathname);
const server = http.createServer((req, res) => {
  const f = path.join(root, 'test', decodeURIComponent(req.url.split('?')[0]).replace(/^\/$/, '/form.html'));
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('nope'); return; }
  res.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html' : 'application/octet-stream' }); res.end(fs.readFileSync(f));
});
await new Promise(r => server.listen(PORT, r));
const userData = fs.mkdtempSync(path.join(process.env.AP_TMP || os.tmpdir(), 'ap-cui-'));
const ctx = await chromium.launchPersistentContext(userData, { headless: true, channel: 'chromium', args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-first-run', '--proxy-server=127.0.0.1:9'], viewport: { width: 1280, height: 900 } });
const fails = [];
const check = (cond, msg, extra) => { if (cond) console.log('  ✓', msg); else { console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 600) : ''); fails.push(msg); } };
const pause = ms => new Promise(r => setTimeout(r, ms));
try {
  // claude.ai never loads here: the screens are under test, the states are set below as the background sets them
  await ctx.route('https://claude.ai/**', r => r.abort());
  let sw = ctx.serviceWorkers()[0]; if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
  const extId = new URL(sw.url()).host; await pause(900);
  for (const p of ctx.pages()) if (p.url().includes('options.html')) await p.close();
  await sw.evaluate(async () => {
    const { settings } = await chrome.storage.local.get('settings');
    await chrome.storage.local.set({
      learned: {}, samples: [],
      settings: { ...settings, aiMapping: false, connection: 'claudeai', apiKey: '', autoEssays: false, ollamaAuto: false, ollamaUrl: 'http://localhost:9', mode: 'tech' },
      profiles: { common: { firstName: 'Sam', lastName: 'Lee', email: 'sam.lee@example.com', phone: '555-0100', school: 'Example University' }, tech: { coursework: 'Data Structures, Linear Algebra, Probability', resumeText: 'Sam Lee. Example University, B.S. Computer Science. Built a course planner app used by 300 students.', coverLetter: 'Dear Hiring Team,\n\nI would like to join {company} as {role}. I study computer science at Example University.\n\nSincerely,\n{name}' }, finance: { coursework: 'Data Structures, Linear Algebra, Probability' } }
    });
  });

  // ------------------------------------------------------------ helpers
  const jobs = () => sw.evaluate(async () => (await chrome.storage.session.get('claudeaiJobs')).claudeaiJobs || {});
  const jobOf = async key => Object.values(await jobs()).filter(j => j.key === key).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0] || null;
  const setJob = (key, patch) => sw.evaluate(async ({ key, patch }) => {
    const { claudeaiJobs = {} } = await chrome.storage.session.get('claudeaiJobs');
    const j = Object.values(claudeaiJobs).filter(x => x.key === key).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0];
    if (!j) return null;
    Object.assign(j, patch, { updatedAt: Date.now() });
    await chrome.storage.session.set({ claudeaiJobs });
    return j.jobId;
  }, { key, patch });
  // the job a click just started (not the one before it for the same key)
  const seen = {};
  const waitJob = async (key, ms = 8000) => { for (let i = 0; i < ms / 100; i++) { const j = await jobOf(key); if (j && j.jobId !== seen[key]) { seen[key] = j.jobId; return j; } await pause(100); } return null; };
  // the background's claudeai.run, if this build has none (the real one opens claude.ai and follows the reply)
  async function standIn(page) {
    const has = await page.evaluate(() => new Promise(res => chrome.runtime.sendMessage({ type: 'claudeai.cancel', jobId: 'none' }, r => res(!chrome.runtime.lastError || !/port closed|receiving end/i.test(chrome.runtime.lastError.message)))));
    if (has) return 'background';
    await sw.evaluate(() => {
      if (self.__standIn) return; self.__standIn = true;
      chrome.runtime.onMessage.addListener((m, sender, reply) => {
        if (!m || (m.type !== 'claudeai.run' && m.type !== 'claudeai.cancel')) return false;
        (async () => {
          const { claudeaiJobs = {} } = await chrome.storage.session.get('claudeaiJobs');
          if (m.type === 'claudeai.run') {
            for (const [id, j] of Object.entries(claudeaiJobs)) if (j.key === m.key) delete claudeaiJobs[id];
            const tab = await chrome.tabs.create({ url: 'https://claude.ai/new', active: false });
            const jobId = 'j' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
            claudeaiJobs[jobId] = { jobId, key: m.key, kind: m.kind, status: 'waiting-send', tabId: tab.id, returnTabId: m.returnTabId, createdAt: Date.now(), updatedAt: Date.now(), meta: m.meta, prefilled: true, promptChars: String(m.prompt || '').length };
            await chrome.storage.session.set({ claudeaiJobs });
            reply({ ok: true, result: { jobId, tabId: tab.id, prefilled: true } });
          } else {
            const j = claudeaiJobs[m.jobId]; if (j) { j.status = 'cancelled'; j.updatedAt = Date.now(); await chrome.storage.session.set({ claudeaiJobs }); }
            reply({ ok: true, result: { ok: true } });
          }
        })();
        return true;
      });
    });
    return 'stand-in';
  }
  const clip = page => page.evaluate(() => { window.__clip = ''; window.__clipIn = ''; navigator.clipboard.writeText = async t => { window.__clip = String(t); }; navigator.clipboard.readText = async () => window.__clipIn; });
  // one card, as Jo sees it
  const cardInfo = (page, hasText) => page.evaluate(ht => {
    const c = Array.from(document.querySelectorAll('#essayList .essay')).find(x => ht === '__batch' ? x.classList.contains('batch') : !x.classList.contains('batch') && (x.querySelector('.q') || {}).textContent.includes(ht));
    if (!c) return null;
    const line = c.querySelector('.job'), mem = c.querySelector('.mem'), btn = t => Array.from(c.querySelectorAll('button')).find(b => b.textContent.trim() === t);
    return {
      id: c.dataset.id, line: line && !line.hidden ? line.textContent.replace(/\s+/g, ' ').trim() : '', lineClass: line ? line.className : '', tag: line && !line.hidden && line.querySelector('.tag') ? line.querySelector('.tag').textContent : '',
      mem: mem && !mem.hidden ? mem.textContent.replace(/\s+/g, ' ').trim() : '', box: (c.querySelector('textarea') || {}).value || '',
      buttons: Array.from((c.querySelector('.btns') || c).querySelectorAll('button')).map(b => b.textContent.trim()),
      paste: btn('Paste answer') || btn('Paste all answers') ? (btn('Paste answer') || btn('Paste all answers')).className : '',
      writeDisabled: !!(Array.from(c.querySelectorAll('button')).find(b => /^Write .*in claude\.ai$/.test(b.textContent.trim())) || {}).disabled,
      cancel: !!(line && !line.hidden && Array.from(line.querySelectorAll('button')).some(b => b.textContent.trim() === 'Cancel'))
    };
  }, hasText);
  const click = (page, hasText, label) => page.evaluate(({ ht, label }) => {
    const c = Array.from(document.querySelectorAll('#essayList .essay')).find(x => ht === '__batch' ? x.classList.contains('batch') : !x.classList.contains('batch') && (x.querySelector('.q') || {}).textContent.includes(ht));
    const b = c && Array.from(c.querySelectorAll('button')).find(x => x.textContent.trim() === label); if (b) b.click(); return !!b;
  }, { ht: hasText, label });
  const waitFor = async (fn, ms = 6000) => { let v; for (let i = 0; i < ms / 100; i++) { v = await fn(); if (v) return v; await pause(100); } return v; };
  const WHY = 'Why do you want to work at Virtu', PROJECT = 'project you are proud of';
  const A1 = 'I want to learn how a market maker prices risk across thousands of instruments. In my statistics course I built a small quoting simulator, and I would like to see how the real thing is done.';
  const A2 = 'I built a course planner that 300 students at my school use each term. It reads the catalog, checks prerequisites and warns about time clashes, and it taught me to test against real data.';
  const formUrl = `http://localhost:${PORT}/form.html`;

  // ------------------------------------------------------------ the toolbar popup
  console.log('— the popup: one chat for all the questions');
  const form = await ctx.newPage(); await form.goto(formUrl); await form.bringToFront(); await pause(500);
  let pp = await ctx.newPage(); await pp.goto(`chrome-extension://${extId}/popup/popup.html`); await pp.waitForSelector('#scanBtn');
  const engine = await standIn(pp);
  console.log('    (claudeai.run from: ' + engine + ')');
  await clip(pp);
  await pp.click('#scanBtn');
  await pp.waitForFunction(() => /Filled \d+/.test(document.querySelector('#status').textContent), null, { timeout: 60000 });
  await pp.click('.tab[data-tab="essays"]'); await pause(300);
  let b = await cardInfo(pp, '__batch'), w = await cardInfo(pp, WHY);
  check(b && JSON.stringify(b.buttons) === JSON.stringify(['Write all 2 in claude.ai', 'Paste all answers', 'Insert all']) && !b.line, 'the all-at-once card: "Write all 2 in claude.ai", "Paste all answers", "Insert all", and no job line yet', b);
  check(w && JSON.stringify(w.buttons) === JSON.stringify(['Write in claude.ai', 'Paste answer']) && !w.line, 'an essay card: "Write in claude.ai" and "Paste answer" (no API key, no local model)', w);
  await click(pp, '__batch', 'Write all 2 in claude.ai');
  const bKey = `batch:${formUrl}`;
  let job = await waitJob(bKey);
  check(job && job.kind === 'batch' && job.meta && job.meta.count === 2 && Array.isArray(job.meta.questions) && job.meta.questions.length === 2 && /Virtu/.test(job.meta.questions[0].question) && job.meta.questions[1].maxlength === 1500 && Array.isArray(job.meta.ids), 'one batch job for the page, keyed batch:<page url>, with both questions and their limits for the finishing step', job && { key: job.key, kind: job.kind, meta: job.meta });
  check(/=== ANSWER 1 ===/.test(await pp.evaluate(() => window.__clip)), 'the prompt (both questions, "=== ANSWER n ===" lines) is also on the clipboard, in case the message box stays empty');
  await setJob(bKey, { status: 'waiting-send' });
  b = await waitFor(async () => { const x = await cardInfo(pp, '__batch'); return x && /Press Send/.test(x.line) ? x : null; });
  check(b && b.line.startsWith('Press Send in the claude.ai tab. Prism brings the answers back here.') && b.cancel && b.writeDisabled, 'waiting: "Press Send in the claude.ai tab. Prism brings the answers back here.", with a Cancel; the button cannot start a second chat', b);
  await setJob(bKey, { status: 'writing' });
  b = await waitFor(async () => { const x = await cardInfo(pp, '__batch'); return x && /writing/.test(x.line) ? x : null; });
  check(b && b.line.startsWith('Claude is writing…'), 'then: "Claude is writing…"', b);
  check(await form.evaluate(() => document.getElementById('why').value === '' && document.getElementById('project').value === ''), 'nothing is on the page while it writes');
  await setJob(bKey, { status: 'done', text: `=== ANSWER 1 ===\n${A1}\n=== ANSWER 2 ===\n${A2}`, answers: [{ text: A1, warnings: [] }, { text: A2, warnings: ['not in your profile or resume: 300'] }], warnings: [] });
  await waitFor(async () => ((await cardInfo(pp, PROJECT)) || {}).box === A2);
  w = await cardInfo(pp, WHY); let p2 = await cardInfo(pp, PROJECT); b = await cardInfo(pp, '__batch');
  check(w.box === A1 && p2.box === A2, 'done: each answer is in its own question\'s box', { why: w.box.slice(0, 40), project: p2.box.slice(0, 40) });
  check(w.tag === 'claude.ai · check' && p2.tag === 'claude.ai · check', 'each draft is tagged "claude.ai · check"', [w.line, p2.line]);
  check(/Check before inserting: not in your profile or resume: 300/.test(p2.mem) && !w.mem, 'a warning from the finishing step shows on its own card', p2.mem);
  check(/2 answers came back/.test(b.line) && b.tag === 'claude.ai · check', 'the all-at-once card says both came back', b.line);
  check(/2 answers from claude\.ai are in their boxes/.test(await pp.textContent('#status')), 'and so does the status line', await pp.textContent('#status'));
  check(await form.evaluate(() => document.getElementById('why').value === '' && document.getElementById('project').value === ''), 'still nothing on the page: it goes there only with "Insert"');

  console.log('— the popup: one question');
  await click(pp, WHY, 'Write in claude.ai');
  const wKey = `essay:${formUrl}#${w.id}`;
  job = await waitJob(wKey);
  check(job && job.kind === 'essay' && job.meta && /Virtu/.test(job.meta.question) && job.meta.fieldId === w.id && job.meta.mode === 'tech', 'one job, keyed essay:<page url>#<field id>, with the question for the finishing step', job && { key: job.key, meta: job.meta });
  const formTab = await sw.evaluate(async u => ((await chrome.tabs.query({ url: u }))[0] || {}).id, formUrl);
  check(job && job.returnTabId === formTab, 'it brings Jo back to the application tab afterwards (returnTabId)', job && { returnTabId: job.returnTabId, formTab });
  await setJob(wKey, { status: 'waiting-send' });
  w = await waitFor(async () => { const x = await cardInfo(pp, WHY); return x && /Press Send/.test(x.line) ? x : null; });
  check(w && w.line.startsWith('Press Send in the claude.ai tab. Prism brings the answer back here.') && w.cancel && w.writeDisabled && w.paste === 'ghost', '"Press Send in the claude.ai tab. Prism brings the answer back here." (and Cancel)', w);
  await setJob(wKey, { status: 'writing' });
  w = await waitFor(async () => { const x = await cardInfo(pp, WHY); return x && /^Claude is writing…/.test(x.line) ? x : null; });
  check(!!w, '"Claude is writing…"', await cardInfo(pp, WHY));
  const A1b = A1 + ' I also like that the team is small.';
  await setJob(wKey, { status: 'done', text: A1b, warnings: ['cut to 900 characters to fit the limit: read the last sentence'] });
  w = await waitFor(async () => { const x = await cardInfo(pp, WHY); return x && x.box === A1b ? x : null; });
  check(w && w.tag === 'claude.ai · check' && /Read it before you insert it/.test(w.line), 'done: the draft is in the box, tagged "claude.ai · check"', w);
  check(w && /⚠ Check before inserting: cut to 900 characters/.test(w.mem), '…with its warnings', w && w.mem);
  check(await form.evaluate(() => document.getElementById('why').value === ''), 'the answer is not put on the page by itself');
  await click(pp, WHY, 'Insert into form'); await pause(800);
  check(await form.evaluate(t => document.getElementById('why').value === t, A1b), '"Insert into form" (Jo\'s click) puts it on the page');

  console.log('— the popup closes while Jo is in claude.ai, and opens again');
  await clip(pp);
  await click(pp, PROJECT, 'Write in claude.ai');
  const pKey = `essay:${formUrl}#${p2.id}`;
  await waitJob(pKey);
  await pp.close(); await form.bringToFront(); await pause(200);
  await setJob(pKey, { status: 'writing' }); await pause(150);
  const A2b = A2 + ' Next I want to add waitlist alerts.';
  await setJob(pKey, { status: 'done', text: A2b, warnings: [] });
  pp = await ctx.newPage(); await pp.goto(`chrome-extension://${extId}/popup/popup.html`); await pp.waitForSelector('#scanBtn', { state: 'attached' }); await pause(900);
  p2 = await cardInfo(pp, PROJECT);
  check(await pp.evaluate(() => document.querySelector('.tab[data-tab="essays"]').classList.contains('active')), 'opened again, the popup goes straight to the Essays tab');
  check(p2 && p2.box === A2b && p2.tag === 'claude.ai · check', 'the answer that came back while it was closed is in its box, tagged', p2);
  check(/The answer from claude\.ai is in its box/.test(await pp.textContent('#status')), 'the status line says so', await pp.textContent('#status'));
  await pp.reload(); await pp.waitForSelector('#scanBtn', { state: 'attached' }); await pause(700); await pp.click('.tab[data-tab="essays"]');
  await pp.evaluate(() => { const t = Array.from(document.querySelectorAll('#essayList .essay textarea')); t.forEach(x => { if (x.value.includes('waitlist')) { x.value = 'My own edit.'; x.dispatchEvent(new Event('input')); } }); });
  await pause(300); await pp.reload(); await pp.waitForSelector('#scanBtn', { state: 'attached' }); await pause(700);
  check(((await cardInfo(pp, PROJECT)) || {}).box === 'My own edit.', 'an answer goes in once: opened again after Jo edited it, his edit stays', (await cardInfo(pp, PROJECT) || {}).box);

  console.log('— nothing came back: "Paste answer" is the way');
  await clip(pp);
  const states = [
    ['unreadable', {}, /^Prism could not read Claude's reply\. Copy the answer in claude\.ai and press "Paste answer"\./, true],
    ['unreadable', { reason: 'artifact' }, /^Claude put the answer in an artifact, which Prism does not read\./, true],
    ['error', { error: 'You have reached your usage limit.' }, /^claude\.ai showed an error: You have reached your usage limit\./, true],
    ['expired', {}, /^Nothing came back from claude\.ai in time\./, true],
    ['signin', {}, /^claude\.ai asked you to sign in\./, true],
    ['cancelled', {}, /^Stopped waiting for claude\.ai\.$/, false]
  ];
  for (const [st, extra, re, loud] of states) {
    await click(pp, PROJECT, 'Write in claude.ai'); await waitJob(pKey); await pause(200);
    await setJob(pKey, { status: st, ...extra });
    const x = await waitFor(async () => { const y = await cardInfo(pp, PROJECT); return y && re.test(y.line) ? y : null; });
    check(!!x && (x.paste === 'small-btn') === loud && !x.writeDisabled && !x.cancel, `${st}${extra.reason ? ' (' + extra.reason + ')' : ''}: "${(x || {}).line || '?'}"${loud ? ' — "Paste answer" stands out' : ''}`, await cardInfo(pp, PROJECT));
  }
  await click(pp, PROJECT, 'Write in claude.ai'); await waitJob(pKey); await pause(150);
  await setJob(pKey, { status: 'unreadable' }); await pause(300);
  await pp.evaluate(t => { window.__clipIn = t; }, A2);
  await click(pp, PROJECT, 'Paste answer'); await pause(500);
  p2 = await cardInfo(pp, PROJECT);
  check(p2.box === A2 && !p2.line && p2.paste === 'ghost', 'after "Paste answer" the box has what Jo copied and the message goes', p2);
  await click(pp, PROJECT, 'Write in claude.ai'); await waitJob(pKey); await setJob(pKey, { status: 'waiting-send' });
  await waitFor(async () => ((await cardInfo(pp, PROJECT)) || {}).cancel);
  await pp.evaluate(p => { const c = Array.from(document.querySelectorAll('#essayList .essay')).find(x => (x.querySelector('.q') || {}).textContent.includes(p)); c.querySelector('.job button').click(); }, PROJECT);
  const cx = await waitFor(async () => { const y = await cardInfo(pp, PROJECT); return y && /Stopped waiting/.test(y.line) ? y : null; });
  check(!!cx && (await jobOf(pKey)).status === 'cancelled', 'Cancel stops waiting (claudeai.cancel): "Stopped waiting for claude.ai."', await cardInfo(pp, PROJECT));
  await pp.close();

  // ------------------------------------------------------------ the drawer in the card
  console.log('— the drawer: live, in the card\'s mode');
  const formB = `http://localhost:${PORT}/form.html?drawer=1`;
  const pg = await ctx.newPage(); await pg.goto(formB); await pg.bringToFront();
  await pg.waitForFunction(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot && h.shadowRoot.querySelector('[data-a="details"]'); }, null, { timeout: 15000 });
  await pg.locator('a[data-a="details"]').click();
  let fr = null; for (let i = 0; i < 50 && !fr; i++) { fr = pg.frames().find(f => /popup\/popup\.html\?embed=1/.test(f.url())); if (!fr) await pause(150); }
  check(!!fr, 'the card opens the drawer');
  if (fr) {
    await fr.waitForSelector('#scanBtn', { timeout: 10000 });
    await standIn(fr); await clip(fr);
    await fr.click('#scanBtn');
    await fr.waitForFunction(() => /Filled \d+/.test(document.querySelector('#status').textContent), null, { timeout: 60000 }).catch(() => {});
    await fr.click('.tab[data-tab="essays"]'); await pause(300);
    await click(fr, '__batch', 'Write all 2 in claude.ai');
    const dbKey = `batch:${formB}`;
    await waitJob(dbKey); await setJob(dbKey, { status: 'waiting-send' });
    let x = await waitFor(async () => { const y = await cardInfo(fr, '__batch'); return y && /Press Send/.test(y.line) ? y : null; });
    check(!!x, 'batch from the drawer: "Press Send in the claude.ai tab…" shows in the open drawer', await cardInfo(fr, '__batch'));
    await setJob(dbKey, { status: 'writing' });
    x = await waitFor(async () => { const y = await cardInfo(fr, '__batch'); return y && /^Claude is writing/.test(y.line) ? y : null; });
    check(!!x, '…then "Claude is writing…", live', await cardInfo(fr, '__batch'));
    // an older finishing step without answers[]: the reply is split by its "=== ANSWER n ===" lines here
    await setJob(dbKey, { status: 'done', text: `Here you go.\n\n=== ANSWER 2 ===\n${A2}\n\n=== ANSWER 1 ===\n${A1}` });
    x = await waitFor(async () => { const y = await cardInfo(fr, WHY), z = await cardInfo(fr, PROJECT); return y && z && y.box === A1 && z.box === A2 ? [y, z] : null; });
    check(!!x && x[0].tag === 'claude.ai · check', '…and both answers land in their boxes without reopening anything (split by number)', [await cardInfo(fr, WHY), await cardInfo(fr, PROJECT)].map(c => c && c.box.slice(0, 30)));
    await click(fr, WHY, 'Write in claude.ai');
    const dwId = (await cardInfo(fr, WHY)).id, dwKey = `essay:${formB}#${dwId}`;
    await waitJob(dwKey); await setJob(dwKey, { status: 'writing' });
    x = await waitFor(async () => { const y = await cardInfo(fr, WHY); return y && /^Claude is writing/.test(y.line) ? y : null; });
    check(!!x, 'one question from the drawer: "Claude is writing…"', await cardInfo(fr, WHY));
    // Jo is typing in that box when the answer comes back: it waits until he leaves the box
    await fr.focus('#essayList .essay[data-id="' + dwId.replace(/"/g, '\\"') + '"] textarea');
    await setJob(dwKey, { status: 'done', text: 'Fresh answer from claude.ai.', warnings: [] }); await pause(600);
    const kept = ((await cardInfo(fr, WHY)) || {}).box;
    await fr.focus('#essayList .essay.batch .q').catch(() => {}); await fr.evaluate(() => document.activeElement && document.activeElement.blur()); await pause(600);
    const after = ((await cardInfo(fr, WHY)) || {}).box;
    check(kept === A1 && after === 'Fresh answer from claude.ai.', 'an answer that comes back while Jo types in that box waits until he leaves it', { kept: kept.slice(0, 30), after: after.slice(0, 30) });

    console.log('— the drawer and the card agree on Tech/Finance');
    const src = await pg.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.apdw iframe').getAttribute('src'));
    await fr.goto(src.replace(/&mode=[^&]*/, '') + '&mode=finance'); await fr.waitForSelector('#scanBtn'); await pause(600);
    const m1 = await fr.evaluate(() => ({ body: document.body.dataset.mode, pressed: (document.querySelector('.mode-btn[aria-pressed="true"]') || {}).textContent }));
    const s1 = await sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings.mode);
    check(m1.body === 'finance' && m1.pressed === 'Finance' && s1 === 'tech', 'the drawer starts in the mode the card passes (mode=finance); the default in Settings stays Tech', { m1, settings: s1 });
    await fr.click('.mode-btn[data-mode="tech"]'); await pause(400);
    await fr.click('.mode-btn[data-mode="finance"]'); await pause(400);
    check(await sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings.mode) === 'tech', 'flipping the drawer\'s switch does not change the default in Settings (it is the card\'s choice for this page)');
    const tabId = await sw.evaluate(async u => ((await chrome.tabs.query({ url: u }))[0] || {}).id, formB);
    await sw.evaluate(t => chrome.runtime.sendMessage({ target: 'embed', op: 'mode', mode: 'tech', tabId: t }).catch(() => {}), tabId); await pause(400);
    check(await fr.evaluate(() => document.body.dataset.mode) === 'tech', 'the card\'s switch flipped while the drawer is open: the drawer follows', await fr.evaluate(() => document.body.dataset.mode));
    await sw.evaluate(t => chrome.runtime.sendMessage({ target: 'embed', op: 'mode', mode: 'finance', tabId: t + 999 }).catch(() => {}), tabId); await pause(300);
    check(await fr.evaluate(() => document.body.dataset.mode) === 'tech', '…but not for another tab\'s card');
  }
  await pg.close();

  // ------------------------------------------------------------ Settings
  console.log('— Settings: the profile JSON comes back into its box');
  const op = await ctx.newPage(); await op.goto(`chrome-extension://${extId}/options/options.html#resumes`); await op.waitForSelector('.mode-card[data-mode="tech"] .mode-body button', { timeout: 10000 });
  await standIn(op); await clip(op);
  const tech = '.mode-card[data-mode="tech"]';
  const lineOf = () => op.evaluate(sel => { const l = document.querySelector(sel + ' .ai-job'); return l && !l.hidden ? l.textContent.replace(/\s+/g, ' ').trim() : ''; }, tech);
  const boxOf = () => op.evaluate(sel => { const lab = Array.from(document.querySelectorAll(sel + ' label')).find(l => /Paste profile JSON from claude\.ai/.test(l.textContent)); return lab ? lab.querySelector('textarea').value : null; }, tech);
  await op.evaluate(sel => Array.from(document.querySelectorAll(sel + ' button')).find(b => /Build structured profile with claude\.ai/.test(b.textContent)).click(), tech);
  const prKey = 'profile:tech';
  job = await waitJob(prKey);
  check(job && job.kind === 'profile' && job.meta && job.meta.mode === 'tech', '"Build structured profile with claude.ai…" starts a profile job (key profile:tech)', job && { key: job.key, kind: job.kind, meta: job.meta });
  await setJob(prKey, { status: 'waiting-send' });
  check(await waitFor(async () => /^Press Send in the claude\.ai tab\. Prism brings the JSON back here\./.test(await lineOf())), 'under the button: "Press Send in the claude.ai tab. Prism brings the JSON back here."', await lineOf());
  await setJob(prKey, { status: 'writing' });
  check(await waitFor(async () => /^Claude is writing…/.test(await lineOf())), '…then "Claude is writing…"', await lineOf());
  const J = { resumeText: 'Sam Lee. Example University.', profile: { firstName: 'Sam', lastName: 'Lee', email: 'sam.lee@example.com', city: 'Springfield' } };
  const before = await sw.evaluate(async () => JSON.stringify((await chrome.storage.local.get('profiles')).profiles.common));
  await setJob(prKey, { status: 'done', text: '```json\n' + JSON.stringify(J) + '\n```', json: J });
  const got = await waitFor(async () => { const v = await boxOf(); return v ? v : null; });
  let parsed = null; try { parsed = JSON.parse(got || ''); } catch (e) { /* not JSON */ }
  check(parsed && parsed.profile && parsed.profile.city === 'Springfield', 'done: the JSON is in the "Paste profile JSON" box by itself', (got || '').slice(0, 80));
  check(/The JSON from claude\.ai is in the box below\. Check it, then click Import JSON\./.test(await lineOf()), '…and the line says to check it, then click Import JSON', await lineOf());
  check(await sw.evaluate(async () => JSON.stringify((await chrome.storage.local.get('profiles')).profiles.common)) === before, 'nothing is imported until Jo clicks "Import JSON"');
  await op.evaluate(sel => Array.from(document.querySelectorAll(sel + ' button')).find(b => b.textContent.trim() === 'Import JSON').click(), tech); await pause(800);
  check((await boxOf()) === '' && !(await lineOf()), 'after "Import JSON" the box is empty and stays empty (the answer is not put back)', { box: await boxOf(), line: await lineOf() });
  await op.evaluate(sel => Array.from(document.querySelectorAll(sel + ' button')).find(b => /Build structured profile with claude\.ai/.test(b.textContent)).click(), tech);
  await waitJob(prKey); await pause(200); await setJob(prKey, { status: 'unreadable' });
  check(await waitFor(async () => /^Prism could not read the reply\. Copy the JSON in claude\.ai and paste it below\./.test(await lineOf())), 'unreadable: "Copy the JSON in claude.ai and paste it below."', await lineOf());
  await op.close();
} catch (e) {
  console.log('  ✗ the suite stopped:', e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e); fails.push('crash');
} finally {
  await ctx.close().catch(() => {}); server.close();
  try { fs.rmSync(userData, { recursive: true, force: true }); } catch (e) { /* ignore */ }
}
console.log(fails.length ? `\n${fails.length} FAILED` : '\nALL CLAUDE.AI SCREEN CHECKS PASSED');
process.exit(fails.length ? 1 : 0);
