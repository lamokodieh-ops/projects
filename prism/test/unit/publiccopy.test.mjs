// A public copy of the project (one that has the made-up test profile in test/fixtures/seed.json) must ship an empty
// data/seed.json: a real profile committed there would be published with the code.
// Run: node test/unit/publiccopy.test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const fixture = path.join(root, 'test', 'fixtures', 'seed.json');
let failed = 0;
const check = (ok, name) => { console.log(ok ? '  ✓' : '  ✗', name); if (!ok) failed++; };

const seed = JSON.parse(fs.readFileSync(path.join(root, 'data', 'seed.json'), 'utf8'));
const common = (seed.profiles && seed.profiles.common) || {};
const filled = Object.values(seed.profiles || {}).some(p => p && Object.keys(p).length) || (seed.samples || []).length > 0 || Object.keys(seed.learned || {}).length > 0;
if (!fs.existsSync(fixture)) {
  console.log('  – a private working copy (no test/fixtures/seed.json): data/seed.json may hold its owner\'s profile');
  check(typeof seed.version === 'number' && !!seed.profiles, 'data/seed.json is a profile file');
} else {
  check(!filled && !common.firstName && !common.email, 'data/seed.json is an empty profile (never commit a real one)');
  const fx = JSON.parse(fs.readFileSync(fixture, 'utf8'));
  const c = fx.profiles.common;
  check(/@([a-z0-9-]+\.)*example\.(com|org|edu|net)$/i.test(c.email || ''), 'the test profile has an example.* e-mail address');
  check(/555[\s.-]?01\d\d$/.test(String(c.phone || '')), 'the test profile has a 555-01xx phone number');
  check(!!(fx.profiles.tech && fx.profiles.finance), 'the test profile has both modes');
}
console.log(failed ? `\n${failed} FAILED` : '\nALL PASSED');
process.exit(failed ? 1 : 0);
