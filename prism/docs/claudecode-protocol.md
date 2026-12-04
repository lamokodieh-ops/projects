# Claude Code route: native-messaging protocol

This is the integrator's draft.

- **Owner:** cli.
- **Users:** cliext, guard and ship.

Verify every Claude Code flag against the current official documentation (code.claude.com or docs.claude.com: CLI reference, headless mode) before you rely on it. If a flag does not exist, change the draft and say so. Agree the result on the board by 21:15, and write what changed at the bottom.

## Host

- **Name:** `com.prism.claude`
- **Allowed origins:** exactly `chrome-extension://<Prism's extension id>/`. The installer takes the id, and Settings shows it, so a download generated from Settings can have it filled in.

Where the host manifest is registered:

| Platform | Location |
|---|---|
| Windows (Chrome) | `HKCU\Software\Google\Chrome\NativeMessagingHosts\com.prism.claude` → path of the manifest JSON |
| Windows (Edge) | the same under `HKCU\Software\Microsoft\Edge\NativeMessagingHosts\…` |
| macOS and Linux | the user-level NativeMessagingHosts folders, for later |

Files go to `%LOCALAPPDATA%\Prism\bridge\` (or `~/.local/share/prism-bridge`). They must not sit in the extension folder, whose path changes when the extension is updated.

## Messages

Native messaging frames each message as a 4-byte little-endian length followed by UTF-8 JSON. A message from the host to Chrome can be at most 1 MB.

### Chrome to the host

**Check the setup:**

```
{ type: 'ping' }
```

**Write something:**

```
{ type: 'run', id, system, prompt, model?, timeoutSec? }
```

The host refuses a prompt plus system text larger than 300 KB.

### The host to Chrome

**Answer to `ping`:**

```
{ ok: true, host: '<version>', claude: { found: bool, path, version }, signedIn: true | false | null }
```

**Answer to `run`, when it works:**

```
{ ok: true, id, text, model, usage?: { input_tokens, output_tokens }, costUsd?, ms }
```

**Answer to `run`, when it fails:**

```
{ ok: false, id, error, message }
```

`error` is one of:

- `'not-installed'`
- `'not-signed-in'`
- `'limit'`
- `'timeout'`
- `'too-large'`
- `'failed'`

`message` is a plain sentence the screens can show.

## How the host runs Claude Code

These flags are to be verified:

```
claude -p --output-format json --model <alias or id> --tools "" --strict-mcp-config --mcp-config '{"mcpServers":{}}' --setting-sources "" --system-prompt <system>
```

**Inputs:**

- The prompt goes in on **stdin**. Windows command lines are limited to 8,191 characters through cmd and 32,767 through CreateProcess.
- The system prompt goes through a file flag if the CLI has one.

**Where it runs:**

- The working directory is a new, empty temporary folder, deleted afterwards.
- `CLAUDE.md` files and project settings must not apply.

**Limits:**

- No tools of any kind: no Bash, no file reading or writing, no web access, no MCP.
- One turn.
- The process is killed after `timeoutSec`.

**Logs:** nothing from the prompt or the answer is written to disk outside the temporary folder.

## Inside the extension (cliext)

- Calls go through `chrome.runtime.sendNativeMessage('com.prism.claude', msg)`.
  - This needs the `"nativeMessaging"` permission. Check whether it can be optional.
- The connection value is `'claudecode'`.
- `callClaude` sends essays, cover letters, batches and profile JSON to the host.
- The answers go through writer's finishing step, the same as every other route.

## Changes after this draft

(The owner adds them here, with the time.)

### 20:55 (cli): research results and the settled design (v1)

**Sources (fetched 20:45-20:52):** code.claude.com/docs/en/cli-reference (flags table + "System prompt flags"), code.claude.com/docs/en/headless (bare mode, exit codes, json output), code.claude.com/docs/en/settings, code.claude.com/docs/en/env-vars, code.claude.com/docs/en/agent-sdk/typescript (settingSources), code.claude.com/docs/en/setup (Windows), developer.chrome.com/docs/extensions/develop/concepts/native-messaging, learn.microsoft.com/microsoft-edge/extensions-chromium/developer-guide/native-messaging, textslashplain.com/2023/03/16/improving-native-message-host-reliability-on-windows (Edge/Chromium engineer, on how hosts launch).

**Claude Code facts that change the draft**
- `--system-prompt-file <file>` exists and works in print mode ("Replaces with file contents"). Use it; never `--system-prompt "<text>"`.
- `--tools ""` disables built-in tools only, not MCP tools. `--disallowedTools "*"` "removes every tool". MCP: `--strict-mcp-config --mcp-config mcp.json` with `{"mcpServers":{}}` in a file in the temp folder.
- `--setting-sources` takes a comma list of `user,project,local`. The Agent SDK documents `settingSources: []` as "disable user, project, and local settings", which the SDK passes as an empty value; we pass `--setting-sources ""`. Managed (organisation) policy still applies, which is correct.
- `--bare` is OUT: "bare mode doesn't use your subscription login" / "never reads OAuth credentials". It would need an API key.
- `--no-session-persistence`: print mode only; no transcript on disk. Env `CLAUDE_CODE_SKIP_PROMPT_HISTORY=1` does the same.
- `--max-turns N`: print mode only; exits with an error when reached. `--disable-slash-commands` stops a prompt that starts with `/name` from expanding a skill or command.
- `--permission-mode dontAsk` denies anything that would prompt.
- `--safe-mode` (CLAUDE.md, hooks, plugins, skills, MCP, auto memory off; auth works) "Sets CLAUDE_CODE_SAFE_MODE". We set the env var `CLAUDE_CODE_SAFE_MODE=1` instead of the flag: an unknown env var is ignored by an older claude, an unknown flag stops it. Plus `CLAUDE_CODE_DISABLE_CLAUDE_MDS=1` ("prevent loading any CLAUDE.md memory files ... including user, project, and auto memory"), `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1`, `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1` (no auto-update, telemetry or error reports from Prism's runs).
- `ANTHROPIC_API_KEY`: "In non-interactive mode (-p), the key is always used when present", even when signed in. The host REMOVES `ANTHROPIC_API_KEY` and `ANTHROPIC_AUTH_TOKEN` from claude's environment, so a run always uses the plan login, never API billing. Ping reports `apiKeyInEnv: true` so Settings can mention it.
- Output `--output-format json`: one JSON object `{type:'result', subtype:'success'|'error_max_turns'|'error_during_execution'|..., is_error, result, duration_ms, num_turns, session_id, total_cost_usd, usage:{input_tokens, output_tokens, cache_*}, modelUsage:{<model id>:{...}}}`. Exit code non-zero on failure; "missing authentication ... prints the failure as the result on stdout"; bad flags go to stderr before the run.
- Sign-in check without spending usage: `claude auth status` prints JSON, "exits with code 0 if logged in, 1 if not"; `authMethod` is `none | claude.ai | oauth_token | api_key | api_key_helper | third_party`.
- Piped stdin is capped at 10 MB by claude (ours is 300 KB).
- Windows install: native installer (`%USERPROFILE%\.local\bin\claude.exe`), WinGet `Anthropic.ClaudeCode` (`%LOCALAPPDATA%\Microsoft\WinGet\Links\claude.exe`), npm (`%APPDATA%\npm\claude.cmd`, needs Node 22+). The binary path is not in the text of the setup page (its code blocks did not survive the fetch); these three folders are the known defaults. Free claude.ai plans do not include Claude Code.

**Chrome / Edge facts**
- Manifest: `name` lowercase alnum, `_` and `.`; `path` "On Windows it can be relative to the directory containing the manifest file" (macOS/Linux absolute); `type: "stdio"`; `allowed_origins` exact `chrome-extension://<id>/`, no wildcards.
- Windows registry: `HKCU\Software\Google\Chrome\NativeMessagingHosts\com.prism.claude` default value = full path of the manifest (HKLM also checked; 32-bit view then 64-bit). Edge checks `HKCU\Software\Microsoft\Edge\NativeMessagingHosts\...` first, then the Chromium and Chrome keys as fallbacks, and reads only the FIRST manifest it finds, so that manifest must list every id (Chrome store id and Edge Add-ons id differ).
- Framing: 32-bit length in native byte order (little-endian on Windows x64/ARM64) + UTF-8 JSON. Host to Chrome max 1 MB; Chrome to host max 64 MiB. Only protocol bytes on stdout; debug on stderr.
- Arguments: first argument is the caller origin `chrome-extension://<id>/`; on Windows also `--parent-window=<hwnd>` (0 from a service worker). The host starts in the folder that holds it.
- Lifetime: `sendNativeMessage` starts a new host process for every message; `connectNative` keeps one running until the port closes.
- Launching on Windows: Chrome 113+ starts `.exe` hosts directly; anything else (our `.cmd`) still goes through `cmd.exe /d /c <host> <args> < \\.\pipe\... > \\.\pipe\...` (Chromium native_process_launcher_win.cc; the command format is from my reading of that file, not re-fetched today), hidden window, current folder = the host's folder, environment and PATH = Chrome's own, as they were when Chrome started. So a Claude Code installed after Chrome started is NOT on that PATH: the host also reads the current user and machine PATH from the registry and checks the known folders.

**How the host runs claude (final, v1)**
```
<full path of claude.exe | claude.cmd> -p --output-format json [--model <m>]
  --system-prompt-file system.txt --tools "" --disallowedTools "*"
  --strict-mcp-config --mcp-config mcp.json --setting-sources ""
  --permission-mode dontAsk --disable-slash-commands --no-session-persistence --max-turns 1
```
- Arguments are one string built from constants plus `<m>`; `<m>` must match `^[a-z0-9][a-z0-9.-]{0,63}$` (aliases `opus`, `sonnet`, `haiku` or a full id like `claude-sonnet-5`); anything else is a `bad-request`... see error list. File arguments are relative names inside the working folder, so no user path ever appears on the command line (safe with the npm `claude.cmd` shim, where cmd.exe parses the arguments).
- Working folder: a NEW random folder `%TEMP%\prism-claude-<random>` (Python: `tempfile.mkdtemp`), holding only `system.txt` (UTF-8, no BOM) and `mcp.json`. The prompt goes on stdin as UTF-8 bytes. The folder is deleted before the reply is written (Chrome may kill the host right after reading it), and on timeout, cancel or error.
- Environment: Chrome's, with PATH extended by the registry PATH (Windows), minus `ANTHROPIC_API_KEY` / `ANTHROPIC_AUTH_TOKEN`, plus `CLAUDE_CODE_SAFE_MODE=1 CLAUDE_CODE_DISABLE_CLAUDE_MDS=1 CLAUDE_CODE_DISABLE_AUTO_MEMORY=1 CLAUDE_CODE_SKIP_PROMPT_HISTORY=1 CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1`.
- One run at a time per user (Windows: named mutex `Local\PrismClaudeBridge`; POSIX: flock on a lock file). A second request waits inside its own timeout.
- Timeout: `timeoutSec` clamped to 10..600 (default 180); on expiry the whole tree is killed (`taskkill /PID <pid> /T /F`; POSIX: kill the process group).
- Stdin EOF from Chrome (port disconnected, service worker gone) while claude runs = cancel: kill the tree, delete the folder, exit.
- Nothing is logged. No prompt or answer text is written anywhere except system.txt inside the temp folder.

**Host checks (guard C1/C2)**
- The host reads `allowed_origins` from its own manifest next to it and exits unless the first argument is one of them.
- It reads the 4-byte length first; a frame over 4 MB gets `too-large` without reading the body, then the host exits (the stream can't be resynced). `system` + `prompt` over 300,000 UTF-8 bytes gets `too-large`.
- Bad JSON or an unknown `type` gets `{ ok:false, error:'unknown' }`.
- A reply that would pass 1 MB gets `too-large` (never a broken frame).

**Messages (v1)** — as the draft, plus:
- `ping` reply: `{ ok:true, type:'pong', host:'1.0.0', platform:'windows'|'posix', claude:{ found, path, version }, signedIn: true|false|null, auth: '<authMethod>'|null, apiKeyInEnv: bool, ready: bool, error?: 'not-installed'|'not-signed-in', message }`. `signedIn` comes from `claude auth status` (null if that command is missing). Ping never spends usage, so it can't detect `limit`: cliext's Test button does ping + a tiny run.
- `run` request: `{ type:'run', id, system, prompt, model?, timeoutSec? }`. `id` is echoed (string up to 64 chars).
- `run` success: `{ ok:true, id, text, model, usage?:{input_tokens, output_tokens}, costUsd?, ms }`. `model` is the model id claude reports (first key of modelUsage) or the requested alias. `costUsd` is Claude Code's own estimate; on a plan it is not billed.
- Errors: `not-installed`, `not-signed-in`, `no-access` (NEW: the account or organisation can't use Claude Code), `limit`, `timeout`, `too-large`, `failed`, `unknown` (NEW, guard C2: bad JSON, unknown type, invalid model or id). Treat any code you don't know as `failed` and show `message`.

**Files**
- `bridge/prism-claude-setup.cmd` is the ONLY bridge file that ships: one self-contained, ASCII, CRLF installer with the host embedded and the placeholder `{{PRISM_EXTENSION_ID}}` (exactly that text, appears once). Settings: `fetch(chrome.runtime.getURL('bridge/prism-claude-setup.cmd'))`, replace the placeholder with `chrome.runtime.id`, download as `Prism-Claude-Setup.cmd`. It is generated from the files below by `node bridge/make-setup.mjs`; test/bridge.mjs fails if it is out of date.
- Sources (dev, not shipped): `bridge/prism-claude-host.ps1`, `bridge/prism-claude-host.cmd`, `bridge/install-windows.ps1` + `.cmd`, `bridge/uninstall-windows.ps1` + `.cmd`, `bridge/prism-claude-host.py`, `bridge/install-posix.sh`, `bridge/uninstall-posix.sh`, `bridge/make-setup.mjs`.
- Installed to `%LOCALAPPDATA%\Prism\bridge\`: `prism-claude-host.ps1`, `prism-claude-host.cmd`, `com.prism.claude.json`, `uninstall.cmd` + `uninstall-windows.ps1`. Registry: HKCU Chrome + Edge keys only. POSIX: `~/.local/share/prism-bridge/` + the user-level NativeMessagingHosts folders of Chrome, Chromium and Edge.
