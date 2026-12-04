/* Claude API client, end to end, with a mock Claude API on localhost (no real key, no network):
   retries (529 / 429 retry-after / network), clear errors (bad key, no credit, spend cap), a model the key can't use,
   JSON-schema field mapping with the text fallback, prompt caching, usage tracking, the model picker and Test connection
   in Settings, the claude.ai hand-off, the card's note when AI mapping fails, and the Ollama / Vercel gateway paths.
   Run: node test/claude.mjs   (AP_PORT=… moves the mock server, the "offline" port is AP_PORT+6..+9; default 8811) */
import { createRequire } from 'node:module';
import { EXT } from './ext.mjs';
const { chromium } = await import('./pw.mjs');
import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const root = path.resolve(new URL('..', import.meta.url).pathname);
const outDir = path.join(root, 'test', 'out'); fs.mkdirSync(outDir, { recursive: true });
const PORT = Number(process.env.AP_PORT) || 8811;
const BASE = `http://localhost:${PORT}`;
const FAKE_KEY = 'sk-ant-test-not-a-real-key';      // never a real key: the mock server is the only thing that sees it
const REVOKED = 'sk-ant-test-revoked';

const fails = [];
const check = (cond, msg, extra) => { if (cond) console.log('  ✓', msg); else { console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 600) : ''); fails.push(msg); } };
const pause = ms => new Promise(r => setTimeout(r, ms));

// ------------------------------------------------------------------ mock Claude API (+ Ollama, Vercel gateway, static files)
const MODELS = [
  ['claude-fable-5-2', 'Claude Fable 5.2', 'fable'], ['claude-opus-5-5', 'Claude Opus 5.5', 'opus'], ['claude-sonnet-5-5', 'Claude Sonnet 5.5', 'sonnet'],
  ['claude-haiku-5-5', 'Claude Haiku 5.5', 'haiku'], ['claude-sonnet-5', 'Claude Sonnet 5', 'sonnet'], ['claude-opus-5', 'Claude Opus 5', 'opus']
].map(([id, name, line]) => ({ type: 'model', id, display_name: name, line, created_at: '2026-10-01T00:00:00Z', lifecycle: 'active', max_input_tokens: 1000000, max_tokens: 128000, capabilities: { effort: { supported: true }, structured_outputs: { supported: true }, pdf_input: { supported: true }, image_input: { supported: true } } }))
  .concat([{ type: 'model', id: 'claude-haiku-4-5-20251001', display_name: 'Claude Haiku 4.5', line: 'haiku', created_at: '2025-10-01T00:00:00Z', lifecycle: 'active', max_input_tokens: 200000, max_tokens: 64000, capabilities: null }]);
const KNOWN = new Set(MODELS.map(m => m.id).concat(['claude-haiku-4-5']));
const seen = [];                 // every request the mock got
const plan = [];                 // scripted responses for the next /v1/messages requests
const cacheKeys = new Set();     // prompt prefixes "written" to the mock cache
const ESSAY = 'Building tools that other students rely on is the work I enjoy most. At TechHive I developed C# and ASP.NET Core backend features that improved API performance by 20%, and in Cortex I built a RAG pipeline with FAISS retrieval and SSE streaming. Acme builds developer platforms, and I want to learn how a larger team ships them reliably.';
const flat = c => (typeof c === 'string' ? c : (c || []).map(b => b.text || '').join('\n'));
const apiError = (status, type, message, details, headers) => ({ status, headers: headers || {}, body: { type: 'error', error: { type, message, ...(details ? { details } : {}) }, request_id: 'req_mock' } });

function claudeReply(body) {
  const user = flat((body.messages || []).filter(m => m.role === 'user').slice(-1)[0]?.content);
  const fmt = body.output_config && body.output_config.format;
  // structured outputs / effort refused by an older model (the client must retry without them)
  if (body.model === 'claude-haiku-4-5' && fmt) return apiError(400, 'invalid_request_error', 'output_config.format: structured outputs are not supported for this model');
  if (body.model === 'claude-haiku-4-5' && body.output_config && body.output_config.effort) return apiError(400, 'invalid_request_error', 'output_config.effort: the effort parameter is not supported for this model');
  if (!KNOWN.has(body.model)) return apiError(404, 'not_found_error', `model: ${body.model}`);
  let text = 'OK';
  if (/FIELDS:/.test(user)) {
    const fields = JSON.parse((/FIELDS:\n(\[[\s\S]*?\])\n\nRules:/.exec(user) || [])[1] || '[]');
    const answers = fields.map(f => ({ id: f.id, value: f.options ? f.options[0] : 'Jo', optionText: f.options ? f.options[0] : '', confidence: 0.9 }));
    text = fmt ? JSON.stringify({ answers }) : 'Here you go:\n```json\n' + JSON.stringify({ answers }) + '\n```';
  } else if (/POSTING:/.test(user)) text = JSON.stringify({ eligible: 'unclear', quote: '', reason: 'No rule found.' });
  else if (/QUESTION:/.test(user)) text = ESSAY;
  // prompt caching: a block with cache_control is read from the cache when the same prefix was written before
  const usage = { input_tokens: 0, output_tokens: Math.ceil(text.length / 4) + 40, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
  let prefix = typeof body.system === 'string' ? body.system : '', counted = 0;
  for (const m of body.messages || []) for (const b of (typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : m.content)) {
    prefix += '\n' + (b.text || ''); const tok = Math.ceil(prefix.length / 4);
    if (b.cache_control) { if (cacheKeys.has(prefix)) usage.cache_read_input_tokens = tok; else { usage.cache_creation_input_tokens = tok - usage.cache_read_input_tokens; cacheKeys.add(prefix); } counted = tok; }
  }
  usage.input_tokens = Math.max(1, Math.ceil(prefix.length / 4) - counted);
  return { status: 200, body: { id: 'msg_mock', type: 'message', role: 'assistant', model: body.model, content: [{ type: 'thinking', thinking: '', signature: 'sig' }, { type: 'text', text }], stop_reason: 'end_turn', usage } };
}

const server = http.createServer((req, res) => {
  let raw = ''; req.on('data', c => { raw += c; }); req.on('end', () => {
    const url = new URL(req.url, BASE);
    const send = (r) => { res.writeHead(r.status, { 'content-type': 'application/json', ...(r.headers || {}) }); res.end(JSON.stringify(r.body)); };
    const rec = { method: req.method, path: url.pathname, query: url.search, key: req.headers['x-api-key'] || '', version: req.headers['anthropic-version'] || '', direct: req.headers['anthropic-dangerous-direct-browser-access'] || '', auth: req.headers.authorization || '', at: Date.now() };
    try { rec.body = raw ? JSON.parse(raw) : null; } catch (e) { rec.body = raw; }
    if (url.pathname.startsWith('/v1/') || url.pathname.startsWith('/api/')) seen.push(rec);
    if (url.pathname === '/v1/models') {
      if (rec.key === REVOKED) return send(apiError(401, 'authentication_error', 'invalid x-api-key'));
      return send({ status: 200, body: { data: MODELS, has_more: false, first_id: MODELS[0].id, last_id: MODELS[MODELS.length - 1].id } });
    }
    if (url.pathname === '/v1/messages') {
      if (rec.key === REVOKED) return send(apiError(401, 'authentication_error', 'invalid x-api-key'));
      const p = plan.shift(); if (p) return send(p);
      return send(claudeReply(rec.body || {}));
    }
    if (url.pathname === '/v1/chat/completions') return send({ status: 200, body: { choices: [{ message: { role: 'assistant', content: 'OK' }, finish_reason: 'stop' }], usage: { prompt_tokens: 20, completion_tokens: 1 } } });
    if (url.pathname === '/api/tags') return send({ status: 200, body: { models: [{ name: 'llama3.2:latest' }] } });
    if (url.pathname === '/api/chat') return send({ status: 200, body: { message: { role: 'assistant', content: 'OK' }, done: true, prompt_eval_count: 30, eval_count: 2 } });
    const f = path.join(root, 'test', url.pathname === '/' ? 'form.html' : decodeURIComponent(url.pathname).replace(/^\//, ''));
    if (!f.startsWith(path.join(root, 'test')) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('nope'); return; }
    res.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : 'application/octet-stream' });
    res.end(fs.readFileSync(f));
  });
});
await new Promise(r => server.listen(PORT, r));
// a port in our range with nothing listening, for the "offline" case
// (inside this run's block AP_PORT+6..+9 when AP_PORT is set, so parallel runs never share it)
const freePort = async () => { for (const p of process.env.AP_PORT ? [PORT + 9, PORT + 8, PORT + 7, PORT + 6] : [8819, 8818, 8817, 8816]) { if (p === PORT) continue; const busy = await new Promise(r => { const s = net.connect(p, '127.0.0.1'); s.on('connect', () => { s.destroy(); r(true); }); s.on('error', () => r(false)); }); if (!busy) return p; } return process.env.AP_PORT ? PORT + 9 : 8819; };
const DEAD = await freePort();

// ------------------------------------------------------------------ browser with the unpacked extension
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'ap-claude-'));
// the real API and claude.ai resolve to a dead local port: nothing in this test can reach them, even by mistake
const ctx = await chromium.launchPersistentContext(userData, { headless: true, channel: 'chromium', args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-first-run', `--host-resolver-rules=MAP api.anthropic.com 127.0.0.1:${DEAD}, MAP claude.ai 127.0.0.1:${DEAD}`], viewport: { width: 1200, height: 900 } });
await ctx.route('https://claude.ai/**', r => r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>claude.ai stub</title><p>stub' }));
let sw = ctx.serviceWorkers()[0];
if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
const extId = new URL(sw.url()).host;
await pause(1200);
for (const p of ctx.pages()) if (p.url().includes('options.html')) await p.close();

const ext = await ctx.newPage();
await ext.goto(`chrome-extension://${extId}/tracker/tracker.html`);
const msg = m => ext.evaluate(x => new Promise(res => chrome.runtime.sendMessage(x, r => res(r))), m);
const setSettings = patch => ext.evaluate(p => new Promise(res => chrome.storage.local.get('settings', d => chrome.storage.local.set({ settings: { ...(d.settings || {}), ...p } }, res))), patch);
const getStore = keys => ext.evaluate(k => new Promise(res => chrome.storage.local.get(k, res)), keys);
const mark = () => seen.length;
const since = (i, p, method) => seen.slice(i).filter(r => r.path === p && (!method || r.method === method));
const API = { connection: 'api', apiKey: FAKE_KEY, apiUrl: BASE, ollamaBackup: false, ollamaAuto: false, essayModel: 'claude-opus-5-5', mapModel: 'claude-haiku-5-5', fastModel: 'claude-sonnet-5-5' };

try {
  // ---------------------------------------------------------------- settings: old ones keep working
  console.log('settings');
  {
    await setSettings({ fastModel: 'claude-sonnet-5-5', mapModel: undefined });
    await ext.evaluate(() => new Promise(res => chrome.storage.local.get('settings', d => { delete d.settings.mapModel; chrome.storage.local.set({ settings: d.settings }, res); })));
    let s = (await msg({ type: 'settings.get' })).result;
    check(s.essayModel === 'claude-opus-5-5' && s.fastModel === 'claude-sonnet-5-5' && s.mapModel === 'claude-haiku-5-5', 'defaults: Opus 5.5 essays, Sonnet 5.5 resume/eligibility, Haiku 5.5 field mapping', [s.essayModel, s.fastModel, s.mapModel]);
    await setSettings({ fastModel: 'claude-opus-5-5' });
    s = (await msg({ type: 'settings.get' })).result;
    check(s.mapModel === 'claude-opus-5-5', 'an old explicit "field mapping & resume" choice keeps answering form fields', s.mapModel);
    await setSettings({ fastModel: 'claude-sonnet-5-5', essayModel: 'claude-fable-5-1' });
    const op = await ctx.newPage(); await op.goto(`chrome-extension://${extId}/options/options.html#claude`); await op.waitForSelector('#essayModel option', { state: 'attached' }); await pause(500);
    const sel = await op.evaluate(() => ({ essay: document.getElementById('essayModel').value, map: document.getElementById('mapModel').value, fast: document.getElementById('fastModel').value, opts: [...document.getElementById('essayModel').options].map(o => o.value) }));
    check(sel.essay === 'claude-fable-5-1' && sel.opts.includes('claude-fable-5-2') && sel.map === 'claude-haiku-5-5' && sel.fast === 'claude-sonnet-5-5', 'an older saved model (claude-fable-5-1) still shows in the picker; Fable 5.2 is offered', sel);
    await op.close();
    await setSettings({ ...API });
  }

  // ---------------------------------------------------------------- Test connection
  console.log('test connection');
  {
    const i = mark();
    const r = await msg({ type: 'claude.test' });
    const models = since(i, '/v1/models', 'GET'), m = since(i, '/v1/messages');
    check(r.ok && r.result.reply === 'OK' && r.result.model === 'claude-opus-5-5' && typeof r.result.ms === 'number' && r.result.models === MODELS.length && r.result.missing.length === 0, 'Test connection: the essay model replies, with its latency and how many models the key can use', r);
    check(models.length === 1 && models[0].key === FAKE_KEY && models[0].version === '2026-10-21' && models[0].direct === 'true' && /limit=100/.test(models[0].query), 'Models API: GET /v1/models with x-api-key, anthropic-version 2026-10-21 and the browser-access header', models[0]);
    const b = m[0] && m[0].body;
    check(m.length === 1 && b.model === 'claude-opus-5-5' && b.output_config && b.output_config.effort === 'low' && b.max_tokens >= 16 + 2048 && !('temperature' in b) && m[0].version === '2026-10-21', 'the test message asks for low effort and leaves room for thinking (no temperature)', b);
    const st = await getStore(['aiModels', 'settings']);
    check(st.aiModels && st.aiModels.list.length === MODELS.length && !JSON.stringify(st.aiModels).includes(FAKE_KEY), 'the model list is cached without the key', st.aiModels && st.aiModels.fp);
  }

  // ---------------------------------------------------------------- retries
  console.log('retries');
  {
    let i = mark(); let t0 = Date.now();
    plan.push(apiError(529, 'overloaded_error', 'Overloaded'), apiError(529, 'overloaded_error', 'Overloaded'));
    let r = await msg({ type: 'claude.test' });
    check(r.ok && since(i, '/v1/messages').length === 3 && Date.now() - t0 >= 3500, '529 overloaded twice → retried with backoff → answered on the 3rd try', [r.ok, since(i, '/v1/messages').length, Date.now() - t0]);
    i = mark(); t0 = Date.now();
    plan.push(apiError(529, 'overloaded_error', 'Overloaded'), apiError(529, 'overloaded_error', 'Overloaded'), apiError(529, 'overloaded_error', 'Overloaded'));
    r = await msg({ type: 'claude.test' });
    check(!r.ok && /overloaded/.test(r.error) && /tried 3 times/.test(r.error) && since(i, '/v1/messages').length === 3, 'still overloaded after 3 tries → a clear message, no endless retrying', r.error);
    i = mark(); t0 = Date.now();
    plan.push(apiError(429, 'rate_limit_error', 'Number of request tokens has exceeded your per-minute rate limit', null, { 'retry-after': '1' }));
    r = await msg({ type: 'claude.test' });
    const gap = (() => { const m = since(i, '/v1/messages'); return m.length === 2 ? m[1].at - m[0].at : -1; })();
    check(r.ok && gap >= 950, '429 with retry-after: 1 → waited about a second, then answered', [r.ok, gap]);
    i = mark();
    plan.push(apiError(429, 'rate_limit_error', 'You have reached your API usage limits: your organization has crossed its monthly API usage threshold, set based on your organization\'s API tier. You will regain access on 2026-12-01 at 00:00 UTC.', { error_code: 'enforced_spend_limit_reached' }));
    r = await msg({ type: 'claude.test' });
    check(!r.ok && /monthly spend cap/.test(r.error) && /2026-12-01 at 00:00 UTC/.test(r.error) && since(i, '/v1/messages').length === 1, 'monthly spend cap (429 without retry-after) → not retried, says when access resumes', r.error);
    i = mark();
    plan.push(apiError(500, 'api_error', 'Internal server error'));
    r = await msg({ type: 'claude.map', fields: [{ id: '0|x', label: 'Preferred first name', kind: 'text' }], profile: { firstName: 'Jo' }, learnedExamples: [] });
    check(r.ok && r.result.answers.length === 1 && since(i, '/v1/messages').length === 2, '500 → retried once → answered');
  }

  // ---------------------------------------------------------------- errors you can act on
  console.log('errors');
  {
    let i = mark();
    plan.push(apiError(400, 'invalid_request_error', 'Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.'));
    let r = await msg({ type: 'claude.test' });
    check(!r.ok && /credit has run out/.test(r.error) && /platform\.claude\.com/.test(r.error) && since(i, '/v1/messages').length === 1, 'no credit → "Your Claude API credit has run out…", not retried', r.error);
    plan.push(apiError(402, 'billing_error', 'There is an issue with your billing.'));
    r = await msg({ type: 'claude.essay', fresh: true, question: 'Why Acme?', context: { company: 'Acme' }, mode: 'tech', profile: {}, profileCompact: {}, samples: [] });
    check(!r.ok && /credit has run out/.test(r.error), '402 billing_error on an essay → the same plain message', r.error);
    const last = (await msg({ type: 'ai.usage' })).result.last;
    check(last && !last.ok && /credit has run out/.test(last.error), 'the last failure is kept for Settings', last);
    await setSettings({ apiKey: REVOKED });
    i = mark();
    r = await msg({ type: 'claude.test' });
    check(!r.ok && /rejected your API key \(401\)/.test(r.error) && since(i, '/v1/models').length === 1 && since(i, '/v1/messages').length === 0, 'revoked key → "Claude rejected your API key (401)…" at once (no retries, no message sent)', r.error);
    const lastKey = (await msg({ type: 'ai.usage' })).result.last;
    check(lastKey && !lastKey.ok && /rejected your API key/.test(lastKey.error), 'a failed key check is the "last request" Settings shows', lastKey);
    await setSettings({ apiKey: FAKE_KEY, apiUrl: `http://localhost:${DEAD}` });
    i = mark(); const t0 = Date.now();
    r = await msg({ type: 'claude.test' });
    check(!r.ok && /Could not reach Claude/.test(r.error) && /tried 3 times/.test(r.error) && Date.now() - t0 >= 1500, 'no connection → retried, then "Could not reach Claude (api.anthropic.com)…"', [r.error, Date.now() - t0]);
    // an address that reaches the mock server but isn't localhost (as an imported settings file could set): never used
    await setSettings({ apiUrl: `http://127.0.0.2:${PORT}` });
    i = mark();
    r = await msg({ type: 'claude.test' });
    check(since(i, '/v1/models').length === 0 && since(i, '/v1/messages').length === 0 && !r.ok && /Could not reach Claude/.test(r.error), 'a foreign API address in settings is ignored: the key only goes to api.anthropic.com (or a localhost test server)', r.error || r.result);
    await setSettings({ apiUrl: BASE });
  }

  // ---------------------------------------------------------------- a model the key can't use
  console.log('model fallback');
  {
    await setSettings({ essayModel: 'claude-opus-9-9' });
    const i = mark();
    const r = await msg({ type: 'claude.test' });
    const m = since(i, '/v1/messages');
    check(r.ok && r.result.model === 'claude-opus-5-5' && /claude-opus-9-9 isn't available to your API key — used claude-opus-5-5/.test(r.result.modelNote) && r.result.missing.includes('claude-opus-9-9'), 'configured model 404s → the newest Opus the key can use answers, and the reply says so', r.result);
    check(m.length === 2 && m[0].body.model === 'claude-opus-9-9' && m[1].body.model === 'claude-opus-5-5', 'one 404, then the stand-in', m.map(x => x.body.model));
    let j = mark();
    const e = await msg({ type: 'claude.essay', fresh: true, question: 'What do you want to learn this summer?', context: { company: 'Acme' }, mode: 'tech', profile: {}, profileCompact: {}, samples: [] });
    check(e.ok && e.result.model === 'claude-opus-5-5' && /claude-opus-9-9 isn't available/.test(e.result.modelNote) && since(j, '/v1/messages').length === 1 && since(j, '/v1/messages')[0].body.model === 'claude-opus-5-5', 'the stand-in is remembered for the next essay (no second 404), and the essay says so', [e.result && e.result.modelNote, since(j, '/v1/messages').map(x => x.body.model)]);
    j = mark();
    await msg({ type: 'claude.test' });
    check(since(j, '/v1/messages').length === 2, 'Test connection tries your chosen model again (it may be available now)');
    await setSettings({ essayModel: 'claude-opus-5-5' });
  }

  // ---------------------------------------------------------------- field mapping: JSON schema, low effort, cached profile
  console.log('field mapping');
  {
    const fields = [{ id: '0|pron', label: 'Pronouns', kind: 'select', options: [{ text: 'he/him' }, { text: 'she/her' }] }, { id: '0|pref', label: 'Preferred first name', kind: 'text' }];
    const profile = { firstName: 'Jo', lastName: 'Ellis-Marlowe', school: 'Harvard University', resumeText: 'Harvard University, A.B. Computer Science. '.repeat(60) };
    let i = mark();
    let r = await msg({ type: 'claude.map', fields, profile, learnedExamples: [{ q: 'Pronouns', a: 'he/him' }] });
    const b = since(i, '/v1/messages')[0].body, c = b.messages[0].content;
    check(r.ok && r.result.answers.length === 2 && r.result.answers[0].optionText === 'he/him' && r.result.model === 'claude-haiku-5-5', 'mapping answers parsed (Haiku 5.5 by default)', r.result);
    check(b.model === 'claude-haiku-5-5' && b.output_config.format.type === 'json_schema' && b.output_config.format.schema.properties.answers && b.output_config.effort === 'low', 'request: output_config.format json_schema + effort low', b.output_config);
    check(Array.isArray(c) && c[0].cache_control && c[0].cache_control.type === 'ephemeral' && /CANDIDATE PROFILE/.test(c[0].text) && !c[1].cache_control && /FIELDS:/.test(c[1].text) && !('cache' in c[0]), 'the profile block is a cache breakpoint; the fields come after it', c.map(x => [x.text.slice(0, 20), !!x.cache_control]));
    const sysText = x => typeof x === 'string' ? x : (x || []).map(y => y.text || '').join('\n');
    check(!/BACKGROUND INSTRUCTIONS|MORE THAT GIVES AI WRITING AWAY/.test(sysText(b.system)), 'field mapping: no writing guide (a request that must return data is left alone)', sysText(b.system).slice(-200));
    i = mark();
    r = await msg({ type: 'claude.map', fields: [{ id: '0|city', label: 'City', kind: 'text' }], profile, learnedExamples: [{ q: 'Pronouns', a: 'he/him' }] });
    check(r.ok && since(i, '/v1/messages')[0].body.messages[0].content[0].text === c[0].text, 'a second form sends the identical profile block (so it is read from the cache)');
    // an older model without structured outputs or effort: retried without them, JSON taken from the text
    await setSettings({ mapModel: 'claude-haiku-4-5' });
    i = mark();
    r = await msg({ type: 'claude.map', fields, profile, learnedExamples: [] });
    const m = since(i, '/v1/messages');
    check(r.ok && r.result.answers.length === 2 && m.length === 3 && !m[2].body.output_config, 'a model without structured outputs/effort → retried without them; the fenced JSON is still read', m.map(x => x.body.output_config || null));
    i = mark();
    r = await msg({ type: 'claude.map', fields, profile, learnedExamples: [] });
    check(r.ok && since(i, '/v1/messages').length === 1, 'and it remembers that for the next form');
    await setSettings({ mapModel: 'claude-haiku-5-5' });
  }

  // ---------------------------------------------------------------- essays: cached candidate block, usage and cost
  console.log('essays & usage');
  {
    await msg({ type: 'ai.usageReset' });
    const prof = (await getStore('profiles')).profiles;
    const profile = { ...prof.common, ...prof.tech };
    const args = q => ({ type: 'claude.essay', fresh: true, question: q, hint: '', maxlength: 1500, label: q, context: { company: 'Acme', jobTitle: 'Software Engineering Intern', url: 'https://acme.example/jobs/1', description: 'Build developer platforms in Python and Go.' }, mode: 'tech', profile, profileCompact: { firstName: profile.firstName, school: profile.school }, samples: [{ title: 'Why CS', text: 'I like to build things that work. '.repeat(40) }], learnedQA: [] });
    let i = mark();
    const r1 = await msg(args('Why do you want to work at Acme?'));
    const req1 = since(i, '/v1/messages')[0].body;
    const c = req1.messages[0].content;
    check(r1.ok && r1.result.text === ESSAY && r1.result.model === 'claude-opus-5-5' && !r1.result.warnings.length, 'essay drafted by the essay model', r1.ok ? r1.result.model : r1.error);
    check(c[0].cache_control && /RESUME \(tech\)/.test(c[0].text) && /WRITING SAMPLES/.test(c[0].text) && !/Acme/.test(c[0].text) && /QUESTION: Why do you want to work at Acme\?/.test(c[1].text) && /Write the answer now\.$/.test(c[1].text), 'essay request: candidate block cached first; job and question last', c.map(x => x.text.slice(0, 30)));
    check(!req1.output_config && req1.max_tokens === 1800 + 8192 && /Never invent employers/.test(req1.system), 'essays keep the default effort, get room for thinking, and keep the truthfulness rules');
    check(/BACKGROUND INSTRUCTIONS: HOW \w+ WRITES/.test(req1.system) && /MORE THAT GIVES AI WRITING AWAY/.test(req1.system) && req1.system.indexOf('Never invent employers') < req1.system.indexOf('BACKGROUND INSTRUCTIONS'), 'an essay on the Claude API carries the guide to how you write and the research list of AI tells, after the task and its rules', req1.system.slice(-300));
    i = mark();
    const r2 = await msg(args('What project are you most proud of?'));
    check(r2.ok && since(i, '/v1/messages')[0].body.messages[0].content[0].text === c[0].text, 'the next essay reuses the identical cached block');
    const u = (await msg({ type: 'ai.usage' })).result;
    const opus = u.month.models.find(x => x.id === 'claude-opus-5-5');
    check(u.month.calls === 2 && opus && opus.calls === 2 && u.month.cacheRead > 0 && u.month.cacheWrite > 0 && u.month.cost > 0 && u.last.ok && u.last.model === 'claude-opus-5-5', 'usage this month: 2 calls, cache write then cache read, an estimated cost', u.month);
    const est = (opus.input * 4 + opus.output * 20 + opus.cacheWrite * 5 + opus.cacheRead * 0.2) / 1e6;
    check(Math.abs(u.month.cost - est) < 1e-9, 'cost = Opus 5.5 list prices × tokens (input $4, output $20, cache write $5, cache read $0.20 per million)', [u.month.cost, est]);
  }

  // ---------------------------------------------------------------- Settings → Claude connection
  console.log('settings page');
  {
    const op = await ctx.newPage(); await op.goto(`chrome-extension://${extId}/options/options.html#claude`);
    await op.waitForFunction(() => /AI request/.test(document.getElementById('aiUsage').textContent), null, { timeout: 8000 }).catch(() => {});
    await op.waitForFunction(() => document.querySelector('#essayModel optgroup'), null, { timeout: 8000 }).catch(() => {});
    const v = await op.evaluate(() => ({ usage: document.getElementById('aiUsage').textContent, title: document.getElementById('aiUsageTitle').textContent, last: document.getElementById('aiLast').textContent, group: [...document.querySelectorAll('#essayModel optgroup option')].map(o => o.value), first: [...document.getElementById('essayModel').options].slice(0, 3).map(o => o.value), map: document.getElementById('mapModel').value }));
    check(/2 AI requests/.test(v.usage) && /about \$0\.\d\d|under \$0\.01/.test(v.usage) && /from cache/.test(v.usage) && /\w+ \d{4}/.test(v.title), 'Settings shows this month: requests, tokens (with cache) and estimated cost', v);
    check(/Last request: claude-opus-5-5 answered/.test(v.last), 'Settings shows how the last request went', v.last);
    check(v.first.join() === 'claude-opus-5-5,claude-fable-5-2,claude-sonnet-5-5' && v.group.includes('claude-sonnet-5') && v.group.includes('claude-haiku-4-5-20251001') && v.map === 'claude-haiku-5-5', 'model picker: recommended models first, then every model the key can use (from the Models API)', v);
    await op.click('#testApi');
    await op.waitForFunction(() => /replied|Failed/.test(document.getElementById('testResult').textContent), null, { timeout: 20000 });
    const t = await op.textContent('#testResult');
    check(/OK — claude-opus-5-5 replied "OK" in \d+\.\d s\. Your key can use 7 models\./.test(t), 'Test connection shows the model, the latency and the model count', t);
    await op.selectOption('#mapModel', 'claude-sonnet-5-5'); await pause(700);
    check((await getStore('settings')).settings.mapModel === 'claude-sonnet-5-5', 'picking a field-mapping model saves it');
    await op.selectOption('#mapModel', 'claude-haiku-5-5'); await pause(700);
    // a failure shows up there too
    plan.push(apiError(529, 'overloaded_error', 'Overloaded'), apiError(529, 'overloaded_error', 'Overloaded'), apiError(529, 'overloaded_error', 'Overloaded'));
    await op.click('#testApi');
    await op.waitForFunction(() => /Failed/.test(document.getElementById('testResult').textContent), null, { timeout: 30000 });
    await op.waitForFunction(() => /Last request failed/.test(document.getElementById('aiLast').textContent), null, { timeout: 5000 }).catch(() => {});
    const f = await op.evaluate(() => ({ t: document.getElementById('testResult').textContent, last: document.getElementById('aiLast').textContent }));
    check(/Failed: Claude is overloaded right now \(529\)/.test(f.t) && /Last request failed just now: Claude is overloaded/.test(f.last), 'a failed test reads plainly, and the last error is shown in the Claude section', f);
    await op.evaluate(() => document.getElementById('claude').scrollIntoView());
    await op.screenshot({ path: path.join(outDir, 'claude-settings.png'), fullPage: false });
    await op.close();
  }

  // ---------------------------------------------------------------- claude.ai (no key): prefilled when it fits
  console.log('claude.ai hand-off');
  {
    const tabUrl = id => ext.evaluate(t => new Promise(res => chrome.tabs.get(t, x => res(x.pendingUrl || x.url))), id);
    const short = 'Write a 100-word answer to: Why Acme?';
    let r = await msg({ type: 'claudeai.open', prompt: short });
    let u = await tabUrl(r.result.tabId);
    check(r.ok && r.result.prefilled && !r.result.tooLong && u === 'https://claude.ai/new?q=' + encodeURIComponent(short) && /press Send/.test(r.result.hint), 'a short prompt opens claude.ai with the message box filled in', [u, r.result]);
    r = await msg({ type: 'claudeai.open', prompt: 'x'.repeat(11000) });
    check(r.result.prefilled, 'up to 12,000 characters is prefilled (claude.ai keeps about 14,000)');
    r = await msg({ type: 'claudeai.open', prompt: 'y'.repeat(13000) });
    u = await tabUrl(r.result.tabId);
    check(!r.result.prefilled && r.result.tooLong && u === 'https://claude.ai/new' && /Ctrl\+V/.test(r.result.hint), 'a longer prompt opens an empty chat (never a cut-off prompt) and says to paste it', [u, r.result.hint]);
    for (const p of ctx.pages()) if (/claude\.ai/.test(p.url())) await p.close();
  }

  // ---------------------------------------------------------------- the card says when AI mapping failed
  console.log('card note');
  {
    await setSettings({ apiKey: REVOKED, aiMapping: true, tailorCover: false });
    const job = await ctx.newPage(); await job.goto(`${BASE}/`); await job.bringToFront();
    const up = await job.waitForFunction(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot && h.shadowRoot.querySelector('.go'); }, null, { timeout: 15000 }).then(() => true).catch(() => false);
    if (up) {
      // a question nothing in your profile answers, so there is one left for the AI (the form's own last one, "Which
      // department…?", is answered from the posting since 2.30.6)
      await job.evaluate(() => { const form = document.querySelector('form') || document.body, l = document.createElement('label'), sel = document.createElement('select'); l.className = 'f'; l.htmlFor = 'puzzle'; l.textContent = 'Which of these puzzles do you find most interesting? *'; sel.id = 'puzzle'; sel.name = 'puzzle'; for (const t of ['Select...', 'Monty Hall', 'Two envelopes', 'Secretary problem']) { const o = document.createElement('option'); o.textContent = t; o.value = t === 'Select...' ? '' : t; sel.appendChild(o); } form.appendChild(l); form.appendChild(sel); });
      await job.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go').click());
      await job.waitForFunction(() => /\d+ filled|Could not fill/.test(document.querySelector('[data-applypilot-ui]').shadowRoot.textContent), null, { timeout: 90000 }).catch(() => {});
      await job.waitForFunction(() => /could not answer/.test(document.querySelector('[data-applypilot-ui]').shadowRoot.textContent), null, { timeout: 15000 }).catch(() => {});
      const card = await job.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.textContent.replace(/\s+/g, ' '));
      check(/\d+ filled/.test(card) && /The AI could not answer the remaining questions: Claude rejected your API key \(401\)/.test(card), 'after a fill, the card says the AI could not answer the remaining questions, and why', card.slice(0, 400));
    } else check(false, 'card appeared on the test form');
    await job.close();
    // an application that must be completed without AI (Point72's wording): no model is asked about its questions —
    // with the revoked key still set, an attempt would come back as an error instead
    const q1 = { id: 'x1', label: 'Which of these puzzles do you find most interesting?', kind: 'select', options: [{ text: 'Monty Hall' }, { text: 'Two envelopes' }] };
    const banned = await msg({ type: 'claude.map', fields: [q1], profile: {}, learnedExamples: [], description: 'Northwind Capital Academy. Please note that any use of GenAI is strictly prohibited when completing this application. We look forward to reading it.' });
    check(banned && banned.ok && banned.result.noAi === true && banned.result.answers.length === 0, 'a posting that says the application must be completed without GenAI: no model is asked about its questions', banned);
    const asked = await msg({ type: 'claude.map', fields: [q1], profile: {}, learnedExamples: [], description: 'Northwind Capital Academy. You will build AI tools for our traders.' });
    check(asked && !asked.ok && /401|API key/i.test(String(asked.error || '')), '…and any other posting still gets its questions asked', asked);
    await setSettings({ apiKey: FAKE_KEY, tailorCover: true });
  }

  // ---------------------------------------------------------------- Ollama and Vercel gateway still work
  console.log('other backends');
  {
    await msg({ type: 'ai.usageReset' });
    await setSettings({ connection: 'local', ollamaUrl: BASE, ollamaModel: '' });
    let r;
    let i = mark();
    r = await msg({ type: 'claude.test' });
    check(r.ok && r.result.reply === 'OK' && /^ollama\/llama3\.2/.test(r.result.model) && typeof r.result.ms === 'number' && since(i, '/v1/models').length === 0, 'Local (Ollama) connection works and is timed; no Models API call', r);
    // the local model is told how you write — for writing requests only (lib/voice.js)
    i = mark();
    r = await msg({ type: 'claude.essay', fresh: true, question: 'Why Acme?', context: { company: 'Acme' }, mode: 'tech', profile: {}, profileCompact: {}, samples: [] });
    let o = since(i, '/api/chat')[0];
    const sysOf = q => ((q && q.body.messages.find(m => m.role === 'system')) || {}).content || '', lastUser = q => ((q && q.body.messages.filter(m => m.role === 'user').pop()) || {}).content || '';
    check(r.ok && o && /^You are ghostwriting/.test(sysOf(o)) && /BACKGROUND INSTRUCTIONS: HOW \w+ WRITES/.test(sysOf(o)) && /NEVER WRITE/.test(sysOf(o)) && !/\{NAME\}/.test(sysOf(o)), 'Ollama, an essay: the background instructions (how you write) follow the task in the system prompt', sysOf(o).slice(0, 300));
    check(o && /No buzzwords, no dashes, no exclamation marks/.test(lastUser(o)) && o.body.options.temperature === 0.65 && o.body.options.repeat_penalty === 1.07, '…a reminder follows the question, and the writing settings are used', o && o.body.options);
    i = mark();
    r = await msg({ type: 'claude.map', fields: [{ id: '0|x', label: 'Preferred first name', kind: 'text' }], profile: { firstName: 'Jo' }, learnedExamples: [] });
    o = since(i, '/api/chat')[0];
    check(o && !/BACKGROUND INSTRUCTIONS/.test(sysOf(o)) && !/No buzzwords/.test(lastUser(o)) && o.body.options.temperature === 0.4, 'Ollama, field mapping: no writing instructions — a request that must return data is left alone', o && sysOf(o).slice(0, 120));
    await setSettings({ connection: 'local', ollamaUrl: BASE, ollamaModel: '', ollamaVoice: 'Write like {NAME}: short, plain sentences.' });
    i = mark();
    await msg({ type: 'claude.essay', fresh: true, question: 'Why Acme?', context: { company: 'Acme' }, mode: 'tech', profile: {}, profileCompact: {}, samples: [] });
    o = since(i, '/api/chat')[0];
    check(o && /Write like \w+: short, plain sentences\.$/.test(sysOf(o)) && !/BACKGROUND INSTRUCTIONS/.test(sysOf(o)), '…your own instructions from Settings replace the built-in guide', sysOf(o).slice(-120));
    await setSettings({ connection: 'local', ollamaUrl: BASE, ollamaModel: '', ollamaVoice: '', ollamaVoiceOn: false });
    i = mark();
    await msg({ type: 'claude.essay', fresh: true, question: 'Why Acme?', context: { company: 'Acme' }, mode: 'tech', profile: {}, profileCompact: {}, samples: [] });
    o = since(i, '/api/chat')[0];
    check(o && !/BACKGROUND INSTRUCTIONS/.test(sysOf(o)) && o.body.options.temperature === 0.4, '…and switched off, the local model gets the plain request', o && o.body.options);
    await setSettings({ ollamaVoiceOn: true });
    await setSettings({ connection: 'api', apiKey: 'vck_test_key', gatewayUrl: `${BASE}/v1/chat/completions`, gatewayModel: 'google/gemini-2.5-flash' });
    i = mark();
    r = await msg({ type: 'claude.test' });
    const g = since(i, '/v1/chat/completions')[0];
    check(r.ok && r.result.reply === 'OK' && g && g.body.model === 'google/gemini-2.5-flash' && g.auth === 'Bearer vck_test_key', 'Vercel AI Gateway key still uses the gateway', r);
    i = mark();
    r = await msg({ type: 'claude.map', fields: [{ id: '0|a', label: 'City', kind: 'text' }], profile: { firstName: 'Jo' }, learnedExamples: [] });
    const gm = since(i, '/v1/chat/completions')[0];
    check(r.ok && gm && typeof gm.body.messages[1].content === 'string' && /CANDIDATE PROFILE/.test(gm.body.messages[1].content) && !/cache_control/.test(JSON.stringify(gm.body)) && !gm.body.output_config, 'the gateway gets plain text (no cache_control / output_config)', gm && gm.body);
    const u = (await msg({ type: 'ai.usage' })).result.month;
    const ol = u.models.find(x => /^ollama\//.test(x.id)), gw = u.models.find(x => x.id === 'google/gemini-2.5-flash');
    check(ol && ol.cost === 0 && gw && gw.unpriced >= 1, 'usage: Ollama counted as free, gateway counted but not priced', u.models);
    // Ollama as the backup when the Claude API fails
    await setSettings({ ...API, ollamaBackup: true, ollamaUrl: BASE });
    plan.push(apiError(402, 'billing_error', 'billing'));
    r = await msg({ type: 'claude.essay', fresh: true, question: 'Why Acme?', context: { company: 'Acme' }, mode: 'tech', profile: {}, profileCompact: {}, samples: [] });
    check(r.ok && /^ollama\//.test(r.result.model) && /credit has run out/.test(r.result.fallback), 'no credit + Ollama backup on → the backup answers and says why', r.result || r.error);
  }
} catch (e) {
  console.log('  ✗ test crashed:', e && e.stack || e); fails.push('crash');
} finally {
  await ctx.close().catch(() => {});
  server.close();
  fs.rmSync(userData, { recursive: true, force: true });
}
console.log(fails.length ? `\n${fails.length} FAILED:\n - ${fails.join('\n - ')}` : '\nALL CLAUDE API CHECKS PASSED');
process.exit(fails.length ? 1 : 0);
