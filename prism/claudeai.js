/* Prism on claude.ai: brings Claude's finished reply back to the page that asked for it.
   Loads on https://claude.ai/* in the top frame only, on its own (not with the fill engine).
   - It asks the background whether this tab has an open Prism job. Without one it stops here: no observers, nothing read.
   - With one, it may put a long prompt in the message box (never sends it), waits for the first message the user sends himself
     in this chat, follows Claude's reply until it has finished, reads it as plain text and hands it to the background.
   - It never presses Send, never presses Enter, never types after the user sends, and never reads the sidebar or other chats.
   claude.ai changes its markup often (see docs/claudeai-dom.md), so every lookup has fallbacks and the "finished"
   test uses several signals. */
(() => {
  if (window.top !== window || window.__prismClaudeAi) return;
  window.__prismClaudeAi = true;
  if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.sendMessage) return;

  // ---------------------------------------------------------------- selectors, newest first (2026-10 transcript, then 2026-01)
  const SEL = {
    thread: ['[data-autoscroll-container]', '[role="feed"]', '[data-testid="transcript-sizer"]', 'main'],
    user: ['[data-testid="user-message"]', '[data-cds="UserMessage"]', '.font-user-message', '[data-message-author-role="user"]'],
    reply: ['[data-testid="assistant-message"]', '[data-cds="AssistantMessage"]', '[data-is-streaming]', '.font-claude-response', '.font-claude-message', '[data-message-author-role="assistant"]'],
    prose: ['[data-perf-reply-text]', '.standard-markdown', '.progressive-markdown', '[data-cds="Prose"]', '.font-claude-response-body'],
    composer: ['[data-testid="chat-input"]', 'div.ProseMirror[contenteditable="true"]', '[contenteditable="true"][role="textbox"]', '[contenteditable="true"][aria-label*="prompt" i]'],
    stop: ['button[aria-label="Stop response"]', 'button[aria-label="Stop Response"]', 'button[data-testid="stop-button"]', 'button[aria-label^="Stop" i]'],
    actions: ['[data-testid="message-actions"]', '[aria-label="Message actions"]', '[data-testid="action-bar-copy"]', '[data-testid="action-bar-retry"]'],
    artifact: ['[aria-label="Preview contents"]', '[class*="artifact-block"]', '[data-testid*="artifact" i]', '[id*="markdown-artifact"]'],
    // never part of the reply text: screen-reader headings, thinking/tool rows, buttons, the action bar
    skip: ['.sr-only', '[data-find-omitted]', '[data-cds="TurnStatus"]', '[data-cds="MessageActions"]', '[aria-label="Message actions"]', '[data-testid="message-actions"]', 'button', '[role="button"]', '[role="toolbar"]', 'svg', 'style', 'script', 'template', 'textarea', 'input', 'select', 'noscript'],
    alert: ['[data-alert-band-wrapper]', '[role="alert"]'],
    signin: ['input[type="email"]', 'form[action*="login"]', '[data-testid="login-with-google"]', 'button[data-testid*="google" i]']
  };
  const q = (root, list) => { for (const s of list) { try { const el = root.querySelector(s); if (el) return el; } catch (e) { /* a selector this browser cannot parse */ } } return null; };
  const qa = (root, list) => { const out = []; for (const s of list) { try { root.querySelectorAll(s).forEach(el => { if (!out.includes(el)) out.push(el); }); } catch (e) { /* ignore */ } } return out; };
  const matches = (el, list) => list.some(s => { try { return el.matches(s); } catch (e) { return false; } });
  const visible = el => !!el && el.isConnected && el.getClientRects().length > 0;
  const outside = el => !el.closest('nav, aside, [data-testid*="sidebar" i]');   // the sidebar (chat history) is never looked at
  const LIMIT_RE = /usage limit|message limit|out of (free )?messages|hit (your|the) (usage |message )?limit|reached (your|the) (usage |message )?limit|limit (resets|will reset)|messages? (left|remaining) until|upgrade (to|your plan) to (keep|continue)/i;
  const ERROR_RE = /response was interrupted|could not be fully generated|unexpected capacity constraints|unable to respond|something went wrong|exceeded the maximum length|maximum length for this conversation|an error occurred|failed to (send|generate)|try again later|overloaded/i;

  // ---------------------------------------------------------------- state (one job per tab)
  let job = null, finished = false, tick = 0, obs = null, scheduled = 0;
  let lastStatus = '', bound = null, boundAt = 0, chatPath = '', firstChatPath = '', startPath = location.pathname;
  let lastText = null, lastChange = 0, sawStreaming = false, growth = 0, boundOnNew = false, placeTried = false, composerSince = 0, busy = false, sawSignin = false;
  const known = new Set();          // user messages already on the page when the job started here (never ours)

  const send = msg => chrome.runtime.sendMessage(msg).catch(() => null);
  function stop() {
    finished = true;
    if (obs) { obs.disconnect(); obs = null; }
    if (tick) { clearInterval(tick); tick = 0; }
    if (scheduled) { clearTimeout(scheduled); scheduled = 0; }
  }
  async function status(st, extra) {
    if (finished) return;
    const key = st + '|' + (extra && (extra.chatPath || extra.reason || extra.placed) || '');
    if (key === lastStatus) return;
    lastStatus = key;
    const r = await send({ type: 'claudeai.status', jobId: job.jobId, status: st, ...(extra || {}) });
    if (!r || !r.ok || !r.result || r.result.open === false) stop();          // the job ended elsewhere (cancelled, expired)
  }
  async function finish(st, extra) { if (finished) return; await status(st, extra); stop(); }
  async function deliver(text, meta) {
    if (finished) return;
    finished = true;                                                          // nothing more is read after this point
    stop();
    await send({ type: 'claudeai.reply', jobId: job.jobId, text, meta });
  }

  // ---------------------------------------------------------------- where things are
  const threadRoot = () => q(document, SEL.thread) || document.body;
  const userMessages = () => {
    const root = threadRoot();
    const all = qa(root, SEL.user).filter(outside);
    return all.filter(el => !all.some(o => o !== el && o.contains(el)));      // outermost only (the hub DOM nests testid in cds)
  };
  const composer = () => { const c = q(document, SEL.composer); return c && outside(c) ? c : null; };
  const stopShown = () => qa(document, SEL.stop).some(b => visible(b) && outside(b));
  const after = (a, b) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
  const signInPage = () => /^\/(login|logout|signup|sign-up|magic-link|auth)\b/i.test(location.pathname) ||
    (!composer() && !!q(document, SEL.signin) && /continue with (google|email)|log ?in|sign ?in/i.test((document.body && document.body.innerText || '').slice(0, 4000)));

  // The reply that belongs to the user's message: the first assistant container after it (and before any later message of his),
  // or, when claude.ai renamed every marker, the next block after his message in the thread (the structural fallback).
  function replyFor(userEl) {
    const users = userMessages();
    const next = users.find(u => u !== userEl && after(userEl, u));
    const inRange = el => after(userEl, el) && !userEl.contains(el) && !el.contains(userEl) && (!next || after(el, next)) && outside(el);
    const found = qa(threadRoot(), SEL.reply).filter(inRange);
    const outer = found.filter(el => !found.some(o => o !== el && o.contains(el)));
    if (outer.length) return { el: outer[0], how: 'marker' };
    // structural fallback: climb from his message until a later sibling holds something other than an action bar
    let row = userEl;
    for (let i = 0; i < 12 && row && row.parentElement && row !== document.body; i++) {
      for (let sib = row.nextElementSibling; sib; sib = sib.nextElementSibling) {
        if (matches(sib, SEL.actions) || q(sib, SEL.composer) || sib.matches('form, footer, fieldset')) continue;
        if (users.some(u => sib.contains(u))) return null;                    // his next message: no reply in between
        if ((sib.textContent || '').trim() || sib.querySelector('pre')) return { el: sib, how: 'structure' };
      }
      row = row.parentElement;
      if (matches(row, SEL.thread)) break;
    }
    return null;
  }

  // ---------------------------------------------------------------- reading the reply as clean text
  // Paragraphs and headings become blocks separated by a blank line, list items their own lines ("- " or "2. ", which
  // innerText would drop), code blocks verbatim (the profile JSON comes back in one), tables as "a | b" rows.
  const BLOCK = /^(P|DIV|SECTION|ARTICLE|MAIN|HEADER|FOOTER|FIGURE|FIGCAPTION|DETAILS|SUMMARY|DL|DT|DD|H[1-6]|UL|OL|LI|PRE|BLOCKQUOTE|TABLE|THEAD|TBODY|TR|HR)$/;
  const skipped = el => matches(el, SEL.skip) || el.hidden || el.getAttribute('aria-hidden') === 'true';
  function inline(node) {
    let s = '';
    for (const c of node.childNodes) {
      if (c.nodeType === 3) s += c.nodeValue;
      else if (c.nodeType === 1 && !skipped(c)) {
        if (c.tagName === 'BR') s += '\n';
        else if (c.tagName === 'UL' || c.tagName === 'OL' || c.tagName === 'PRE') continue;   // handled as their own lines
        else if (BLOCK.test(c.tagName)) s += '\n' + inline(c) + '\n';                         // <li><p>a</p><p>b</p></li>
        else s += inline(c);
      }
    }
    return s;
  }
  const clean = s => s.replace(/[ \t ]+/g, ' ').replace(/ *\n */g, '\n').trim();
  function codeText(pre) {
    const codes = pre.querySelectorAll('code');
    const src = codes.length === 1 ? codes[0] : pre;                         // a label or button inside <pre> is not code
    let s = '';
    const walk = n => { for (const c of n.childNodes) { if (c.nodeType === 3) s += c.nodeValue; else if (c.nodeType === 1 && !(c.tagName === 'BUTTON' || matches(c, ['.sr-only', '[aria-hidden="true"]']))) { if (c.tagName === 'BR') s += '\n'; else walk(c); } } };
    walk(src);
    return s.replace(/\n$/, '');
  }
  function list(el, depth, out) {
    const ol = el.tagName === 'OL';
    let n = ol ? (parseInt(el.getAttribute('start'), 10) || 1) : 0;
    for (const li of el.children) {
      if (li.tagName !== 'LI' || skipped(li)) continue;
      const pad = '  '.repeat(depth);
      const text = clean(inline(li)).replace(/\n+/g, ' ');
      out.push(pad + (ol ? `${n}. ` : '- ') + text);
      n++;
      for (const sub of li.querySelectorAll(':scope > ul, :scope > ol, :scope > div > ul, :scope > div > ol')) list(sub, depth + 1, out);
      for (const pre of li.querySelectorAll('pre')) if (pre.closest('li') === li) out.push(codeText(pre));
    }
  }
  function blocks(node, out) {
    let buf = '';
    const flush = () => { const t = clean(buf); if (t) out.push(t); buf = ''; };
    for (const c of node.childNodes) {
      if (c.nodeType === 3) { buf += c.nodeValue; continue; }
      if (c.nodeType !== 1 || skipped(c)) continue;
      const tag = c.tagName;
      if (tag === 'BR') { buf += '\n'; continue; }
      if (!BLOCK.test(tag)) {
        if (c.querySelector('pre')) { flush(); blocks(c, out); } else buf += inline(c);
        continue;
      }
      flush();
      if (tag === 'PRE') out.push(codeText(c));
      else if (/^H[1-6]$/.test(tag) || tag === 'P' || tag === 'DT' || tag === 'DD' || tag === 'SUMMARY' || tag === 'FIGCAPTION') {
        if (c.querySelector('pre, ul, ol, table')) blocks(c, out); else { const t = clean(inline(c)); if (t) out.push(t); }
      } else if (tag === 'UL' || tag === 'OL') { const lines = []; list(c, 0, lines); if (lines.length) out.push(lines.join('\n')); }
      else if (tag === 'TABLE') {
        const rows = [...c.querySelectorAll('tr')].map(tr => [...tr.children].map(td => clean(inline(td)).replace(/\n+/g, ' ')).join(' | ')).filter(Boolean);
        if (rows.length) out.push(rows.join('\n'));
      } else if (tag === 'HR') { /* a rule separates blocks: the blank line does that */ }
      else if (c.querySelector('pre') && !c.querySelector('p, li, h1, h2, h3, h4, h5, h6, table, blockquote')) {
        for (const pre of c.querySelectorAll('pre')) out.push(codeText(pre));        // a code block's frame: drop its language label
      } else blocks(c, out);
    }
    flush();
    return out;
  }
  function readReply(el) {
    const prose = qa(el, SEL.prose).filter(p => !qa(el, SEL.prose).some(o => o !== p && o.contains(p)));
    const parts = [];
    for (const root of (prose.length ? prose : [el])) blocks(root, parts);
    return parts.join('\n\n').replace(/^\s+|\s+$/g, '');
  }
  function noticeNear(userEl, reply) {
    // claude.ai's own notices: the alert band over the box, role=alert, or a line under his message outside the reply text
    const texts = [];
    for (const a of qa(document, SEL.alert)) if (outside(a) && visible(a)) texts.push(clean(a.innerText || a.textContent || ''));
    if (reply) {
      const prose = qa(reply, SEL.prose);
      const walker = document.createTreeWalker(reply, NodeFilter.SHOW_TEXT);
      let s = '';
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (prose.some(p => p.contains(n))) continue;
        let el = n.parentElement, skip = false;
        for (; el && el !== reply; el = el.parentElement) if (skipped(el)) { skip = true; break; }
        if (!skip) s += ' ' + n.nodeValue;
      }
      texts.push(clean(s));
    }
    for (const t of texts) {
      if (LIMIT_RE.test(t) || ERROR_RE.test(t)) return t.slice(0, 300);
    }
    return '';
  }

  // ---------------------------------------------------------------- placing a long prompt (never sending it)
  async function place(text) {
    const box = composer();
    if (!box || placeTried) return false;
    placeTried = true;
    if (clean(box.innerText || box.textContent || '')) return false;          // something is already there: leave it alone
    box.focus();
    try {
      const dt = new DataTransfer();
      dt.setData('text/plain', text);
      box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    } catch (e) { /* older engines: fall through */ }
    await new Promise(r => setTimeout(r, 400));
    if (!clean(box.innerText || box.textContent || '') && !document.querySelector('[data-testid*="file-thumbnail" i], [data-testid*="attachment" i]')) {
      try { document.execCommand('insertText', false, text); } catch (e) { /* ignore */ }
      await new Promise(r => setTimeout(r, 200));
    }
    return !!clean(box.innerText || box.textContent || '') || !!document.querySelector('[data-testid*="file-thumbnail" i], [data-testid*="attachment" i]');
  }

  // ---------------------------------------------------------------- the loop
  async function check() {
    scheduled = 0;
    if (finished || !job || busy) return;
    busy = true;
    try { await step(); } finally { busy = false; }
  }
  async function step() {
    const now = Date.now();
    const path = location.pathname;
    if (/^\/chat\//.test(path) && !firstChatPath && path !== startPath) firstChatPath = path;

    if (!bound) {
      if (now > job.sendBy) { await finish('expired', { reason: 'not-sent' }); return; }
      if (signInPage()) { sawSignin = true; await status('signin'); return; }
      const box = composer();
      if (box) {
        if (!composerSince) composerSince = now;
        const empty = !clean(box.innerText || box.textContent || '');
        // a long prompt (or a ?q= prefill lost on the way through sign-in) goes in the box once, in a new chat only;
        // a prefilled link is otherwise left to claude.ai, so the prompt is never there twice
        const lost = job.prefilled && (job.status === 'signin' || sawSignin);
        if (job.prompt && !job.placed && !placeTried && empty && (!job.prefilled || lost) && /^\/(new|project\/[^/]+)?\/?$/.test(path) &&
            !/[?&]q=/.test(location.search) && now - composerSince > (lost ? 2500 : 600)) {
          const placed = await place(job.prompt);
          await status('waiting-send', { placed: placed ? 'yes' : 'no' });
        } else if (!empty || job.placed || placeTried || !job.prompt) await status('waiting-send');
      }
      const users = userMessages();
      const fresh = users.filter(u => !known.has(u));
      if (!fresh.length) return;
      // the user's message: the first new message, in a new chat, in the first chat this tab reached after the job started
      const other = users.length !== 1 || (firstChatPath && path !== firstChatPath);
      const r = !other && replyFor(fresh[0]);
      const already = r && (r.el.getAttribute('data-is-streaming') === 'false' || q(r.el, SEL.actions)) && !stopShown() && readReply(r.el);
      if (other || already) { await finish('unreadable', { reason: 'other-chat' }); return; }   // an old chat: not read
      bound = fresh[0]; boundAt = now; lastChange = now; lastText = null;
      chatPath = /^\/chat\//.test(path) ? path : '';
      boundOnNew = !chatPath;                          // an old chat never shows its messages on the new-chat page
      await status('writing', chatPath ? { chatPath } : undefined);
      return;
    }

    // following the reply
    if (chatPath && path !== chatPath) { await finish('unreadable', { reason: 'left' }); return; }      // he opened another chat
    if (!chatPath && /^\/chat\//.test(path)) { chatPath = path; await status('writing', { chatPath }); }
    if (!bound.isConnected) {                          // his message was re-rendered (or edited and sent again)
      const users = userMessages();
      if (users.length === 1) bound = users[0]; else { await finish('unreadable', { reason: 'left' }); return; }
    }
    if (now - boundAt > job.replyMs) { await finish('expired', { reason: 'timeout' }); return; }
    const r = replyFor(bound);
    const stopNow = stopShown();
    const flag = r ? r.el.getAttribute('data-is-streaming') : null;
    if (stopNow || flag === 'true') sawStreaming = true;
    const text = r ? readReply(r.el) : '';
    if (text !== lastText) { if (lastText !== null && text.length > lastText.length) growth++; lastText = text; lastChange = now; }
    const quiet = now - lastChange;
    const bar = r && (q(r.el, SEL.actions) || (r.el.nextElementSibling && matches(r.el.nextElementSibling, SEL.actions)));
    const notice = noticeNear(bound, r && r.el);
    if (!r) {
      // no reply at all: an error or limit notice ends it; otherwise keep waiting (up to the cap)
      if (notice && !stopNow && quiet > 2000) await finish('error', { error: notice });
      return;
    }
    const doneFlag = flag === 'false' || (flag === null && !!bar);
    const finishedNow = !stopNow && flag !== 'true' && quiet >= 2000 && (doneFlag || quiet >= 20000);
    if (!finishedNow) return;
    // A reply that was complete the moment it appeared, with no sign of writing, is an old chat's: not read.
    if (!sawStreaming && growth < 2 && !boundOnNew) { await finish('unreadable', { reason: 'other-chat' }); return; }
    const artifact = q(r.el, SEL.artifact);
    // an interrupted reply, or a limit notice with (almost) no reply, is an error; a limit warning under a full reply is not
    if (notice && (ERROR_RE.test(notice) || text.length < 200)) { await finish('error', { error: notice }); return; }
    if (artifact && text.replace(/\s+/g, ' ').length < 300) { await finish('unreadable', { reason: 'artifact' }); return; }
    if (!text) { await finish('unreadable', { reason: 'empty' }); return; }
    await deliver(text, { artifact: !!artifact, how: r.how });
  }

  function soon(ms) { if (!scheduled && !finished) scheduled = setTimeout(() => { check().catch(() => {}); }, ms); }

  async function start() {
    const r = await send({ type: 'claudeai.hello' });
    job = r && r.ok && r.result && r.result.jobId ? r.result : null;
    if (!job) return;                                                            // no job: nothing is observed or read
    job.sendBy = Number(job.sendBy) || Date.now() + 15 * 60e3;
    job.replyMs = Number(job.replyMs) || 10 * 60e3;
    if (job.status === 'writing' && job.chatPath && location.pathname === job.chatPath) {
      // the page was reloaded while Claude wrote: pick up his message in the chat this job is bound to
      const users = userMessages();
      if (users.length) { bound = users[users.length - 1]; boundAt = Number(job.sentAt) || Date.now(); chatPath = job.chatPath; lastChange = Date.now(); }
      else { await finish('unreadable', { reason: 'left' }); return; }
    } else if (job.status === 'writing') { await finish('unreadable', { reason: 'left' }); return; }
    else userMessages().forEach(u => known.add(u));
    chrome.runtime.onMessage.addListener(msg => { if (msg && msg.target === 'claudeai' && msg.op === 'stop' && msg.jobId === job.jobId) stop(); });
    obs = new MutationObserver(() => soon(150));
    obs.observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['data-is-streaming', 'aria-label', 'disabled'] });
    tick = setInterval(() => { check().catch(() => {}); }, 500);
    check().catch(() => {});
  }
  start().catch(() => {});
})();
