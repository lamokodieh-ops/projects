/* claude.ai round trip (no API key): Prism opens claude.ai with the prompt ready, Jo presses Send himself, and Prism
   brings Claude's finished reply back to the page that asked, then returns him to that tab.
   Runs against the mock claude.ai pages in test/claudeai-mock (served by context.route, so claudeai.js matches).
   A Prism page (the popup's page, an extension page) starts each job the way the popup, the drawer and Settings do.
   Checked: essay, profile JSON and batch replies in three DOM versions (2026-10, 2026-01, markers renamed); a long prompt
   placed in the box without sending; sign-in; usage limit; an interrupted reply; an artifact-only reply; and that Prism
   never sends, never types after Send, never reads a claude.ai tab without a job or another chat, and that closing the tab
   or Stop waiting cancels the job.
   Run: AP_PORT=9101 node test/claudeai.mjs */
import { createRequire } from 'node:module';
import { EXT } from './ext.mjs';
const { chromium } = await import('./pw.mjs');
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
const MOCK = process.env.CLAUDEAI_MOCK || new URL('./claudeai-mock/serve.mjs', import.meta.url).pathname;
const { routeClaudeAi } = await import(MOCK);

const PORT = Number(process.env.AP_PORT) || 9101;
const root = path.resolve(new URL('..', import.meta.url).pathname);
const APP = `http://localhost:${PORT}/apply`;
const server = http.createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/html' });
  res.end(`<!doctype html><html><head><title>Example Corp application</title></head><body><h1>Example Corp: Software Engineering Intern</h1>
    <form onsubmit="return false"><label for="why">Why Example Corp? (150 words)</label><textarea id="why" name="why"></textarea></form></body></html>`);
});
await new Promise(r => server.listen(PORT, r));
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ap-claudeai-'));
const ctx = await chromium.launchPersistentContext(profileDir, { headless: true, channel: 'chromium', args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-first-run', '--proxy-server=127.0.0.1:9'], viewport: { width: 1200, height: 800 } });
const fails = [];
const check = (cond, msg, extra) => { if (cond) console.log('  ✓', msg); else { console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 900) : ''); fails.push(msg); } };
const pause = ms => new Promise(r => setTimeout(r, ms));

try {
  let sw = ctx.serviceWorkers()[0]; if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
  const extId = new URL(sw.url()).host; await pause(900);
  for (const p of ctx.pages()) if (p.url().includes('options.html')) await p.close();
  const mock = await routeClaudeAi(ctx, { dom: 'hub', chunks: 6, chunkMs: 70 });
  // every claude.ai message the background receives, with the tab it came from (a spy beside the real handlers)
  await sw.evaluate(() => { globalThis.__seen = []; chrome.runtime.onMessage.addListener((m, s) => { if (m && /^claudeai\./.test(m.type)) globalThis.__seen.push({ type: m.type, tab: s.tab ? s.tab.id : null, status: m.status || '', url: s.url || '' }); }); });
  const seen = () => sw.evaluate(() => globalThis.__seen);
  const jobs = () => sw.evaluate(async () => (await chrome.storage.session.get('claudeaiJobs')).claudeaiJobs || {});
  const job = async id => (await jobs())[id] || null;
  async function waitJob(id, pred, ms = 30000) {
    const end = Date.now() + ms; let j = null;
    while (Date.now() < end) { j = await job(id); if (j && pred(j)) return j; await pause(200); }
    return j;
  }

  const app = await ctx.newPage(); await app.goto(APP);
  const ext = await ctx.newPage(); await ext.goto(`chrome-extension://${extId}/popup/popup.html`);
  const appTabId = await ext.evaluate(async u => (await chrome.tabs.query({ url: u + '*' }))[0].id, APP);
  const activeTab = () => ext.evaluate(async () => { const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }); return t ? t.id : null; });
  // a Prism page asks for a job, as the popup does; returns the job and the claude.ai tab it opened
  async function start(opts) {
    const pageP = ctx.waitForEvent('page', { timeout: 15000 });
    const r = await ext.evaluate(m => chrome.runtime.sendMessage(m), { type: 'claudeai.run', kind: 'essay', key: 'essay:' + APP + '#why', returnTabId: appTabId, meta: { label: 'Why Example Corp?', maxlength: 1500 }, ...opts });
    const page = await pageP;
    await page.waitForURL(/^https:\/\/claude\.ai\//, { timeout: 15000 }).catch(() => {});
    await mock.ensure(page);
    return { r, page, jobId: r && r.ok ? r.result.jobId : null };
  }

  // ------------------------------------------------------------------ essay, 2026-10 DOM
  console.log('— an essay, round trip (2026-10 markup)');
  const ESSAY = 'Example Corp builds tools I already use.\nLast spring I wrote a parser for course schedules that 300 students used.\n\nI want to learn how a team ships software at that scale.';
  mock.set({ dom: 'hub', variant: 'chat', reply: ESSAY });
  const PROMPT = 'Write a 150-word answer to "Why Example Corp?" for Alex Doe (fictional). Reply in this chat as plain text.';
  let t = await start({ prompt: PROMPT });
  check(t.r && t.r.ok && t.r.result.prefilled && t.r.result.tabId > 0 && /Press Send/.test(t.r.result.hint), 'claudeai.run opens claude.ai with the prompt in the link and says to press Send', t.r);
  await mock.waitComposer(t.page);
  let st = await mock.state(t.page);
  check(st.composer === PROMPT && /^\/new$/.test(st.path), 'the prompt is in the claude.ai message box (?q= prefill)', st);
  let j = await waitJob(t.jobId, x => x.status === 'waiting-send', 8000);
  check(j && j.status === 'waiting-send' && j.tabId === t.r.result.tabId && j.returnTabId === appTabId && j.key === 'essay:' + APP + '#why' && j.kind === 'essay' && j.count === 1, 'the job says "waiting-send" once the box is ready', j);
  await pause(5000);
  st = await mock.state(t.page);
  j = await job(t.jobId);
  check(st.sends.length === 0 && st.untrusted.length === 0 && st.composer === PROMPT && j.status === 'waiting-send', 'Prism never sends: after 5 s nothing was sent, by click, Enter or submit, and the prompt is untouched', { sends: st.sends, untrusted: st.untrusted, status: j.status });
  await t.page.bringToFront();
  await mock.pressSend(t.page);
  j = await waitJob(t.jobId, x => x.status === 'writing', 8000);
  check(j && j.status === 'writing' && j.sentAt > 0, 'after Jo presses Send the job says "writing"', j && { status: j.status, sentAt: j.sentAt });
  j = await waitJob(t.jobId, x => !['opening', 'waiting-send', 'signin', 'writing'].includes(x.status), 30000);
  st = await mock.state(t.page);
  check(j && j.status === 'done' && j.text === ESSAY.replace('\n\n', '\n\n'), 'the finished reply comes back as clean text, paragraphs kept (no "Claude responded", no thinking row, no buttons)', j && { status: j.status, text: j.text, reason: j.reason });
  check(!('prompt' in (j || {})) && j.chatPath && /^\/chat\//.test(j.chatPath), 'the job is bound to the new chat and no longer holds the prompt', j && { chatPath: j.chatPath });
  check(st.sends.length === 1 && st.sends[0].trusted && st.untrusted.length === 0 && st.typedAfterSend === 0 && st.pastes.length === 0, 'the only send was Jo\'s own click; nothing typed or pasted after it', st);
  await pause(400);
  check(await activeTab() === appTabId, 'Prism takes him back to the application tab when the answer is in', { active: await activeTab(), appTabId });
  let s = await seen();
  const fromJobTab = s.filter(x => x.tab === t.r.result.tabId).map(x => x.type + (x.status ? ':' + x.status : ''));
  check(fromJobTab[0] === 'claudeai.hello' && fromJobTab.filter(x => x === 'claudeai.reply').length === 1 && fromJobTab[fromJobTab.length - 1] === 'claudeai.reply', 'claudeai.js said hello, reported its status, sent ONE reply and stopped', fromJobTab);
  await pause(1500);
  check((await seen()).filter(x => x.tab === t.r.result.tabId).length === s.filter(x => x.tab === t.r.result.tabId).length, '…and nothing more after the reply (it stopped observing)');
  await t.page.close();

  // ------------------------------------------------------------------ profile JSON, 2026-01 DOM, headings + lists + code
  console.log('— profile JSON with headings, lists and a code block (2026-01 markup)');
  const JSON_TEXT = '{\n  "profile": {\n    "firstName": "Alex",\n    "lastName": "Doe",\n    "email": "alex.doe@example.com",\n    "phone": "555-0100"\n  },\n  "resumeText": "Alex Doe\\nExample University"\n}';
  mock.set({ dom: 'legacy', reply: `# Your profile\n\nHere is what I found:\n\n- Name and email\n- Phone\n\n1. Copy the JSON\n2. Paste it in Settings\n\n\`\`\`json\n${JSON_TEXT}\n\`\`\`\n\nThat is all.` });
  t = await start({ kind: 'profile', key: 'profile:tech', prompt: 'Return my profile as JSON (fictional test).', returnTabId: undefined, meta: { mode: 'tech', source: 'text' } });
  await mock.waitComposer(t.page); await waitJob(t.jobId, x => x.status === 'waiting-send', 8000);
  await t.page.bringToFront(); await mock.pressSend(t.page);
  j = await waitJob(t.jobId, x => !['opening', 'waiting-send', 'signin', 'writing'].includes(x.status), 30000);
  const want = `Your profile\n\nHere is what I found:\n\n- Name and email\n- Phone\n\n1. Copy the JSON\n2. Paste it in Settings\n\n${JSON_TEXT}\n\nThat is all.`;
  check(j && j.status === 'done' && j.text === want, 'headings and list items are plain lines, numbers written out, the code block verbatim (no "json"/"Copy" labels)', j && { text: j.text, want });
  check(j && j.json && j.json.profile && j.json.profile.email === 'alex.doe@example.com', 'a profile job also carries the parsed JSON', j && j.json);
  await t.page.close();

  // ------------------------------------------------------------------ batch, markers renamed (structural fallback)
  console.log('— a batch of answers (assistant markers renamed: the structural fallback)');
  const BATCH = '=== ANSWER 1 ===\nI like building small tools.\n\n=== ANSWER 2 ===\nMy proudest project is a schedule parser.\n\n=== ANSWER 3 ===\nI am free from June to August.';
  mock.set({ dom: 'bare', reply: BATCH });
  t = await start({ kind: 'batch', key: 'batch:' + APP, prompt: 'Answer these three questions (fictional).', meta: { count: 3, labels: ['a', 'b', 'c'], maxlengths: [0, 0, 0] } });
  await mock.waitComposer(t.page); await waitJob(t.jobId, x => x.status === 'waiting-send', 8000);
  await t.page.bringToFront(); await mock.pressSend(t.page);
  j = await waitJob(t.jobId, x => !['opening', 'waiting-send', 'signin', 'writing'].includes(x.status), 40000);
  check(j && j.status === 'done' && j.text === BATCH, 'without any assistant marker the reply after his message is still found and read whole', j && { status: j.status, text: j.text, reason: j.reason });
  check(j && j.count === (Array.isArray(j.answers) ? j.answers.length : 3), 'the batch job carries its count for the card', j && { count: j.count, answers: j.answers });
  await t.page.close();

  // ------------------------------------------------------------------ long prompt: placed in the box, never sent
  console.log('— a prompt too long for the link');
  mock.set({ dom: 'hub', variant: 'chat', reply: 'Short answer to a long prompt.' });
  const LONG = 'Background for the essay (fictional). '.repeat(400) + '\nQuestion: why this team?';
  t = await start({ prompt: LONG, key: 'essay:' + APP + '#long' });
  check(t.r && t.r.ok && !t.r.result.prefilled && !/[?&]q=/.test(t.page.url()), 'over 12,000 characters: claude.ai opens without ?q=', { url: t.page.url().slice(0, 80), r: t.r && t.r.result });
  await mock.waitComposer(t.page, 12000).catch(() => {});
  st = await mock.state(t.page);
  check(st.composer && st.composer.replace(/\s+/g, ' ').trim() === LONG.replace(/\s+/g, ' ').trim() && st.pastes.length === 1 && !st.pastes[0].afterSend, 'claudeai.js puts the whole prompt in the box (one paste, before Send)', { len: st.composer && st.composer.length, pastes: st.pastes });
  await pause(2500);
  st = await mock.state(t.page);
  check(st.sends.length === 0 && st.untrusted.length === 0, '…and does not send it', st.untrusted);
  await t.page.bringToFront(); await mock.pressSend(t.page);
  j = await waitJob(t.jobId, x => x.status === 'done', 30000);
  st = await mock.state(t.page);
  check(j && j.status === 'done' && j.text === 'Short answer to a long prompt.' && st.pastes.length === 1 && st.typedAfterSend === 0, 'the reply comes back; nothing was pasted or typed after Send', j && { status: j.status, text: j.text, pastes: st.pastes });
  await t.page.close();

  // ------------------------------------------------------------------ claude.ai tabs without a job, and another chat
  console.log('— tabs Prism must not read');
  const plain = await ctx.newPage(); await plain.goto('https://claude.ai/new'); await pause(1500);
  const other = await ctx.newPage(); await other.goto('https://claude.ai/chat/old-cats'); await pause(800);
  const plainId = await ext.evaluate(async () => (await chrome.tabs.query({ url: 'https://claude.ai/new' }))[0].id);
  const otherId = await ext.evaluate(async () => (await chrome.tabs.query({ url: 'https://claude.ai/chat/old-cats' }))[0].id);
  mock.set({ dom: 'hub', variant: 'chat', reply: 'The answer for the job tab.', chunks: 8, chunkMs: 150 });
  t = await start({ prompt: 'A job while two other claude.ai tabs are open (fictional).', key: 'essay:' + APP + '#two' });
  await mock.waitComposer(t.page); await waitJob(t.jobId, x => x.status === 'waiting-send', 8000);
  // Jo sends something in the job-less tab too: still never read
  await plain.bringToFront(); await plain.click('[data-testid="chat-input"]'); await plain.keyboard.type('Hello (not a Prism job)'); await mock.pressSend(plain);
  await t.page.bringToFront(); await mock.pressSend(t.page);
  j = await waitJob(t.jobId, x => x.status === 'done', 30000);
  check(j && j.text === 'The answer for the job tab.', 'the job reads its own tab only', j && { text: j.text });
  s = await seen();
  const kinds = id => s.filter(x => x.tab === id).map(x => x.type);
  check(JSON.stringify(kinds(plainId)) === '["claudeai.hello"]', 'a claude.ai tab without a job: one hello, answered with nothing, then silence (nothing read, even after he sends there)', kinds(plainId));
  check(JSON.stringify(kinds(otherId)) === '["claudeai.hello"]', 'a second, unrelated chat: one hello, nothing read', kinds(otherId));
  check(!Object.values(await jobs()).some(x => x.tabId === plainId || x.tabId === otherId), 'no job is ever tied to those tabs');
  await plain.close(); await other.close(); await t.page.close();

  // ------------------------------------------------------------------ the job tab moves to an old chat before Send
  console.log('— he opens an old chat in the job tab before sending');
  mock.set({ dom: 'hub', variant: 'chat', reply: 'Never used.' });
  t = await start({ prompt: 'A prompt he never sends (fictional).', key: 'essay:' + APP + '#old' });
  await mock.waitComposer(t.page); await waitJob(t.jobId, x => x.status === 'waiting-send', 8000);
  await t.page.click('a[href="/chat/old-cats"]'); await t.page.waitForURL(/old-cats/); await pause(2500);
  j = await job(t.jobId);
  check(j && ['waiting-send', 'unreadable'].includes(j.status) && !j.text, 'the old chat\'s messages are not taken for his reply', j && { status: j.status, text: j.text, reason: j.reason });
  await ext.evaluate(id => chrome.runtime.sendMessage({ type: 'claudeai.cancel', jobId: id }), t.jobId);
  await t.page.close();

  // ------------------------------------------------------------------ sign-in, then the prompt is put back
  console.log('— signed out');
  mock.set({ dom: 'hub', variant: 'signin', reply: 'Reply after signing in.' });
  t = await start({ prompt: 'Prompt that must survive the sign-in (fictional).', key: 'essay:' + APP + '#signin' });
  j = await waitJob(t.jobId, x => x.status === 'signin', 10000);
  check(j && j.status === 'signin' && /\/login/.test(t.page.url()), 'the sign-in page shows as "signin"', j && { status: j.status, url: t.page.url() });
  await t.page.click('#emailBtn'); await t.page.waitForURL(/\/new/, { timeout: 10000 }).catch(() => {});
  await mock.waitComposer(t.page, 12000).catch(() => {});
  st = await mock.state(t.page);
  check(st.composer === 'Prompt that must survive the sign-in (fictional).' && st.sends.length === 0, 'after he signs in, the prompt the redirect lost is back in the box (not sent)', st);
  await t.page.bringToFront(); await mock.pressSend(t.page);
  j = await waitJob(t.jobId, x => x.status === 'done', 30000);
  check(j && j.text === 'Reply after signing in.', '…and the reply still comes back', j && { status: j.status, text: j.text });
  await t.page.close();

  // ------------------------------------------------------------------ errors and artifacts
  console.log('— errors and replies Prism cannot read');
  mock.set({ dom: 'hub', variant: 'limit', reply: '' });
  t = await start({ prompt: 'Over the limit (fictional).', key: 'essay:' + APP + '#limit' });
  await mock.waitComposer(t.page); await t.page.bringToFront(); await mock.pressSend(t.page);
  j = await waitJob(t.jobId, x => !['opening', 'waiting-send', 'signin', 'writing'].includes(x.status), 20000);
  check(j && j.status === 'error' && /usage limit/i.test(j.error || ''), 'a usage limit shows as an error, with claude.ai\'s words', j && { status: j.status, error: j.error });
  await t.page.close();

  mock.set({ dom: 'legacy', variant: 'interrupted', reply: 'This reply will be cut off halfway through, which claude.ai reports under it.' });
  t = await start({ prompt: 'Interrupted (fictional).', key: 'essay:' + APP + '#cut' });
  await mock.waitComposer(t.page); await t.page.bringToFront(); await mock.pressSend(t.page);
  j = await waitJob(t.jobId, x => !['opening', 'waiting-send', 'signin', 'writing'].includes(x.status), 20000);
  check(j && j.status === 'error' && /interrupted/i.test(j.error || '') && !j.text, 'an interrupted reply is an error, not half an answer', j && { status: j.status, error: j.error, text: j.text });
  await t.page.close();

  mock.set({ dom: 'hub', variant: 'artifact', reply: 'Dear hiring team, this whole letter sits in the artifact panel and must not be read from there. '.repeat(5) });
  t = await start({ kind: 'cover', prompt: 'Cover letter (fictional).', key: 'cover:' + APP });
  await mock.waitComposer(t.page); await t.page.bringToFront(); await mock.pressSend(t.page);
  j = await waitJob(t.jobId, x => !['opening', 'waiting-send', 'signin', 'writing'].includes(x.status), 20000);
  check(j && j.status === 'unreadable' && j.reason === 'artifact' && !j.text, 'a reply that lives only in an artifact is "unreadable" (reason artifact): the screens offer Paste answer', j && { status: j.status, reason: j.reason, text: j.text });
  await t.page.close();

  // ------------------------------------------------------------------ cancelling
  console.log('— cancelling');
  mock.set({ dom: 'hub', variant: 'chat', reply: 'A slow reply that never finishes in time. '.repeat(6), chunks: 30, chunkMs: 1000 });
  t = await start({ prompt: 'Slow (fictional).', key: 'essay:' + APP + '#slow' });
  await mock.waitComposer(t.page); await t.page.bringToFront(); await mock.pressSend(t.page);
  await waitJob(t.jobId, x => x.status === 'writing', 8000); await pause(1500);
  await t.page.close();
  j = await waitJob(t.jobId, x => x.status !== 'writing', 8000);
  check(j && j.status === 'cancelled' && j.reason === 'tab-closed' && !j.text, 'closing the claude.ai tab mid-reply cancels the job', j && { status: j.status, reason: j.reason });

  t = await start({ prompt: 'Stop waiting (fictional).', key: 'essay:' + APP + '#stop' });
  await mock.waitComposer(t.page); await waitJob(t.jobId, x => x.status === 'waiting-send', 8000);
  const c = await ext.evaluate(id => chrome.runtime.sendMessage({ type: 'claudeai.cancel', jobId: id }), t.jobId);
  j = await job(t.jobId);
  check(c && c.ok && c.result.cancelled && j.status === 'cancelled' && j.reason === 'you', '"Stop waiting" (claudeai.cancel) cancels a waiting job', { c, status: j && j.status });
  await t.page.bringToFront(); await mock.pressSend(t.page); await pause(3000);
  j = await job(t.jobId);
  check(j.status === 'cancelled' && !j.text, '…and a reply that comes later is not read', { status: j.status, text: j.text });
  await t.page.close();

  // ------------------------------------------------------------------ deadlines and senders
  console.log('— deadlines and who may ask');
  mock.set({ dom: 'hub', variant: 'chat', reply: 'x', chunks: 6, chunkMs: 70 });
  t = await start({ prompt: 'Never sent (fictional).', key: 'essay:' + APP + '#late' });
  await waitJob(t.jobId, x => x.status === 'waiting-send', 8000);
  await sw.evaluate(async id => { const { claudeaiJobs } = await chrome.storage.session.get('claudeaiJobs'); claudeaiJobs[id].createdAt -= 16 * 60e3; await chrome.storage.session.set({ claudeaiJobs }); }, t.jobId);
  await ext.evaluate(() => chrome.runtime.sendMessage({ type: 'claudeai.cancel', jobId: 'none' }));      // any claude.ai message wakes the deadline check
  j = await job(t.jobId);
  check(j && j.status === 'expired' && j.reason === 'not-sent', 'nothing sent within 15 minutes: the job expires (state in storage, checked when the worker wakes)', j && { status: j.status, reason: j.reason });
  const alarm = await sw.evaluate(() => chrome.alarms.get('claudeai-expiry'));
  check(alarm === undefined || alarm === null, 'with no open job left, the expiry alarm is cleared', alarm);
  await t.page.close();

  const fromPage = await sw.evaluate(async tabId => {
    const [r] = await chrome.scripting.executeScript({ target: { tabId }, func: () => chrome.runtime.sendMessage({ type: 'claudeai.run', kind: 'essay', key: 'x', prompt: 'A web page wants to open claude.ai' }) });
    return r && r.result;
  }, appTabId).catch(e => ({ error: String(e) }));
  check(fromPage && fromPage.ok === false, 'a content script on a web page cannot start a claude.ai job', fromPage);
  const fake = await sw.evaluate(async ({ tabId, id }) => {
    const [r] = await chrome.scripting.executeScript({ target: { tabId }, func: jid => chrome.runtime.sendMessage({ type: 'claudeai.reply', jobId: jid, text: 'forged' }), args: [id] });
    return r && r.result;
  }, { tabId: appTabId, id: t.jobId }).catch(e => ({ error: String(e) }));
  check(fake && fake.ok === false, 'a reply from any other tab or site is refused', fake);
  const oldOpen = await ext.evaluate(() => chrome.runtime.sendMessage({ type: 'claudeai.open', prompt: 'old caller' }));
  check(oldOpen && oldOpen.ok && oldOpen.result.prefilled && oldOpen.result.tabId > 0, 'the old claudeai.open still works for Prism\'s own pages', oldOpen);
  await ext.evaluate(async id => { try { await chrome.tabs.remove(id); } catch (e) { /* closed already */ } }, oldOpen.result.tabId).catch(() => {});
} catch (e) {
  console.log('  ✗ the suite crashed:', e && e.stack || e); fails.push('crash');
} finally {
  await ctx.close().catch(() => {});
  server.close();
  fs.rmSync(profileDir, { recursive: true, force: true });
}
console.log(fails.length ? `\n${fails.length} FAILED` : '\nALL PASSED');
process.exit(fails.length ? 1 : 0);
