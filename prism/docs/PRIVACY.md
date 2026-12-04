# Prism privacy policy

*Last updated: November 28, 2026. Applies to Prism version 2.30 and later, whether it is run from source or installed from a store.*

Prism is a browser extension that fills in forms and job applications from a profile you create, scores your resume against job postings, keeps a tracker of your applications and helps you write essays and cover letters with an AI model you choose.

**The short version:** everything Prism knows about you is stored in your own browser. Prism has no server and no account, and it does not collect analytics, track you or show ads. Your information leaves your computer only when you use a feature that needs another service (an AI model you set up, claude.ai or Claude Code with your own Claude login, a LinkedIn search you start), and then it goes straight from your browser, or from Claude Code on your computer, to that service. Prism also downloads public job listings and checks the job boards you watch; those requests carry nothing about you.

## What Prism stores, and where

Prism keeps its data in your browser's extension storage (`chrome.storage.local`), in this browser profile only. It is not synced to other devices and Prism's developer never receives it. What is stored:

- **Your profile:** what you enter in Settings or Prism reads from your resume — name, contact details, address, links, education, work authorization, work history, skills and the answers you choose for common application questions. Optional self-identification answers (gender, ethnicity, veteran and disability status) are stored only if you fill them in.
- **Your files:** the resumes (one for each mode) and transcript you upload, kept as file data inside the extension storage.
- **Writing samples** you paste in, so drafts can sound like you.
- **Learned answers:** on a page where you ran Autofill, Prism remembers the answers you type or pick yourself, so it can fill them next time (Settings → *Learn from what I type into forms* turns this off). Prism never fills or remembers passwords, Social Security or national ID numbers, passport numbers, dates of birth, or card and bank account numbers, and it skips file uploads.
- **Your application tracker,** saved jobs, deadlines and notes; job alerts you set up and the postings found on them; the internship list cache.
- **Memory:** the essays, letters and answers written for your applications (by you or by the AI), so Prism can reuse them. Cover letters written for one job are deleted after 24 hours.
- **Settings,** including an AI API key if you add one. The key is stored in the same local extension storage, is never included in backups, and is only ever sent to the AI service it belongs to.
- **Temporary data** for open tabs (the last fill report and draft answers), kept in `chrome.storage.session`, which the browser clears when it closes. The same goes for the claude.ai tasks Prism is waiting on: the prompt (until you have sent it), which tab it is in, its state and Claude's reply once it is back. A finished task is removed after 24 hours, or sooner when you start a new one for the same question.

## What Prism reads on web pages

To find forms, Prism's scripts run on the web pages you visit (`http` and `https` pages). On a page with a form, they read the form's fields and labels and, on a job posting, the job title, company and description, so it can fill the form, show its card and score your resume. This happens inside your browser. Page content is not sent anywhere unless you use an AI feature for that job (see below).

Prism fills a form only when you press Autofill (on its card, in the toolbar popup or with the keyboard shortcut), on the next steps of an application you started filling that way, or in the tabs Autopilot opens (Autopilot is off until you turn it on). It never presses Submit for you. What it fills in goes into the page just like what you type yourself: the site receives it when you submit, and some application sites save drafts as you go.

### On claude.ai

Prism has one more small script that loads only on claude.ai pages (`claudeai.js`, top frame only). It first asks Prism whether that tab holds a task you started from Prism (for example "Write in claude.ai" on an essay). If it doesn't, the script stops right there: it reads nothing and watches nothing. If it does:

- When the prompt was too long to travel in the claude.ai link, the script puts it in the message box of the new chat for you. It never presses Send or Enter, and it never types anything after you have sent.
- You read the prompt and press Send yourself. The script waits for that message, then reads Claude's reply to it, as plain text, once the reply has finished. It also reads the notices on that page that say you need to sign in, have reached a usage limit or that the reply failed, so Prism can tell you what happened.
- It hands the reply only to Prism in your browser, which puts it where you asked for it (the essay box, the answers of a batch, a cover letter, or the profile in Settings) and brings you back to the tab you came from.
- Then it stops. It never reads the sidebar, your chat history, other chats or your account details, and it only reads a reply in the new chat it opened. It also stops when you open another chat, leave claude.ai in that tab or close it, and the task ends if nothing is sent within 15 minutes or no reply has finished 10 minutes after you sent.

## When Prism connects to other services

Prism talks to the services below, and only to these. Each request goes directly from your browser to the service named (for Claude Code, from Claude Code on your computer); Prism has no server in between.

### AI models (only if you set one up)

- **Anthropic Claude API** (`api.anthropic.com`), if you add a Claude API key in Settings. Prism sends what the task needs: for essays, cover letters, outreach notes, interview prep and resume tailoring, the question or task, the job posting, your profile and resume, your writing samples and relevant past answers; for reading a resume, the resume file or its text; for form questions its rules could not answer, those questions and a summary of your profile. With a key set (or with Claude Code chosen, below), Prism also does some of this on its own after you press Autofill: it asks about the questions its rules could not answer (Settings → *Ask Claude about fields the rules can't match* turns this off) and, on a page that asks for a cover letter, writes one for that job. Anthropic handles this data under its own terms and privacy policy.
- **Vercel AI Gateway** (`ai-gateway.vercel.sh`), if the key you add is a Vercel AI Gateway key (it starts with `vck_`). The same requests go to Vercel, which passes them on to the model picked in Settings. Attached files are not sent through the gateway.
- **Ollama on your own computer** (by default `http://localhost:11434`, or the address you enter in Settings). Prism checks from time to time whether Ollama is running there and, if it is, uses it for drafts and for automatic tasks such as writing essay answers after a fill (Settings → Claude connection has a switch for that). With the default address these requests never leave your computer.
- **claude.ai** (no API key needed; Prism's default). When you choose to write something in claude.ai, Prism opens a claude.ai tab with the prompt ready in the message box, using claude.ai's own link for a new chat with a prompt (`claude.ai/new?q=…`). Because the prompt is part of that link, claude.ai receives it when the tab opens. A prompt too long for the link (over 12,000 characters) opens an empty chat instead: it is on your clipboard, and Prism's claude.ai script places it in the message box. The prompt holds what the task needs, as for the API above. Nothing is sent as a message until you press Send yourself: Prism never sends messages in claude.ai. Claude's reply then comes back into Prism as described under *On claude.ai*. What you send goes to Anthropic through your own claude.ai account, under that account's terms and privacy policy, and the chat stays in your claude.ai history like any other.
- **Claude Code on your computer** (no API key needed; optional). If you choose *Claude Code on this computer* in Settings → Claude connection, Prism asks Chrome for one extra permission, "Communicate with cooperating native applications" (`nativeMessaging`), and talks to a small helper program you install from that page (`com.prism.claude`, installed for your Windows user only, in `%LOCALAPPDATA%\Prism\bridge`).
  - *What the helper runs:* Claude Code, Anthropic's command-line tool, in print mode (`claude -p`), with the prompt Prism sends, and it returns the text of the answer. Every tool is turned off (no commands, no file access, no web access), with no MCP servers, no user or project settings, no memory files, no saved session and a single turn, in a new empty temporary folder that is deleted before the answer comes back.
  - *Whose account:* your own Claude login. The helper removes any Anthropic API key from Claude Code's environment, so the runs use your Claude plan and count toward its usage limits. Claude Code sends the prompt to Anthropic under your account's terms and privacy policy.
  - *What is sent:* what the task needs, as for the API above. With Claude Code chosen, Prism also does the same automatic tasks after Autofill. Settings' *Test* checks that Claude Code is installed and signed in, then sends one tiny request ("Reply with the single word OK.").
  - *What the helper keeps:* nothing. It writes no logs and keeps no copy of the prompt or the answer, and it answers only Prism: Chrome starts it only for the extension it was installed for, and the helper checks the caller again. To remove it, run `uninstall.cmd` in that folder.

Prism only uses an AI service you have set up or chosen, and only for the tasks it runs for you. With no key, no Ollama and no Claude Code helper, nothing is sent to any AI service unless you send it yourself in claude.ai.

### Job listings

- **The public SimplifyJobs internship list** (`raw.githubusercontent.com`), downloaded when you open Job matches, when you refresh it, every 12 hours while job alerts are on (the dashboard's Job alerts tab turns them off), and when Autopilot looks for postings. This is a plain download of a public file; nothing about you is sent.
- **Job boards and careers pages you choose to watch** (job alerts): Prism checks them every few hours (6 by default) for new postings. Depending on the site this is the board's public job API — Greenhouse (`boards-api.greenhouse.io`), Lever (`api.lever.co`), Ashby (`api.ashbyhq.com`), SmartRecruiters (`api.smartrecruiters.com`), Workday (`*.myworkdayjobs.com`, `*.myworkdaysite.com`), Oracle Recruiting (`*.oraclecloud.com`) — or the careers page itself. The starter packs in Job alerts add a list of such boards when you click them. Prism sends only the search words "summer", "intern" and "insight" to Workday and Oracle sites, and no cookies or information about you to any of them beyond what every web request carries (such as your IP address).
- **The posting behind an application you are writing for.** When an essay, cover letter or outreach note is written for an application page that does not show the job description (Lever's /apply page, a Workday step), Prism reads that one posting from the same public job APIs (Greenhouse, Lever, Ashby, Workday, Oracle Recruiting), without cookies, so the writing can refer to the job. It is read once per page, and never from any other site.
- **Job postings Autopilot reads.** Autopilot is off until you turn it on. When it is on, it reads each posting it considers (from the same public job APIs, or the posting's page) to check that you are eligible, and opens the applications it prepares as tabs in your browser for you to review and submit.

### Pages Prism opens for you

- **LinkedIn** (`www.linkedin.com`): the Referrals button opens a LinkedIn people search for the company (and your school, if it is in your profile) in a new tab.
- Job postings and applications you open from the tracker, Job matches or job alerts.

These open as normal tabs; what you do there is between you and that site.

### What Prism never does

- No analytics, telemetry, crash reporting, advertising or tracking of any kind.
- No selling, renting or sharing of your data, and no use of it for anything other than the features above.
- No account, no login and no Prism server: there is nowhere for your data to go except the services you use through it.

Prism adjusts one request header for its own requests only (using Chrome's `declarativeNetRequest`): it sets the `Origin` header on requests to your Ollama address so a standard Ollama install accepts them, and removes it on requests to Workday and Oracle job APIs, which reject requests from extensions otherwise. It does not change requests made by web pages.

## Notifications

Prism shows browser notifications for application deadlines, new postings on your job alerts, new internships that match your Job matches filters and applications Autopilot has prepared. The dashboard's Job alerts tab has switches for the alert and deadline notifications, and Chrome's own settings can block them all. They are created on your computer; nothing is sent to show them.

## Exporting and deleting your data

- **Export:** Settings → *Export everything (JSON)* saves your profile, resumes, samples, learned answers, settings (without the API key), tracker, memory, AI documents and job alerts to a file. The dashboard can also export your applications as a CSV file and your memory as JSON.
- **Delete some of it:** remove any application, document, memory, sample, learned answer or job alert where it is listed, or empty any profile field.
- **Delete everything:** Settings → *Clear all data* deletes everything Prism stored in this browser. Removing the extension from Chrome also deletes all of its data.

Data you sent to an AI service, to claude.ai or through Claude Code is kept by Anthropic or that service under its own policy; delete it there. The chats Prism opened in claude.ai are in your claude.ai history like any other chat. The Claude Code helper keeps nothing; `uninstall.cmd` in `%LOCALAPPDATA%\Prism\bridge` removes it. Removing Prism from Chrome does not remove the helper, but no other extension can use it.

## Children

Prism is meant for students and job seekers who can apply for jobs, and is not directed at children under 13.

## Changes

If this policy changes, the new version will be published at this address with a new date, and the change will be noted in the extension's release notes.

## Contact

Questions or requests: open an issue on the project's GitHub repository. For a security problem, use the private report described in `SECURITY.md` instead.
