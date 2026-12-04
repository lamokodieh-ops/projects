# Changelog

Notable changes to Prism. Versions follow the extension's manifest.

## 2.36.6 (2026-12-04)

Security fixes, from a review of 2.36.5.

- **Only your own clicks.** A page could press the card's buttons itself, or press Enter on them, and Prism filled the
  page with your profile and resume. Every button on the card that fills, saves, learns or asks Prism for something now
  acts only on your own click or key press. So do the answers you type in "Needs you".
- **The autofill session.** After you autofill, the next steps of an application fill themselves. Prism kept that
  session in the page's own storage, so a page could write one and get filled with no click at all. Prism now keeps it
  itself, for that tab and site, and only a fill you started or an Autopilot fill creates it. The same record decides
  when a "Thank you for applying" page is logged and its tab closed.
- **Fields you cannot see.** Autofill filled every field on the page, also transparent, off-screen and tiny ones, and
  gave your resume to a hidden upload box. It now fills only what you can see. A radio button, tick box, dropdown or
  upload box that a site hides behind its own label, drop zone or widget is still filled when that part shows.
- **Other sites' frames.** Autofill also filled frames from other sites, such as ads and chat widgets, even a 1-pixel
  one. A frame from another site now gets your details only when it is an application form of its own and at least 200
  by 150 pixels, like an embedded Greenhouse form. A frame the page hides gets nothing.
- **The popup in a frame.** A page could show Prism's popup in a frame of its own, invisible over one of its buttons,
  and one click filled the page. In a frame the popup now shows nothing unless the card opened it.
- **Autopilot's job boards.** Autopilot opens listings that need no sign-in only on known job boards. It checked whether
  the address named a board anywhere, so any site could pass with "greenhouse.io" in its address. It now checks the
  site itself, over https.
- **Prism's storage.** Prism's scripts in a web page could read and change all of Prism's storage, the API key
  included. They now get only what the background hands them. Company names you corrected on the card go through the
  background as well.
- **Smaller fixes.** The Referrals button no longer shows your school's name to the page. When automatic essays fail,
  the card says why, and Prism stops after the first time-out instead of waiting minutes for each essay.

## 2.36.5 (2026-12-01)

- **Applications that ask for a video of you.** Autopilot now leaves out postings that ask you to record a video as part
  of the application ("Please submit a one-minute video introducing yourself"), with "Asks for a video of you" in its
  list. A recorded interview later in the process (HireVue) does not count. Settings → Autopilot → "Leave out
  applications that ask for a video of you" turns this off.

## 2.36.4 (2026-12-01)

From a trading firm's program form, whose "Discipline" lists name fields rather than majors.

- **Majors over lists of fields.** "Economics / Finance" · "Computer Science / Engineering" · "Quantitative (Math,
  Statistics, Physics, CS)" · "STEM" now get the field that holds one of your majors, in the order your profile gives
  them. Such lists were left empty or got "Other", and a double major used to match whichever option looked closest.

## 2.36.3 (2026-12-01)

From the advisory and credit firms' applications filled on Dec. 1.

- **Questions only for minors.** "If you are under 18, please state your age" got your state, and "If you are under 18
  years of age, do you have working papers?" got "No". An adult now picks the list's "N/A" when it has one and otherwise
  leaves the question alone.
- **Sponsorship details.** A box asking for details ("Visa sponsorship details", "If you will require sponsorship, please
  provide details") is no longer answered with a bare "Yes".
- **Words to type.** A box that says to type "I agree" (or "I acknowledge") gets exactly those words; it got "Yes". It is
  flagged for you, since typing them agrees to the terms.
- **Preferred name.** An optional "Preferred name" box stays empty when your profile has none; it got your first name. A
  required one still gets it.
- **Fill again on Ashby.** With your resume already in the form's own Resume field, a second fill no longer puts it into
  the "Autofill from resume" box as well.

## 2.36.2 (2026-12-01)

From an advisory firm's 2028 internship application on Ashby.

- **Ashby's Yes / No questions.** Each one is a Yes button and a No button, with a hidden tick box beside them that only
  mirrors them (ticked means Yes). Prism read that tick box as a question of its own and ticked it, so every Yes / No
  question ended up Yes, including "Are you currently or have you ever been a registered representative in the
  securities industry?". The buttons alone now carry the answer.

## 2.36.1 (2026-12-01)

From a credit firm's 2028 internship application on a Greenhouse job board.

- **Every job, not just the first.** Greenhouse's Employment section puts each job in its own block (Company name,
  Title, start and end month and year, Current role) under a plain "Employment" line rather than a heading, with one
  "Add another" for the section. Prism read none of it as a work history: it filled the first block from your current
  job, sometimes with your school's dates, and never pressed "Add another". It now adds a block per job on your resume
  and fills each one with that job's company, title and dates. Education's own "Add another" is left alone, and a
  second fill adds nothing.

## 2.36.0 (2026-12-01)

From an advisory firm's tal.net application, a trading firm's iCIMS program forms and a consulting firm's Eightfold event
registration, all filled on the night of Nov. 30.

- **Lists that share a value.** tal.net gives Canada and the United States the same phone code value ("1"), so choosing
  "United States of America +1" by its value picked Canada. Prism now selects the option it chose by its place in the list.
- **Two majors.** "Subject / Major 1" and "Subject / Major 2" get one major each (both got the first).
- **Month and Year.** A graduation date drawn as two lists labelled only "Month" and "Year", under "Please enter your
  graduation date.", gets your graduation month and year. The line they share is read as their hint, and they are no longer
  taken for the School question their section is named after. A model had put December 2026 there.
- **GPA results.** "Result" over "GPA 3.5 /4 · GPA 3.6 /4 …" is your GPA, at the highest step not above it (3.86 → 3.8),
  as with plain lists of steps.
- **Questions about why.** "What factors influenced your office preference selection?" is no longer answered with "yes" or
  a list of offices.
- **Boxes only you can tick.** A box confirming that your resume and office preferences are updated in your profile is
  left for you (it was ticked). Plain certifications are ticked as before.
- **Search boxes.** A dropdown's own "— Type to Search —" box (iCIMS) is no longer listed as a question that needs you.
- **What a model may answer.** The remaining questions handed to Claude never include a middle name, initials, a suffix,
  a nickname, a preferred name or pronouns your profile leaves empty (a model put "LA" in a Middle name box), nor a tick
  box that confirms something. Its instructions now also say: no "yes" to a question about why, graduation dates and GPA
  only from your profile, and how you heard about the firm only from your profile.
- **Greenhouse's School search.** On two forms Prism typed "Harvard University", "Harvard College" and "Harvard" into a
  School list whose menu had just been closed by the click meant to open it, so the site never searched and the school
  was left for you. Prism now opens a closed menu before typing, and types again once it opens when the search was typed
  into a closed one. A test page reproduces the widget (test/school_toggle.html).

## 2.35.0 (2026-11-30)

From a consulting firm's recruits portal (Avature) and a trading firm's program form (Greenhouse), filled on the same night.

- **Recruits portals.** Prism now reads the instructions a section gives under its heading and the line under each
  question. "Grade" and "Current grade" in number boxes get your GPA (one got "Sophomore"), "Scale" gets its scale, an
  education entry's "Start date" gets when you started (it got your internship availability), and "Available to start
  date" in a section that asks when you would join full time gets the month after you graduate.
- **Lists that arrive late.** A country list fetched after the page, and a state list that loads once the country is
  chosen, are waited for (both were left empty). A `<select multiple>` that wants several answers gets all of them.
- **Hidden questions.** Upload boxes the form's own rules hide (a transcript box for another region) are left alone,
  and the resume never goes into an "Additional document" box.
- **New answers.** "Are you currently in school…?" (Yes for a student), "I have acquired professional work experience"
  (No with internships and student jobs only), "I prefer to share my test scores", "Test name" / "Test score" (your SAT
  or ACT total), "…which office(s) you will need work authorization assistance" (all you chose, when you need
  sponsorship), "…first-choice office in the United States or Canada?", an accepted offer for a later summer (No), the
  details under an accepted offer's Yes (the offer, not your current employer), "We will only consider you for one
  program at a time" (in process when your tracker has an application there), and "…your upcoming plans or recruiting
  timelines" (the offer you accepted, in one line, instead of an AI letter).
- **Fixes.** A phone box whose line shows "(+) [Country code] – [area/city code]" gets the number in that form (it got
  "United States (+1)"); "Secondary email" no longer repeats your first address; "Additional language" is never English;
  an office's "(%)" share never gets an office or "yes"; "…programs and scholarships you have applied to and their
  status" is no longer filled with your honors; "Please specify" boxes are never AI essays; a title that says "Tech" picks
  the Tech resume.
- A radio group named only by a title ("Programs Overview") is asked by the last line of its description.

## 2.34.0 (2026-11-30)

- **SAT and ACT.** Two new profile fields (Settings → Education). "What was your SAT score?" gets your SAT total and
  an ACT question never gets an SAT score; "SAT/ACT score" in one box names the test; a list of score ranges gets the
  range yours is in; a section score or a percentile is left for you. A resume's "SAT: 1520 … ACT: 34" fills both.
- **Certifications and interests.** "Certifications", "Licenses & certifications" and "Hobbies and interests" are
  filled from your profile (the mode's new Interests field takes a resume's Interests line). A big box with one of
  these labels is no longer handed to a model as an essay.
- "Activities", "Activities and societies" and "Clubs" get your student organizations.

## 2.33.1 (2026-11-30)

Checked against the live markup of the same forms, and one more sign-up form.

- **A site's "Autofill from resume" box is left alone** when the form has its own resume question (Ashby). The resume
  goes to that question only, so the site's parser no longer writes its guesses over the form after Prism is done.
- An upload box that takes PDFs is not a resume box when it asks for a video, a recording, a writing sample, a
  certificate or an ID.
- "What types of updates would you like to receive?" on a talent community's sign-up: openings, student programs and
  events are ticked; blog posts and company news are not. Programs for a group (DEI, women, first-generation) are
  ticked only when your own profile says you are in it.
- "…the type of degree you plan to pursue" is not your current degree.
- The test fixtures for Ashby's tick-box and radio questions now use its real markup (the question's title is a
  label inside the fieldset).

## 2.33.0 (2026-11-30)

From three forms filled that day: a boutique bank on Ashby, a trading firm's program on Greenhouse, and a hedge fund's
own form.

- **Honors and awards.** A new profile field (Settings → Activities & certifications, one per line; a resume's
  "Honors & Awards" section fills it). "Honors and awards", "Please list any scholarships or awards you have
  received" and the like get your list; a model is never asked to write one.
- **A work history laid out flat.** "Industry 1 · Employer Name · Employment Type · Industry 2 · Employer Name · …":
  the second employer box gets your second job (both used to get your current employer), and "Employment Type" says
  what that job's title says.
- "What is your expected date of graduation?" over terms and years takes the term your graduation is in.
- "Degree type (i.e., BA, BS, MA, MS, PhD)" gets the short form, written the way the question writes it. A
  description placed under a question is read even when the box is not pointed at it.
- "What prompted you to apply?" over a list of sources is the "how did you hear" question; "If referral, who referred
  you?" under it is no longer listed as a question for you unless Referral was chosen.
- "Do you have any employment / internship experience?" is answered from your work history.
- Tick-box groups: one answer goes to the box a list of the same choices would take ("LinkedIn" is "LinkedIn Job
  Posting" before it is "Other"); a box with an empty label in front of its real one is read by the real one.
- "Which department are you most interested in?" takes the one the posting's title names, also when the choices are
  only known once the list is open.
- A program called LINK is not a web link: its session list no longer gets your website.
- **Applications that ban AI.** Where a posting says the application must be completed without AI, no model is asked
  about any of its questions (until now only essays and cover letters were held back).
- The card's element carries the running version (`data-prism`), for bug reports.

## 2.32.0 (2026-11-28)

First public source release.

- **Phones.** On narrow touch screens the card opens as a sheet along the bottom edge and starts as a small tab, so
  the form is not covered. The keyboard shortcut is hidden where there is no keyboard. The popup uses the whole
  screen in a phone browser.
- **Other browsers (experimental).** `tools/targets.mjs` writes a Firefox package (desktop and Android) and the folder
  Apple's Safari packager takes. Autopilot no longer assumes it can open a new window.
- **A clean source tree.** `tools/publish.mjs` writes a copy of the project with nothing personal in it and checks the
  result. The tests run against a made-up applicant (`test/fixtures/seed.json`).
- **Tests anywhere.** Playwright is found in the project's `node_modules`; nothing depends on one machine's paths.
- Fixed: `APCover.render` threw when it was called without a role.

## 2.31.5

- Graduation-term lists ("Spring/Summer 2029 · Fall 2029") get the term that holds your graduation month.
- GPA range lists with a gap between ranges ("3.3-3.6 · 3.7-4.0") use your GPA rounded to the list's precision.
- "How did you hear about us?" with none of your sources listed: "Other" is chosen and its box gets your source.
- "If yes, please elaborate" boxes are left for you instead of being drafted by a model.
- Visa follow-up questions (home residency requirement, treaty visas) are answered from your visa type.
- The card says when a newer version is installed but not running yet.

## 2.31.0 to 2.31.4

- Plans for the coming summer, return offers and other hiring processes on forms for the following year.
- Insight and discovery program forms: areas of interest, office preferences, class-year lists.
- Server-searched school lists wait for the right page of results.

## 2.30

- Essays in your voice: a writing guide built from your own samples, a fact check against your profile and resume,
  and a check for the habits of machine writing.
- Claude without an API key: the Claude Code helper and the claude.ai hand-off.
- Layouts for small, short and zoomed screens; high-contrast and forced-colors modes.
- The store package: `tools/build.mjs`, the privacy policy and the security notes.

## 2.24 to 2.29

- Work authorization and sponsorship answers for opposite wordings, written-out options and other countries.
- Automatic essays with a local model, review inside the card, the fill-again idempotency sweep.
- Faster fills: uploads, autocompletes and settle times.

## 2.10 to 2.23

- The glass interface and its plain-JS ports of React Bits components.
- Widget coverage: Ant Design, Fluent UI, Mantine, React Aria, Angular Material, Element Plus, Vuetify, Shoelace, UI5,
  masked inputs, upload widgets, one-question-per-screen forms.
- Resume import in every common format, the resume parser and its test corpus.
- Application deadlines, job alerts for watched company boards (Greenhouse, Lever, Workday, Oracle and plain careers
  pages), university and degree filling.

## Before 2.10

The first versions, under the name ApplyPilot: the profile, the field rules, the question bank, learned answers, the
tracker, the Memory, resume tailoring and cover letters.
