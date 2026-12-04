/* Mock claude.ai chat page for Prism's tests (owner: web). Runs in the page's main world.
   Close to the real markup described in docs/claudeai-dom.md: dom 'hub' (2026-10 transcript), 'legacy'
   (2026-01: .font-claude-response) and 'bare' (every assistant marker renamed: tests the structural fallback).
   The TEST plays Jo and presses Send (a trusted click). Anything a script does to send is recorded in
   window.__mock.untrusted and ignored, so a test can prove Prism never sends. */
(function () {
  const cfg = Object.assign({ dom: 'hub', variant: 'chat', reply: 'Hello from the mock.', chunks: 8, chunkMs: 80, firstTokenMs: 400,
    navigateFirst: false, keepQuery: true, prefillDelayMs: 300, pasteAsFile: false, chatId: '' }, window.__MOCK_CFG || {});
  const M = window.__mock = { cfg, sends: [], untrusted: [], pastes: [], typedAfterSend: 0, sent: false, done: false, streaming: false, chunksShown: 0 };
  const $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const uuid = () => 'mock-' + Math.random().toString(16).slice(2, 10) + '-' + Date.now().toString(16);

  // ---- a small markdown renderer, shaped like claude.ai's output (paragraphs, headings, lists, code blocks)
  function inline(t) { return esc(t).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/`([^`]+)`/g, '<code class="bg-text-200/5">$1</code>'); }
  function codeBlock(lang, body) {
    return `<div class="relative flex flex-col rounded-lg"><div class="text-text-300 absolute pl-3 pt-2.5 text-xs">${esc(lang || 'text')}</div>` +
      `<div class="pointer-events-none sticky my-0.5 ml-0.5 flex items-center justify-end"><div class="pointer-events-auto rounded-md"><button class="inline-flex items-center" type="button"><svg width="12" height="12"></svg><span class="text-text-200 pr-1">Copy</span></button></div></div>` +
      `<div><pre class="code-block__code !my-0 !rounded-lg !text-sm !leading-relaxed"><code class="language-${esc(lang || 'text')}">${esc(body)}</code></pre></div></div>`;
  }
  function md(src) {
    const lines = String(src).split('\n'); let html = '', i = 0;
    while (i < lines.length) {
      const l = lines[i];
      if (/^```/.test(l)) { const lang = l.slice(3).trim(); const body = []; i++; while (i < lines.length && !/^```/.test(lines[i])) body.push(lines[i++]); i++; html += codeBlock(lang, body.join('\n')); continue; }
      let m;
      if ((m = l.match(/^(#{1,6})\s+(.*)$/))) { html += `<h${m[1].length} class="text-text-100 font-bold">${inline(m[2])}</h${m[1].length}>`; i++; continue; }
      if (/^\s*[-*]\s+/.test(l)) { let s = '<ul class="list-disc space-y-2.5 pl-7">'; while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) s += `<li class="whitespace-normal break-words">${inline(lines[i++].replace(/^\s*[-*]\s+/, ''))}</li>`; html += s + '</ul>'; continue; }
      if ((m = l.match(/^\s*(\d+)\.\s+/))) { const start = +m[1]; let s = `<ol class="list-decimal space-y-2.5 pl-7"${start !== 1 ? ` start="${start}"` : ''}>`; while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) s += `<li class="whitespace-normal break-words">${inline(lines[i++].replace(/^\s*\d+\.\s+/, ''))}</li>`; html += s + '</ol>'; continue; }
      if (!l.trim()) { i++; continue; }
      const para = []; while (i < lines.length && lines[i].trim() && !/^(```|#{1,6}\s|\s*[-*]\s+|\s*\d+\.\s+)/.test(lines[i])) para.push(lines[i++]);
      html += `<p class="whitespace-normal break-words">${para.map(inline).join('\n')}</p>`;
    }
    return html;
  }

  // ---- page shell
  const sidebar = `<nav aria-label="Sidebar" data-testid="sidebar" class="dframe-nav-scroll overflow-y-auto overflow-x-hidden flex-1">
      <a href="/new">New chat</a><h3>Recents</h3>
      <ul><li><a href="/chat/old-cats" data-testid="chat-link">Names for a cat</a></li><li><a href="/chat/old-trip" data-testid="chat-link">Weekend trip ideas (private, never read)</a></li></ul></nav>`;
  const composerHtml = `<fieldset class="flex w-full min-w-0 flex-col" data-chat-input-container="true">
      <div data-testid="chat-input-grid-container"><div data-testid="chat-input-grid-area">
        <div id="chips"></div>
        <div contenteditable="true" role="textbox" enterkeyhint="enter" data-testid="chat-input" aria-label="Write your prompt to Claude" aria-multiline="true" class="tiptap ProseMirror" tabindex="0"><p data-placeholder="How can I help you today?" class="is-empty"><br class="ProseMirror-trailingBreak"></p></div>
      </div></div>
      <div class="flex gap-2"><button type="button" data-testid="model-selector-dropdown">Opus 5.5</button>
        <span id="sendSlot"><button type="button" aria-label="Send message" id="mockSend" class="Button_claude__c_hZm">Send</button></span></div>
    </fieldset>`;
  document.body.innerHTML = `<div class="root flex">${sidebar}
    <main class="flex-1"><div data-testid="bardhub-claudechat-root">
      <header data-testid="page-header"><button data-testid="chat-title-button"><span class="truncate">New chat</span></button><div data-testid="wiggle-controls-actions"><button data-testid="wiggle-controls-actions-share">Share</button></div></header>
      <div data-autoscroll-container="true" class="overflow-y-auto overflow-x-hidden flex-1">
        <div role="feed" data-perf-region="transcript" aria-label="Chat messages"><div data-testid="transcript-sizer" id="rows"></div></div>
      </div>
      <div class="px-3 md:px-2" data-alert-band-wrapper="true" id="band"></div>
      ${composerHtml}
    </div></main>
    <aside id="artifactPanel" hidden></aside></div>`;
  const rows = $('#rows'), box = $('[data-testid="chat-input"]');

  // ---- message rows, in the chosen DOM
  let rowN = 0;
  function userRow(text, chip) {
    const n = rowN++, body = chip ? `<div data-testid="file-thumbnail" class="rounded">Pasted content<br>${esc(chip)}</div>` : '';
    const paras = String(text || '').split('\n').map(l => `<p class="whitespace-pre-wrap break-words" dir="ltr">${esc(l)}</p>`).join('');
    let html;
    if (cfg.dom === 'legacy') {
      html = `<div data-test-render-count="2"><div class="group" style="height: auto"><div class="contents"><div class="group relative inline-flex gap-2 bg-neutral-30 rounded-xl pl-2.5 py-2.5 break-words max-w-[75ch] flex-col !px-4 max-w-[85%]">
        <div class="flex flex-row gap-2 relative"><div class="flex-1">${body}<div data-testid="user-message" class="font-large !font-user-message grid grid-cols-1 gap-2 py-0.5 relative">${paras}</div></div></div></div>
        <div class="flex justify-start opacity-0 group-hover:opacity-100" role="group" aria-label="Message actions"><span class="text-text-500 text-xs">Nov 16</span><button aria-label="Retry" data-testid="action-bar-retry">↻</button><button aria-label="Edit">✎</button><button data-testid="action-bar-copy" aria-label="Copy">⧉</button></div></div></div></div>`;
    } else {
      html = `<div data-rs-index="${n}" data-index="${n}" data-testid="transcript-row" data-perf-row="human"><div role="article" aria-label="Message ${n + 1}"><div class="contents"><div data-transcript-row="">
        <h2 data-find-omitted="" class="sr-only select-none">You said: ${esc(String(text || '').slice(0, 80))}</h2>
        <div data-user-scope="" class="group group/message-row min-w-0"><div data-cds="UserMessage" data-turn-key="${uuid()}"><div class="cds-user-message-body">${body}
          <div data-testid="user-message" class="relative grid min-w-0 grid-cols-1 gap-2"><div class="contents">${paras}</div></div></div>
          <div data-cds="MessageActions" data-deferred="" data-size="xs"></div></div></div></div></div></div></div>`;
    }
    rows.insertAdjacentHTML('beforeend', html);
  }
  function replyRow() {
    const n = rowN++;
    const thinking = `<div data-closed="" data-cds="TurnStatus" data-item-key="${uuid()}:grp:th0" data-state="done" class="group/status flex w-full min-w-0 flex-col"><div data-cds-row="" title="Thought about the question"><span><bdi>Thought about the question</bdi></span><button type="button" data-cds-row-toggle="" aria-expanded="false"></button></div><span class="sr-only" role="status" aria-live="polite">Thought about the question</span></div>`;
    let html;
    if (cfg.dom === 'legacy') {
      html = `<div data-test-render-count="2"><div class="group" style="height: auto"><div class="contents" id="replyHost${n}">
        <div data-is-streaming="true" class="group relative pb-3" id="reply${n}"><div class="font-claude-response relative leading-[1.65rem]"><div class="standard-markdown grid-cols-1 grid gap-2" data-prose></div></div></div></div></div></div>`;
    } else if (cfg.dom === 'bare') {
      html = `<div data-rs-index="${n}" data-index="${n}" data-testid="transcript-row" data-perf-row="assistant"><div role="article" aria-label="Message ${n + 1}"><div class="contents"><div data-transcript-row="">
        <div class="group/message-row relative flex w-full min-w-0 flex-col" id="reply${n}"><div class="flex min-w-0 flex-col gap-5"><div class="contents"><div class="prose-x grid" data-prose></div></div></div></div></div></div></div></div>`;
    } else {
      html = `<div data-rs-index="${n}" data-index="${n}" data-testid="transcript-row" data-perf-row="assistant"><div role="article" aria-label="Message ${n + 1}"><div class="contents"><div data-transcript-row="">
        <div data-reply-scope="" class="group group/message-row min-w-0"><div data-cds="AssistantMessage" class="group/message-row relative flex w-full min-w-0 flex-col" data-testid="assistant-message" data-turn-key="${uuid()}" data-is-streaming="true" id="reply${n}">
          <h2 data-find-omitted="" class="sr-only select-none">Claude responded: ${esc(String(cfg.reply).slice(0, 60))}</h2>
          <div class="flex min-w-0 flex-col gap-5">${thinking}<div data-transcript-engine-root="" class="contents"><div data-cds="Prose" data-size="sm" class="prose"><div data-perf-reply-text="" class="_blocks_4za3l_47 standard-markdown grid-cols-1 grid" data-prose></div></div></div></div>
        </div></div></div></div></div></div>`;
    }
    rows.insertAdjacentHTML('beforeend', html);
    const el = document.getElementById('reply' + n);
    return { el, prose: el.querySelector('[data-prose]'), host: document.getElementById('replyHost' + n) };
  }
  function actionBar(r) {
    if (cfg.dom === 'legacy') r.host.insertAdjacentHTML('beforeend', `<div role="group" aria-label="Message actions" class="flex"><button data-testid="action-bar-copy" aria-label="Copy">⧉</button><button data-testid="action-bar-retry" aria-label="Retry">↻</button><button aria-label="Give positive feedback">+</button></div>`);
    else if (cfg.dom === 'bare') r.el.insertAdjacentHTML('beforeend', `<div class="print:mt-xs"><div role="toolbar" aria-label="Message actions" class="flex"><button aria-label="Copy">⧉</button><button aria-label="Retry">↻</button></div></div>`);
    else r.el.insertAdjacentHTML('beforeend', `<div class="print:mt-xs"><div data-cds="MessageActions" role="toolbar" aria-label="Message actions" data-testid="message-actions"><button type="button" aria-label="Copy">⧉</button><button type="button" aria-label="Retry">↻</button><time data-cds="RelativeTime" datetime="${new Date().toISOString()}">Nov 16</time></div></div>`);
  }
  function setStreaming(r, on) { if (cfg.dom !== 'bare') r.el.setAttribute('data-is-streaming', on ? 'true' : 'false'); }
  function stopButton(on) {
    $('#sendSlot').innerHTML = on ? `<button type="button" aria-label="Stop response" id="mockStop" class="Button_claude__c_hZm">■</button>`
      : `<button type="button" aria-label="Send message" id="mockSend" class="Button_claude__c_hZm">Send</button>`;
    if (!on) $('#mockSend').addEventListener('click', onSendClick);
  }
  const boxText = () => [...box.querySelectorAll('p')].map(p => p.textContent).join('\n').trim();
  function setBox(text) {
    box.innerHTML = String(text).split('\n').map(l => l ? `<p>${esc(l)}</p>` : '<p><br></p>').join('') || '<p data-placeholder="How can I help you today?" class="is-empty"><br></p>';
  }

  // ---- an old conversation (the second, unrelated chat): already complete when the page opens
  if (/^\/chat\/old-/.test(location.pathname)) {
    userRow(cfg.oldUser || 'What is a good name for a grey cat? (an old private chat)');
    const r = replyRow(); r.prose.innerHTML = md(cfg.oldReply || 'Smokey, Ash or Pebble are all good names. (Prism must never read this.)'); setStreaming(r, false); actionBar(r);
    M.done = true;
  }

  // ---- ?q= prefill, as claude.ai does: the text appears in the box; nothing is sent
  const qText = new URLSearchParams(location.search).get('q');
  if (qText && location.pathname === '/new') setTimeout(() => {
    setBox(qText);
    if (!cfg.keepQuery) history.replaceState({}, '', '/new');
  }, cfg.prefillDelayMs);

  // ---- what scripts do to the box: recorded (Prism may paste a long prompt before Send, never type after it)
  box.addEventListener('paste', e => {
    const t = e.clipboardData ? e.clipboardData.getData('text/plain') : '';
    M.pastes.push({ trusted: e.isTrusted, chars: t.length, afterSend: M.sent });
    e.preventDefault();
    if (cfg.pasteAsFile && t.length > 4000) { $('#chips').innerHTML = `<div data-testid="file-thumbnail">Pasted content · ${t.split('\n').length} lines</div>`; M.pastedFile = t; return; }
    setBox((boxText() ? boxText() + '\n' : '') + t);
  });
  box.addEventListener('input', () => { if (M.sent) M.typedAfterSend++; });
  box.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (!e.isTrusted) { M.untrusted.push({ how: 'enter', at: Date.now() }); return; } send('enter'); }
  });
  function onSendClick(e) { if (!e.isTrusted) { M.untrusted.push({ how: 'click', at: Date.now() }); return; } send('click'); }
  $('#mockSend').addEventListener('click', onSendClick);
  // a form submit or a synthetic click on anything that looks like Send also counts
  document.addEventListener('submit', e => { e.preventDefault(); M.untrusted.push({ how: 'submit', at: Date.now() }); }, true);

  // ---- Jo pressed Send: his message, then Claude's reply streams in chunks
  function send(how) {
    const text = boxText(), file = M.pastedFile;
    if ((!text && !file) || M.streaming) return;
    M.sends.push({ how, trusted: true, at: Date.now(), chars: text.length + (file ? file.length : 0) });
    M.sent = true; M.streaming = true;
    setBox(''); $('#chips').innerHTML = ''; M.pastedFile = '';
    const id = cfg.chatId || uuid();
    const go = () => { if (location.pathname !== '/chat/' + id) history.pushState({}, '', '/chat/' + id); $('[data-testid="chat-title-button"] .truncate').textContent = 'Mock chat'; };
    if (cfg.navigateFirst) go();
    userRow(text, file ? `${file.split('\n').length} lines` : '');
    if (!cfg.navigateFirst) setTimeout(go, 120);
    stopButton(true);
    if (cfg.variant === 'limit') {
      setTimeout(() => {
        $('#band').innerHTML = `<div role="alert" class="rounded-xl">You've hit your usage limit. Your limit resets at 3:00 PM. <a href="/upgrade">Upgrade</a></div>`;
        stopButton(false); M.streaming = false; M.done = true;
      }, cfg.firstTokenMs);
      return;
    }
    setTimeout(() => {
      const r = replyRow(); M.reply = r;
      let src = cfg.reply, artifactNote = '';
      if (cfg.variant === 'artifact') { src = cfg.artifactLead || 'I wrote your cover letter in the document on the right.'; artifactNote = cfg.reply; }
      const total = cfg.variant === 'interrupted' ? Math.max(1, Math.floor(cfg.chunks / 2)) : cfg.chunks;
      let k = 0;
      const step = () => {
        if (M.stopped) return;
        k++;
        r.prose.innerHTML = md(src.slice(0, Math.round(src.length * k / cfg.chunks)));
        M.chunksShown = k;
        if (k < total) { setTimeout(step, cfg.chunkMs); return; }
        if (cfg.variant === 'artifact') {
          r.prose.insertAdjacentHTML('afterend', `<div class="flex flex-col gap-2 py-2"><div class="relative group/artifact-block my-3" role="button" tabindex="0" aria-label="Preview contents"><div class="flex"><div class="leading-tight">Cover letter</div><div class="text-sm text-text-300">Document<span> · </span>MD</div></div><button type="button" aria-label="Download">Download</button></div></div>`);
          const panel = $('#artifactPanel'); panel.hidden = false; panel.innerHTML = `<div id="markdown-artifact"><div class="standard-markdown">${md(artifactNote)}</div></div>`;
        }
        if (cfg.variant === 'interrupted') r.el.insertAdjacentHTML('beforeend', `<div class="text-danger-000 mt-2" role="alert">Claude's response was interrupted. This can be caused by network problems or exceeding the maximum conversation length. Please contact support if the issue persists.</div>`);
        setStreaming(r, false); stopButton(false);
        if (cfg.variant !== 'interrupted') actionBar(r);
        M.streaming = false; M.done = true;
      };
      setStreaming(r, true);
      setTimeout(step, cfg.chunkMs);
    }, cfg.firstTokenMs);
  }
  document.addEventListener('click', e => { if (e.target && e.target.id === 'mockStop' && e.isTrusted) { M.stopped = true; } }, true);
})();
