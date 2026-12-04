# claude.ai chat page: what Prism can rely on

Owner: web. Written 2026-11-16 20:56. The sandbox cannot open claude.ai, so this is learned from open-source projects that read the page (dated below) plus older knowledge. **Nothing here was measured live today.** Treat every selector as a hint with fallbacks, never as a contract.

Confidence: **H** = seen in a dated 2026 capture from a maintained project; **M** = seen in an older capture or several older projects; **L** = from memory or inference.

## Sources

| # | Source | Date of the DOM it describes | Notes |
|---|---|---|---|
| S1 | github.com/sho7650/obsidian-AI-exporter, `src/content/extractors/selectors/claude.ts` and `test/fixtures/claude-hub-dom.ts` | live page captured **2026-10-07**, selectors re-measured 2026-08 to 2026-10, repo updated 2026-11-08 | Best source. Comments record each rename with the month. |
| S2 | same repo, `test/fixtures/html/claude/chat-simple.html` (saved page) | about **2026-01** (message dates "Jan 29") | The previous DOM: `.font-claude-response`, composer markup, artifact card, action bar. |
| S3 | greasyfork "Claude Fold" 1.7.0 (userscript) | 2026 | `[data-testid="user-message"]`, `.font-claude-response` (older DOM). |
| S4 | dev.to, "What I learned building a Chrome extension for claude.ai" (Apr 16) | 2025 or 2026 | Action bar `[role=group][aria-label="Message actions"]`, `[data-testid="action-bar-copy"]`; no turn-level wrapper in that DOM. |
| S5 | github.com/ryanschiang/claude-export (2024) | 2024 | `div.font-claude-message, div.font-user-message`: long gone. |
| S6 | agarwalvishal/claude-chat-exporter (2026-10) and greasyfork "Claude Chat Exporter" 1.3.0 (2026-05) | 2026 | They avoid the DOM and call claude.ai's internal API. **Prism must not do that** (reads beyond the page, and is automated access). |

Lesson from S1's history: claude.ai renamed or removed some selector almost every month in 2026 (`.progressive-markdown` gone 2026-07, `bg-bg-300` and `!font-user-message` gone 2026-08, `.font-claude-response` gone 2026-10). `data-testid` and `data-is-streaming` survived every change. ARIA labels survived too, but they are localised (English only).

## The message box (composer)

- 2026-01 (S2, M): `div[contenteditable="true"][role="textbox"][data-testid="chat-input"][aria-label="Write your prompt to Claude"].tiptap.ProseMirror`, holding `<p>` paragraphs; an empty box holds `<p data-placeholder="Reply...">` (or "How can I help you today?").
- Before hydration the server renders `textarea[data-testid="chat-input-ssr"]` with the same aria-label. A script must wait for the contenteditable.
- 2026-10 (S1): the composer was not captured. Assume the testid and the ProseMirror class still hold (M).
- **`?q=` prefill** (H for the feature, from support.claude.com; L for its exact rendering): `https://claude.ai/new?q=<urlencoded>` puts the text in the composer of a new chat and does **not** send it. Line breaks become paragraphs. Long texts are cut (support says about 14,000 characters; Prism uses 12,000).
- Placing a long prompt (L): ProseMirror ignores `textContent =`. The supported way is a synthetic `paste` event with a `DataTransfer` holding `text/plain`, or `document.execCommand('insertText')` after focusing the box. Both put text in the box; neither sends. Prism uses paste, then checks the box text; if it did not take, it falls back to "the prompt is on your clipboard, press Ctrl+V".

## Messages

**2026-10 "hub" DOM (S1, H):**

```
[data-autoscroll-container]                      the thread scroller (the sidebar has similar classes: never use classes)
  [role=feed][aria-label="Chat messages"]
    [data-testid="transcript-row"][data-index=N][data-perf-row="human"|"assistant"]
      [role=article][aria-label="Message N"]
        user:      [data-user-scope] > [data-cds="UserMessage"][data-turn-key] .cds-user-message-body > [data-testid="user-message"] > p.whitespace-pre-wrap
        assistant: [data-reply-scope] > [data-cds="AssistantMessage"][data-testid="assistant-message"][data-turn-key][data-is-streaming="true|false"]
                     h2.sr-only[data-find-omitted]  "Claude responded: …"   (screen-reader text: SKIP)
                     [data-cds="TurnStatus"][data-item-key$=":grp:th0"]       thinking summary row (SKIP)
                     [data-cds="TurnStatus"][data-item-key*=":grp:cblk_"]     tool row, e.g. web search (SKIP)
                     [data-transcript-engine-root] [data-cds="Prose"] [data-perf-reply-text].standard-markdown   the answer text
                     [data-cds="MessageActions"][role=toolbar][aria-label="Message actions"][data-testid="message-actions"] > button[aria-label="Copy"]
```

The user turn also has `h2.sr-only` "You said: …" (SKIP). Turns are virtualised in long chats; a fresh chat with one question is not affected.

**2026-01 DOM (S2/S3/S4, M):**

```
div[data-test-render-count] > div.group > div.contents >
  user:      div … > [data-testid="user-message"].!font-user-message > p.whitespace-pre-wrap.break-words
             + div[role=group][aria-label="Message actions"]  (Retry, Edit, Copy; a date)
  assistant: div[data-is-streaming="true|false"].group.relative > div.font-claude-response > div.standard-markdown (while streaming: .progressive-markdown)
             + div[role=group][aria-label="Message actions"] > button[data-testid="action-bar-copy"][aria-label="Copy"], Retry, feedback buttons
```

Text blocks inside the answer (both DOMs): `p`, `h1`–`h6`, `ul/ol > li`, `blockquote`, `table`, `hr`, and code blocks as `pre > code` (with a language label and a Copy button in a header div inside or beside the `pre`: skip those).

## Streaming and "finished"

| Signal | Selector | Conf. |
|---|---|---|
| Streaming flag on the answer | `[data-is-streaming="true"]` while writing, `"false"` when done | H (S1 2026-10, S2 2026-01) |
| Stop button in the composer (replaces Send while writing) | `button[aria-label="Stop response"]`, also `[aria-label*="Stop" i]` in the composer | L (memory, 2024-25) |
| Action bar under the answer | `[data-testid="message-actions"]`, `[role=toolbar\|group][aria-label="Message actions"]`, `[data-testid="action-bar-copy"]`, `button[aria-label="Copy"]` | H / M |
| Text unchanged for about 2 s | (timer) | always works |

Rule used by `claudeai.js`: done when the flag is "false" or absent, the stop button is gone, and the text has been stable for 2 s; or, if no flag exists at all, the action bar is present and the text stable for 2 s; or the text has been stable for 20 s with no stop button (last resort). 10-minute cap from Send.

## Send button

`button[aria-label="Send message"]` / `[aria-label="Send Message"]` (L). **Prism never touches it.** Prism also never dispatches Enter in the composer.

## Errors and limits (L: wording from memory, matched loosely, English only)

- Usage limit: an alert band above the composer (`[data-alert-band-wrapper]`, M) or a banner: "You've hit your limit", "You are out of free messages until …", "Message limit reached", "usage limit", "out of messages", "upgrade to …".
- Interrupted reply: inside or under the answer: "Claude's response was interrupted", "could not be fully generated", "Due to unexpected capacity constraints", "Claude is unable to respond", "Something went wrong", "exceeded the maximum length".
- Prism reads errors only from the alert band, `[role=alert]`, and the answer after the user's message: never from the sidebar or other chats.

## Sign-in

`https://claude.ai/login` (and `/login?returnTo=…`, `/magic-link`): an email field `input[type=email]` and "Continue with Google"/"Continue with email" buttons, no composer (M). Logged-out users opening `/new?q=` are redirected there; the prefill is probably lost (L).

## Artifacts

- 2026-01 (S2, M): an artifact appears in the answer as a card: `div[role="button"][aria-label="Preview contents"]` whose classes use the `group/artifact-block` name, showing a title, a kind line ("Code · HTML", "Document · MD") and `button[aria-label="Download"]`. The content itself is in a side panel outside the message (`#markdown-artifact` for documents, S1, H). The answer text around the card is usually one sentence.
- Prism does **not** open the panel or click the card. A reply whose text is only that sentence plus a card is `unreadable` with reason `artifact`, and the screens fall back to "Paste answer" (the user copies from the artifact). writer's prompts ask for a plain chat reply without artifacts, so this should be rare.

## Navigation

claude.ai is a single-page app: after Send in `/new`, the URL becomes `/chat/<uuid>` by `history.pushState`, without reloading. The content script survives it. Prism follows the job tab only; any other claude.ai tab never gets a job and is never read.
