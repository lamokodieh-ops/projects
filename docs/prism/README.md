# Prism demo

This page runs Prism's real page script on a made-up job application. Press **Fill this form** and Prism fills it from a
made-up applicant's profile, the same way the extension does in Chrome.

- `prism/` holds unchanged copies of the scripts the extension puts on every page: `content.js` and the libraries it
  needs (`lib/util.js`, `lib/mapper.js`, `lib/docx.js`, `lib/keywords.js`, `lib/brain.js`, `data/standardAnswers.js`,
  `data/coverLetters.js`).
- `shim.js` stands in for the few Chrome extension APIs that script touches. Storage lives in memory, and nothing is
  sent anywhere.
- `profile.js` is Prism's made-up test profile (`prism/test/fixtures/seed.json` in the repo).
- `demo.js` is the card on the right. It hands Prism the profile the way the extension's popup does
  (`window.__applyPilot.scanAndFill`), then lists what was filled and what was left.
- Kestrelwick Robotics is a made-up company, and its job is made up too. The page says so in three places: the note at the
  top, a tag beside the company name, and a line under the job. Keep any company on this page made up, so the demo can't
  be mistaken for a real company's application. The layout started from Prism's store fixture
  (`prism/docs/store/fixtures/apply.html`).

Essay questions are left empty here. In Chrome, Prism drafts them with Claude or a model on your own computer.

## Update the copy

After Prism's code changes, run this from the repo root:

```bash
cp prism/lib/{util,mapper,docx,keywords,brain}.js docs/prism/prism/lib/
cp prism/data/{standardAnswers,coverLetters}.js docs/prism/prism/data/
cp prism/content.js prism/LICENSE docs/prism/prism/
node -e "const s=require('./prism/test/fixtures/seed.json');require('fs').writeFileSync('docs/prism/profile.js','// The made-up applicant the demo fills from: a copy of Prism\'s test profile (prism/test/fixtures/seed.json).\nwindow.PRISM_DEMO_SEED = '+JSON.stringify(s)+';\n')"
```

Then open the page, press Fill, and check that it still fills.
