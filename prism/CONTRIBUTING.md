# Contributing

Thanks for looking. Prism has no build step: the folder you clone is the extension.

## Run it

1. `chrome://extensions` → Developer mode → Load unpacked → this folder.
2. Edit a file, press the reload arrow on the extension, reload the page you are testing on.

## Test it

```
npm install            # once: Playwright for the browser suites
npm test               # unit tests, a few seconds
npm run test:browser   # every Playwright suite against local fixtures, about 20 minutes
node test/all.mjs --only card,labels   # just these suites
```

The suites fill fixtures in `test/` and compare what landed in each field. They run against a made-up applicant
(`test/fixtures/seed.json`), loaded into a temporary copy of the extension (`test/ext.mjs`). `data/seed.json`, the
profile the extension ships with, stays empty.

## Where things go

| You want to | Look at |
| --- | --- |
| Recognise a new kind of field | `lib/mapper.js` (RULES), with a case in `test/unit/` |
| Answer a standard question | `data/standardAnswers.js` (BANK), with a case in `test/unit/questions.test.js` |
| Handle a form widget | `content.js`, with a fixture in `test/` and a check in a suite |
| Change what the card shows | `panel.js` |
| Change AI prompts or the checks on AI output | `lib/prompts.js`, `lib/answers.js` |

## Ground rules

- A wrong answer is worse than an empty field. When a rule is not sure, it leaves the question for the person and
  says why.
- Prism never submits a form, never presses Next, never signs in, and never fills passwords, government IDs or card
  numbers.
- Prism does not write answers where an application asks for writing without AI. Please do not add a way around that.
- Test data is made up: no real names, e-mail addresses, phone numbers or resumes. Use `example.com` addresses and
  555 phone numbers.
- No file or folder in the extension may start with `_` (Chrome refuses to load it).
- Every fix comes with a test that fails without it.

## Before you open a pull request

`npm test` passes, the suites you touched pass, and `node tools/build.mjs` still builds the package.
