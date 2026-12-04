/* Prism: pure helpers for the Claude API client (no chrome.* calls, so they also run in Node tests).
   Classic script; attaches to globalThis.APAI. The background worker does the requests themselves.
   Sources (Nov 2026): platform.claude.com/docs — models overview & pricing, API errors & rate limits, structured outputs,
   prompt caching, effort, Models API. */
(function () {
  const API_HOST = 'https://api.anthropic.com';
  const API_VERSION = '2026-10-21';        // the latest API version; Prism never sends temperature/top_p/top_k, so it is compatible
  const API_VERSION_OLD = '2023-06-01';    // used only if the API ever rejects the newer version header
  const DEFAULT_MODELS = { essay: 'claude-opus-5-5', map: 'claude-haiku-5-5', fast: 'claude-sonnet-5-5' };
  const MAX_ATTEMPTS = 3;                  // first try + 2 retries, like Anthropic's own SDKs
  const MAX_RETRY_WAIT = 20000;            // a retry-after longer than this is reported, not waited out

  // List prices, USD per million tokens: [input, output, 5-minute cache write, cache read]. A 1-hour cache write costs 2x input.
  // Claude Haiku 5.5 costs 5x more when the prompt is over 100,000 tokens.
  const PRICES = {
    'claude-fable-5-2': [8, 40, 10, 0.2], 'claude-mythos-5-2': [8, 40, 10, 0.2],
    'claude-opus-5-5': [4, 20, 5, 0.2], 'claude-sonnet-5-5': [2, 10, 2.5, 0.1], 'claude-haiku-5-5': [0.1, 0.5, 0.125, 0.01],
    'claude-fable-5-1': [10, 50, 12.5, 0.25], 'claude-mythos-5-1': [10, 50, 12.5, 0.25], 'claude-fable-5': [10, 50, 12.5, 1], 'claude-mythos-5': [10, 50, 12.5, 1],
    'claude-opus-5': [5, 25, 6.25, 0.5], 'claude-sonnet-5': [2, 10, 2.5, 0.2],
    'claude-opus-4-8': [5, 25, 6.25, 0.5], 'claude-opus-4-7': [5, 25, 6.25, 0.5], 'claude-opus-4-6': [5, 25, 6.25, 0.5], 'claude-opus-4-5': [5, 25, 6.25, 0.5],
    'claude-sonnet-4-6': [3, 15, 3.75, 0.3], 'claude-sonnet-4-5': [3, 15, 3.75, 0.3], 'claude-sonnet-4': [3, 15, 3.75, 0.3], 'claude-sonnet-4-0': [3, 15, 3.75, 0.3],
    'claude-haiku-4-5': [1, 5, 1.25, 0.1], 'claude-opus-4-1': [15, 75, 18.75, 1.5], 'claude-opus-4': [15, 75, 18.75, 1.5], 'claude-opus-4-0': [15, 75, 18.75, 1.5]
  };

  // "claude-haiku-4-5-20251001" → "claude-haiku-4-5"
  function baseId(model) { return String(model || '').trim().toLowerCase().replace(/-\d{8}$/, '').replace(/-latest$/, ''); }
  function priceFor(model) { return PRICES[baseId(model)] || null; }
  // only for a model the Models API didn't list (its `line` field is the real answer for listed ones)
  function lineOf(model) { const m = /(fable|mythos|opus|sonnet|haiku)/.exec(String(model || '').toLowerCase()); return m ? m[1] : null; }

  // Token counts from any backend: Claude (input/output/cache), OpenAI-style gateways (prompt/completion), Ollama.
  function normUsage(u) {
    u = u || {};
    const n = x => (Number.isFinite(+x) && +x > 0 ? Math.round(+x) : 0);
    const write = n(u.cache_creation_input_tokens);
    return {
      input: n(u.input_tokens != null ? u.input_tokens : u.prompt_tokens),
      output: n(u.output_tokens != null ? u.output_tokens : u.completion_tokens),
      cacheRead: n(u.cache_read_input_tokens), cacheWrite: write,
      cacheWrite1h: Math.min(write, n(u.cache_creation && u.cache_creation.ephemeral_1h_input_tokens))
    };
  }
  // Estimated cost of one Claude API response in USD (null when the model's price isn't known). Thinking is billed as output.
  function costOf(model, usage) {
    const p = priceFor(model); if (!p) return null;
    const u = normUsage(usage);
    let [pin, pout, pcw, pcr] = p;
    if (baseId(model) === 'claude-haiku-5-5' && u.input + u.cacheRead + u.cacheWrite > 100000) { pin *= 5; pout *= 5; pcw *= 5; pcr *= 5; }
    return (u.input * pin + u.output * pout + (u.cacheWrite - u.cacheWrite1h) * pcw + u.cacheWrite1h * pin * 2 + u.cacheRead * pcr) / 1e6;
  }

  // retry-after is in seconds (or an HTTP date); retry-after-ms in milliseconds. → ms, or null
  function parseRetryAfter(sec, ms) {
    const m = parseFloat(ms); if (Number.isFinite(m) && m >= 0) return Math.round(m);
    if (sec == null || sec === '') return null;
    const s = parseFloat(sec); if (Number.isFinite(s) && s >= 0) return Math.round(s * 1000);
    const d = Date.parse(sec); return Number.isFinite(d) ? Math.max(0, d - Date.now()) : null;
  }

  // What went wrong, in plain words, and whether trying again can help.
  // o: { status, json, raw, retryAfter, retryAfterMs, shouldRetry (x-should-retry header), model, network, offline }
  function classify(o) {
    o = o || {};
    if (o.network) return { kind: 'network', retry: true, status: 0, waitMs: null, message: o.offline ? 'You seem to be offline — Claude (api.anthropic.com) could not be reached.' : 'Could not reach Claude (api.anthropic.com). Check your internet connection, then try again.' };
    const status = +o.status || 0;
    const err = (o.json && o.json.error) || {};
    const type = String(err.type || ''), code = String((err.details && err.details.error_code) || '');
    const detail = String(err.message || (typeof o.raw === 'string' && !/^\s*</.test(o.raw) ? o.raw : '') || '').replace(/\s+/g, ' ').trim().slice(0, 300);
    const waitMs = parseRetryAfter(o.retryAfter, o.retryAfterMs);
    const model = o.model ? `“${o.model}”` : 'this model';
    const out = (kind, retry, message) => {
      let r = retry;
      if (o.shouldRetry === 'false') r = false;                    // the API's own hint, as the official SDKs read it
      else if (o.shouldRetry === 'true' && !/^(auth|billing|spend-cap|spend-limit|permission|model|too-large)$/.test(kind)) r = true;
      return { kind, retry: r, message, status, type, code, detail, waitMs };
    };
    if (status === 400 && /anthropic-version/i.test(detail)) return out('version', false, `Claude API error 400: ${detail}`);
    if (status === 401 || type === 'authentication_error') return out('auth', false, 'Claude rejected your API key (401). Copy a new key from platform.claude.com → API keys and paste it in Settings → Claude connection.');
    if (status === 402 || type === 'billing_error' || /credit balance|purchase credits|out of credits?/i.test(detail)) return out('billing', false, 'Your Claude API credit has run out. Add credit at platform.claude.com → Billing, or switch to claude.ai mode in Settings → Claude connection.');
    if (status === 429 && code === 'enforced_spend_limit_reached') {
      const when = (/regain access on ([^.]+?)(?:\.\s|\.?$)/i.exec(detail) || [])[1];
      return out('spend-cap', false, `Your Claude API tier's monthly spend cap is reached${when ? ` — access resumes on ${when}` : ''}. Ask for a higher limit at platform.claude.com → Limits.`);
    }
    if (status === 429) {
      if (waitMs != null && waitMs > MAX_RETRY_WAIT) return out('rate', false, `Claude's rate limit was hit. Try again in ${Math.ceil(waitMs / 1000)} s.`);
      return out('rate', true, "Claude's rate limit was hit. Wait a minute, then try again.");
    }
    if (status === 400 && /spend limit|usage limit/i.test(detail)) return out('spend-limit', false, 'Your Claude workspace spend limit is reached. Raise it at platform.claude.com → Limits.');
    if (status === 403 || type === 'permission_error') return out('permission', false, `Your API key isn't allowed to do this (403)${detail ? ': ' + detail : ''}. Check the key's workspace at platform.claude.com.`);
    if ((status === 404 || type === 'not_found_error') && /model/i.test(detail)) return out('model', false, `The model ${model} isn't available to your API key. Pick another one in Settings → Claude connection.`);
    if (status === 413 || type === 'request_too_large') return out('too-large', false, 'The request was too large for Claude (413). Try a shorter resume or job description.');
    if (status === 400 && /output_config|\beffort\b|json_schema|structured[ _-]?outputs?/i.test(detail)) return out('unsupported', false, `Claude API error 400: ${detail}`);
    if (status === 529 || type === 'overloaded_error') return out('overloaded', true, 'Claude is overloaded right now (529). Try again in a minute.');
    if (status === 408 || status === 409 || status >= 500 || type === 'api_error' || type === 'timeout_error') return out('server', true, `Claude had a server problem (${status}${type ? ' ' + type : ''}). Try again shortly.`);
    return out('request', false, `Claude API error ${status}: ${detail || 'no details'}`);
  }

  // How long to wait before attempt n+1: the API's retry-after when it gives one, else exponential backoff with jitter.
  function retryDelay(attempt, c, rand) {
    const r = typeof rand === 'number' ? rand : Math.random();
    if (c && c.waitMs != null) return Math.min(MAX_RETRY_WAIT, Math.max(250, c.waitMs));
    const base = (c && c.kind === 'overloaded' ? 2000 : 1000) * Math.pow(2, Math.max(0, attempt - 1));
    return Math.round(Math.min(8000, base) * (0.8 + 0.4 * r));
  }

  // Current models think before answering, and thinking counts toward max_tokens: leave room for it on top of the answer.
  function withThinkingRoom(maxTokens, effort) { return Math.min(64000, Math.max(16, Math.round(maxTokens || 1024)) + (effort === 'low' ? 2048 : 8192)); }

  // The Messages API request body. Text blocks marked { cache: true } become prompt-cache breakpoints (at most 4);
  // `effort` and a JSON `schema` go into output_config unless the model is known not to take them.
  function buildBody({ model, system, messages, maxTokens, effort, schema, noEffort, noSchema }) {
    let marks = 0;
    const block = b => {
      if (!b || b.type !== 'text') return b;
      const t = { type: 'text', text: String(b.text || '') };
      if (b.cache && marks < 4 && t.text.trim()) { t.cache_control = { type: 'ephemeral' }; marks++; }
      return t;
    };
    const body = { model, max_tokens: maxTokens };
    if (system) body.system = typeof system === 'string' ? system : system.map(block).filter(b => !(b.type === 'text' && !b.text));
    body.messages = (messages || []).map(m => ({ role: m.role, content: typeof m.content === 'string' ? m.content : (m.content || []).map(block).filter(b => b && !(b.type === 'text' && !b.text.trim())) }));
    const oc = {};
    if (effort && !noEffort) oc.effort = effort;
    if (schema && !noSchema) oc.format = { type: 'json_schema', schema };
    if (Object.keys(oc).length) body.output_config = oc;
    return body;
  }

  // The answer text of a Messages API response (thinking blocks are skipped).
  function parseMessage(d) {
    d = d || {};
    const text = (Array.isArray(d.content) ? d.content : []).filter(b => b && b.type === 'text').map(b => b.text).join('\n').trim();
    return { text, usage: d.usage || {}, stop: d.stop_reason || '', model: d.model || '' };
  }

  // One entry of GET /v1/models, kept small.
  function slimModel(m) {
    m = m || {};
    const c = m.capabilities || null;
    const sup = k => (c && c[k] && typeof c[k].supported === 'boolean' ? c[k].supported : undefined);
    return { id: String(m.id || ''), name: m.display_name || m.id || '', line: m.line || null, created: m.created_at || '', lifecycle: m.lifecycle || 'active', maxTokens: m.max_tokens || null,
      caps: { effort: sup('effort'), structured: sup('structured_outputs'), pdf: sup('pdf_input'), image: sup('image_input') } };
  }

  // A configured model the key can't use (404): the newest model of the same line that it can use, else the task's
  // default, else the newest of the lines that suit the task (never the priciest line for a quick job).
  const LINE_ORDER = { essay: ['opus', 'sonnet', 'fable', 'mythos', 'haiku'], map: ['haiku', 'sonnet', 'opus'], fast: ['sonnet', 'haiku', 'opus'] };
  function fallbackModel(failed, role, list) {
    const usable = (list || []).filter(m => m && m.id && m.id !== failed && baseId(m.id) !== baseId(failed) && m.lifecycle !== 'retired' && m.lifecycle !== 'deprecated');
    const lineIs = (m, l) => (m.line || lineOf(m.id)) === l;
    const want = lineOf(failed);
    const same = want && usable.find(m => lineIs(m, want));     // the list is newest first
    if (same) return same.id;
    const def = DEFAULT_MODELS[role] || DEFAULT_MODELS.fast;
    if (def !== failed && (!usable.length || usable.some(m => m.id === def))) return def;
    for (const l of LINE_ORDER[role] || LINE_ORDER.fast) { const m = usable.find(x => lineIs(x, l)); if (m) return m.id; }
    if (usable.length) return usable[0].id;
    return failed !== DEFAULT_MODELS.fast ? DEFAULT_MODELS.fast : null;
  }

  // A short fingerprint of the API key (never the key) so a cached model list is dropped when you change keys.
  function keyPrint(key) {
    let h = 0x811c9dc5; const s = String(key || '').trim();
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return h.toString(16).padStart(8, '0');
  }

  // ---- usage this month (tokens and estimated cost), kept for the last 12 months
  function monthKey(t) { const d = new Date(t || Date.now()); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); }
  const emptyRow = () => ({ calls: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0, unpriced: 0 });
  // provider: 'anthropic' (priced), 'ollama' (free, local), 'gateway' (billed by Vercel: tokens only), 'claudecode' (your Claude plan: no API bill)
  function addUsage(store, { model, usage, provider, at }) {
    const s = store && store.v === 1 && store.months ? JSON.parse(JSON.stringify(store)) : { v: 1, months: {} };
    const k = monthKey(at);
    const mo = s.months[k] = s.months[k] || { ...emptyRow(), models: {} };
    const id = String(model || 'unknown').slice(0, 80);
    const row = mo.models[id] = mo.models[id] || { ...emptyRow(), provider: provider || 'anthropic' };
    const u = normUsage(usage);
    const cost = provider === 'ollama' || provider === 'claudecode' ? 0 : provider === 'gateway' ? null : costOf(model, usage);
    for (const t of [mo, row]) {
      t.calls++; t.input += u.input; t.output += u.output; t.cacheRead += u.cacheRead; t.cacheWrite += u.cacheWrite;
      if (cost == null) t.unpriced++; else t.cost += cost;
    }
    const keys = Object.keys(s.months).sort(); while (keys.length > 12) delete s.months[keys.shift()];
    return s;
  }
  function usageSummary(store, at) {
    const k = monthKey(at);
    const mo = (store && store.months && store.months[k]) || { ...emptyRow(), models: {} };
    const models = Object.entries(mo.models || {}).map(([id, r]) => ({ id, ...r })).sort((a, b) => (b.cost - a.cost) || (b.calls - a.calls));
    const [y, m] = k.split('-').map(Number);
    const label = new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    return { month: k, label, calls: mo.calls, input: mo.input, output: mo.output, cacheRead: mo.cacheRead, cacheWrite: mo.cacheWrite, cost: mo.cost, unpriced: mo.unpriced, models };
  }

  globalThis.APAI = { API_HOST, API_VERSION, API_VERSION_OLD, DEFAULT_MODELS, MAX_ATTEMPTS, MAX_RETRY_WAIT, PRICES, baseId, priceFor, lineOf, normUsage, costOf, parseRetryAfter, classify, retryDelay, withThinkingRoom, buildBody, parseMessage, slimModel, fallbackModel, keyPrint, monthKey, addUsage, usageSummary };
})();
