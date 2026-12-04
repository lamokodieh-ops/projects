# Prism: security notes

This file describes what Prism protects, who it protects it from, and how. Every point listed here is checked by a test: `test/security.mjs`, `test/hostile.mjs`, `test/bridge.mjs`, `test/claudeai.mjs` and `test/claudecode.mjs`.

## What is at stake

- **The user's data:** profile, resumes, transcript, essays, learned answers and saved jobs. They stay in the browser's extension storage, and there is no Prism server.
- **Their claude.ai account:** their other chats, their memory and their account standing.
- **Their computer.** Claude Code can run tools there unless they are switched off.
- **An API or AI Gateway key, if they use one.**
- **Their applications.** Prism must never submit anything for them.

## Who could try something

1. **A job posting or any web page.** This covers its visible and hidden text, its scripts, and its frames. A page script can also reach into the card, which uses an open shadow root, and can frame `popup/popup.html`, which is web-accessible.
2. **A compromised page renderer.** It can send any message a content script can send, so content-script messages are treated as untrusted.
3. **A crafted backup file** that the user is talked into importing.
4. **Other programs on the computer** that try to use the Claude Code helper.

## Everywhere

- **Who may ask for what.** The background accepts a message from a content script only if its type is on a short list (`PAGE_TYPES` in background.js). Everything else must come from an extension page, which is checked with `sender.url`.
  - Starting AI work, changing settings and the claude.ai job controls (`claudeai.run`, `claudeai.cancel`) are for extension pages only.
  - There is no `externally_connectable`, no external message listener, and no `window.message` handler that acts on page data.
- **Storage.** Content scripts have no access to Prism's storage: the background sets `chrome.storage.local` to `TRUSTED_CONTEXTS` when it starts. What a page's scripts need, such as a company name the user corrected on the card, goes through messages on the short list, for the page's own site only.
- **AI Gateway key.** A Vercel AI Gateway key is only ever sent to `https://ai-gateway.vercel.sh` (`gatewayEndpoint`). A test server on localhost is the only other place, and that exists for the tests.
- **Imported backups.** An imported backup never sets the gateway address or an API address. It keeps the current Ollama address unless the backup's address is on this computer. Model names that aren't plain names are dropped.
- **Posting text in prompts.** Text copied from a job page goes into prompts inside a fenced block marked as information, not instructions. Invisible characters are removed and the length is capped. The same holds for a posting read from a job board's public listing (when an application page has no description): it comes only from the listed job APIs, without cookies, and never by fetching the page itself.
- **Every AI answer is untrusted text,** whatever route it came from. It goes through the same finishing step (`lib/answers.js`), which:
  - removes images;
  - flags links, e-mail addresses and phone numbers that are not in the profile, and claims the profile does not support;
  - keeps flagged drafts off the page.

  Drafts reach a form only when the user presses "Insert into form". Automatic essays go only into empty text boxes, as plain values: never into buttons, password or file inputs, and Enter is never pressed. Prism never presses Submit, Next or Continue.

## The card and Autofill

- **Only the user's own actions.** Every control on the card that fills, saves, learns or asks the background for something acts only on a trusted click or key press (`isTrusted`). A page script that presses a button through the open shadow root, or sends it Enter, gets nothing. That covers Autofill, the card's tab, every action, and the answers typed in "Needs you".
- **The autofill session.** After a fill the user started (the card, the shortcut, the popup) or an Autopilot fill, the next steps of that application fill themselves. That session is kept by the background in `chrome.storage.session`, per tab and top-frame origin. Pages cannot read or write it. The background refuses a fill that goes on by itself (`auto`) without it, and a confirmation page is logged, and its tab closed, only when the same record shows a fill or a submit in that tab in the last 3 hours.
- **Only what the user can see.** A fill writes only to fields the user can see: no `opacity: 0` or `visibility: hidden` on them or around them, at least 4 by 4 px, on a part of the page the user can scroll to, and not cut away by a box around them. A radio button, tick box, dropdown or file input that a site hides on purpose counts when its visible part shows: its label, its drop zone or its widget box.
- **Frames.** A frame gets the profile only when it is of the top page's site, or when it is an application form of its own (like an embedded Greenhouse form) of at least 200 by 150 px. A frame that the page holding it hides gets nothing.
- **What the card shows.** The card's markup does not name the user's school, and the keyword lists (the words found on the resume) appear only after the user's own click.
- **Autopilot** takes only listings whose host, over https, is one of the job boards that need no account, unless the user ticks "Also open sites that need sign-in". A board's name elsewhere in the address does not count.

## The claude.ai round trip

This route works without an API key.

- **Prism never sends.** claude.ai's terms allow automated access only through an API key or where Anthropic explicitly permits it.
  - `claudeai.js` never clicks, submits or presses Enter there.
  - Its only write is putting a long prompt into an empty message box, once, before anything is sent.
  - The user presses Send.
  - Tests count presses on the mock's Send button. There are none from Prism, including on the error and sign-in pages.
- **Only its own chat.**
  - In a claude.ai tab with no Prism job waiting, `claudeai.js` says hello and stops. It reads nothing, starts no observers and sets no timers.
  - With a job waiting, it binds to the new chat the user starts in that tab and reads only the last reply in it, as text.
  - An older chat, another chat, the sidebar, history, account menus and claude.ai's own API are never read.
  - It stops when the job ends.
- **Replies only from that tab.** The background accepts `claudeai.status` and `claudeai.reply` only from the top frame of the job's own tab, at `https://claude.ai/`, and only while the job is open.
- **What the card can read.** The card on the application page can read only the status of jobs for its own tab, never their text.
- **Storage.** Replies are kept in `chrome.storage.session` only, which is gone when the browser closes, and for at most 24 hours. Prism never widens access to session storage.
- **Prism's form scripts stay off claude.ai** (`exclude_matches` in the manifest; the card skips claude.ai as well).
- **The review drawer.** The drawer the card opens carries a one-time code. Any load of `popup.html` inside a frame, whatever its address says, must have the card vouch for that code first (`embed.check`), and shows nothing until it has. A page that frames `popup.html` by itself, with or without `embed=1`, gets nothing from it, and a click on it does nothing.

## Claude Code on this computer

This route also works without an API key.

**The helper is reachable only from Prism.** It is a Chrome native-messaging host, `com.prism.claude`, so no network port is opened.

- Its manifest allows exactly one origin: `chrome-extension://<Prism's id>/`. The helper checks that origin again itself.
- Prism's permission to talk to it (`nativeMessaging`) is optional, and it is asked for only when the user sets this route up.

**Its input is checked before anything runs:**

- the message length is read first, and anything over the limit is refused without reading the body;
- a request is at most 300 KB of prompt plus system text;
- unknown message types and invalid JSON are refused;
- answers are at most 1 MB.

**Nothing from the request reaches a command line:**

- the prompt goes in on standard input;
- the instructions go in a file inside the run folder;
- the model name must be a plain name;
- the arguments are built from constants only, which is safe even behind npm's `claude.cmd`.

**Claude Code runs locked down:**

- `--tools ""`, `--disallowedTools "*"`, `--strict-mcp-config` with an empty MCP file, `--setting-sources ""`, `--permission-mode dontAsk`, `--no-session-persistence`, `--disable-slash-commands`, `--max-turns 1`;
- safe mode on, and no CLAUDE.md memory;
- never `--dangerously-skip-permissions`, `--allowedTools` or `--bare`. `--bare` would also drop the plan login.

**The run folder:** each run uses a new, empty temporary folder, so no project hooks or `.mcp.json` file can apply. The folder is deleted before the answer is sent, and also after a timeout, a cancel or an error.

**No API key and no logs:**

- `ANTHROPIC_API_KEY` and `ANTHROPIC_AUTH_TOKEN` are removed from Claude Code's environment, so a run always uses the user's own plan.
- Nothing from a prompt or an answer is logged or written anywhere else.

**One run at a time:**

- at most 12 runs are started in a minute;
- the whole process tree is killed on timeout, or when Chrome closes the connection.

**Installation:**

- current Windows user only (HKCU), with no admin rights;
- no lasting change to the execution policy (`-ExecutionPolicy Bypass` applies to the launcher line only);
- `-NoProfile`;
- files go in `%LOCALAPPDATA%\Prism\bridge`;
- the uninstaller removes both the registry keys and the files.
