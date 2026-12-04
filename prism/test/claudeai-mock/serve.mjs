// Serves the mock claude.ai pages to a Playwright browser context (owner: web).
// Content scripts match because the URLs really are https://claude.ai/...; nothing reaches the network.
//
//   import { routeClaudeAi } from './claudeai-mock/serve.mjs';
//   const mock = await routeClaudeAi(context, { dom: 'hub', reply: 'Hello' });
//   ... Prism opens https://claude.ai/new?q=... in a new tab (context.waitForEvent('page')) ...
//   await mock.pressSend(page);                 // the test plays Jo: a trusted click on Send
//   await mock.waitDone(page);                  // the mock finished streaming
//   const st = await mock.state(page);          // { sends, untrusted, pastes, typedAfterSend, composer, path, done }
//   mock.set({ variant: 'limit' });             // options for the pages served from now on
//
// Options (all optional):
//   dom: 'hub' (2026-10 transcript, default) | 'legacy' (2026-01, .font-claude-response) | 'bare' (assistant markers renamed)
//   variant: 'chat' (default) | 'signin' (/new redirects to /login until the test signs in) | 'limit' (usage-limit banner,
//            no reply) | 'interrupted' (half a reply, then an error) | 'artifact' (one sentence + an artifact card; the
//            text sits in a side panel)
//   reply: the canned reply, markdown-ish: paragraphs, # headings, - lists, 1. lists, ``` code blocks ```
//   chunks (8), chunkMs (80), firstTokenMs (400): streaming speed; a "very slow reply" is e.g. { chunks: 20, chunkMs: 1500 }
//   navigateFirst (false): change the URL to /chat/<id> before the user message shows (true) or 120 ms after (false)
//   keepQuery (true): leave ?q= in the URL after the prefill; prefillDelayMs (300)
//   pasteAsFile (false): a pasted text over 4,000 characters becomes a "Pasted content" chip, as claude.ai does
//   oldUser / oldReply: the conversation shown at /chat/old-* (the unrelated chat: never read)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const read = f => fs.readFileSync(path.join(DIR, f), 'utf8');

export async function routeClaudeAi(context, options = {}) {
  let cfg = { dom: 'hub', variant: 'chat', ...options };
  let signedIn = cfg.variant !== 'signin';
  const served = [];
  const shell = c => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Claude</title>
<style>.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)}body{font-family:system-ui,sans-serif;margin:0}
.root{display:flex;min-height:100vh}nav{width:220px;background:#eee;padding:8px}main{flex:1;padding:8px}[contenteditable]{min-height:60px;border:1px solid #bbb;padding:6px}
[role=feed]{min-height:200px}aside{width:300px;border-left:1px solid #ccc}</style></head>
<body><script>window.__MOCK_CFG = ${JSON.stringify(c).replace(/</g, '\\u003c')};</script><script src="/__mock/mock.js"></script></body></html>`;
  // A redirect done by the page (as claude.ai's own app does) rather than an HTTP 302: Chromium follows a fulfilled 302
  // outside Playwright's routing, so the next page would go to the network instead of this mock.
  const hop = to => `<!doctype html><html><head><meta charset="utf-8"><title>Claude</title></head><body><script>location.replace(${JSON.stringify(to)});</script></body></html>`;
  const handler = async route => {
    const url = new URL(route.request().url());
    served.push(url.pathname + url.search);
    const p = url.pathname;
    if (p === '/__mock/mock.js') return route.fulfill({ status: 200, contentType: 'text/javascript', body: read('mock.js') });
    if (p === '/__mock/signin-done') {
      signedIn = true;
      return route.fulfill({ status: 200, contentType: 'text/html', body: hop(url.searchParams.get('returnTo') || '/new') });
    }
    if (/^\/(login|logout|magic-link)/.test(p)) return route.fulfill({ status: 200, contentType: 'text/html', body: read('signin.html') });
    if (p === '/' || p === '/new' || p.startsWith('/chat/') || p.startsWith('/project/')) {
      // a signed-out visitor goes to the sign-in page; the ?q= text does not survive the trip (worst case)
      if (!signedIn) return route.fulfill({ status: 200, contentType: 'text/html', body: hop('/login?returnTo=' + encodeURIComponent(p)) });
      return route.fulfill({ status: 200, contentType: 'text/html', body: shell(cfg) });
    }
    return route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"mock: not found"}' });
  };
  await context.route('https://claude.ai/**', handler);
  return {
    served,
    get cfg() { return cfg; },
    set(o) { cfg = { ...cfg, ...o }; if ('variant' in o) signedIn = o.variant !== 'signin'; },
    signIn() { signedIn = true; },
    // the test is Jo: a real (trusted) click on Send
    async pressSend(page) { await page.click('button[aria-label="Send message"]'); },
    async state(page) {
      return page.evaluate(() => {
        const m = window.__mock || {};
        const box = document.querySelector('[data-testid="chat-input"]');
        return { sends: m.sends || [], untrusted: m.untrusted || [], pastes: m.pastes || [], typedAfterSend: m.typedAfterSend || 0,
          done: !!m.done, streaming: !!m.streaming, chunksShown: m.chunksShown || 0, path: location.pathname,
          composer: box ? [...box.querySelectorAll('p')].map(p => p.textContent).join('\n').trim() : null,
          chip: !!document.querySelector('#chips [data-testid="file-thumbnail"]') };
      });
    },
    async waitComposer(page, timeout = 10000) {
      await page.waitForFunction(() => { const b = document.querySelector('[data-testid="chat-input"]'); return b && b.textContent.trim().length > 0 || document.querySelector('#chips [data-testid="file-thumbnail"]'); }, null, { timeout });
    },
    // A tab that Prism opens with chrome.tabs.create can load before Playwright's routing is attached to it, so its
    // first page view is not the mock (the suites block the real network with --proxy-server, so it is an error
    // page). Load the same address again: from then on every request in that tab goes through this mock.
    async ensure(page, timeout = 15000) {
      await page.waitForLoadState('domcontentloaded', { timeout }).catch(() => {});
      const mine = await page.evaluate(() => !!window.__MOCK_CFG).catch(() => false);
      if (mine) return false;
      const u = new URL(page.url().startsWith('https://claude.ai/') ? page.url() : 'https://claude.ai/new');
      for (const k of [...u.searchParams.keys()]) if (k.startsWith('__cf')) u.searchParams.delete(k);
      await page.goto(u.toString(), { timeout });
      return true;
    },
    async waitDone(page, timeout = 60000) { await page.waitForFunction(() => window.__mock && window.__mock.done, null, { timeout }); },
    async unroute() { await context.unroute('https://claude.ai/**', handler); }
  };
}
