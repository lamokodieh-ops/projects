// Claude API client helpers (lib/aiClient.js) and the prompt layout (lib/prompts.js). No network, no API key.
// Run: node test/unit/claude.test.js
globalThis.window = globalThis;
const root = __dirname + '/../../';
require(root + 'lib/prompts.js'); require(root + 'lib/aiClient.js');
const seed = require(require('./seedpath.js'));
const P = globalThis.APPrompts, A = globalThis.APAI;
let fail = 0;
const check = (ok, msg, extra) => { if (!ok) fail++; console.log(`${ok ? '✓' : '✗'} ${msg}${ok || extra === undefined ? '' : ' ' + JSON.stringify(extra)}`); };
const near = (a, b) => Math.abs(a - b) < 1e-9;
const err = (status, type, message, details) => ({ status, json: { type: 'error', error: { type, message, ...(details ? { details } : {}) }, request_id: 'req_x' } });

// ---- errors: what to tell you, and whether to try again
{
  const c = A.classify(err(401, 'authentication_error', 'invalid x-api-key'));
  check(c.kind === 'auth' && !c.retry && /rejected your API key/.test(c.message) && /platform\.claude\.com/.test(c.message), '401: bad key, not retried, says where to get a new one', c);
  const b1 = A.classify(err(402, 'billing_error', 'There is an issue with your billing.'));
  const b2 = A.classify(err(400, 'invalid_request_error', 'Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.'));
  check(b1.kind === 'billing' && b2.kind === 'billing' && !b1.retry && !b2.retry && /credit has run out/.test(b2.message), '402 billing_error and the 400 "credit balance is too low" both read as out of credit', [b1.kind, b2.kind]);
  const cap = A.classify({ ...err(429, 'rate_limit_error', 'You have reached your API usage limits: your organization has crossed its monthly API usage threshold, set based on your organization\'s API tier. You will regain access on 2026-12-01 at 00:00 UTC.', { error_code: 'enforced_spend_limit_reached' }) });
  check(cap.kind === 'spend-cap' && !cap.retry && /2026-12-01 at 00:00 UTC/.test(cap.message), 'spend-cap 429 is never retried and says when access resumes', cap.message);
  const r1 = A.classify({ ...err(429, 'rate_limit_error', 'Number of request tokens has exceeded your per-minute rate limit'), retryAfter: '2' });
  check(r1.kind === 'rate' && r1.retry && r1.waitMs === 2000, '429 with retry-after: 2 → retried after 2 s', r1);
  const r2 = A.classify({ ...err(429, 'rate_limit_error', 'rate limited'), retryAfter: '90' });
  check(r2.kind === 'rate' && !r2.retry && /Try again in 90 s/.test(r2.message), 'a retry-after longer than 20 s is reported, not waited out', r2.message);
  const ramp = A.classify({ ...err(429, 'rate_limit_error', 'ramp', { error_code: 'ramp_limit_exceeded' }), retryAfterMs: '1500' });
  check(ramp.retry && ramp.waitMs === 1500, 'ramp-limit 429 waits the retry-after-ms', ramp);
  const o = A.classify(err(529, 'overloaded_error', 'Overloaded'));
  check(o.kind === 'overloaded' && o.retry && /overloaded/.test(o.message), '529 overloaded is retried', o);
  check(A.classify(err(500, 'api_error', 'Internal server error')).retry && A.classify(err(504, 'timeout_error', 'timeout')).retry && A.classify({ status: 503, raw: '<html>Service Unavailable</html>' }).retry, '500 / 504 / 503 (even with an HTML body) are retried');
  const noRetry = A.classify({ ...err(529, 'overloaded_error', 'Overloaded'), shouldRetry: 'false' });
  check(!noRetry.retry, 'x-should-retry: false is respected (as the official SDKs do)');
  const m = A.classify({ ...err(404, 'not_found_error', 'model: claude-opus-9-9'), model: 'claude-opus-9-9' });
  check(m.kind === 'model' && !m.retry && /claude-opus-9-9/.test(m.message) && /isn't available to your API key/.test(m.message), '404 for a model: "isn\'t available to your API key"', m.message);
  check(A.classify(err(404, 'not_found_error', 'Not Found')).kind === 'request', 'a 404 that is not about the model is a plain error');
  check(A.classify(err(400, 'invalid_request_error', 'output_config.format: structured outputs are not supported for this model')).kind === 'unsupported', 'a 400 about output_config is "unsupported" (the client retries without it)');
  check(A.classify(err(400, 'invalid_request_error', 'effort: this model does not support the effort parameter')).kind === 'unsupported', 'a 400 about effort is "unsupported"');
  check(A.classify(err(400, 'invalid_request_error', 'anthropic-version: invalid version')).kind === 'version', 'a 400 about anthropic-version is "version" (the client retries with 2023-06-01)');
  check(A.classify(err(413, 'request_too_large', 'Request exceeds the maximum allowed number of bytes.')).kind === 'too-large', '413 request_too_large');
  check(A.classify(err(400, 'invalid_request_error', 'You have reached your specified workspace API usage limits.')).kind === 'spend-limit', '400 workspace spend limit');
  const p403 = A.classify(err(403, 'permission_error', 'Your API key does not have permission to use the specified resource.'));
  check(p403.kind === 'permission' && !p403.retry, '403 permission_error is not retried');
  const net = A.classify({ network: true }), off = A.classify({ network: true, offline: true });
  check(net.retry && /Could not reach Claude/.test(net.message) && /offline/.test(off.message), 'network errors are retried; offline is named');
  const generic = A.classify(err(400, 'invalid_request_error', 'messages: text content blocks must be non-empty'));
  check(generic.kind === 'request' && !generic.retry && /Claude API error 400: messages/.test(generic.message), 'other 400s keep the API\'s own words');
}

// ---- backoff
{
  check(A.retryDelay(1, { waitMs: 2000 }) === 2000 && A.retryDelay(1, { waitMs: 10 }) === 250 && A.retryDelay(1, { waitMs: 99000 }) === 20000, 'retry-after is honored (at least 0.25 s, at most 20 s)');
  check(A.retryDelay(1, { kind: 'server', waitMs: null }, 0.5) === 1000 && A.retryDelay(2, { kind: 'server', waitMs: null }, 0.5) === 2000 && A.retryDelay(1, { kind: 'overloaded', waitMs: null }, 0.5) === 2000, 'exponential backoff: 1 s, 2 s (2 s first for 529)');
  check(A.retryDelay(9, { kind: 'server', waitMs: null }, 0.5) === 8000 && A.retryDelay(1, { kind: 'server', waitMs: null }, 0) === 800 && A.retryDelay(1, { kind: 'server', waitMs: null }, 1) === 1200, 'capped at 8 s, ±20% jitter');
  check(A.MAX_ATTEMPTS === 3, 'three attempts in all (two retries, like the SDKs)');
}

// ---- cost estimate (list prices, Nov 2026)
{
  check(near(A.costOf('claude-opus-5-5', { input_tokens: 1000, output_tokens: 500, cache_read_input_tokens: 2000, cache_creation_input_tokens: 4000 }), (1000 * 4 + 500 * 20 + 4000 * 5 + 2000 * 0.2) / 1e6), 'Opus 5.5: input, output, cache write and cache read priced');
  check(near(A.costOf('claude-sonnet-5-5', { input_tokens: 1e6, output_tokens: 1e6 }), 12), 'Sonnet 5.5: $2 in + $10 out per million');
  check(near(A.costOf('claude-haiku-5-5', { input_tokens: 10000, output_tokens: 1000 }), (10000 * 0.1 + 1000 * 0.5) / 1e6) && near(A.costOf('claude-haiku-5-5', { input_tokens: 150000, output_tokens: 1000 }), (150000 * 0.5 + 1000 * 2.5) / 1e6), 'Haiku 5.5: 5x the price for prompts over 100k tokens');
  check(near(A.costOf('claude-opus-5-5', { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 1000, cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 1000 } }), 1000 * 8 / 1e6), '1-hour cache writes cost 2x input');
  check(near(A.costOf('claude-haiku-4-5-20251001', { input_tokens: 1e6 }), 1) && A.costOf('claude-mystery-1', { input_tokens: 5 }) === null, 'dated IDs priced like their model; unknown models are not guessed');
  check(A.priceFor('claude-fable-5-2')[0] === 8 && A.priceFor('claude-fable-5-1')[0] === 10, 'Fable 5.2 is cheaper than Fable 5.1');
}

// ---- request body: cache breakpoints, effort, JSON schema, thinking room
{
  const body = A.buildBody({ model: 'claude-haiku-5-5', system: 'sys', maxTokens: 4048, effort: 'low', schema: P.MAP_SCHEMA, messages: [{ role: 'user', content: [{ type: 'text', text: 'PROFILE', cache: true }, { type: 'text', text: 'FIELDS' }, { type: 'text', text: '  ' }] }] });
  const c = body.messages[0].content;
  check(c.length === 2 && c[0].cache_control && c[0].cache_control.type === 'ephemeral' && !('cache' in c[0]) && !c[1].cache_control, 'a block marked cache becomes a cache_control breakpoint; empty blocks are dropped', c);
  check(body.output_config && body.output_config.effort === 'low' && body.output_config.format.type === 'json_schema' && body.output_config.format.schema === P.MAP_SCHEMA, 'effort and the JSON schema go in output_config', body.output_config);
  check(!('temperature' in body) && !('top_p' in body) && !('top_k' in body) && !('output_format' in body), 'no temperature/top_p/top_k (400 on current models) and no deprecated output_format');
  const plain = A.buildBody({ model: 'm', maxTokens: 10, effort: 'low', schema: P.MAP_SCHEMA, noEffort: true, noSchema: true, messages: [{ role: 'user', content: 'hi' }] });
  check(!plain.output_config && plain.messages[0].content === 'hi' && !plain.system, 'without effort/schema there is no output_config; a string stays a string');
  const many = A.buildBody({ model: 'm', maxTokens: 10, messages: [{ role: 'user', content: [1, 2, 3, 4, 5, 6].map(i => ({ type: 'text', text: 'b' + i, cache: true })) }] });
  check(many.messages[0].content.filter(b => b.cache_control).length === 4, 'at most 4 cache breakpoints');
  const doc = { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: 'AAAA' } };
  check(A.buildBody({ model: 'm', maxTokens: 10, messages: [{ role: 'user', content: [{ type: 'text', text: 'x' }, doc] }] }).messages[0].content[1] === doc, 'PDF document blocks pass through untouched');
  check(A.withThinkingRoom(16, 'low') === 16 + 2048 && A.withThinkingRoom(1800) === 1800 + 8192 && A.withThinkingRoom(90000) === 64000, 'room for thinking on top of the answer (more unless effort is low), capped');
  const r = A.parseMessage({ model: 'claude-opus-5-5', stop_reason: 'end_turn', usage: { input_tokens: 3, output_tokens: 9 }, content: [{ type: 'thinking', thinking: '', signature: 'x' }, { type: 'text', text: 'Hello' }, { type: 'text', text: 'there' }] });
  check(r.text === 'Hello\nthere' && r.model === 'claude-opus-5-5' && r.stop === 'end_turn' && r.usage.output_tokens === 9, 'thinking blocks are skipped; text blocks joined', r);
}

// ---- Models API list and the stand-in for a model the key can't use
{
  const list = [
    { id: 'claude-fable-5-2', display_name: 'Claude Fable 5.2', line: 'fable', lifecycle: 'active', capabilities: { effort: { supported: true }, structured_outputs: { supported: true }, pdf_input: { supported: true } } },
    { id: 'claude-opus-5-5', display_name: 'Claude Opus 5.5', line: 'opus', lifecycle: 'active' },
    { id: 'claude-haiku-5-5', display_name: 'Claude Haiku 5.5', line: 'haiku', lifecycle: 'active', capabilities: { effort: { supported: true }, structured_outputs: { supported: false } } },
    { id: 'claude-opus-5', display_name: 'Claude Opus 5', line: 'opus', lifecycle: 'active' },
    { id: 'claude-sonnet-4-5-20250929', display_name: 'Claude Sonnet 4.5', line: 'sonnet', lifecycle: 'deprecated' }
  ].map(A.slimModel);
  check(list[0].caps.structured === true && list[2].caps.structured === false && list[1].caps.effort === undefined && list[0].name === 'Claude Fable 5.2', 'model list keeps id, name, line and capabilities');
  check(A.fallbackModel('claude-opus-9-9', 'essay', list) === 'claude-opus-5-5', 'a missing Opus falls back to the newest Opus the key can use');
  check(A.fallbackModel('claude-opus-5-5', 'essay', list) === 'claude-opus-5', 'the configured Opus missing → the next Opus');
  check(A.fallbackModel('claude-sonnet-5-5', 'fast', list) === 'claude-haiku-5-5', 'no usable Sonnet (deprecated skipped): a quick job falls back to Haiku, not the priciest model', A.fallbackModel('claude-sonnet-5-5', 'fast', list));
  check(A.fallbackModel('claude-sonnet-5-5', 'essay', list.filter(m => m.line !== 'opus')) === 'claude-fable-5-2', 'an essay with no Opus or Sonnet available → Fable');
  check(A.fallbackModel('claude-opus-9-9', 'essay', []) === 'claude-opus-5-5' && A.fallbackModel('claude-opus-5-5', 'essay', []) === 'claude-sonnet-5-5' && A.fallbackModel('my-model', 'map', []) === 'claude-haiku-5-5', 'without a list: the default for the task');
  const k1 = A.keyPrint('sk-ant-test-AAAA'), k2 = A.keyPrint('sk-ant-test-BBBB');
  check(/^[0-9a-f]{8}$/.test(k1) && k1 !== k2 && k1 === A.keyPrint(' sk-ant-test-AAAA '), 'key fingerprint: short, stable, different per key, never the key');
}

// ---- usage this month
{
  const at = new Date(2026, 10, 12).getTime();
  let u = A.addUsage(null, { model: 'claude-opus-5-5', usage: { input_tokens: 1000, output_tokens: 500, cache_read_input_tokens: 2000 }, provider: 'anthropic', at });
  u = A.addUsage(u, { model: 'claude-haiku-5-5', usage: { input_tokens: 3000, output_tokens: 200 }, provider: 'anthropic', at });
  u = A.addUsage(u, { model: 'ollama/qwen3:8b', usage: { input_tokens: 900, output_tokens: 300 }, provider: 'ollama', at });
  u = A.addUsage(u, { model: 'google/gemini-2.5-flash', usage: { prompt_tokens: 50, completion_tokens: 5 }, provider: 'gateway', at });
  const sm = A.usageSummary(u, at);
  const want = (1000 * 4 + 500 * 20 + 2000 * 0.2) / 1e6 + (3000 * 0.1 + 200 * 0.5) / 1e6;
  check(sm.month === '2026-11' && sm.label === 'November 2026' && sm.calls === 4 && near(sm.cost, want) && sm.unpriced === 1 && sm.input === 4950 && sm.output === 1005 && sm.cacheRead === 2000, 'month totals: calls, tokens, estimated cost; the gateway call is counted but not priced', sm);
  check(sm.models[0].id === 'claude-opus-5-5' && sm.models.find(m => m.id === 'ollama/qwen3:8b').cost === 0, 'per-model rows, most expensive first; local Ollama is free');
  let y = u; for (let i = 1; i <= 14; i++) y = A.addUsage(y, { model: 'claude-opus-5-5', usage: { input_tokens: 1 }, provider: 'anthropic', at: new Date(2027, i, 2).getTime() });
  check(Object.keys(y.months).length === 12 && !y.months['2026-11'], 'only the last 12 months are kept');
  check(A.usageSummary(null, at).calls === 0 && A.usageSummary(u, new Date(2026, 11, 2).getTime()).calls === 0, 'an empty or new month reads as zero');
}

// ---- prompts: the stable part first (cached on the Claude API), this job and question last
{
  const prof = { ...seed.profiles.common, ...seed.profiles.tech };
  const args = { question: 'Why do you want to work at Acme?', maxlength: 1200, label: 'Why Acme?', context: { company: 'Acme', jobTitle: 'Software Engineering Intern', url: 'https://acme.example/jobs/1', description: 'Build APIs in Python.' }, profile: prof, profileCompact: { firstName: prof.firstName }, samples: [{ title: 'Sample', text: 'I like building things.' }], mode: 'tech', learnedQA: [{ q: 'Pronouns', a: 'he/him' }], memory: '- Applied to Beta Corp', style: { tone: 'confident', length: 'concise' } };
  const e = P.buildEssayPrompt(args);
  check(Array.isArray(e.blocks) && e.blocks.length === 2 && e.blocks[0].cache === true && !e.blocks[1].cache, 'essay prompt: two blocks, the first one cached');
  check(/RESUME \(tech\)/.test(e.blocks[0].text) && /WRITING SAMPLES/.test(e.blocks[0].text) && /PREVIOUS SHORT ANSWERS/.test(e.blocks[0].text) && !/Acme/.test(e.blocks[0].text), 'the cached part is only about the candidate (no company, no question)');
  check(/QUESTION: Why do you want to work at Acme\?/.test(e.blocks[1].text) && /JOB DESCRIPTION/.test(e.blocks[1].text) && /MEMORY —/.test(e.blocks[1].text) && /STYLE PREFERENCES/.test(e.blocks[1].text) && /Write the answer now\.$/.test(e.blocks[1].text), 'job, memory, question, length and style come last');
  check(e.user === e.blocks[0].text + '\n\n' + e.blocks[1].text && e.user.indexOf('RESUME') < e.user.indexOf('QUESTION:'), 'the plain-text prompt (claude.ai, Ollama) has the same order');
  check(/Never invent employers/.test(e.system) && /use only facts contained in the profile, resume, and samples/.test(e.system), 'the truthfulness rules are unchanged');
  const chat = P.buildManualEssayPrompt(args);
  check(chat.startsWith(e.system + '\n\n') && chat.length <= 12000 && /QUESTION: Why do you want to work at Acme\?/.test(chat) && /RESUME \(tech/.test(chat) && /HOW TO REPLY: reply right here in the chat, as plain text\. Do not create an artifact/.test(chat) && !/"(?:gender|ethnicity|visaType|disability)"/.test(chat), 'the claude.ai prompt: the same rules, fitted to the 12,000-character link, no EEO or visa answers, a plain-text reply in the chat');
  const cl = P.buildCoverLetterPrompt({ profile: prof, mode: 'tech', job: { company: 'Acme', jobTitle: 'SWE Intern', url: 'https://acme.example', description: 'Python APIs' }, template: 'Dear Acme Hiring Team, …', samples: [{ title: 's', text: 'voice' }], style: null, memory: '' });
  check(cl.blocks[0].cache && /RESUME/.test(cl.blocks[0].text) && /WRITING SAMPLES/.test(cl.blocks[0].text) && !/Acme/.test(cl.blocks[0].text), 'cover letter: resume and samples first (cached), nothing job-specific in them');
  check(/COMPANY: Acme/.test(cl.blocks[1].text) && /GENERAL TEMPLATE/.test(cl.blocks[1].text) && /Write the letter now\.$/.test(cl.blocks[1].text) && /FACT SOURCE \(strict\)/.test(cl.system), 'cover letter: the job, template and date after it; the fact rule is kept');
  const mp = P.buildMappingPrompt({ fields: [{ id: 'f1', label: 'Pronouns', kind: 'select', options: [{ text: 'he/him' }, { text: 'she/her' }] }], profile: { firstName: 'Jo' }, learnedExamples: [{ q: 'Pronouns', a: 'he/him' }] });
  check(mp.blocks[0].cache && /CANDIDATE PROFILE/.test(mp.blocks[0].text) && /ANSWERS THE CANDIDATE GAVE/.test(mp.blocks[0].text) && /FIELDS:/.test(mp.blocks[1].text) && /never infer them/.test(mp.blocks[1].text), 'mapping: profile first (cached), then the fields and the rules');
  const closed = s => s.type !== 'object' || (s.additionalProperties === false && JSON.stringify(Object.keys(s.properties).sort()) === JSON.stringify(s.required.slice().sort()) && Object.values(s.properties).every(closed));
  const deep = s => closed(s) && Object.values(s.properties || {}).every(p => (p.type === 'array' ? deep(p.items) : deep(p)));
  check(deep(P.MAP_SCHEMA) && !/minimum|maximum|minLength|maxLength/.test(JSON.stringify(P.MAP_SCHEMA)), 'MAP_SCHEMA follows the structured-outputs rules (closed objects, all keys required, no numeric limits)');
  const j = P.extractJson('{"answers":[{"id":"f1","value":"he/him","optionText":"he/him","confidence":0.95}]}');
  check(j && j.answers[0].optionText === 'he/him', 'schema-shaped JSON parses with the same extractor (text fallback unchanged)');
}

// ---- every long question in one claude.ai chat (no API key)
{
  const profile = { firstName: 'Jordan', lastName: 'Rivera', resumeText: 'RESUME TEXT' };
  const a = { profile, profileCompact: { name: 'Jordan Rivera' }, samples: [{ title: 'Why econ', text: 'A sample essay.' }], mode: 'finance', context: { company: 'Fabrikam Partners', jobTitle: 'Summer Analyst', description: 'JD TEXT' }, learnedQA: [], style: null };
  const pr = P.buildManualBatchEssayPrompt(a, [{ question: 'Why Fabrikam?', maxlength: 1000 }, { question: 'Describe a project you led.', hint: '250 words', guidance: 'use the trading club' }, { question: '   ' }]);
  check(/QUESTION 1: Why Fabrikam\?/.test(pr) && /QUESTION 2: Describe a project you led\./.test(pr) && !/QUESTION 3/.test(pr), 'the batch prompt numbers each real question (an empty one is dropped)');
  check(/at most 1000 characters/.test(pr) && /about 225 words \(hard limit 250 words\)/.test(pr), '…with each question\'s own length target');
  check(/JORDAN RIVERA'S OWN INSTRUCTIONS FOR THIS ANSWER \(they come first\): use the trading club/.test(pr), '…and your guidance for that question');
  check(pr.split('RESUME TEXT').length === 2 && pr.split('A sample essay.').length === 2 && pr.split('JD TEXT').length === 2, 'resume, samples and job description appear once, not once per question');
  check(/=== ANSWER 1 ===, === ANSWER 2 ===/.test(pr) && /Output only the answers, each one under its marker line\./.test(pr) && !/Output only the answer text, nothing else/.test(pr), 'it asks for the answers under "=== ANSWER n ===" lines');
  check(/use only facts contained in the profile, resume, and samples/i.test(pr), 'the truthfulness rules are the same as for one essay');
  const one = P.buildManualEssayPrompt({ ...a, question: 'Why Fabrikam?', maxlength: 1000 });
  check(/QUESTION: Why Fabrikam\?/.test(one) && /Write the answer now\./.test(one) && one.split('RESUME TEXT').length === 2, 'the one-question prompt is unchanged');
  const S = P.splitBatchAnswers;
  check(JSON.stringify(S('Here you go:\n\n=== ANSWER 1 ===\nFirst answer.\n\n=== ANSWER 2 ===\nSecond answer,\nsecond paragraph.\n', 2)) === JSON.stringify(['First answer.', 'Second answer,\nsecond paragraph.']), 'Claude\'s reply splits at the marker lines (a preamble is dropped)');
  check(JSON.stringify(S('**=== ANSWER 2 ===**\nB\n\n### === ANSWER 1 ===\nA', 2)) === JSON.stringify(['A', 'B']), 'markers in bold or as a heading, and answers out of order, still land in the right boxes');
  check(JSON.stringify(S('### Answer 1\nA\n\nAnswer 2: B', 2)) === JSON.stringify(['A', 'B']), '"### Answer 1" / "Answer 2:" lines work when the exact markers are missing');
  check(JSON.stringify(S('=== ANSWER 1 ===\nOnly one.', 3)) === JSON.stringify(['Only one.', '', '']), 'a reply that stops early leaves the rest empty');
  check(JSON.stringify(S('Just the answer.', 1)) === JSON.stringify(['Just the answer.']) && JSON.stringify(S('No markers here.', 2)) === JSON.stringify(['', '']), 'no markers: one question takes the whole reply, several take nothing (never guessed)');
  check(JSON.stringify(S('=== ANSWER 1 ===\nQuestion 2 is about teams, but here I answer one.\n=== ANSWER 2 ===\nTwo.', 2)) === JSON.stringify(['Question 2 is about teams, but here I answer one.', 'Two.']), 'a sentence that mentions another question is not a marker');
}

if (fail) { console.log(fail + ' FAILED'); process.exit(1); } else console.log('ALL CLAUDE CLIENT CHECKS PASSED');
