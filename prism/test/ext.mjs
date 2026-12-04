/* Which extension folder the browser suites load.
   When test/fixtures/seed.json exists (a made-up applicant), the suites run against a temporary copy of the extension
   with that profile bundled, so the extension folder itself keeps its empty data/seed.json. Without the fixture they
   load the extension folder as it is (a private working copy whose data/seed.json holds a real profile). */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fixture = path.join(ROOT, 'test', 'fixtures', 'seed.json');
export const SEED_FILE = fs.existsSync(fixture) ? fixture : path.join(ROOT, 'data', 'seed.json');
const SKIP = new Set(['test', 'node_modules', 'dist', 'docs', '.git', '.github']);

function copyWithFixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-ext-'));
  fs.cpSync(ROOT, dir, { recursive: true, filter: src => { const rel = path.relative(ROOT, src); return !rel || !SKIP.has(rel.split(path.sep)[0]); } });
  fs.copyFileSync(fixture, path.join(dir, 'data', 'seed.json'));
  process.on('exit', () => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* the system cleans its temp folder */ } });
  return dir;
}
export const EXT = SEED_FILE === fixture ? copyWithFixture() : ROOT;
