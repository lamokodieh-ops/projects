# Prism

**Autofill for job applications and any other form, from a profile that never leaves your browser.**

Prism is a Chrome extension (Manifest V3, no build step, no framework). It reads the form in front of you, fills what it
knows from your profile, tells you what is left, and can draft essay answers in your own voice. It never presses Submit.

![The Prism card on an application form after Autofill](docs/store/1-card.png)

*A made-up applicant on a made-up company's form. More pictures: [review and essays](docs/store/2-review.png),
[connecting a model](docs/store/3-claude.png), [the tracker](docs/store/4-tracker.png).*

## What it does

- **Fills whole applications.** Around 70 profile rules (name, contact, education, dates, links, work authorization,
  uploads) plus a bank of 120+ standard questions taken from real application forms: sponsorship, availability,
  relocation, graduation term, GPA ranges, "how did you hear about us", voluntary self-identification and more.
- **Works with real form widgets**, not only plain inputs: React Select, MUI, Ant Design, Fluent UI, Mantine, React
  Aria, Angular Material, Element Plus, Vuetify, Shoelace, UI5, masked inputs, date pickers, drag-and-drop uploads,
  forms inside iframes, and one-question-per-screen forms.
- **Knows the common application systems**: Greenhouse, Lever, Ashby, Workday, iCIMS, Taleo, SuccessFactors, Oracle,
  tal.net, SmartRecruiters, Workable, Eightfold and others, plus Google Forms, Microsoft Forms, Typeform and Jotform.
- **Learns.** An answer you type once is offered the next time the same question comes up.
- **Leaves the right things to you.** Passwords, government IDs, birth dates and card numbers are never filled.
  Questions only you can answer are listed in the card, with the reason.
- **Drafts essays and cover letters** with the AI model you connect (see below), checked against your resume so a
  draft cannot contain facts you never wrote. A draft with a placeholder in it is never put on the page. When an
  application says its answers must be written without AI, Prism writes nothing and tells you so.
- **Reads your resume** (PDF, Word, OpenDocument, RTF, Markdown, text) into a profile, scores it against a posting's
  keywords, and keeps a Tech and a Finance version side by side.
- **Tracks applications**: a board of saved and submitted applications, deadlines read from postings, reminders, and
  alerts for new jobs on the company boards you watch.

Two profiles ("Tech" and "Finance") exist because the author applies to both; the mode decides which resume, major
wording and target roles are used.

## Install

Prism is not on the Chrome Web Store yet. To run it from source:

1. Download or clone this repository.
2. Open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked** and pick the folder.
3. The settings page opens. Import your resume, check the profile it made, and you are ready.

To make the store package (an empty profile, only the files the extension uses):

```
node tools/build.mjs          # → dist/prism-<version>/ and dist/prism-<version>.zip
```

## Connecting an AI model (optional)

Autofill needs no AI and no account. Essays, cover letters and resume tailoring use whichever of these you set up in
Settings → Claude connection:

| Connection | What happens |
| --- | --- |
| Claude API key | Requests go from your browser straight to `api.anthropic.com`. |
| Claude Code on your computer | A small helper (`bridge/`) runs Claude Code with every tool switched off and passes text in and out. |
| claude.ai | Prism opens claude.ai with the prompt in the message box. You press Send yourself; Prism reads the reply. |
| A local model (Ollama) | Requests stay on your computer. |

## Privacy and safety

- Your profile, resumes, learned answers and any API key are stored in `chrome.storage.local` in your browser. There
  is no server and no analytics.
- Your profile is sent nowhere unless you connect a model, and then only to that model. Job alerts fetch public
  listings from the company boards you choose to watch; nothing about you goes with those requests.
- Prism never submits a form, never presses Next, and never signs in for you.
- Read `docs/PRIVACY.md` for the full policy and `docs/SECURITY.md` for the threat model. To report a vulnerability,
  see `SECURITY.md`.

Check every answer before you submit. Autofill is a first draft of a form, and you are the one who signs it.

## Phones and other browsers

Prism is developed and tested in Chromium on desktop (Chrome, Edge, Brave and the like). The interface fits a phone
screen: on narrow touch screens the card opens as a sheet along the bottom edge and starts as a small tab, and the
popup, settings and tracker lay out for 360 to 430 px wide screens.

| Browser | Status |
| --- | --- |
| Chrome, Edge, Brave on desktop | Supported. Every test runs here. |
| Chrome on Android phones | Not possible: Chrome for Android does not run extensions. |
| Firefox on desktop and Android | Experimental. `node tools/targets.mjs` writes a Firefox package; it has not been run on a device yet. |
| Safari on iPhone, iPad and Mac | Experimental. `node tools/targets.mjs` writes the folder Apple's packager takes; it has not been built or run yet. |

`docs/browsers.md` has the steps for each, and what a phone browser lacks (tab groups, keyboard shortcuts,
notifications in Safari, the Claude Code helper).

## How it decides what to put in a field

1. **Profile rules** (`lib/mapper.js`): what the field is, from its label, name, type and surroundings.
2. **Learned answers**: what you typed for this question before.
3. **Standard answers** (`data/standardAnswers.js`): the question bank. Every default can be changed or switched off in
   Settings. `docs/question-bank.md` lists them.
4. **Essay questions** are never filled from rules. They go to "Review & essays".
5. With an API connection, the model maps whatever is still unknown, and you confirm it.

## Project layout

```
manifest.json            the extension's manifest (MV3)
background.js            service worker: storage, AI clients, job boards, alerts, Autopilot queue
content.js               reads and fills the page: fields, widgets, uploads, undo
panel.js                 the on-page card
lib/                     mapper (field rules), answers (AI output checks), prompts, resume parsing, eligibility, memory
data/standardAnswers.js  the question bank
data/seed.json           the bundled starting profile (empty)
popup/ options/ tracker/ the popup, the settings page, the application tracker
ui/                      the glass design system and small UI effects
bridge/                  the Claude Code helper (Windows, macOS, Linux)
vendor/                  pdf.js
tools/                   build.mjs (store package), targets.mjs (Firefox, Safari), publish.mjs (clean source tree)
test/                    unit tests and Playwright suites, with form fixtures and a resume corpus
docs/                    privacy policy, security notes, question bank, protocols
```

## Development

There is nothing to compile. Edit a file, press the reload arrow on `chrome://extensions`, reload the page.

```
npm install                       # Playwright, for the browser suites
npm test                          # unit tests (seconds)
npm run test:browser              # the Playwright suites against local fixtures (about 20 minutes)
node test/all.mjs --only card     # one suite
```

The tests fill fixtures that reproduce real-world form patterns. They run against a made-up applicant
(`test/fixtures/seed.json`); the extension itself ships with an empty profile. `CONTRIBUTING.md` says how to add a
rule, a standard answer or a fixture.

## Responsible use

Prism fills forms with your own true answers. It does not create accounts, solve CAPTCHAs, submit applications or
write anything where an employer asks for work done without AI. Please keep it that way in forks.

## License

MIT for Prism's own code: see `LICENSE`. Third-party code keeps its own license: pdf.js (Apache-2.0), the React Bits
ports in `ui/` (MIT + Commons Clause), and the component libraries bundled for tests. Details in
`THIRD_PARTY_NOTICES.md`.
