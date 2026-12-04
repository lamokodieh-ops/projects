# claude.ai round trip: protocol

This is the integrator's draft.

- **Owner:** web.
- **Users:** webui, card, writer, guard and cliext, because cliext's "Claude Code" route should give the screens the same job states.

Change anything here that doesn't work, but agree it on the board by 21:15. Write what changed at the bottom.

## Asking for a job (popup, the card's drawer or Settings, sent to background)

```
{ type: 'claudeai.run', prompt, kind, key, returnTabId?, meta? }
```

**`kind`** is one of:

- `'essay'`
- `'batch'`: several essays in one chat
- `'cover'`
- `'profile'`: a JSON answer for Settings
- `'other'`

**`key`** names where the result belongs, so a popup that is reopened finds it again (the toolbar popup closes as soon as the user switches to the claude.ai tab):

| Destination | Key |
|---|---|
| One essay | `essay:<page url without hash>#<field id or question hash>` |
| A batch | `batch:<page url>` |
| Cover letter | `cover:<page url>` |
| Settings | `profile:<mode>` |

**`returnTabId`** is the tab to bring the user back to once the answer is in. The application tab is the usual choice.

**Reply:**

```
{ ok: true, result: { jobId, tabId, prefilled, hint } }
```

## Job state, for the screens

The jobs live in session storage under `claudeaiJobs`:

```
chrome.storage.session 'claudeaiJobs' = { [jobId]: { jobId, key, kind, status, tabId, returnTabId, createdAt, updatedAt, text?, answers?, json?, warnings?, error? } }
```

A job's `status` moves through these stages:

1. `opening`
2. `waiting-send`: the prompt is in the claude.ai message box. the user presses Send. Say so plainly in the screen.
3. `writing`: Claude is replying.
4. One of these final states:
   - `done`: `text` holds the finished text. A batch also has `answers[]`; a profile also has `json`.
   - `error`: claude.ai showed an error, such as a usage limit. `error` holds its text.
   - `signin`: claude.ai asks him to sign in.
   - `unreadable`: the reply could not be read. The screens fall back to "Paste answer".
   - `cancelled`: the claude.ai tab was closed.
   - `expired`: nothing was sent within 15 minutes, or no reply came within 10 minutes of sending.

The screens:

- listen to `chrome.storage.onChanged` (`area === 'session'`) and show the job whose `key` matches;
- read the jobs once when they open;
- clear finished jobs after 24 hours, or when a new job for the same `key` starts.

## The content script `claudeai.js` (https://claude.ai/*, top frame only)

**On load**, it sends `{ type: 'claudeai.hello' }`. The background answers with the job for this tab, or `null`. With `null`, the script stops right there: no observers, and nothing read.

**While a job is open**, it sends:

- `{ type: 'claudeai.status', jobId, status }`
- `{ type: 'claudeai.reply', jobId, text }`

The background accepts these only when both are true:

- `sender.tab.id === job.tabId`;
- `sender.url` starts with `https://claude.ai/`.

## Finishing

Before setting `status: 'done'`, the background passes the reply through writer's finishing step in `lib/answers.js`. That step:

- removes chat openers such as "Here is your essay:" and closers such as "Let me know…";
- applies the length limit;
- runs the machine-habit and fact checks;
- adds `warnings`;
- splits a batch into `answers`;
- extracts the JSON of a profile.

## Never

- Press Send.
- Type after Send.
- Read other chats, the chat history or the sidebar.
- Read anything while no job is open.
- Keep reading after the job is finished.
- Send page content anywhere except the background's job store.

## Changes after this draft

(The owner adds them here, with the time.)

### 21:03 (web)

Agreed on the board with webui, card, writer, guard and ship.

**Who may send what** (guard's `PAGE_TYPES` lists the content-script ones):

| Message | From | Checked by the background |
|---|---|---|
| `claudeai.run`, `claudeai.cancel`, `claudeai.open` (old) | Prism's own pages only (popup, drawer, Settings) | `sender.url` starts with `chrome.runtime.getURL('')` |
| `claudeai.hello`, `claudeai.status`, `claudeai.reply` | `claudeai.js` | `sender.frameId === 0`, `sender.origin === 'https://claude.ai'`, `sender.url` starts with `https://claude.ai/`, `sender.tab.id === job.tabId`, job still open |
| `claudeai.focus { jobId }` | the card (content script) or Prism's pages | from a content script only when `sender.tab.id === job.returnTabId`; focuses the claude.ai tab and window |

**`claudeai.run` reply:** `{ jobId, tabId, prefilled, chars, hint }`. An older job with the same `key` is deleted (its tab is told to stop). `returnTabId` defaults to the sender's tab (the drawer, Settings).

**`claudeai.cancel { jobId }`** -> `{ ok, cancelled }`. Sets `cancelled` (reason `'you'`); does not close the claude.ai tab.

**Job record** (`claudeaiJobs[jobId]`): `jobId, key, kind, status, tabId, returnTabId, createdAt, updatedAt, prefilled, placed, meta (as sent), count, sentAt, chatPath`, plus `prompt` while nothing was sent (removed at `writing` and at every final state), and on the way out `text, answers?, json?, warnings?` (done), `error` (error), `reason` (unreadable / expired / cancelled).
- `count`: a batch's `meta.count` (or `questions` / `labels` / `ids` length), then `answers.length` once done; 1 otherwise.
- `reason`: unreadable `'artifact' | 'empty' | 'other-chat' | 'left'`; expired `'not-sent' | 'no-reply' | 'timeout'`; cancelled `'you' | 'tab-closed' | 'left'`.
- `json` (profile): the parsed object, or null; `text` is the reply. If writer's step is missing, background still fills `json` with `P.extractJson`.

**States.** `signin` is NOT final: the job keeps waiting for Send (15-minute window). After he signs in, claudeai.js puts the prompt back in the box if the redirect lost it. Final states: `done, error, unreadable, cancelled, expired`. On `done` only, the background focuses `returnTabId` and its window (on error/unreadable he stays on claude.ai, where he can copy).

**Expiry:** timestamps checked on every claude.ai message and when the worker starts, plus alarm `claudeai-expiry` at the next deadline (cleared when no job is open). Closing the claude.ai tab -> `cancelled` (`tab-closed`); leaving claude.ai in that tab while Claude writes -> `cancelled` (`left`). Finished jobs are deleted after 24 h.

**Background -> claudeai.js:** `chrome.tabs.sendMessage(tabId, { target: 'claudeai', op: 'stop', jobId }, { frameId: 0 })` when a job ends elsewhere (cancel, expiry, replaced).

**claudeai.js -> background:**
- `claudeai.hello` -> `null` or `{ jobId, kind, status, prefilled, placed, chatPath, sentAt, prompt? (before Send, not yet placed), sendBy, replyMs }`.
- `claudeai.status { jobId, status, placed?: 'yes'|'no', chatPath?, error?, reason? }`, status one of `waiting-send, signin, writing, error, unreadable, expired` -> `{ open }` (false: stop).
- `claudeai.reply { jobId, text, meta: { artifact, how } }`.
- Binding: the job takes the first message the user sends in a NEW chat of that tab, and its chat path (`/chat/<id>`). An old chat (more than one message, or a reply already complete when first seen, with no sign of writing) is never read: `unreadable` / `other-chat`. Moving to another chat while Claude writes: `unreadable` / `left`.

**Finishing (writer):** `Object.assign(job, await finishAi({ kind, text, meta, tabId: returnTabId }))` -> `{ text, answers?, json?, warnings }`, guarded by `typeof finishAi === 'function'`; if it throws, the raw text is kept with the warning "Prism could not check this answer. Read it before you use it."

**Reply text format** (what claudeai.js produces): blocks joined by a blank line; headings as plain lines; list items one per line, `- item` / `2. item` (numbers written out; nested lists indented two spaces); code blocks verbatim without fences or language labels; tables as `a | b` rows; soft line breaks kept as `\n`. Screen-reader headings ("Claude responded: …"), thinking and tool rows, buttons and the action bar are skipped.

**The card** owns its own relay (`panel.ai` + `{ target: 'panel', op: 'ai', jobs }` from a session `onChanged` listener); web does not push to the card.

**Mocks:** `board/shared/claudeai-mock/serve.mjs` (`routeClaudeAi(context, options)`), see its header.
