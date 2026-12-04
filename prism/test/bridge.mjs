/* Prism helper for Claude Code (bridge/): framing, ping, run, every failure code, timeouts, cancel, the
   one-run-at-a-time lock and cleanup, all with the stub `claude` in test/stub-claude (the real claude never runs:
   the hosts get a PATH and HOME that hold no other claude, and the suite checks that first).
   Hosts tested:
   - bridge/prism-claude-host.py (macOS/Linux), installed with bridge/install-posix.sh into a temp folder;
   - bridge/prism-claude-host.ps1 (Windows) under PowerShell 7 when it is available: env PWSH=<path to pwsh>,
     or pwsh on PATH. Without it those checks are skipped, not failed. Windows-only parts (registry, taskkill,
     cmd.exe) can't run here; the ps1 takes its Core branch for the tree kill.
   Also checks the one-file setup bridge/prism-claude-setup.cmd (up to date, ASCII, CRLF, one placeholder) and,
   under pwsh, that its installer section extracts and writes the helper files.
   With E2E=1 (needs a Playwright slot), Chromium loads a tiny test extension and calls the installed Python host
   through chrome.runtime.sendNativeMessage and connectNative.
   Run: node test/bridge.mjs          (AP_PORT is not needed: nothing listens on a port) */
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(new URL('..', import.meta.url).pathname);
const bridge = path.join(root, 'bridge');
const stubDir = path.join(root, 'test', 'stub-claude');
const fails = [];
const check = (cond, msg, extra) => { if (cond) console.log('  ✓', msg); else { console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 600) : ''); fails.push(msg); } };
const skip = (msg) => console.log('  - skipped:', msg);
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ap-bridge-'));
const home = path.join(tmp, 'home'); fs.mkdirSync(home);
const nodeBin = path.join(tmp, 'nodebin'); fs.mkdirSync(nodeBin);
fs.symlinkSync(process.execPath, path.join(nodeBin, 'node'));   // the stub's "#!/usr/bin/env node" needs node, nothing else from its folder
const runTmp = path.join(tmp, 'runs'); fs.mkdirSync(runTmp);     // TMPDIR of the hosts: where their run folders go
const logFile = path.join(tmp, 'stub.log');
const ORIGIN = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop/';
const SAFE_PATH = [stubDir, nodeBin, '/usr/bin', '/bin'].join(':');
const NO_CLAUDE_PATH = [nodeBin, '/usr/bin', '/bin'].join(':');

function stubLog() {
  try { return fs.readFileSync(logFile, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; }
}
// A killed process whose parent is gone stays in the table as a zombie until something reaps it (a container's first
// process often never does), and kill(pid, 0) still finds it: a zombie counts as dead here.
const alive = (pid) => {
  try { process.kill(pid, 0); } catch { return false; }
  try { return fs.readFileSync(`/proc/${pid}/stat`, 'utf8').replace(/^.*\)\s+/, '')[0] !== 'Z'; } catch { return true; }
};
const runFolders = () => fs.readdirSync(runTmp).filter((n) => n.startsWith('prism-claude-'));

/* One host process. send() frames a message; next() resolves with the next reply, or { exited: code } when the
   process ends first. Any byte on stdout that is not part of a well-formed frame is recorded in `junk`. */
class Host {
  constructor(cmd, args, env = {}) {
    this.p = spawn(cmd, args, { stdio: ['pipe', 'pipe', 'pipe'], env: { PATH: SAFE_PATH, HOME: home, TMPDIR: runTmp, STUB_CLAUDE_LOG: logFile, LANG: 'C.UTF-8', ...env } });
    this.buf = Buffer.alloc(0); this.replies = []; this.waiters = []; this.err = ''; this.junk = 0; this.code = undefined; this.bytes = 0;
    this.p.stdout.on('data', (d) => { this.bytes += d.length; this.buf = Buffer.concat([this.buf, d]); this.drain(); });
    this.p.stderr.on('data', (d) => { this.err += d; });
    this.p.stdin.on('error', () => {});
    this.exited = new Promise((r) => this.p.on('exit', (c) => { this.code = c; if (this.buf.length) this.junk += this.buf.length; this.flush(); r(c); }));
  }
  drain() {
    while (this.buf.length >= 4) {
      const n = this.buf.readUInt32LE(0);
      if (n > 1024 * 1024) { this.junk += this.buf.length; this.buf = Buffer.alloc(0); return; }
      if (this.buf.length < 4 + n) return;
      const text = this.buf.subarray(4, 4 + n).toString('utf8'); this.buf = this.buf.subarray(4 + n);
      let obj; try { obj = JSON.parse(text); } catch { obj = { unparsable: text.slice(0, 200) }; this.junk += n; }
      this.replies.push(obj); this.flush();
    }
  }
  flush() {
    while (this.waiters.length && (this.replies.length || this.code !== undefined)) {
      const w = this.waiters.shift();
      w(this.replies.length ? this.replies.shift() : { exited: this.code });
    }
  }
  send(obj) { this.sendRaw(Buffer.from(JSON.stringify(obj), 'utf8')); }
  sendRaw(body, announce) { const h = Buffer.alloc(4); h.writeUInt32LE(announce ?? body.length); this.p.stdin.write(Buffer.concat([h, body])); }
  next(ms = 30000) {
    return new Promise((resolve) => {
      const t = setTimeout(() => { const i = this.waiters.indexOf(f); if (i >= 0) this.waiters.splice(i, 1); resolve({ timedOut: true }); }, ms);
      const f = (v) => { clearTimeout(t); resolve(v); };
      this.waiters.push(f); this.flush();
    });
  }
  async ask(obj, ms) { this.send(obj); return this.next(ms); }
  close() { try { this.p.stdin.end(); } catch {} }
  async done(ms = 15000) { this.close(); const t = setTimeout(() => this.p.kill('SIGKILL'), ms); await this.exited; clearTimeout(t); return this.code; }
}

const EXPECTED_ARGS = (model) => ['-p', '--output-format', 'json', ...(model ? ['--model', model] : []),
  '--system-prompt-file', 'system.txt', '--tools', '', '--disallowedTools', '*', '--strict-mcp-config', '--mcp-config', 'mcp.json',
  '--setting-sources', '', '--permission-mode', 'dontAsk', '--disable-slash-commands', '--no-session-persistence', '--max-turns', '1'];

async function hostChecks(label, start) {
  console.log(`\n${label}`);
  const one = async (obj, env, ms) => { const h = start(env); const r = await h.ask(obj, ms); await h.done(); return { r, h }; };

  // Caller check: another extension (or none) gets nothing at all.
  {
    const h = start({}, 'chrome-extension://ponmlkjihgfedcbaponmlkjihgfedcba/');
    h.send({ type: 'ping' });
    const code = await h.done();
    check(code !== 0 && h.bytes === 0, `${label}: another extension's origin -> exits, writes nothing`, { code, bytes: h.bytes, err: h.err.slice(0, 200) });
  }

  // Ping.
  {
    const { r, h } = await one({ type: 'ping' });
    check(r.ok === true && r.type === 'pong' && r.claude?.found === true && /^2\.1\.300/.test(r.claude?.version || '') && r.signedIn === true
      && r.auth === 'claude.ai' && r.ready === true && r.apiKeyInEnv === false && typeof r.host === 'string' && typeof r.message === 'string',
    `${label}: ping -> found, version, signed in, ready`, r);
    check(h.junk === 0 && h.code === 0, `${label}: stdout held only frames, exit 0`, { junk: h.junk, code: h.code, err: h.err.slice(0, 300) });
  }
  {
    const { r } = await one({ type: 'ping' }, { STUB_CLAUDE_AUTH: 'none' });
    check(r.ready === false && r.signedIn === false && r.error === 'not-signed-in' && /sign/i.test(r.message), `${label}: ping, signed out -> not-signed-in`, r);
  }
  {
    const { r } = await one({ type: 'ping' }, { STUB_CLAUDE_AUTH: 'missing' });
    check(r.ready === true && r.signedIn === null, `${label}: ping, claude without "auth status" -> signedIn null, ready`, r);
  }
  {
    const { r } = await one({ type: 'ping' }, { PATH: NO_CLAUDE_PATH });
    check(r.ok === true && r.ready === false && r.claude?.found === false && r.error === 'not-installed' && /install/i.test(r.message), `${label}: ping, no claude -> not-installed`, r);
  }
  {
    const { r } = await one({ type: 'ping' }, { ANTHROPIC_API_KEY: 'sk-ant-test-not-a-real-key' });
    check(r.apiKeyInEnv === true, `${label}: ping reports an API key in the environment`, r);
  }

  // A good run: text, model, usage, exact command line, clean folder, env switches, key removed.
  {
    fs.rmSync(logFile, { force: true });
    const prompt = 'Write one line about Ada Lovelace. Unicode: é ✓ 😀 “quotes” \\ "dq" & | > ^ % !';
    const system = 'You are brief. Ünïcödé system text.';
    const { r, h } = await one({ type: 'run', id: 'r1', system, prompt, model: 'sonnet', timeoutSec: 60 }, { ANTHROPIC_API_KEY: 'sk-ant-test-not-a-real-key', ANTHROPIC_AUTH_TOKEN: 'x' });
    check(r.ok === true && r.id === 'r1' && r.text === `Echo: ${prompt} | System: ${system}`, `${label}: run -> the answer text, byte for byte (UTF-8 both ways)`, r);
    check(r.model === 'claude-stub-5' && r.usage?.input_tokens === 42 && r.usage?.output_tokens === 7 && r.costUsd === 0.0123 && typeof r.ms === 'number', `${label}: run -> model, usage, cost, ms`, r);
    const e = stubLog().find((x) => x.cmd === 'print') || {};
    check(JSON.stringify(e.argv) === JSON.stringify(EXPECTED_ARGS('sonnet')), `${label}: exact claude arguments (no tools, no MCP, no settings, no session)`, e.argv);
    check(JSON.stringify(e.files) === '["mcp.json","system.txt"]' && e.mcpConfig === '{"mcpServers":{}}' && e.systemPrompt === system && e.stdinHasBom === false,
      `${label}: claude ran in a folder with only system.txt + mcp.json, prompt on stdin without BOM`, e);
    check(path.basename(e.cwd || '').startsWith('prism-claude-') && path.dirname(e.cwd || '') === fs.realpathSync(runTmp) && !fs.existsSync(e.cwd), `${label}: run folder was new, in TMP, and is deleted`, e.cwd);
    const env = e.env || {};
    check(['CLAUDE_CODE_SAFE_MODE', 'CLAUDE_CODE_DISABLE_CLAUDE_MDS', 'CLAUDE_CODE_DISABLE_AUTO_MEMORY', 'CLAUDE_CODE_SKIP_PROMPT_HISTORY', 'CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC'].every((k) => env[k] === '1')
      && env.ANTHROPIC_API_KEY === null && env.ANTHROPIC_AUTH_TOKEN === null && env.PRISM_ORIGIN === null, `${label}: env switches set, API key and token removed`, env);
    check(h.junk === 0, `${label}: run wrote only frames`, h.junk);
  }
  {
    fs.rmSync(logFile, { force: true });
    const { r } = await one({ type: 'run', id: 7, system: '', prompt: 'Hello' });
    const e = stubLog().find((x) => x.cmd === 'print') || {};
    check(r.ok === true && r.id === 7 && JSON.stringify(e.argv) === JSON.stringify(EXPECTED_ARGS('')) && e.systemPrompt && e.systemPrompt.length > 10, `${label}: no model -> no --model; empty system -> a short neutral one`, { r, argv: e.argv });
  }

  // Requests that are refused before anything runs.
  fs.rmSync(logFile, { force: true });
  for (const model of ['sonnet; rm -rf ~', 'Sonnet', '--tools', 'a b', 'x'.repeat(80), 42]) {
    const { r } = await one({ type: 'run', id: 'm', prompt: 'hi', model });
    check(r.ok === false && r.error === 'unknown' && r.id === 'm', `${label}: model ${JSON.stringify(String(model).slice(0, 20))} -> refused`, r);
  }
  for (const [what, msg] of [['no prompt', { type: 'run', id: 'p' }], ['blank prompt', { type: 'run', id: 'p', prompt: '  ' }], ['system not text', { type: 'run', id: 'p', prompt: 'x', system: { a: 1 } }], ['timeoutSec not a number', { type: 'run', id: 'p', prompt: 'x', timeoutSec: 'soon' }]]) {
    const { r } = await one(msg);
    check(r.ok === false && r.error === 'unknown', `${label}: ${what} -> unknown`, r);
  }
  check(!stubLog().some((x) => x.cmd === 'print'), `${label}: none of the refused requests started claude`);
  {
    const big = 'a'.repeat(300001);
    const { r } = await one({ type: 'run', id: 'big', prompt: big });
    const { r: r2 } = await one({ type: 'run', id: 'big2', prompt: 'é'.repeat(100000), system: 'é'.repeat(50001) });
    check(r.error === 'too-large' && r2.error === 'too-large' && r.id === 'big', `${label}: system + prompt over 300 KB (UTF-8 bytes) -> too-large`, { r, r2 });
  }
  {
    const h = start();
    h.sendRaw(Buffer.from('{"type":"ping"}'), 5 * 1024 * 1024);   // announces 5 MB, sends 15 bytes
    const t0 = Date.now();
    const r = await h.next(15000);
    const code = await h.done();
    check(r.ok === false && r.error === 'too-large' && Date.now() - t0 < 10000 && code === 0, `${label}: frame announcing 5 MB -> too-large at once, without reading the body, then exit`, { r, code });
  }
  {
    const h = start();
    h.sendRaw(Buffer.from('{not json'));
    const r1 = await h.next();
    h.send([1, 2]);
    const r2 = await h.next();
    h.send({ type: 'shell', id: 'u', cmd: 'calc' });
    const r3 = await h.next();
    h.send({ type: 'ping' });
    const r4 = await h.next();
    await h.done();
    check(r1.error === 'unknown' && r2.error === 'unknown' && r3.error === 'unknown' && r3.id === 'u' && r4.type === 'pong', `${label}: bad JSON, an array, an unknown type -> unknown, and the host keeps going`, { r1, r2, r3, r4: r4.type });
  }

  // Failures from claude, mapped to codes.
  for (const [mode, code, re] of [['not-signed-in', 'not-signed-in', /sign/i], ['limit', 'limit', /limit/i], ['no-access', 'no-access', /plan|access/i],
    ['crash', 'failed', /stub crashed on purpose/], ['badflag', 'failed', /claude update/], ['nonjson', 'failed', /couldn't finish/], ['maxturns', 'failed', /one turn/]]) {
    const { r } = await one({ type: 'run', id: mode, prompt: `[[stub:${mode}]] hi` });
    check(r.ok === false && r.error === code && re.test(r.message || '') && r.id === mode, `${label}: claude says ${mode} -> ${code}`, r);
  }
  {
    const { r, h } = await one({ type: 'run', id: 'huge', prompt: '[[stub:huge]] hi' });
    check(r.ok === false && r.error === 'too-large' && h.junk === 0, `${label}: answer over 1 MB -> too-large, never a broken frame`, { r, junk: h.junk });
  }

  // Several requests on one connection (connectNative), in order.
  {
    const h = start();
    const a = await h.ask({ type: 'ping' });
    const b = await h.ask({ type: 'run', id: 'c1', prompt: 'one' });
    const c = await h.ask({ type: 'run', id: 'c2', prompt: 'two' });
    await h.done();
    check(a.type === 'pong' && b.id === 'c1' && b.text?.startsWith('Echo: one') && c.id === 'c2' && c.text?.startsWith('Echo: two') && h.junk === 0, `${label}: ping + two runs on one connection`, { b, c });
  }

  // Timeout: the whole tree is killed (claude and the child it started), the folder is gone.
  {
    fs.rmSync(logFile, { force: true });
    const t0 = Date.now();
    const { r } = await one({ type: 'run', id: 'slow', prompt: '[[stub:hang]] hi', timeoutSec: 1 }, {}, 40000);   // clamped up to 10 s
    const took = Date.now() - t0;
    await pause(300);
    const log = stubLog();
    const print = log.find((x) => x.cmd === 'print') || {};
    const child = (log.find((x) => x.cmd === 'hang-child') || {}).childPid;
    check(r.ok === false && r.error === 'timeout' && /10 seconds/.test(r.message) && took >= 9500 && took < 25000, `${label}: timeoutSec 1 is raised to 10 s, then timeout`, { r, took });
    check(print.pid && !alive(print.pid) && child && !alive(child), `${label}: timeout killed claude and its child process`, { pid: print.pid, child });
    check(runFolders().length === 0, `${label}: no run folder left after the timeout`, runFolders());
  }

  // Cancel: Chrome closes the port (stdin EOF) while claude runs.
  {
    fs.rmSync(logFile, { force: true });
    const h = start();
    h.send({ type: 'run', id: 'cancel', prompt: '[[stub:hang]] hi', timeoutSec: 120 });
    for (let i = 0; i < 50 && !stubLog().some((x) => x.cmd === 'hang-child'); i++) await pause(100);
    const t0 = Date.now();
    const code = await h.done(15000);
    await pause(300);
    const log = stubLog();
    const pid = (log.find((x) => x.cmd === 'print') || {}).pid;
    const child = (log.find((x) => x.cmd === 'hang-child') || {}).childPid;
    check(code === 0 && Date.now() - t0 < 8000 && h.replies.length === 0, `${label}: stdin closed mid-run -> host stops quickly, no reply`, { code, ms: Date.now() - t0 });
    check(pid && !alive(pid) && child && !alive(child) && runFolders().length === 0, `${label}: cancel killed claude + child and removed the folder`, { pid, child, left: runFolders() });
  }

  // One run at a time across host processes.
  {
    const t0 = Date.now();
    const a = start(); const b = start();
    const [ra, rb] = await Promise.all([a.ask({ type: 'run', id: 'A', prompt: '[[stub:slow:2]] a' }, 30000), b.ask({ type: 'run', id: 'B', prompt: '[[stub:slow:2]] b' }, 30000)]);
    await Promise.all([a.done(), b.done()]);
    const took = Date.now() - t0;
    check(ra.ok && rb.ok && took >= 4000, `${label}: two hosts at once -> the runs take turns (${(took / 1000).toFixed(1)} s for 2 x 2 s)`, { ra, rb, took });
  }
  check(runFolders().length === 0, `${label}: no run folders left at the end`, runFolders());
}

try {
  // Safety first: nothing the hosts can reach may be the real claude.
  const reachable = [stubDir, nodeBin, '/usr/bin', '/bin', path.join(home, '.local/bin'), path.join(home, '.claude/local'), '/opt/homebrew/bin', '/usr/local/bin']
    .map((d) => path.join(d, 'claude')).filter((p) => fs.existsSync(p) && path.dirname(p) !== stubDir);
  if (reachable.length) { check(false, 'a real claude is reachable from the test PATH, refusing to run', reachable); throw new Error('unsafe'); }

  // The one-file setup and the sources it is built from.
  console.log('\nsetup file');
  const mk = spawnSync(process.execPath, [path.join(bridge, 'make-setup.mjs'), '--check'], { encoding: 'utf8' });
  check(mk.status === 0, 'bridge/prism-claude-setup.cmd is up to date with its sources', mk.stderr);
  const setup = fs.readFileSync(path.join(bridge, 'prism-claude-setup.cmd'), 'latin1');
  check(!/[^\x00-\x7e]/.test(setup) && !/[^\r]\n/.test(setup) && setup.split('{{PRISM_EXTENSION_ID}}').length === 2, 'setup: ASCII, CRLF only, the placeholder once', null);
  const marks = setup.match(/^#PRISM:[A-Z]+.*$/gm) || [];
  check(JSON.stringify(marks.map((m) => m.trim())) === JSON.stringify(['#PRISM:INSTALLER', '#PRISM:FILE prism-claude-host.ps1', '#PRISM:FILE prism-claude-host.cmd', '#PRISM:FILE uninstall-windows.ps1', '#PRISM:END']), 'setup: sections in order', marks);
  for (const f of fs.readdirSync(bridge).filter((n) => /\.(ps1|cmd)$/.test(n))) {
    const b = fs.readFileSync(path.join(bridge, f), 'latin1');
    check(!/[^\x00-\x7e]/.test(b) && !b.startsWith('\xef\xbb\xbf') && (!f.endsWith('.cmd') || !/[^\r]\n/.test(b)), `bridge/${f}: ASCII, no BOM${f.endsWith('.cmd') ? ', CRLF' : ''}`);
  }

  // POSIX host, installed the way install-posix.sh does it.
  const posixDest = path.join(tmp, 'bridge-posix'); const nmh = path.join(tmp, 'nmh');
  const inst = spawnSync('sh', [path.join(bridge, 'install-posix.sh'), 'abcdefghijklmnopabcdefghijklmnop'], { encoding: 'utf8', env: { ...process.env, HOME: home, PRISM_BRIDGE_DIR: posixDest, PRISM_NMH_DIRS: `${nmh}/a:${nmh}/b` } });
  let man = {}; try { man = JSON.parse(fs.readFileSync(path.join(nmh, 'b', 'com.prism.claude.json'), 'utf8')); } catch {}
  check(inst.status === 0 && man.name === 'com.prism.claude' && man.type === 'stdio' && man.path === path.join(posixDest, 'prism-claude-host.py') && JSON.stringify(man.allowed_origins) === JSON.stringify([ORIGIN])
    && fs.existsSync(path.join(nmh, 'a', 'com.prism.claude.json')) && fs.statSync(man.path).mode & 0o100, 'install-posix.sh: host + manifests written, exact origin, absolute path', { out: inst.stdout + inst.stderr, man });
  const bad = spawnSync('sh', [path.join(bridge, 'install-posix.sh'), 'not-an-id'], { encoding: 'utf8', env: { ...process.env, HOME: home, PRISM_BRIDGE_DIR: path.join(tmp, 'x'), PRISM_NMH_DIRS: path.join(tmp, 'y') } });
  check(bad.status !== 0 && !fs.existsSync(path.join(tmp, 'x')), 'install-posix.sh: a bad id is refused before anything is written');

  await hostChecks('POSIX host (python3)', (env = {}, origin = ORIGIN) => new Host(man.path, [origin], env));

  // Windows host under PowerShell 7, when we have one.
  const pwsh = process.env.PWSH || ['/usr/bin/pwsh', '/usr/local/bin/pwsh', '/opt/microsoft/powershell/7/pwsh'].find((p) => fs.existsSync(p));
  if (!pwsh || !fs.existsSync(pwsh)) {
    skip('PowerShell host (no pwsh: set PWSH=<path to pwsh> to run these)');
  } else {
    const psDir = path.join(tmp, 'bridge-ps'); fs.mkdirSync(psDir);
    fs.copyFileSync(path.join(bridge, 'prism-claude-host.ps1'), path.join(psDir, 'prism-claude-host.ps1'));
    fs.writeFileSync(path.join(psDir, 'com.prism.claude.json'), JSON.stringify({ name: 'com.prism.claude', description: 'test', path: 'prism-claude-host.cmd', type: 'stdio', allowed_origins: [ORIGIN] }));
    await hostChecks('PowerShell host (pwsh)', (env = {}, origin = ORIGIN) => new Host(pwsh, ['-NoLogo', '-NoProfile', '-NonInteractive', '-File', path.join(psDir, 'prism-claude-host.ps1'), origin], env));

    // The installer section of the setup file, as the .cmd header runs it. Registry calls can't work off
    // Windows, so this stops there: it checks the extraction and the files written before that point.
    console.log('\nsetup installer (pwsh, up to the registry step)');
    const lad = path.join(tmp, 'localappdata'); fs.mkdirSync(lad);
    const setupCopy = path.join(tmp, 'Prism-Claude-Setup.cmd');
    fs.writeFileSync(setupCopy, setup.replace('{{PRISM_EXTENSION_ID}}', 'abcdefghijklmnopabcdefghijklmnop'), 'latin1');
    const boot = /-Command "([^"]+)"/.exec(setup)[1].replace('{{PRISM_EXTENSION_ID}}', 'abcdefghijklmnopabcdefghijklmnop');
    const run = spawnSync(pwsh, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', boot], { encoding: 'utf8', env: { PATH: SAFE_PATH, HOME: home, TMPDIR: runTmp, LOCALAPPDATA: lad, PRISM_SETUP_FILE: setupCopy }, timeout: 60000 });
    const dest = path.join(lad, 'Prism\\bridge');   // Join-Path keeps the backslash on Linux: one folder named "Prism\bridge"
    const dest2 = fs.existsSync(dest) ? dest : path.join(lad, 'Prism', 'bridge');
    const same = (n) => { try { return fs.readFileSync(path.join(dest2, n), 'utf8') === fs.readFileSync(path.join(bridge, n), 'utf8').replace(/\r?\n/g, '\r\n'); } catch { return false; } };
    let wm = null; let bom = true;
    try { const raw = fs.readFileSync(path.join(dest2, 'com.prism.claude.json')); bom = raw[0] === 0xef; wm = JSON.parse(raw.toString('utf8')); } catch {}
    check(['prism-claude-host.ps1', 'prism-claude-host.cmd', 'uninstall-windows.ps1'].every(same), 'setup: the embedded helper files come out identical to bridge/ (CRLF)', { out: (run.stdout + run.stderr).slice(0, 600) });
    check(wm && !bom && wm.name === 'com.prism.claude' && wm.type === 'stdio' && JSON.stringify(wm.allowed_origins) === JSON.stringify([ORIGIN]) && /prism-claude-host\.cmd$/.test(wm.path), 'setup: manifest is BOM-less JSON with the exact origin', wm);
    check(fs.existsSync(path.join(dest2, 'uninstall.cmd')) && /Registry|PlatformNotSupported|registry/i.test(run.stdout + run.stderr), 'setup: wrote uninstall.cmd, then stopped at the (Windows-only) registry step', (run.stdout + run.stderr).slice(-400));
    const noId = spawnSync(pwsh, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', /-Command "([^"]+)"/.exec(setup)[1]], { encoding: 'utf8', env: { PATH: SAFE_PATH, HOME: home, LOCALAPPDATA: path.join(tmp, 'lad2'), PRISM_SETUP_FILE: path.join(bridge, 'prism-claude-setup.cmd') }, timeout: 60000 });
    check(noId.status === 1 && /no extension ID/.test(noId.stdout) && !fs.existsSync(path.join(tmp, 'lad2')), 'setup: the template without an id stops before writing anything', noId.stdout.slice(0, 300));
  }

  if (process.env.E2E === '1') await e2e(man.path);
  else skip('Chromium end to end (set E2E=1)');
} catch (e) {
  console.log('  ✗ test crashed:', e && e.stack || e); fails.push('crash');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

/* Chromium -> native messaging -> installed Python host -> stub claude. A throwaway extension with the
   nativeMessaging permission (Prism's own optional permission needs a click to grant). */
async function e2e(hostPath) {
  console.log('\nChromium end to end');
  const { chromium } = await import('./pw.mjs');
  const ext = path.join(tmp, 'ext'); fs.mkdirSync(ext);
  fs.writeFileSync(path.join(ext, 'manifest.json'), JSON.stringify({ manifest_version: 3, name: 'bridge test', version: '1', permissions: ['nativeMessaging'], background: { service_worker: 'sw.js' } }));
  fs.writeFileSync(path.join(ext, 'sw.js'), `
    self.oneShot = (msg) => chrome.runtime.sendNativeMessage('com.prism.claude', msg).catch((e) => ({ chromeError: e.message }));
    self.viaPort = (msgs) => new Promise((resolve) => {
      const port = chrome.runtime.connectNative('com.prism.claude'); const got = [];
      port.onMessage.addListener((m) => { got.push(m); if (got.length === msgs.length) { port.disconnect(); resolve(got); } });
      port.onDisconnect.addListener(() => resolve(got.concat([{ disconnected: chrome.runtime.lastError?.message || true }])));
      msgs.forEach((m) => port.postMessage(m));
    });`);
  const id = crypto.createHash('sha256').update(ext).digest('hex').slice(0, 32).replace(/[0-9a-f]/g, (c) => 'abcdefghijklmnop'[parseInt(c, 16)]);
  const userData = path.join(tmp, 'profile'); const nmhDir = path.join(userData, 'NativeMessagingHosts'); fs.mkdirSync(nmhDir, { recursive: true });
  const manifest = { name: 'com.prism.claude', description: 'test', path: hostPath, type: 'stdio', allowed_origins: [`chrome-extension://${id}/`] };
  fs.writeFileSync(path.join(nmhDir, 'com.prism.claude.json'), JSON.stringify(manifest));
  fs.writeFileSync(path.join(path.dirname(hostPath), 'com.prism.claude.json'), JSON.stringify(manifest));   // the host's own origin check
  const saved = { PATH: process.env.PATH, HOME: process.env.HOME, STUB_CLAUDE_LOG: process.env.STUB_CLAUDE_LOG };
  // Chromium hands its own environment to the host, so the safe PATH has to be ours while it runs.
  Object.assign(process.env, { PATH: `${SAFE_PATH}:${path.dirname(process.execPath)}`, STUB_CLAUDE_LOG: logFile });
  const ctx = await chromium.launchPersistentContext(userData, { headless: true, channel: 'chromium', env: { ...process.env, PATH: SAFE_PATH, HOME: home, TMPDIR: runTmp }, args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--no-first-run'] });
  try {
    let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
    check(sw.url().startsWith(`chrome-extension://${id}/`), 'e2e: test extension loaded with the expected id', sw.url());
    const pong = await sw.evaluate(() => self.oneShot({ type: 'ping' }));
    check(pong.type === 'pong' && pong.ready === true && pong.claude?.found, 'e2e: sendNativeMessage ping -> pong from the real host', pong);
    const run = await sw.evaluate(() => self.oneShot({ type: 'run', id: 'e', system: 'S', prompt: 'Héllo from Chromium' }));
    check(run.ok === true && run.text === 'Echo: Héllo from Chromium | System: S', 'e2e: sendNativeMessage run -> answer', run);
    const many = await sw.evaluate(() => self.viaPort([{ type: 'run', id: 'p1', prompt: 'one' }, { type: 'run', id: 'p2', prompt: '[[stub:limit]] two' }]));
    check(many[0]?.ok === true && many[1]?.error === 'limit', 'e2e: connectNative, two requests on one port', many);
    fs.writeFileSync(path.join(path.dirname(hostPath), 'com.prism.claude.json'), JSON.stringify({ ...manifest, allowed_origins: ['chrome-extension://ponmlkjihgfedcbaponmlkjihgfedcba/'] }));
    const refused = await sw.evaluate(() => self.oneShot({ type: 'ping' }));
    check(refused.chromeError && !refused.type, 'e2e: host refuses when its own manifest does not list the caller', refused);
  } finally {
    await ctx.close();
    Object.assign(process.env, saved);
  }
}

console.log(fails.length ? `\n${fails.length} failed` : '\nall passed');
process.exit(fails.length ? 1 : 0);
