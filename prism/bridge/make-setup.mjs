// Builds bridge/prism-claude-setup.cmd, the one-file Windows setup that Prism Settings offers.
//   node bridge/make-setup.mjs           writes the file
//   node bridge/make-setup.mjs --check   exits 1 if the file is out of date (test/bridge.mjs runs this)
//
// The .cmd is a short batch header that starts Windows PowerShell 5.1 on the text after it:
// install-windows.ps1, then the helper files it writes out, each after a "#PRISM:FILE <name>" line.
// Settings replaces {{PRISM_EXTENSION_ID}} with chrome.runtime.id before the download, so the
// helper only ever answers that extension. cmd.exe stops at "exit /b" and never reads the rest.
//
// Why this shape: double-clicking a .cmd works on every Windows 11 (a .ps1 opens in Notepad), the
// whole thing is plain text the user or a reviewer can read, and the files it writes carry no
// downloaded-file mark. Everything is ASCII with CRLF line endings, which cmd.exe and
// PowerShell 5.1 both read the same way on any code page.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(DIR, 'prism-claude-setup.cmd');
export const PLACEHOLDER = '{{PRISM_EXTENSION_ID}}';
const EMBEDDED = ['prism-claude-host.ps1', 'prism-claude-host.cmd', 'uninstall-windows.ps1'];
const PS = '"%SystemRoot%\\System32\\WindowsPowerShell\\v1.0\\powershell.exe"';

function read(name) {
  const text = fs.readFileSync(path.join(DIR, name), 'utf8').replace(/\r\n/g, '\n');
  const bad = [...text].findIndex((c) => c.charCodeAt(0) > 126 || (c.charCodeAt(0) < 32 && c !== '\n' && c !== '\t'));
  if (bad >= 0) throw new Error(`${name}: character ${JSON.stringify(text[bad])} at ${bad} is not plain ASCII`);
  if (/#PRISM:|\{\{PRISM_EXTENSION_ID\}\}/.test(text)) throw new Error(`${name} contains a setup marker`);
  return text.endsWith('\n') ? text : text + '\n';
}

export function makeSetup() {
  // The PowerShell line finds the installer between two markers that it spells in two parts, so
  // the line never matches itself. The file path travels in an environment variable, so no quoting
  // of the user's folder name is needed.
  const boot = [
    "$t=[IO.File]::ReadAllText($env:PRISM_SETUP_FILE)",
    "$i=$t.IndexOf('#'+'PRISM:INSTALLER')",
    "$j=$t.IndexOf('#'+'PRISM:FILE',$i)",
    `& ([ScriptBlock]::Create($t.Substring($i,$j-$i))) -ExtensionId '${PLACEHOLDER}' -SetupFile $env:PRISM_SETUP_FILE`,
  ].join('; ');
  const header = [
    '@echo off',
    'rem Prism: sets up the helper that lets Prism use Claude Code on this computer.',
    'rem For this Windows user only, no admin rights: it writes the helper to %LOCALAPPDATA%\\Prism\\bridge',
    'rem and registers it with Chrome and Edge under HKEY_CURRENT_USER. To remove it later, run',
    'rem uninstall.cmd in that folder. Everything this file runs is the plain text below.',
    'setlocal',
    'set "PRISM_SETUP_FILE=%~f0"',
    `${PS} -NoLogo -NoProfile -ExecutionPolicy Bypass -Command "${boot}"`,
    'echo.',
    'pause',
    'exit /b',
  ].join('\n') + '\n';
  let body = '#PRISM:INSTALLER\n' + read('install-windows.ps1');
  for (const name of EMBEDDED) body += `#PRISM:FILE ${name}\n` + read(name);
  body += '#PRISM:END\n';
  const text = (header + body).replace(/\n/g, '\r\n');
  if (text.split(PLACEHOLDER).length !== 2) throw new Error('the placeholder must appear exactly once');
  return text;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const text = makeSetup();
  if (process.argv.includes('--check')) {
    const now = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
    if (now !== text) { console.error('bridge/prism-claude-setup.cmd is out of date: run node bridge/make-setup.mjs'); process.exit(1); }
    console.log('bridge/prism-claude-setup.cmd is up to date');
  } else {
    fs.writeFileSync(OUT, text);
    console.log(`wrote ${path.relative(process.cwd(), OUT)} (${text.length} bytes)`);
  }
}
