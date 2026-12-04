// Every resume in test/resumes/ that Node can read (Word, OpenDocument, RTF, old .doc, text, Markdown) → text → profile
// fields, compared with expected.json. PDFs need the browser build of pdf.js: test/resumes.mjs covers them.
// Run: node test/unit/resumes.test.mjs [name-filter] [-v]
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { checkResume } from './resumecheck.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const require = createRequire(import.meta.url);
globalThis.window = globalThis;
require(path.join(root, 'lib/util.js'));
require(path.join(root, 'lib/resumeParse.js'));
const { readResumeFile } = await import(path.join(root, 'lib/resumeFile.js'));

const dir = path.join(root, 'test', 'resumes');
const expected = JSON.parse(fs.readFileSync(path.join(dir, 'expected.json'), 'utf8'));
const filter = process.argv.slice(2).find(a => !a.startsWith('-'));
const verbose = process.argv.includes('-v');
let files = 0, failed = 0;
for (const [key, spec] of Object.entries(expected)) {
  for (const f of spec.files) {
    if (/\.pdf$/i.test(f)) continue;
    if (filter && !f.includes(filter)) continue;
    files++;
    const r = await readResumeFile({ name: f, bytes: fs.readFileSync(path.join(dir, f)) });
    const parsed = r.error ? {} : globalThis.APResume.parse(r.text);
    const fails = r.error ? [`read error: ${r.error}`] : checkResume(parsed, spec.expect, spec.forbid, r.text, r);
    if (fails.length) failed++;
    console.log(fails.length ? '  ✗' : '  ✓', f, fails.length ? '' : `(${r.kind})`);
    for (const x of fails) console.log('      ', x);
    if (verbose) console.log(JSON.stringify(parsed, null, 1).slice(0, 4000));
  }
}
// odds and ends the corpus doesn't show
const R = globalThis.APResume;
const extra = [
  ['letter-spaced heading', R.sectionsOf('Jane Doe\nE X P E R I E N C E\nAnalyst, Contoso   Jan 2024 – Present').some(s => s.type === 'experience')],
  ['"W O R K  E X P E R I E N C E"', R.sectionsOf('Jane Doe\nW O R K  E X P E R I E N C E\nx').some(s => s.type === 'experience')],
  ['Font Awesome icons are dropped', !/[-]/.test(R.tidy(' jane@example.com  555-0100'))],
  ['Symbol-font bullet becomes "• "', R.tidy(' Built things') === '• Built things'],
  ['"fi" ligature', R.tidy('Efﬁcient') === 'Efficient'],
  ['Toronto, ON → Ontario, Canada', (R.asLocation('Toronto, ON M5V 2T6') || {}).country === 'Canada'],
  ['A.B. in Economics → Bachelor of Arts', (R.degreeOf('A.B. in Economics') || {}).degree === 'Bachelor of Arts'],
  ['"Cambridge, MA" is not a Master of Arts', !R.degreeOf('Harvard University, Cambridge, MA')],
  ['Dr. … , Ph.D. name', JSON.stringify(R.nameFrom('Dr. Elena Vasquez-Morales, Ph.D.')) === JSON.stringify({ firstName: 'Elena', middleName: '', lastName: 'Vasquez-Morales', preferredName: '' })],
  ['particles stay with the last name', (R.nameFrom('Maria de la Cruz') || {}).lastName === 'de la Cruz'],
  ['nickname → preferred name', (R.nameFrom('Robert "Bob" Alvarez') || {}).preferredName === 'Bob'],
  ['MCDONALD → McDonald', (R.nameFrom('JAMIE MCDONALD') || {}).lastName === 'McDonald'],
  ['referee phone not taken', R.parse('Jane Doe\njane@example.com\nEXPERIENCE\nAnalyst, Contoso   2024 – Present\nREFERENCES\nJohn Roe\nTel: +44 7700 900999').phone == null],
  ['date of birth is not a phone', R.parse('Jane Doe\nPERSONAL DETAILS\nDate of Birth: 12/03/2001\nPhone: 0244 555 012').phone === '0244 555 012']
];
// resumes pasted as text, and layouts students use (fictional people)
const P1 = R.parse(`JORDAN A. DE LA CRUZ
Cambridge, MA 02138 | (857) 555-0199 | jdelacruz@college.example.edu
EDUCATION
Harvard College                                                                 Cambridge, MA
A.B. in Economics, Secondary in Computer Science                       Expected May 2027
Cumulative GPA: 3.78/4.0; Major GPA: 3.91
EXPERIENCE
Goldman Sachs                                                                    New York, NY
Summer Analyst, Global Banking & Markets                                Summer 2025
• Built models
SKILLS
Languages: Python, Java; Frameworks: React, Node.js`);
const g = (P1.experiences || [])[0] || {};
const P2 = R.parse('Wei Zhang\n+44 7700 900123 · wei.zhang@example.co.uk · London, United Kingdom\nExperience\nData Intern | Monzo | London | 2023-06 – 2023-08\n- Did things');
const P3 = R.parse('Sam Rivera\nsam.rivera@example.com | 555-123-4567 | Austin, Texas\nEDUCATION\nUniversity of Texas at Austin, B.S. Computer Science, Class of 2026, GPA 3.6\nAnticipated Graduation: 05/2026\nWORK\nTeaching Assistant, UT Austin, Fall 2024 – Spring 2025');
const P4 = R.parse('Camille Dubois\n+33 6 12 34 56 78 | camille.dubois@example.fr | Paris, France\nFORMATION\nHEC Paris — Master in Management (Grande École)    Sept. 2023 – Juin 2026');
const P5 = R.parse('Alex Kim\nalex.kim@example.com | Boston, MA\nEDUCATION\nNortheastern University, Boston, MA   Sep 2022 – May 2026\nBachelor of Science in Computer Science\nLondon School of Economics — General Course (Study Abroad)   Sep 2024 – Dec 2024');
const P6 = R.parse('Kwame Mensah\nkwame.mensah@example.com | +233 24 555 0123 | Accra, Ghana\nEDUCATION\nAshesi University, Berekuso, Ghana\nBSc. Computer Science (expected June 2027)\nAchimota School — WASSCE (8 A1s)   2019 – 2022');
const P7 = R.parse('Lena Park\nlena.park@example.com\nEDUCATION\nSciences Po\nBachelor of Arts in Economics   2023 – 2026');
extra.push(
  ['pasted text (long runs of spaces): employer line, then "Title, Division   Summer 2025"', g.company === 'Goldman Sachs' && /^Summer Analyst/.test(g.title) && g.location === 'New York, NY', g],
  ['a season becomes months: Summer 2025 → Jun 2025 – Aug 2025', g.start === 'Jun 2025' && g.end === 'Aug 2025'],
  ['"Languages: …; Frameworks: …" — both lists, no "Frameworks:" skill', JSON.stringify(P1.skills) === JSON.stringify(['Python', 'Java', 'React', 'Node.js']), P1.skills],
  ['"Data Intern | Monzo | London | dates" — London is the place', (P2.experiences[0] || {}).title === 'Data Intern' && P2.experiences[0].company === 'Monzo' && P2.experiences[0].location === 'London', P2.experiences[0]],
  ['phone country code: +44 → United Kingdom (+44), +33 → France (+33), a US number → United States (+1)', P2.phoneCountryCode === 'United Kingdom (+44)' && P4.phoneCountryCode === 'France (+33)' && P3.phoneCountryCode === 'United States (+1)'],
  ['"WORK" heading; "University of …, B.S. …, Class of 2026, GPA 3.6"; "Anticipated Graduation: 05/2026"', P3.school === 'University of Texas at Austin' && P3.degree === 'Bachelor of Science' && P3.gradMonth === 'May' && P3.gradYear === '2026' && P3.gpa === '3.6' && (P3.experiences[0] || {}).title === 'Teaching Assistant' && P3.experiences[0].start === 'Sep 2024' && P3.experiences[0].end === 'May 2025', { s: P3.school, g: [P3.gradMonth, P3.gradYear], e: P3.experiences }],
  ['"HEC Paris — Master in Management" (a school without "University" in its name)', P4.school === 'HEC Paris' && P4.gradYear === '2026', P4.education],
  ['a study-abroad term is its own entry and keeps the graduation date', P5.gradMonth === 'May' && P5.gradYear === '2026' && (P5.education[1] || {}).school === 'London School of Economics', P5.education],
  ['"Achimota School — WASSCE" → high school', P6.highSchool === 'Achimota School' && P6.phoneCountryCode === 'Ghana (+233)', P6.education],
  ['"Sciences Po" on the line above its degree', P7.school === 'Sciences Po' && P7.degree === 'Bachelor of Arts', P7.education]
);
for (const x of extra) if (x[2] !== undefined && !x[1]) console.log('      got:', JSON.stringify(x[2]).slice(0, 400));
for (const [name, ok] of extra) { console.log(ok ? '  ✓' : '  ✗', name); if (!ok) failed++; }
console.log(failed ? `\n${failed} FAILED (of ${files} files + ${extra.length} checks)` : `\nALL ${files} RESUME FILES + ${extra.length} CHECKS PASSED`);
process.exit(failed ? 1 : 0);
