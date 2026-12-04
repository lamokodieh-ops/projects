# Prism — Chrome Web Store listing

What the developer dashboard asks for, checked against the code of version 2.30 (the claude.ai round trip and the Claude Code helper as of wave 2; `TODO` marks what was not final when this was written). The privacy policy is in [PRIVACY.md](PRIVACY.md). Screenshots and the promo tile are in [store/](store/).

## The package

- Build: `node tools/build.mjs` writes `dist/prism-<version>/` (Load unpacked to try it) and `dist/prism-<version>.zip` (the file to upload), in `dist/` next to the extension folder (`--out <folder>` or `PRISM_DIST` puts them elsewhere). An earlier build of the same version is moved to `dist/previous/`; a build that fails a check is removed (`--keep` keeps it to look at).
- Check: `AP_PORT=9311 node test/build.mjs` builds, then installs the package in a fresh Chromium profile and goes through what a new user sees.
- What ships is worked out from the code: the manifest, the pages, scripts, icons and pdf.js with its licence, the claude.ai script `claudeai.js`, and the one file of the Claude Code helper that Settings reads to make its installer (`bridge/prism-claude-setup.cmd`, plain ASCII, with a placeholder where Settings writes the extension id). Tests, tools, docs, the README, the Windows `.bat` helpers and the rest of `bridge/` (the helper's sources, the macOS/Linux version, its tests) stay out. The build prints the permission list it ships with, so it can be compared with the table below.
- The build also fails when a helper script is not plain ASCII (Windows PowerShell 5.1 and `cmd.exe` would misread it), names a folder inside someone's user folder, or has an extension id written in; a manifest `key` (which pins the id of an unpacked copy) is left out of the package.
- The package carries no personal data: `data/seed.json` ships as an empty profile, and the lines marked `personal:begin` / `personal:end` in the source (the owner's own cover letters, writing guide and Ollama helper hint) are left out. The build fails if anything from the owner's profile is still in a shipped file.
- Not shipped and not needed by the store: `icons/logo.svg` (the source of the icons) and `icons/preview512.png` (usable as artwork for the listing).
- Screenshots: `node tools/store-shots.mjs` builds the package, installs it in a fresh Chromium profile, fills in a made-up applicant (Jordan Rivera, example.com, 555 number, a fictional university and made-up companies) and saves the pictures in `docs/store/`. It never uses the source profile, and it refuses to save a page whose text matches anything the build checks the package for.

## Name and descriptions

**Name** (manifest, 41 characters): Prism — Autofill forms & job applications

**Summary** (the manifest `description`, 131 of 132 characters):
Fills any form and whole job applications from your profile. Scores your resume, tracks applications and drafts essays with Claude.

**Category:** Productivity → Workflow & Planning. **Language:** English.

**Description:**

> Prism fills in job applications for you, from a profile you set up once.
>
> Open an application on Greenhouse, Workday, Lever, Ashby, iCIMS, SmartRecruiters, Eightfold, LinkedIn or a company's own careers site, and Prism's card appears in the corner. Press Autofill: your name, contact details, education, work history, links, work authorization and the usual yes/no questions are filled in, your resume is attached, and anything Prism isn't sure about is left for you and listed on the card. Multi-page applications continue on each next step. Prism never presses Submit.
>
> **Two profiles, two resumes.** Keep a Tech and a Finance version of your resume and skills; Prism picks the right one for each posting.
>
> **Learns as you go.** Answer a question once and Prism fills it next time. A built-in bank of common application questions covers the rest, and you can change any default.
>
> **Resume match.** Each posting gets a keyword score against your resume, so you can see what is missing before you apply.
>
> **Application tracker.** Save jobs, log applications when you submit, set deadlines and follow-ups, and get a reminder before a saved job closes. Job alerts watch the career sites you choose and tell you when a new role opens.
>
> **Writing help, with the AI you choose.** Draft essay answers, cover letters, outreach messages and interview prep from your own resume and past writing. No API key needed: Prism opens claude.ai with the prompt ready, you press Send, and Claude's answer comes back into the application by itself. Or use Claude Code on your computer with your Claude plan, your Claude API key, a Vercel AI Gateway key, or a model running on your own computer with Ollama.
>
> **Autopilot (optional, off until you turn it on).** Prism can look through new internship postings, keep the ones you are eligible for, open each application in a tab, fill it and wait for you to review and submit.
>
> **Private by design.** Your profile, resumes and applications are stored only in your browser. Prism has no server, no account and no analytics. Information leaves your computer only when you use a service you chose, such as the AI model you set up. In claude.ai, Prism never sends a message for you: you press Send, and Prism reads only the reply to the prompt it prepared.
>
> Works on any form, too: sign-ups, event registrations and surveys get your basic details with one click.

## Single purpose

Prism helps you apply for jobs and internships: it fills application forms from the profile and resumes you give it, and keeps your applications, resumes and application writing organized in one place.

Everything else serves that purpose. The resume match and job alerts find postings to apply to; the tracker keeps them. The AI connections draft the answers those applications ask for (essays, cover letters, the profile read from your resume): the claude.ai script only brings back Claude's reply to a prompt Prism prepared for an application, and the Claude Code helper only runs those same prompts on your computer.

## Permissions

| Permission | Why Prism needs it | Used in |
|---|---|---|
| `storage` | Keeps your profile, resumes, tracker, settings and memory in the browser (`chrome.storage.local`), and each tab's last fill report and the claude.ai tasks Prism is waiting on in `chrome.storage.session`. | everywhere |
| `unlimitedStorage` | Resumes and a transcript are stored as files, next to the tracker and memory; together they can pass the default 10 MB limit. | background.js, options |
| `scripting` | Fills forms inside the frames of an application page (many sites put the form in an iframe from another domain) and adds Prism to tabs that were already open when it was installed or updated. | background.js (`chrome.scripting.executeScript`) |
| `clipboardRead` | The Paste buttons in the popup read the answer you copied from claude.ai. | popup/popup.js (`navigator.clipboard.readText`) |
| `clipboardWrite` | Copies prompts, letters and documents to the clipboard, sometimes after a step that takes a moment (so the click no longer counts as the gesture). | popup, options, tracker |
| `alarms` | Checks job alerts and the internship list on a schedule, sends deadline reminders, clears one-day cover letters and runs Autopilot when it is on. | background.js |
| `notifications` | Deadline reminders, new postings on your job alerts or in Job matches, and "applications ready" from Autopilot. | background.js |
| `declarativeNetRequestWithHostAccess` | Session rules that change the `Origin` header of Prism's own requests only: to your Ollama address (so a standard Ollama install accepts them) and to Workday and Oracle job APIs (which reject extension origins). | background.js (`updateSessionRules`, `initiatorDomains` = Prism) |
| `tabGroups` | Autopilot puts the applications it prepares in one tab group, "Prism · review & submit". | background.js (`chrome.tabGroups`) |
| `nativeMessaging` (optional) | Only for *Claude Code on this computer*: Prism talks to its own helper program (`com.prism.claude`), which runs Claude Code, Anthropic's command-line tool, with the user's own Claude login to draft essays, cover letters and the profile read from a resume. Requested with `chrome.permissions.request` when the user picks that connection in Settings (or presses its Test or download button), never at install, so updating Prism doesn't add a warning. | background.js (`chrome.runtime.connectNative`), options (`chrome.permissions.request`) |

`activeTab` was removed in 2.30: `<all_urls>` already covers every page, and Chrome gives the click-to-run grant for sites where the user withheld access without it.

**Host permission `<all_urls>`** (and the content scripts on `http://*/*`, `https://*/*` and `https://claude.ai/*`): job applications live on thousands of domains (each company's Workday, Greenhouse, Lever, iCIMS or careers site, often inside cross-domain iframes), so Prism has to be able to find and fill forms on any site. The same access lets the background worker reach the services you choose: the Claude API, the Vercel AI Gateway, your Ollama address (by default `localhost`), job boards' public APIs and careers pages you watch, and the public internship list on GitHub. Prism reads a page's form only to fill it, show its card or score your resume; nothing from a page is sent anywhere unless you use an AI feature for that job.

**claude.ai** (`claudeai.js`, content script on `https://claude.ai/*`, top frame only; covered by `<all_urls>`, no extra permission): it lets the user write without an API key. On load it asks the background whether this tab holds a task the user started from Prism; with none it stops and reads nothing. With one, it may place a long prompt in the empty message box of a new chat, then waits for the user to press Send, reads only Claude's finished reply to that message (plus sign-in, usage-limit and error notices on the page) and hands it to the background, which accepts it only from that tab's top frame on `https://claude.ai/`. It never presses Send or types after Send (Anthropic's Consumer Terms forbid automated access), and never reads the sidebar, chat history, other chats or account details.

**Other manifest entries:** `commands` adds two shortcuts, Alt+Shift+F (autofill this page) and Alt+Shift+A (open the popup). `web_accessible_resources` exposes `popup/popup.html` so the card can show the popup inside the page ("Review & essays"); a side effect is that a website can tell Prism is installed by trying to load that address.

**Remote code:** none. Every script is in the package (pdf.js is vendored and runs with `eval` turned off); there are no remote scripts, styles or fonts. The Claude Code helper is a separate program the user installs; Prism only exchanges text with it (a prompt out, an answer in) and never runs anything it returns. The helper runs Claude Code with every tool turned off, so the model cannot run commands or read files either.

## Privacy practices (data disclosure)

Data Prism handles, all of it entered by you or read from pages you fill, stored only in your browser and sent only to services you choose (see PRIVACY.md):

- **Personally identifiable information:** yes — name, e-mail, phone, address, education and work history in your profile and resumes.
- **Authentication information:** yes — an AI API key, if you add one (stored locally, sent only to that AI service, never exported).
- **Health information:** only if you choose to fill in the optional disability self-identification answer.
- **Financial and payment information:** no — card and bank fields are never filled or stored.
- **Personal communications:** yes, narrowly — Claude's reply in a claude.ai chat that Prism opened for you, read after you sent the prompt, kept in the browser's session storage and put into your draft. Nothing else from claude.ai.
- **Location:** no device location; only the address you put in your profile.
- **Web history:** no — only the job pages you save or apply to, in your tracker.
- **User activity:** yes, on pages you autofill — the answers you type or pick there (learned answers, can be turned off) and that you pressed Submit (to log the application).
- **Website content:** yes — the text of job postings and the questions on forms you fill.
- **Authentication information (claude.ai, Claude Code):** none — Prism never sees your claude.ai or Claude Code login; both use the sign-in you already have.

Certify: data is not sold or transferred to third parties except to provide the features you use (the AI model you set up, claude.ai or Claude Code with your own Claude login); not used for anything unrelated to Prism's purpose; not used to determine creditworthiness or for lending. Privacy policy URL: publish `docs/PRIVACY.md` (for example on GitHub Pages) and paste its address; fill in its date and contact address first.

## Listing assets

Made by `node tools/store-shots.mjs` from a made-up applicant, in `docs/store/` (never shipped):

| File | Size | Shows |
|---|---|---|
| `1-card.png` | 1280×800 | The card on an application (a made-up company's form, `docs/store/fixtures/apply.html`) after Autofill |
| `2-review.png` | 1280×800 | "Review & essays" open beside the card, with an essay draft |
| `3-claude.png` | 1280×800 | Settings → Claude connection: claude.ai, Claude Code on this computer, API key or local model |
| `4-tracker.png` | 1280×800 | The application tracker |
| `promo-440x280.png` | 440×280 | Small promo tile (source: `docs/store/tile.html`) |

- Store icon: `icons/icon128.png`.
- Suggested captions: "Autofill a whole application from your profile", "Review every answer and draft essays beside the form", "Use Claude with no API key", "Track every application in one place".

## Compatibility

### Chromium browsers

`minimum_chrome_version` is 116; nothing in the code needs a newer version. The newest things it uses are CSS `color-mix()` (Chrome 111), `:has()` (105) and `text-wrap` (114, cosmetic). Extension APIs, and what happens where one is missing:

| API | Needs | If missing |
|---|---|---|
| Module service worker (`"type": "module"`) | well before 116 | required |
| `chrome.scripting` | 88+ | required |
| `chrome.storage.session` | 102+ | guarded: fill reports and drafts aren't kept between the card and the popup |
| `declarativeNetRequest` session rules with `initiatorDomains` | 101+ | Ollama needs `OLLAMA_ORIGINS` set; Workday / Oracle job alerts may fail |
| `chrome.action.openPopup` | 127+ for every extension | guarded: the card opens the popup inside the page instead |
| `chrome.tabGroups`, `chrome.tabs.group` | 89+ / 88+ | guarded: Autopilot's tabs are simply not grouped |
| `chrome.notifications`, `chrome.alarms`, `chrome.commands` | all current versions | guarded |
| `nativeMessaging` as an optional permission, `chrome.runtime.connectNative` | all current versions | Claude Code is offered only once the permission is granted and the helper answers; claude.ai and the other connections work without it |

- **Chrome 116+:** full support.
- **Microsoft Edge:** same engine and APIs. Users can install from the Chrome Web Store; the same zip can also be published on Edge Add-ons. The Claude Code helper registers itself for Chrome and Edge. Both browsers read the same helper manifest, and each run of the setup writes only the id of the copy of Prism it came from: with Prism installed from both stores (two ids), the helper answers only the copy whose setup ran last. TODO(cli): keep the ids already in the manifest when the setup runs again.
- **Brave:** installs from the Chrome Web Store and works the same. If a local Ollama doesn't answer, check that nothing in Brave blocks `localhost`. Brave, Opera, Vivaldi and Arc may look for helper programs in their own registry folder, which the Claude Code installer does not write (not tested): if Settings → Test can't find the helper there, use claude.ai or another connection.
- **Opera:** installs from the Chrome Web Store through Opera's "Install Chrome Extensions" add-on, or publish on Opera add-ons. Opera's own shortcuts may take Alt+Shift+F / Alt+Shift+A (reassign them on the extensions shortcuts page); tab grouping and `openPopup` may be missing, and both fall back as above.
- **Vivaldi:** installs from the Chrome Web Store. Vivaldi's tab stacks are not Chrome tab groups, so Autopilot's grouping may be skipped; everything else works.
- **Arc:** installs from the Chrome Web Store; the card and popup work. Arc has no Chrome-style tab groups (grouping is skipped), and it now gets maintenance updates only.

None of these were tested here: the automated tests run in Chromium only.

### Firefox (not built)

Firefox supports Manifest V3, but the package would need a separate build:

1. **Background:** Firefox runs Manifest V3 backgrounds as event pages, not service workers: it needs `"background": { "scripts": ["background.js"], "type": "module" }`. The service-worker keep-alive pings become unnecessary. Keep a separate Firefox manifest rather than one for both browsers.
2. **Manifest additions:** `browser_specific_settings.gecko.id` and `strict_min_version` (128 or later is a reasonable floor), and the data-collection declaration that addons.mozilla.org now asks new extensions for. `minimum_chrome_version` is ignored.
3. **Site access:** in MV3, Firefox treats host permissions as something the user grants. Prism should check `permissions.contains({ origins: ['<all_urls>'] })` on start and ask for access when it is missing; until then the card can't appear.
4. **APIs to check on the target version:** `storage.session` (Firefox 115+), `declarativeNetRequest` (113+; whether it may rewrite the `Origin` header for Ollama — if not, users set `OLLAMA_ORIGINS=moz-extension://*`), the `tabGroups` API (only in recent Firefox releases), `action.openPopup` (user-gesture rules differ), `clipboardRead`.
5. **Store and testing:** package with `web-ext build` and sign through addons.mozilla.org. The Playwright suites load the extension in Chromium only, so Firefox needs `web-ext run` and a manual pass.
