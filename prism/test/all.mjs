/* Every test in one run, for whoever merges: the unit tests first, then each browser suite (at most two at a time),
   each with its own ports, timeout, temporary folder and log. Ends with a table (suite, result, checks passed and
   failed, time, log) and the overall result.
   A full run takes longer than a 10-minute shell call, so on a shared machine start it in the background:
     nohup node test/all.mjs --base 9500 > all.log 2>&1 &      then read all.log, or <out>/summary.txt once it is done
   Flags:
     --base N      first port (default AP_PORT, else 9500). The two suites running at once get N … N+9 and N+10 … N+19
                   (AP_PORT is the first of the block; a suite's extra servers use AP_PORT+1 … AP_PORT+9)
     --quick       leave out the long suites (refill, undo, scale)
     --only a,b    just these suites ("unit" = the unit tests; names without .mjs)
     --skip a,b    everything but these
     --jobs 1|2    suites at once (default 2, never more)
     --slow X      multiply every timeout by X (a busy machine)
     --timeout S   give every suite S seconds instead of its own timeout
     --out DIR     where the logs and summary go (default test/out/all)
     --no-slots    run suites directly instead of through a shared slot runner ($AP_SLOT_RUNNER: a program that
                   queues suites when several runs share one machine), which is used when it is set and exists
     --gap S       pause between two suites on the same slot while someone else's run-suite is waiting, so they get a
                   turn (default 30 with the slot runner, 0 without; no pause when nobody else is waiting)
     --list        print the plan and exit
   scale.mjs needs the SimplifyJobs listings: test/out/listings.json, or AP_LISTINGS=<file>; without it, it is skipped.
   Exit code: 0 when every suite that ran passed, 1 otherwise. */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn, execFileSync } from 'node:child_process';

const root = path.resolve(new URL('..', import.meta.url).pathname);
const testDir = path.join(root, 'test');
const argv = process.argv.slice(2);
const flag = n => argv.includes(n);
const opt = (n, d) => { const i = argv.indexOf(n); return i >= 0 && argv[i + 1] != null ? argv[i + 1] : d; };
const list = s => String(s || '').split(',').map(x => x.trim().replace(/\.mjs$/, '')).filter(Boolean);

const BASE = Number(opt('--base', process.env.AP_PORT || 9500));
const JOBS = Math.max(1, Math.min(2, Number(opt('--jobs', 2)) || 2));
const SLOW = Math.max(0.5, Number(opt('--slow', 1)) || 1);
const OUT = path.resolve(opt('--out', path.join(testDir, 'out', 'all')));
const RUNNER = flag('--no-slots') ? '' : [process.env.AP_SLOT_RUNNER].find(p => p && fs.existsSync(p)) || '';
const LISTINGS = process.env.AP_LISTINGS || path.join(testDir, 'out', 'listings.json');
const GAP = Math.max(0, Number(opt('--gap', RUNNER ? 30 : 0)) || 0);
const FIXED = Number(opt('--timeout', 0)) || 0;
const timeoutOf = s => Math.round((FIXED || s.t) * (FIXED ? 1 : SLOW));

// Known suites in run order (quick ones first, so a broken build shows early; the long ones last, one per slot).
// t: timeout in seconds on a busy shared machine; long: left out by --quick; why: never run by default, and why.
const KNOWN = [
  { name: 'sweep', t: 400 },
  { name: 'drawer', t: 400 },
  { name: 'card', t: 500 },
  { name: 'cardai', t: 400 },
  { name: 'frames', t: 400 },
  { name: 'authorization', t: 400 },
  { name: 'experience', t: 400 },
  { name: 'labels', t: 500 },
  { name: 'programs', t: 400 },
  { name: 'selfupdate', t: 300 },
  { name: 'learn', t: 500 },
  { name: 'essays', t: 500 },
  { name: 'autoessays', t: 500 },
  { name: 'claude', t: 600 },
  { name: 'claudeai', t: 600 },
  { name: 'claudeai_ui', t: 600 },
  { name: 'bridge', t: 400 },        // the Claude Code helper; its PowerShell part runs when PWSH=<pwsh> is set (or pwsh is on PATH)
  { name: 'claudecode', t: 600 },
  { name: 'security', t: 600 },
  { name: 'hostile', t: 600 },       // what a hostile page can get: the card pressed by a script, hidden fields, other sites' frames, a framed popup
  { name: 'edu', t: 600 },
  { name: 'banks', t: 700 },
  { name: 'ats2', t: 800 },
  { name: 'letters', t: 800 },
  { name: 'pages', t: 600 },
  { name: 'resumes', t: 500 },
  { name: 'update', t: 500 },
  { name: 'build', t: 700 },
  { name: 'run', t: 1500 },
  { name: 'refill', t: 1800, long: true },
  { name: 'undo', t: 1800, long: true },
  { name: 'scale', t: 1500, long: true, env: { PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS: '1' } },
  { name: 'shots', t: 400, why: 'screenshots only (--only shots)' },
  { name: 'live', t: 600, why: 'needs the real job sites (--only live, outside the sandbox)' },
  { name: 'all', why: 'this runner' }
];
// New suites other people add (test/<name>.mjs that exits with a code) run too, before run/refill/undo/scale.
const known = new Set(KNOWN.map(s => s.name));
const found = fs.readdirSync(testDir).filter(f => f.endsWith('.mjs')).map(f => f.slice(0, -4))
  .filter(n => !known.has(n) && /process\.exit\(/.test(fs.readFileSync(path.join(testDir, n + '.mjs'), 'utf8')));
const at = KNOWN.findIndex(s => s.name === 'run');
const SUITES = [...KNOWN.slice(0, at), ...found.map(name => ({ name, t: 900, extra: true })), ...KNOWN.slice(at)]
  .filter(s => s.name === 'all' || s.why || fs.existsSync(path.join(testDir, s.name + '.mjs')));
const UNIT = fs.existsSync(path.join(testDir, 'unit')) ? fs.readdirSync(path.join(testDir, 'unit')).filter(f => /\.test\.m?js$/.test(f)).sort() : [];

const only = list(opt('--only')), skip = list(opt('--skip'));
// test/skip.json ({ "suite": "why" }): suites this copy of the project cannot run — a public copy has no owner's profile,
// and a few suites are about exactly that. They are listed under "Not run" with the reason; --only still runs them.
try { const sk = JSON.parse(fs.readFileSync(path.join(testDir, 'skip.json'), 'utf8')); for (const s of KNOWN) if (sk[s.name] && !s.why) s.why = String(sk[s.name]); } catch (e) { /* no such file: every suite runs */ }
const names = new Set(['unit', ...SUITES.map(s => s.name)]);
for (const n of [...only, ...skip]) if (!names.has(n)) { console.error(`unknown suite "${n}"; known: ${[...names].filter(x => x !== 'all').join(', ')}`); process.exit(2); }
const wanted = s => (only.length ? only.includes(s.name) : !s.why && !(s.long && flag('--quick'))) && !skip.includes(s.name) && s.name !== 'all';
const plan = SUITES.filter(wanted);
const runUnit = (only.length ? only.includes('unit') : true) && !skip.includes('unit') && UNIT.length;
const notRun = SUITES.filter(s => !wanted(s) && s.name !== 'all').map(s => ({ name: s.name, why: s.why || (s.long && flag('--quick') ? '--quick' : only.length ? 'not in --only' : '--skip') }));

if (flag('--list') || flag('--help') || flag('-h')) {
  console.log(`root ${root}\nports ${BASE}…${BASE + 10 * JOBS - 1}, ${JOBS} at a time, slot runner: ${RUNNER || 'none'}, logs: ${OUT}`);
  if (runUnit) console.log(`  unit           ${UNIT.length} files`);
  for (const s of plan) console.log(`  ${s.name.padEnd(14)} timeout ${timeoutOf(s)} s${s.extra ? '  (new suite, found in test/)' : ''}`);
  if (only.length) console.log(`  (not run: ${notRun.length} suites not in --only)`); else for (const s of notRun) console.log(`  (not run) ${s.name}: ${s.why}`);
  process.exit(0);
}

fs.mkdirSync(OUT, { recursive: true });
// Each suite's temporary folder (its TMPDIR, where Chromium keeps its profile) stays short: Chromium refuses to start
// when the path of its lock socket passes about 100 characters, which a deep --out folder easily does.
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir().length < 40 ? os.tmpdir() : '/tmp', 'pa-'));
const results = [];
const children = new Set();
const fmt = s => (s >= 60 ? `${Math.floor(s / 60)}m${String(Math.round(s % 60)).padStart(2, '0')}s` : `${Math.round(s)}s`);
// "  ✓ …" passed, "  ✗ …" failed, "  - … skipped …" a check that could not run here (shown so a merge that lacks a piece is visible)
const count = text => ({ pass: (text.match(/^\s*✓/gm) || []).length, fail: (text.match(/^\s*✗/gm) || []).length, skipped: (text.match(/^\s+- .*skipped/gm) || []).length });
const sleep = ms => new Promise(r => setTimeout(r, ms));

// Every process below `pid`. The slot runner's `timeout` moves the suite into a process group of its own, so killing
// our child's group alone would leave the suite (and its browser) running while the slot already looks free.
function tree(pid) {
  let rows = [];
  try { rows = execFileSync('ps', ['-eo', 'pid=,ppid='], { encoding: 'utf8' }).trim().split('\n').map(l => l.trim().split(/\s+/).map(Number)); } catch (e) { return [pid]; }
  const out = [pid];
  for (let i = 0; i < out.length; i++) for (const [p, pp] of rows) if (pp === out[i] && !out.includes(p)) out.push(p);
  return out;
}

// Someone else's run-suite (running or waiting for a slot): any run-suite process that is not one of ours.
function othersWaiting() {
  try {
    const rows = execFileSync('ps', ['-eo', 'pid=,args='], { encoding: 'utf8' }).trim().split('\n').map(l => l.trim().match(/^(\d+)\s+(.*)$/)).filter(Boolean);
    const ours = new Set([...children].flatMap(c => tree(c.pid)));
    return rows.some(([, pid, args]) => /\brun-suite\b/.test(args) && !ours.has(Number(pid)));
  } catch (e) { return true; }
}

// Runs one command with its output in `log`; stops it and everything it started after `secs`.
function exec(cmd, args, { env, log, secs, append }) {
  return new Promise(resolve => {
    const fd = fs.openSync(log, append ? 'a' : 'w');
    const t0 = Date.now();
    const child = spawn(cmd, args, { cwd: root, env, stdio: ['ignore', fd, fd], detached: true });
    children.add(child);
    let timedOut = false, done = false;
    const kill = sig => { try { process.kill(-child.pid, sig); } catch (e) { /* already gone */ } };
    // SIGTERM first: Playwright closes its browser on it
    const timer = setTimeout(() => { timedOut = true; const all = tree(child.pid); for (const p of all) { try { process.kill(p, 'SIGTERM'); } catch (e) { /* gone */ } } setTimeout(() => { for (const p of all) { try { process.kill(p, 'SIGKILL'); } catch (e) { /* gone */ } } kill('SIGKILL'); }, 5000); }, secs * 1000);
    const finish = (code, signal) => {
      if (done) return; done = true;
      clearTimeout(timer); children.delete(child); try { fs.closeSync(fd); } catch (e) { /* closed */ }
      kill('SIGKILL');                                       // nothing left in the suite's process group outlives it
      resolve({ code, signal, timedOut, secs: (Date.now() - t0) / 1000 });
    };
    child.on('error', e => { fs.appendFileSync(log, `\n[all.mjs] could not start ${cmd}: ${e.message}\n`); finish(127, null); });
    child.on('close', finish);
  });
}

function verdict(r, text) {
  const { pass, fail, skipped } = count(text);
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  const summary = lines.filter(l => /PASSED|FAILED|NOT FULLY RESTORED|RESTORED EVERY PAGE|SWEEP CLEAN|^ERRORS:|SUBMIT|shots done/.test(l)).pop() || '';
  if (r.timedOut || r.code === 124) return { result: 'TIMEOUT', pass, fail, skipped, note: `no result after ${fmt(r.secs)}; last line: ${(lines.pop() || '').slice(0, 120)}` };
  // exit 0 is the suite's own verdict: undo and refill print ✗ for pages they only report (controls no one can empty)
  if (r.code === 0) return { result: 'PASS', pass, fail: 0, skipped, note: fail ? `${fail} ✗ line(s) reported, not failures (exit 0)` : '' };
  if (r.code === 1 && (fail || summary)) return { result: 'FAIL', pass, fail, skipped, note: summary.slice(0, 120) };
  const err = lines.filter(l => /Error|error:|Exception|Timeout|Target .*closed|Cannot|ENOENT|EADDRINUSE/.test(l)).pop() || lines.pop() || '(no output at all)';
  return { result: 'CRASH', pass, fail, skipped, note: `exit ${r.code ?? r.signal}: ${err.slice(0, 140)}` };
}

async function runSuite(s, slot) {
  const port = BASE + 10 * slot;
  const log = path.join(OUT, `${s.name}.log`);
  const tmp = path.join(tmpRoot, s.name); fs.rmSync(tmp, { recursive: true, force: true }); fs.mkdirSync(tmp, { recursive: true });
  const env = { ...process.env, AP_PORT: String(port), TMPDIR: tmp, AGENT: process.env.AGENT || 'all', PRISM_DIST: path.join(tmp, 'dist'), ...(s.env || {}) };
  const secs = timeoutOf(s);
  const args = [path.join('test', s.name + '.mjs')];
  if (s.name === 'scale') {
    if (!fs.existsSync(LISTINGS)) return { name: s.name, result: 'SKIP', pass: 0, fail: 0, secs: 0, log: '', note: `no listings file (${path.relative(root, LISTINGS)}; set AP_LISTINGS)` };
    args.push(LISTINGS);
  }
  console.log(`${new Date().toTimeString().slice(0, 8)} start ${s.name} (ports ${port}…${port + 9}, timeout ${secs} s)`);
  let r, waited = 0;
  const t0 = Date.now();
  for (;;) {
    r = RUNNER ? await exec(RUNNER, [String(secs), 'node', ...args], { env, log, secs: secs + 200 })
      : await exec('node', args, { env, log, secs });
    if (!(RUNNER && r.code === 75)) break;                   // 75: both shared slots busy for 150 s; wait and queue again
    waited += r.secs + 15;
    if (waited > 1800 * SLOW) break;
    await sleep(15000);
  }
  const text = fs.readFileSync(log, 'utf8');
  const v = RUNNER && r.code === 75 ? { result: 'BUSY', pass: 0, fail: 0, note: 'no free test slot for 30 min' } : verdict(r, text);
  fs.rmSync(tmp, { recursive: true, force: true });
  const res = { name: s.name, ...v, secs: (Date.now() - t0) / 1000, log: path.relative(root, log) };
  console.log(`${new Date().toTimeString().slice(0, 8)} ${res.result.padEnd(7)} ${s.name}: ${v.pass} passed, ${v.fail} failed, ${fmt(res.secs)}${v.note ? ' — ' + v.note : ''}`);
  return res;
}

async function runUnits() {
  const log = path.join(OUT, 'unit.log'); fs.writeFileSync(log, '');
  const t0 = Date.now(); let ok = 0; const bad = []; let checks = 0;
  console.log(`${new Date().toTimeString().slice(0, 8)} start unit (${UNIT.length} files)`);
  for (const f of UNIT) {
    fs.appendFileSync(log, `\n===== test/unit/${f}\n`);
    const before = fs.readFileSync(log, 'utf8').length;
    const r = await exec('node', [path.join('test', 'unit', f)], { env: { ...process.env }, log, secs: Math.round(180 * SLOW), append: true });
    checks += count(fs.readFileSync(log, 'utf8').slice(before)).pass;
    if (r.code === 0 && !r.timedOut) ok++; else bad.push(f + (r.timedOut ? ' (timeout)' : ''));
  }
  const res = { name: 'unit', result: bad.length ? 'FAIL' : 'PASS', pass: ok, fail: bad.length, secs: (Date.now() - t0) / 1000, log: path.relative(root, log), note: (bad.length ? 'failing: ' + bad.join(', ') + '; ' : '') + `counts are files (${checks} ✓ lines)` };
  console.log(`${new Date().toTimeString().slice(0, 8)} ${res.result.padEnd(7)} unit: ${ok} of ${UNIT.length} files passed${bad.length ? ' — failing: ' + bad.join(', ') : ''}`);
  return res;
}

const stop = sig => {
  const all = [...children].flatMap(c => tree(c.pid));
  for (const p of all) { try { process.kill(p, 'SIGTERM'); } catch (e) { /* gone */ } }       // browsers close on SIGTERM
  setTimeout(() => { for (const p of all) { try { process.kill(p, 'SIGKILL'); } catch (e) { /* gone */ } } console.log(`\n[all.mjs] stopped by ${sig}`); process.exit(130); }, 3000);
};
process.on('SIGINT', () => stop('SIGINT')); process.on('SIGTERM', () => stop('SIGTERM'));

const started = Date.now();
console.log(`Prism tests — ${root}\nports ${BASE}…${BASE + 10 * JOBS - 1}, ${JOBS} at a time, slot runner: ${RUNNER || 'none'}, logs in ${path.relative(root, OUT) || OUT}\n`);
if (runUnit) results.push(await runUnits());
const queue = [...plan];
await Promise.all(Array.from({ length: Math.min(JOBS, queue.length) }, async (_, slot) => {
  if (slot) await sleep(3000);                              // don't start two browsers in the same second
  for (let s, n = 0; (s = queue.shift()); n++) {
    if (n && GAP && othersWaiting()) await sleep(GAP * 1000);   // a free slot goes to whoever else is waiting first
    results.push(await runSuite(s, slot));
  }
}));

// table, in run order
const order = ['unit', ...plan.map(s => s.name)];
results.sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
const rows = [['suite', 'result', 'passed', 'failed', 'skipped', 'time', 'log'], ...results.map(r => [r.name, r.result, String(r.pass), String(r.fail), String(r.skipped || 0), fmt(r.secs), r.log])];
const w = rows[0].map((_, i) => Math.max(...rows.map(r => r[i].length)));
const line = r => r.map((c, i) => (i >= 2 && i <= 5 ? c.padStart(w[i]) : c.padEnd(w[i]))).join('  ').trimEnd();
const ran = results.filter(r => r.result !== 'SKIP');
const good = ran.every(r => r.result === 'PASS') && ran.length > 0;
const notes = results.filter(r => r.note && !(r.name === 'unit' && r.result === 'PASS')).map(r => `  ${r.name}: ${r.note}`);
const table = [line(rows[0]), w.map(n => '-'.repeat(n)).join('  '), ...rows.slice(1).map(line)].join('\n');
const text = `\n${table}\n${notes.length ? '\nNotes:\n' + notes.join('\n') + '\n' : ''}${notRun.length ? `\nNot run: ${only.length ? `${notRun.length} suites not in --only` : notRun.map(s => `${s.name} (${s.why})`).join(', ')}\n` : ''}` +
  `\nOVERALL: ${good ? 'PASS' : 'FAIL'} — ${ran.filter(r => r.result === 'PASS').length} of ${ran.length} passed` +
  `${ran.filter(r => r.result !== 'PASS').length ? ' (not passing: ' + ran.filter(r => r.result !== 'PASS').map(r => `${r.name} ${r.result}`).join(', ') + ')' : ''}, ${fmt((Date.now() - started) / 1000)} in all\n`;
console.log(text);
fs.writeFileSync(path.join(OUT, 'summary.txt'), text.trimStart());
fs.writeFileSync(path.join(OUT, 'summary.json'), JSON.stringify({ ok: good, base: BASE, jobs: JOBS, results, notRun, at: new Date().toISOString() }, null, 1));
fs.rmSync(tmpRoot, { recursive: true, force: true });
process.exit(good ? 0 : 1);
