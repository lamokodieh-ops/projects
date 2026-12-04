/* Makes the public source tree of Prism: a copy of this folder with nothing personal in it, ready for `git init`.
     node tools/publish.mjs [--out <folder>] [--keep]      (default: dist/prism-source next to the extension folder)
   A private working copy carries its owner's data (data/seed.json, "personal" blocks in a few scripts, the owner's
   name and contact details in tests). The copy this writes carries none of it:
   - data/seed.json is an empty profile, so someone who loads the folder starts blank;
   - lines between "// personal:begin" and "// personal:end" are dropped (as tools/build.mjs does for the package);
   - the owner's name, e-mail, phone, address, school e-mail domain, high school and handles are replaced everywhere
     (tests, fixtures, comments, docs) by a made-up applicant's;
   - test/fixtures/seed.json is that made-up applicant's profile: the structure of the private one, with made-up
     contact details, files, resume texts and writing samples. The test suites pick it up by themselves (test/ext.mjs,
     test/unit/seedpath.js);
   - test output, node_modules, dist and the private seed builder stay out.
   It then checks the copy the way the package build does (tools/build.mjs: personalChecks + scanFolder) and for keys
   and tokens, and fails naming the file and the kind of data, never the value. A copy that fails is removed unless
   --keep is given. When the folder has no personal data to begin with (a public clone), it is a plain clean copy. */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { SRC, personalChecks, scanFolder, stripPersonal, blankSeed } from './build.mjs';

const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf(name); return i >= 0 && args[i + 1] ? args[i + 1] : dflt; };
const OUT = path.resolve(opt('--out', path.join(SRC, '..', 'dist', 'prism-source')));
const KEEP = args.includes('--keep');
// --skip-suites "letters=why; build=why": written to test/skip.json in the copy (test/all.mjs lists them under "Not run")
const SKIP_SUITES = Object.fromEntries(String(opt('--skip-suites', '')).split(';').map(x => x.trim()).filter(Boolean).map(x => { const i = x.indexOf('='); return i > 0 ? [x.slice(0, i).trim(), x.slice(i + 1).trim()] : [x, 'needs the owner\'s own profile']; }));

// ------------------------------------------------------------------ the made-up applicant
const PERSONA = {
  first: 'Jordan', preferred: 'Jo', last: 'Ellis-Marlowe',
  mailUser: 'jellismarlowe', mailDomain: 'harvard.example.edu',   // (an example domain that still reads as the school's)
  phone: ['617', '555', '0142'],
  address1: '12 Example Street', address2: 'Room 204', highSchool: 'Lakeview International School',
  linkedin: 'jordan-ellis-marlowe', github: 'jordan-ellis-marlowe', site: 'jordanellis.example.com',
};
const SKIP_DIRS = new Set(['node_modules', 'dist', '.git']);
const SKIP_REL = [/^test\/out(\/|$)/, /^tools\/build_seed\.py$/, /^tools\/publish\.local\.json$/, /^docs\/dev-notes\.md$/, /^(fix|setup)-ollama[^/]*\.bat$/, /\.(zip|crx|pem|log)$/i, /(^|\/)\.DS_Store$/];
// The one place the owner's name belongs: the copyright line.
const OWNER_FILES = [/^LICENSE$/];
// Tests of the owner's own cover letters and voice guide (the "personal" blocks), and of how an older install of the
// owner's bundled profile is brought up to date: nothing to test once those are out.
const PERSONAL_TESTS = [/^test\/unit\/coverletters\.test\.js$/, /^test\/unit\/voice\.test\.js$/, /^test\/update\.mjs$/];
const esc = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const letters = s => String(s || '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const norm = s => String(s || '').replace(/\s+/g, ' ').trim();
// "not in the middle of a word": nothing alphanumeric before it — or an escape sequence of a string literal ("\nNAME")
const LB = '(?:(?<![\\p{L}\\p{N}])|(?<=\\\\[ntr]))';
const like = (src, dst) => (/[A-Z]/.test(src) && src === src.toUpperCase() ? dst.toUpperCase() : src === src.toLowerCase() ? dst.toLowerCase() : dst);

// The replacements, worked out from the private profile (its values are never printed).
function replacements(seed) {
  const c = ((seed && seed.profiles) || {}).common || {};
  const rules = [];   // [regex, replacer]
  const add = (re, to) => rules.push([re, to]);
  // handles first (the longest, most specific strings), then the e-mail user name they may contain
  const handle = (url, re, to) => { const m = re.exec(String(url || '')); if (m && m[1] && m[1].length >= 3) add(new RegExp(`(?<![A-Za-z0-9_-])${esc(decodeURIComponent(m[1]))}(?![A-Za-z0-9_-])`, 'gi'), () => to); };
  handle(c.linkedin, /linkedin\.com\/in\/([^/?#\s]+)/i, PERSONA.linkedin);
  handle(c.github, /github\.com\/([^/?#\s]+)/i, PERSONA.github);
  const site = /^(?:https?:\/\/)?(?:www\.)?([^/\s]+)/i.exec(norm(c.website));
  if (site && site[1].includes('.') && !/(linkedin\.com|github\.com|google\.com)$/i.test(site[1])) {
    const gh = /^([^.]+)\.github\.io$/i.exec(site[1]);
    add(new RegExp(esc(site[1]), 'gi'), () => (gh ? `${PERSONA.github}.github.io` : PERSONA.site));
  }
  const mail = /^([^@\s]+)@([^@\s]+)$/.exec(norm(c.email));
  if (mail) {
    if (mail[1].length >= 4) add(new RegExp(`(?<![A-Za-z0-9])${esc(mail[1])}(?![A-Za-z0-9])`, 'gi'), m => like(m, PERSONA.mailUser));
    if (!/^(gmail|googlemail|outlook|hotmail|live|yahoo|icloud|me|aol|proton|protonmail|example)\./i.test(mail[2])) add(new RegExp(esc(mail[2]), 'gi'), () => PERSONA.mailDomain);
  }
  // the surname in any spelling ("Smith-Jones", "Smith Jones", "SmithJones", "smith_jones"), then its longer parts alone
  const lp = letters(c.lastName), np = letters(PERSONA.last);
  if (lp.join('').length >= 4) {
    if (lp.length > 1) add(new RegExp(`${LB}${lp.map(esc).join('([\\s\\-_.]?)')}(?![\\p{L}\\p{N}])`, 'giu'), (m, ...g) => { const seps = g.slice(0, lp.length - 1); const flat = m.replace(/[\s\-_.]/g, ''); return np.map((p, i) => like(flat, p) + (i < np.length - 1 ? (seps[Math.min(i, seps.length - 1)] ?? '') : '')).join(''); });
    lp.forEach((p, i) => {
      const to = np[Math.min(i, np.length - 1)];
      if (p.length >= 4) add(new RegExp(`${LB}${esc(p)}(?![\\p{L}\\p{N}])`, 'giu'), m => like(m, to));
      else add(new RegExp(`${LB}(?:${esc(p)}|${esc(p.toUpperCase())})(?![\\p{L}\\p{N}])`, 'gu'), m => like(m, to));   // a short part: only as written
    });
  }
  if (norm(c.firstName).length >= 3) add(new RegExp(`${LB}${esc(norm(c.firstName))}(?![\\p{L}\\p{N}])`, 'giu'), m => like(m, PERSONA.first));
  const digits = String(c.phone || '').replace(/\D/g, '');
  if (digits.length >= 10) {
    const d = digits.slice(-10), g = [d.slice(0, 3), d.slice(3, 6), d.slice(6)];
    add(new RegExp(`(?<!\\d)(\\(?)${g[0]}(\\)?[\\s.\\-]{0,3})${g[1]}([\\s.\\-]{0,3})${g[2]}(?!\\d)`, 'g'), (m, a, b, s2) => `${a}${PERSONA.phone[0]}${b}${PERSONA.phone[1]}${s2}${PERSONA.phone[2]}`);
    add(new RegExp(`(?<!\\d)1${g[0]}${g[1]}${g[2]}(?!\\d)`, 'g'), () => `1${PERSONA.phone.join('')}`);                                    // "+16175550142", "16175550142"
    add(new RegExp(`(?<!\\d)${g[1]}([\\s.\\-]{0,3})${g[2]}(?!\\d)`, 'g'), (m, s2) => `${PERSONA.phone[1]}${s2}${PERSONA.phone[2]}`);   // the local number alone
  }
  const loose = (v, to, min) => { v = norm(v); if (v.length >= min) add(new RegExp(`${LB}${letters(v).map(esc).join('[\\s\\-_.,]{0,2}')}(?![\\p{L}\\p{N}])`, 'giu'), () => to); };
  loose(c.address1, PERSONA.address1, 6);
  if (/\d/.test(String(c.address2 || '')) || norm(c.address2).length >= 8) loose(c.address2, PERSONA.address2, 6);
  loose(c.highSchool, PERSONA.highSchool, 10);
  // tools/publish.local.json (private, never copied): { "replace": [["a string about the owner", "a made-up one"], …] }
  // for what is not in the profile file — a home town in a test, say. The longest strings go first.
  try {
    const extra = JSON.parse(fs.readFileSync(path.join(SRC, 'tools', 'publish.local.json'), 'utf8')).replace || [];
    for (const [from, to] of [...extra].sort((x, y) => String(y[0]).length - String(x[0]).length)) if (String(from).length >= 3) add(new RegExp(esc(String(from)), 'g'), () => String(to));
  } catch (e) { /* no such file */ }
  return { rules, preferred: norm(c.preferredName), first: norm(c.firstName) };
}

// The owner's short name: a value in tests ("Jo"), "the user" in comments and docs everywhere else.
function shortName(text, rel, pref) {
  if (!pref || pref.length < 2) return text;
  const re = new RegExp(`${LB}${esc(pref)}(?:(['’])s)?(?![\\p{L}\\p{N}])`, 'gu');
  const inTests = /^test\//.test(rel);
  return text.replace(re, (m, apos) => (inTests ? PERSONA.preferred + (apos ? `${apos}s` : '') : apos ? `the user${apos}s` : 'the user'));
}

function scrub(text, rel, R) {
  let t = text;
  for (const [re, to] of R.rules) t = t.replace(re, to);
  t = shortName(t, rel, R.preferred);
  // an e-mail address named after the owner at any other domain (a webmail address in a fixture): a made-up one at example.com
  const who = [R.first, R.preferred].filter(n => n && n.length >= 2).map(esc).join('|');
  if (who) t = t.replace(new RegExp(`(?<![A-Za-z0-9._%+-])(?:${who})([A-Za-z0-9._%+-]*)@([A-Za-z0-9.-]+\\.[A-Za-z]{2,})`, 'gi'), (m, rest, dom) => `${PERSONA.preferred.toLowerCase()}${rest}@${/(^|\.)example\.[a-z.]+$/i.test(dom) ? dom : 'example.com'}`);
  return t.replace(/([A-Za-z]:\\+Users\\+)[A-Za-z0-9._-]+/g, (m, a) => (/\\(you|Public|Default|me)$/i.test(m) ? m : `${a}you`));
}

// ------------------------------------------------------------------ the made-up profile for the tests
const TINY_PDF = text => {
  const stream = `BT /F1 11 Tf 50 760 Td 14 TL ${text.split('\n').slice(0, 40).map(l => `(${l.replace(/[\\()]/g, '\\$&').replace(/[^\x20-\x7e]/g, ' ')}) Tj T*`).join(' ')} ET`;
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>', `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let pdf = '%PDF-1.4\n'; const at = [];
  objs.forEach((o, i) => { at.push(pdf.length); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = pdf.length;
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map(a => String(a).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1').toString('base64');
};
// (the tests' stand-in AI answers mention these facts, and Prism's fact check sends back an answer whose facts are not in the resume)
const BULLETS = ['Built and shipped a feature used every week by the team, from the first sketch to the release notes.', 'Tested more than 100 assignments last year and logged every failure found.', 'Developed C# and ASP.NET Core backend features that improved API performance by 20%.', 'Built a RAG pipeline with FAISS retrieval and SSE streaming, measured the result and wrote up what worked.'];
// A made-up base cover letter ({{company}}, {{role}}, {{date}} and {{name}} are filled from the application page).
const LETTER = (c, m) => `{{name}}\n${c.city || 'Cambridge'}, ${c.state || 'MA'} | ${c.email || ''} | ${c.phone || ''}\n\n{{date}}\n\nDear {{company}} Hiring Team,\n\nI am writing to apply for the {{role}} position at {{company}}. I am a second-year student at ${c.school || 'my university'} studying ${m.major || 'computer science'}.\n\nI like work that ends in something a person can use. Last year I built a small scheduling tool for a student group, asked five people how they planned their week, and rebuilt it around what they told me. I would bring the same habit to {{company}}: ask first, build second, measure after.${(m.experiences || []).some(e => /jane street/i.test(e.company || '')) ? ' The Jane Street FOCUS program showed me how a trading desk tests an idea before it risks anything on it.' : ''}\n\nThank you for your time. I would welcome the chance to talk.\n\nSincerely,\n{{name}}`;
const SAMPLE = n => `This is made-up writing sample ${n} for the tests. It stands in for an essay or a cover letter the applicant wrote.\n\nI like work that ends in something a person can use. Last year I built a small scheduling tool for a student group. The first version was wrong in an obvious way: it assumed everyone was free at the same time. I asked five people how they planned their week and rebuilt it around what they told me.\n\nThe second version was plainer and it worked. I learned to ask before I build. I still test my ideas on someone else before I write the first line.`;
function resumeText(p, mode) {
  const c = p.common, m = p[mode] || {};
  const exp = (m.experiences || []).map(e => `${e.company || e.employer || 'Student project'} | ${e.title || e.role || 'Member'}\n${BULLETS.map(b => '- ' + b).join('\n')}`).join('\n');
  return [`${c.firstName} ${c.lastName}`, `${c.email} | ${c.phone} | ${c.city || ''}`, '', 'EDUCATION', `${c.school || ''} | ${c.degree || ''}, ${m.major || ''} | GPA ${c.gpa || ''} | Expected ${c.gradMonth || ''} ${c.gradYear || ''}`, '', 'EXPERIENCE', exp, '', 'ACTIVITIES', 'ColorStack, Robotics Club, Intramural Soccer', '', 'SKILLS', (m.skills || []).join(', ')].join('\n');
}
function fixtureSeed(seed, R) {
  const s = JSON.parse(JSON.stringify(seed, (k, v) => (typeof v === 'string' && k !== 'base64' ? scrub(v, 'test/fixtures/seed.json', R) : v)));
  const p = s.profiles || {};
  const c = p.common || (p.common = {});
  // what the owner wrote about themselves: made-up lines in the same fields (the grades are made up too)
  if (typeof c.activitiesText === 'string' && c.activitiesText) c.activitiesText = 'ColorStack (Member); Robotics Club (Treasurer); Intramural Soccer';
  if (typeof c.honors === 'string' && c.honors) c.honors = "Dean's List, Fall 2026\nNorthfield Scholar Award 2024";
  if (typeof c.voiceNotes === 'string' && c.voiceNotes) c.voiceNotes = 'Plain and direct. Short sentences. Facts from the resume only. No exclamation marks.';
  const GRADES = ['A', 'A-', 'B+', 'A', 'A-', 'A'];
  if (Array.isArray(c.courses)) c.courses = c.courses.map((x, i) => (x && typeof x === 'object' ? { ...x, grade: GRADES[i % GRADES.length] } : x));
  if (typeof c.transcriptText === 'string' && c.transcriptText) c.transcriptText = ['Unofficial transcript (made up for the tests)', `${c.firstName} ${c.lastName} | ${c.school || ''}`, ...(Array.isArray(c.courses) ? c.courses.map(x => `${x.term || ''}  ${x.code || ''}  ${x.title || ''}  ${x.grade || ''}`) : []), `Cumulative GPA: ${c.gpa || ''}`].join('\n');
  for (const mode of ['tech', 'finance']) {
    const m = p[mode]; if (!m) continue;
    for (const list of [m.experiences, m.projects]) for (const e of list || []) for (const [k, v] of Object.entries(e)) {
      if (k === 'description' && typeof v === 'string' && v) e[k] = BULLETS.join(' ');
      else if (typeof v === 'string' && v.length >= 120) e[k] = BULLETS.join(' ');
      else if (Array.isArray(v) && v.some(x => typeof x === 'string' && x.length >= 60)) e[k] = BULLETS.slice(0, Math.max(1, Math.min(3, v.length)));
    }
    if (typeof m.summary === 'string' && m.summary) m.summary = `Second-year student in ${m.major || 'computer science'}. Builds small tools that save people time and likes work where careful thinking meets real users.`;
    if (typeof m.coursework === 'string' && m.coursework) m.coursework = mode === 'finance' ? 'Principles of Economics, Intermediate Microeconomics, Econometrics, Financial Accounting, Probability, Statistics' : 'Introduction to Computer Science, Data Structures and Algorithms, Systems Programming, Discrete Mathematics, Probability, Linear Algebra';
    if (!m.coverLetter) m.coverLetter = LETTER(c, m);
    if (typeof m.resumeText === 'string') m.resumeText = resumeText(p, mode);
    if (m.resumeFile && typeof m.resumeFile === 'object') { const text = m.resumeText || resumeText(p, mode); m.resumeFile = { ...m.resumeFile, base64: TINY_PDF(text) }; if ('size' in m.resumeFile) m.resumeFile.size = Buffer.from(m.resumeFile.base64, 'base64').length; }
  }
  // any other bundled file, and any other long text the owner wrote
  const walk = (v, where) => {
    if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${where}[${i}]`));
    else if (v && typeof v === 'object') {
      if (typeof v.base64 === 'string' && v.base64.length > 64 && !/^profiles\.(tech|finance)\.resumeFile$/.test(where)) v.base64 = TINY_PDF(`${c.firstName} ${c.lastName}\nA made-up document for the tests.`);
      for (const [k, x] of Object.entries(v)) { if (k === 'base64') continue; if (typeof x === 'string' && x.length >= 200 && !/^(resumeText|summary|coursework|transcriptText|coverLetter)$/.test(k)) v[k] = `${BULLETS.join(' ')} (${k})`; else walk(x, where ? `${where}.${k}` : k); }
    }
  };
  walk(p, 'profiles');
  s.samples = (s.samples || []).map((x, i) => ({ ...x, title: `Writing sample ${i + 1}`, text: SAMPLE(i + 1) }));
  s.learned = {};
  return s;
}

// ------------------------------------------------------------------ the copy
function listAll(root, rel = '') {
  const out = [];
  for (const e of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) out.push(...listAll(root, r)); } else if (e.isFile()) out.push(r);
  }
  return out;
}
const isText = buf => buf.length < 24 * 1024 * 1024 && !buf.subarray(0, 8192).includes(0);
const CODE = /\.(js|mjs|cjs|html|htm|css|py|ps1|cmd|sh)$/i;
const SECRETS = [['an Anthropic API key', /sk-ant-[A-Za-z0-9_-]{24,}/], ['an OpenAI-style API key', /\bsk-(?:proj-)?[A-Za-z0-9]{32,}\b/], ['a GitHub token', /\bgh[pousr]_[A-Za-z0-9]{30,}\b/], ['a Google API key', /\bAIza[0-9A-Za-z_-]{35}\b/], ['a private key', /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/], ['a Slack token', /\bxox[baprs]-[A-Za-z0-9-]{20,}\b/]];

export function publish({ src = SRC, out = OUT, log = console.log, keep = KEEP } = {}) {
  let seed = null;
  try { seed = JSON.parse(fs.readFileSync(path.join(src, 'data', 'seed.json'), 'utf8')); } catch (e) { /* no profile bundled */ }
  const personal = !!(seed && seed.profiles && seed.profiles.common && (seed.profiles.common.firstName || seed.profiles.common.email));
  const R = personal ? replacements(seed) : { rules: [], preferred: '', first: '' };
  if (path.resolve(out) === path.resolve(src) || path.resolve(src).startsWith(path.resolve(out) + path.sep)) throw new Error('the output folder must not be the extension folder or contain it');
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  const errors = []; let files = 0, changed = 0, blocks = 0;
  // the files bundled in the private profile, by hash → the text of the made-up file that takes their place
  const seedFiles = new Map();
  if (personal) {
    const fx0 = fixtureSeed(seed, R);
    const walk = (v, where) => {
      if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${where}[${i}]`));
      else if (v && typeof v === 'object') {
        if (typeof v.base64 === 'string' && v.base64.length > 64) { try { const mode = /finance/.test(where) ? 'finance' : 'tech'; seedFiles.set(crypto.createHash('sha256').update(Buffer.from(v.base64.replace(/\s+/g, ''), 'base64')).digest('hex'), (fx0.profiles[mode] || {}).resumeText || 'A made-up document for the tests.'); } catch (e) { /* not base64 */ } }
        for (const [k, x] of Object.entries(v)) if (k !== 'base64') walk(x, where ? `${where}.${k}` : k);
      }
    };
    walk(seed.profiles || {}, 'profiles');
  }
  for (const rel of listAll(src)) {
    if (SKIP_REL.some(re => re.test(rel)) || (personal && PERSONAL_TESTS.some(re => re.test(rel)))) continue;
    if (path.resolve(src, rel).startsWith(path.resolve(out) + path.sep)) continue;
    const from = path.join(src, rel), to = path.join(out, rel);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    const buf = fs.readFileSync(from); files++;
    if (rel === 'data/seed.json') { fs.writeFileSync(to, JSON.stringify(seed ? blankSeed(seed) : { version: 1, profiles: { common: {}, tech: {}, finance: {} }, samples: [], learned: {} }) + '\n'); continue; }
    if (rel === 'test/fixtures/seed.json' && personal) continue;          // written below, from the private profile
    if (!isText(buf)) {
      // a copy of a file from the private profile (the owner's resume kept as a test PDF): the made-up one instead
      const swap = personal && seedFiles.get(crypto.createHash('sha256').update(buf).digest('hex'));
      fs.writeFileSync(to, swap ? Buffer.from(TINY_PDF(swap), 'base64') : buf); fs.chmodSync(to, fs.statSync(from).mode); if (swap) changed++; continue;
    }
    let text = buf.toString('utf8');
    if (!Buffer.from(text, 'utf8').equals(buf)) { fs.writeFileSync(to, buf); fs.chmodSync(to, fs.statSync(from).mode); continue; }   // another encoding (a cp1252 resume in the corpus): byte for byte
    const before = text;
    if (CODE.test(rel) && !/^(test|tools|docs)\//.test(rel)) { try { const r = stripPersonal(text, rel); text = typeof r === 'string' ? r : r.text; if (r && r.blocks) blocks += r.blocks; } catch (e) { errors.push(`${rel}: ${e.message}`); } }
    if (personal && !OWNER_FILES.some(re => re.test(rel))) text = scrub(text, rel, R);
    if (text !== before) changed++;
    fs.writeFileSync(to, text === before ? buf : text); fs.chmodSync(to, fs.statSync(from).mode);
  }
  if (personal) {
    const fx = path.join(out, 'test', 'fixtures', 'seed.json');
    fs.mkdirSync(path.dirname(fx), { recursive: true });
    fs.writeFileSync(fx, JSON.stringify(fixtureSeed(seed, R)) + '\n');
  }
  if (personal && Object.keys(SKIP_SUITES).length) fs.writeFileSync(path.join(out, 'test', 'skip.json'), JSON.stringify(SKIP_SUITES, null, 2) + '\n');
  // the checks: nothing from the private profile, no keys or tokens
  if (personal) {
    const pc = personalChecks(src);
    for (const h of scanFolder(out, pc)) { if (OWNER_FILES.some(re => re.test(h.file)) && /surname|first name/.test(h.label)) continue; errors.push(`${h.file}: still holds personal data — ${h.label} (at character ${h.at})`); }
    const first = R.first, pref = R.preferred;
    for (const rel of listAll(out)) {
      const buf = fs.readFileSync(path.join(out, rel)); if (!isText(buf) || OWNER_FILES.some(re => re.test(rel))) continue;
      const t = buf.toString('utf8');
      // (stricter than the replacements: the first name anywhere it is not the start of a longer word, the short name
      // also right after any escape — "\\bName" in a regular expression)
      if (first && first.length >= 5 && new RegExp(`${esc(first)}(?![a-z])`, 'i').test(t)) errors.push(`${rel}: still holds the owner's first name`);
      if (pref && pref.length >= 3 && new RegExp(`(?:(?<![A-Za-z])|(?<=\\\\[A-Za-z]))${esc(pref)}(?![A-Za-z])`).test(t)) errors.push(`${rel}: still holds the owner's short name`);
    }
  }
  for (const rel of listAll(out)) {
    const buf = fs.readFileSync(path.join(out, rel)); if (!isText(buf)) continue;
    const t = buf.toString('utf8');
    for (const [label, re] of SECRETS) if (re.test(t)) errors.push(`${rel}: looks like it holds ${label}`);
    // an e-mail address that is not at an example domain could be a real person's (bundled libraries are not ours to judge)
    if (!/^(vendor|test\/libs)\//.test(rel) && !/\.(bundle|min)\.[a-z]+$/i.test(rel)) {
      const real = (t.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g) || []).filter(a => !/@([a-z0-9-]+\.)*(example\.[a-z.]+|[a-z0-9-]+\.(example|test|invalid|localhost))$/i.test(a) && !/@(2x|3x)\.(png|jpg)$/i.test(a) && !/\.(png|jpe?g|gif|svg|webp|js|css)$/i.test(a));
      if (real.length) errors.push(`${rel}: holds ${real.length} e-mail address${real.length > 1 ? 'es' : ''} outside example domains`);
    }
  }
  if (errors.length) {
    log(`NOT published — ${errors.length} problem${errors.length > 1 ? 's' : ''}:`); for (const e of errors.slice(0, 60)) log('  ' + e); if (errors.length > 60) log(`  …and ${errors.length - 60} more`);
    if (!keep) fs.rmSync(out, { recursive: true, force: true });
    return { ok: false, errors, out };
  }
  log(`Public source tree: ${out}\n  ${files} files (${changed} rewritten${blocks ? `, ${blocks} personal block${blocks > 1 ? 's' : ''} dropped` : ''})${personal ? ', made-up test profile in test/fixtures/seed.json' : ''}\n  checked: no personal data from the private profile, no keys or tokens`);
  return { ok: true, errors: [], out, files, changed };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = publish();
  process.exit(r.ok ? 0 : 1);
}
