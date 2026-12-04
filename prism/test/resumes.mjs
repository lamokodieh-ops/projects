// Every resume in test/resumes/ — PDFs included — read in Chromium exactly as the Settings page reads it
// (lib/resumeFile.js + lib/pdfText.js + lib/resumeParse.js), compared with expected.json.
// Run: node test/resumes.mjs [name-filter] [-v]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { checkResume } from './unit/resumecheck.mjs';

const require = createRequire(import.meta.url);
let chromium;
({ chromium } = await import('./pw.mjs'));
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.html': 'text/html' };
const srv = http.createServer((req, res) => {
  const p = path.join(root, decodeURIComponent(req.url.split('?')[0]));
  if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
});
await new Promise(r => srv.listen(0, r));
const base = `http://localhost:${srv.address().port}`;
const filter = process.argv.slice(2).find(a => !a.startsWith('-'));
const verbose = process.argv.includes('-v');

const browser = await chromium.launch();
const page = await browser.newPage();
page.on('pageerror', e => console.log('page error:', e.message));
await page.goto(`${base}/test/resumes/expected.json`);
await page.addScriptTag({ url: '/lib/util.js' });
await page.addScriptTag({ url: '/lib/resumeParse.js' });
const expected = JSON.parse(fs.readFileSync(path.join(root, 'test/resumes/expected.json'), 'utf8'));
let n = 0, failed = 0;
for (const [, spec] of Object.entries(expected)) {
  for (const f of spec.files) {
    if (filter && !f.includes(filter)) continue;
    n++;
    const r = await page.evaluate(async f => {
      const m = await import('/lib/resumeFile.js');
      const buf = await (await fetch('/test/resumes/' + f)).arrayBuffer();
      const t0 = performance.now();
      const read = await m.readResumeFile({ name: f, bytes: buf });
      const parsed = read.error || read.scanned ? {} : globalThis.APResume.parse(read.text);
      return { read: { kind: read.kind, text: read.text, error: read.error || '', scanned: !!read.scanned, links: read.links, warnings: read.warnings }, parsed, ms: Math.round(performance.now() - t0) };
    }, f);
    const fails = r.read.error ? [`read error: ${r.read.error}`] : checkResume(r.parsed, spec.expect, spec.forbid, r.read.text, r.read);
    if (fails.length) failed++;
    console.log(fails.length ? '  ✗' : '  ✓', f, `(${r.read.kind}, ${r.ms} ms)`);
    for (const x of fails) console.log('      ', x);
    if (verbose) { console.log(r.read.text); console.log(JSON.stringify(r.parsed, null, 1).slice(0, 5000)); }
  }
}
// edge cases: files that go wrong in real life (empty, damaged, renamed, password-protected, a picture in Word, other
// Word generators, UTF-16 text, a Spanish CV, a 30-page CV)
const edge = JSON.parse(fs.readFileSync(path.join(root, 'test/resumes/edge/edge.json'), 'utf8'));
for (const [f, want] of Object.entries(edge)) {
  if (filter && !('edge/' + f).includes(filter)) continue;
  n++;
  const r = await page.evaluate(async f => {
    const m = await import('/lib/resumeFile.js');
    const buf = await (await fetch('/test/resumes/edge/' + encodeURIComponent(f))).arrayBuffer();
    const t0 = performance.now();
    const read = await m.readResumeFile({ name: f, bytes: buf });
    const parsed = read.error || read.scanned ? {} : globalThis.APResume.parse(read.text);
    return { read: { kind: read.kind, text: read.text, error: read.error || '', scanned: !!read.scanned }, parsed, ms: Math.round(performance.now() - t0) };
  }, f);
  const fails = [];
  if (want.error) { if (!new RegExp(want.error, 'i').test(r.read.error)) fails.push(`error: got ${JSON.stringify(r.read.error)}, want /${want.error}/`); }
  else if (r.read.error) fails.push(`unexpected error: ${r.read.error}`);
  if (want.kind && r.read.kind !== want.kind) fails.push(`kind: got ${r.read.kind}, want ${want.kind}`);
  if (want.noText && r.read.text.replace(/\s+/g, '').length >= 60) fails.push(`expected no readable text, got ${r.read.text.length} chars`);
  if (want.maxMs && r.ms > want.maxMs) fails.push(`took ${r.ms} ms (limit ${want.maxMs})`);
  const fieldWant = Object.fromEntries(Object.entries(want).filter(([k]) => !/^(error|kind|noText|maxMs)$/.test(k)));
  if (!want.error) fails.push(...checkResume(r.parsed, fieldWant, [], r.read.text, r.read));
  if (fails.length) failed++;
  console.log(fails.length ? '  ✗' : '  ✓', 'edge/' + f, `(${r.read.kind}, ${r.ms} ms)`);
  for (const x of fails) console.log('      ', x);
  if (verbose) { console.log(r.read.text.slice(0, 3000)); console.log(JSON.stringify(r.parsed, null, 1).slice(0, 3000)); }
}
await browser.close(); srv.close();
console.log(failed ? `\n${failed} of ${n} resume files FAILED` : `\nALL ${n} RESUME FILES PASSED (browser)`);
process.exit(failed ? 1 : 0);
