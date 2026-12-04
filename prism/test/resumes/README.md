# Resume / CV test corpus

Every person, company, school, phone number and address here is fictional (example.com / example.org / example.edu
addresses, 555-01xx and Ofcom drama numbers, Microsoft's sample company names, made-up universities).

`tools/make_resume_corpus.py` writes each resume once as a Word document (or a web page, LaTeX, Markdown or text) in a
layout people really use, then saves it in the formats people upload — PDF, .docx, .doc (Word 97), .odt, .rtf, .txt —
plus an image-only "scanned" PDF. `expected.json` lists, per resume, what the profile should read (see
`test/unit/resumecheck.mjs` for the notation) and what must never be read (date of birth, gender, nationality …).

Batches 2 and 3 (14–24) were written before the parser had seen them, to measure how well it generalises.

- `node test/unit/resumes.test.mjs` — every file Node can read (all but PDF)
- `node test/resumes.mjs` — every file, read in Chromium exactly as the Settings page reads it

`edge/` holds files that go wrong in real life, each with what must happen in `edge/edge.json`: an empty file, a
truncated .docx, random bytes named .pdf, a PDF named .docx and the reverse, an upper-case extension, a password-protected
PDF and one that forbids copying, a resume pasted into Word as one picture, Word files from other generators (another
namespace prefix, none at all, the main part named document2.xml), a UTF-16 text file, a Spanish CV, a 30-page CV, and
files that are not resumes (an Excel workbook, an Apple Pages file, a phone photo). `python3 tools/make_resume_corpus.py
edge` rebuilds them (`edge-more` adds only the last group).
