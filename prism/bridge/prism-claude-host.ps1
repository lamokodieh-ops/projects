# Prism helper for Claude Code: a Chrome/Edge native messaging host (name com.prism.claude).
# Chrome starts it through prism-claude-host.cmd. It needs only Windows PowerShell 5.1.
#
# Protocol (docs/claudecode-protocol.md): each message is a 4-byte little-endian length
# followed by UTF-8 JSON, on raw stdin/stdout. Requests: ping, run.
#
# Rules this file keeps, and why:
# - Only framed replies may reach stdout. Chrome drops the connection on any other byte, so there is
#   no Write-Host or Write-Output, and every .NET call that returns a value is assigned or cast to [void].
# - Claude Code runs with no tools, no MCP servers, no settings files, no CLAUDE.md and no saved
#   session, in a new empty folder under %TEMP% that is deleted before the reply is written.
# - The prompt reaches claude on stdin. The only file written is system.txt inside that folder.
#   Nothing is logged anywhere.
# - The file stays pure ASCII: PowerShell 5.1 reads a .ps1 without a BOM in the ANSI code page.

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$WarningPreference = 'SilentlyContinue'
$VerbosePreference = 'SilentlyContinue'
$InformationPreference = 'SilentlyContinue'

$script:HostVersion = '1.0.0'
$script:MaxFrame = 4194304     # bigger requests are refused unread (Chrome itself allows 64 MiB)
$script:MaxInput = 300000      # system + prompt, in UTF-8 bytes
$script:MaxReply = 1000000     # Chrome refuses messages from a host over 1 MB
$script:IsWin = ($env:OS -eq 'Windows_NT')
$script:Utf8 = New-Object System.Text.UTF8Encoding($false)
$script:HostDir = $PSScriptRoot
$script:Mutex = $null

$script:In = [Console]::OpenStandardInput()
$script:Out = [Console]::OpenStandardOutput()
$script:Chunk = New-Object byte[] 65536
$script:Pending = $null        # the one outstanding read on stdin, if any
$script:Q = New-Object byte[] 65536
$script:QLen = 0               # bytes read from stdin and not used yet

$script:Messages = @{
  'not-installed' = "Claude Code isn't installed on this computer, or Prism can't find it. Install it (code.claude.com/docs/en/setup), run claude once to sign in, then try again."
  'not-signed-in' = "Claude Code isn't signed in. Open a terminal, run claude and sign in with your Claude account, then try again."
  'no-access' = "Your Claude account can't use Claude Code. Your plan or school may not include it. The claude.ai route still works."
  'limit' = "You've reached your Claude usage limit for now. Try again later, or use the claude.ai route."
  'too-large' = "This request is too large for Claude Code through Prism. The limit is 300 KB of text."
  'reply-too-large' = "Claude Code's answer was too large to pass back to Chrome (over 1 MB)."
  'unknown' = "The Prism helper didn't understand this request. Update Prism and the helper, then try again."
  'old' = "Your Claude Code is older than this helper expects. Run claude update in a terminal, then try again."
}

# ---------------------------------------------------------------- stdin / stdout

function Add-Input([int]$n) {
  if ($script:QLen + $n -gt $script:Q.Length) {
    $bigger = New-Object byte[] ([Math]::Max($script:Q.Length * 2, $script:QLen + $n))
    [Array]::Copy($script:Q, $bigger, $script:QLen)
    $script:Q = $bigger
  }
  [Array]::Copy($script:Chunk, 0, $script:Q, $script:QLen, $n)
  $script:QLen += $n
}

# Returns 1 when bytes arrived, 0 at the end of input (Chrome closed the port), -1 when nothing
# arrived within $waitMs. The read stays pending between calls, so a run can watch for the end of
# input while claude works, and a message that arrives meanwhile is kept for later.
function Read-Input([int]$waitMs) {
  if ($null -eq $script:Pending) { $script:Pending = $script:In.ReadAsync($script:Chunk, 0, $script:Chunk.Length) }
  try {
    if (-not $script:Pending.Wait($waitMs)) { return -1 }
    $n = $script:Pending.Result
  } catch { $n = 0 }
  $script:Pending = $null
  if ($n -le 0) { return 0 }
  Add-Input $n
  return 1
}

function Read-Exactly([int]$n) {
  while ($script:QLen -lt $n) {
    if ((Read-Input -1) -eq 0) { return $null }
  }
  $r = New-Object byte[] $n
  [Array]::Copy($script:Q, $r, $n)
  [Array]::Copy($script:Q, $n, $script:Q, 0, $script:QLen - $n)
  $script:QLen -= $n
  return ,$r
}

# Returns @{ eof } or @{ tooLarge } or @{ text }. The length is checked before the body is read.
function Read-Frame {
  $head = Read-Exactly 4
  if ($null -eq $head) { return @{ eof = $true } }
  $len = [BitConverter]::ToUInt32($head, 0)
  if ($len -gt $script:MaxFrame) { return @{ tooLarge = $true } }
  if ($len -eq 0) { return @{ text = '' } }
  $body = Read-Exactly ([int]$len)
  if ($null -eq $body) { return @{ eof = $true } }
  return @{ text = $script:Utf8.GetString($body) }
}

function Send-Message($obj) {
  $json = ConvertTo-Json -InputObject $obj -Compress -Depth 6
  $bytes = $script:Utf8.GetBytes($json)
  if ($bytes.Length -gt $script:MaxReply) {
    $json = ConvertTo-Json -InputObject (New-Failure $obj.id 'too-large' $script:Messages['reply-too-large']) -Compress
    $bytes = $script:Utf8.GetBytes($json)
  }
  $head = [BitConverter]::GetBytes([int]$bytes.Length)
  $script:Out.Write($head, 0, 4)
  $script:Out.Write($bytes, 0, $bytes.Length)
  $script:Out.Flush()
}

function New-Failure($id, [string]$code, [string]$message) {
  return [ordered]@{ ok = $false; id = $id; error = $code; message = $message }
}

# ---------------------------------------------------------------- finding claude

# PATH as Chrome had it when it started, plus the user and machine PATH from the registry: Claude
# Code installed after Chrome started is only in the registry copy. Relative entries are skipped
# because they would resolve against the current folder.
function Get-PathDirs {
  $sources = @($env:PATH)
  if ($script:IsWin) {
    try { $sources += [Environment]::GetEnvironmentVariable('Path', 'User') } catch { }
    try { $sources += [Environment]::GetEnvironmentVariable('Path', 'Machine') } catch { }
  }
  $dirs = New-Object System.Collections.Generic.List[string]
  foreach ($s in $sources) {
    if (-not $s) { continue }
    foreach ($d in $s.Split([IO.Path]::PathSeparator)) {
      $d = [Environment]::ExpandEnvironmentVariables($d.Trim().Trim('"'))
      if ($script:IsWin) { if ($d -notmatch '^[A-Za-z]:\\') { continue } }
      elseif (-not $d.StartsWith('/')) { continue }
      if (-not $dirs.Contains($d)) { $dirs.Add($d) }
    }
  }
  return ,$dirs
}

function Find-Claude {
  $dirs = Get-PathDirs
  if ($script:IsWin) {
    $names = @('claude.exe', 'claude.cmd', 'claude.bat')
    # Native installer, WinGet and npm defaults, for a PATH that doesn't have them yet.
    foreach ($k in @(@($env:USERPROFILE, '.local\bin'), @($env:LOCALAPPDATA, 'Microsoft\WinGet\Links'), @($env:APPDATA, 'npm'), @($env:USERPROFILE, '.claude\local'))) {
      if ($k[0]) { $dirs.Add((Join-Path $k[0] $k[1])) }
    }
  } else {
    $names = @('claude')
    foreach ($d in @("$HOME/.local/bin", "$HOME/.claude/local", '/opt/homebrew/bin', '/usr/local/bin')) { $dirs.Add($d) }
  }
  foreach ($d in $dirs) {
    foreach ($n in $names) {
      $p = Join-Path $d $n
      if ([IO.File]::Exists($p)) { return $p }
    }
  }
  return $null
}

# ---------------------------------------------------------------- running claude

function New-RunFolder {
  $base = [IO.Path]::GetTempPath()
  for ($i = 0; $i -lt 5; $i++) {
    $dir = Join-Path $base ('prism-claude-' + [Guid]::NewGuid().ToString('N'))
    if (-not (Test-Path -LiteralPath $dir)) {
      [void][IO.Directory]::CreateDirectory($dir)
      return $dir
    }
  }
  throw 'Could not create a temporary folder.'
}

function Remove-RunFolder([string]$dir) {
  if (-not $dir) { return }
  for ($i = 0; $i -lt 15; $i++) {
    try {
      if (Test-Path -LiteralPath $dir) { [IO.Directory]::Delete($dir, $true) }
      return
    } catch { Start-Sleep -Milliseconds 200 }
  }
}

# Folders left behind by a host that was killed mid-run.
function Remove-OldRunFolders {
  try {
    $limit = [DateTime]::UtcNow.AddHours(-2)
    foreach ($d in [IO.Directory]::GetDirectories([IO.Path]::GetTempPath(), 'prism-claude-*')) {
      try { if ([IO.Directory]::GetLastWriteTimeUtc($d) -lt $limit) { [IO.Directory]::Delete($d, $true) } } catch { }
    }
  } catch { }
}

# Built only from constants plus a model name that passed ^[a-z0-9][a-z0-9.-]{0,63}$, and the file
# names are relative to the run folder, so no outside text reaches the command line (cmd.exe parses
# it again when claude is npm's claude.cmd). No positional prompt: the prompt comes on stdin, and
# --tools, --disallowedTools and --mcp-config take several values, so each is followed by a flag.
function Get-RunArguments([string]$model) {
  $a = '-p --output-format json'
  if ($model) { $a += ' --model ' + $model }
  $a += ' --system-prompt-file system.txt --tools "" --disallowedTools "*" --strict-mcp-config --mcp-config mcp.json'
  $a += ' --setting-sources "" --permission-mode dontAsk --disable-slash-commands --no-session-persistence --max-turns 1'
  return $a
}

function Start-Claude([string]$exe, [string]$arguments, [string]$cwd) {
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  if ($script:IsWin -and $exe -match '\.(cmd|bat)$') {
    # /d skips cmd's AutoRun commands; /s keeps the quotes exactly as written.
    $psi.FileName = Join-Path $env:SystemRoot 'System32\cmd.exe'
    $psi.Arguments = '/d /s /c ""' + $exe + '" ' + $arguments + '"'
  } else {
    $psi.FileName = $exe
    $psi.Arguments = $arguments
  }
  $psi.WorkingDirectory = $cwd
  $psi.UseShellExecute = $false
  $psi.CreateNoWindow = $true
  $psi.RedirectStandardInput = $true
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  $psi.StandardOutputEncoding = $script:Utf8
  $psi.StandardErrorEncoding = $script:Utf8

  $ev = $psi.EnvironmentVariables
  # An API key in the environment would bill the API instead of the user's plan ("in -p the key is always
  # used when present"), so claude never sees one from here.
  foreach ($k in @('ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'PRISM_ORIGIN')) { if ($ev.ContainsKey($k)) { $ev.Remove($k) } }
  foreach ($k in @('CLAUDE_CODE_SAFE_MODE', 'CLAUDE_CODE_DISABLE_CLAUDE_MDS', 'CLAUDE_CODE_DISABLE_AUTO_MEMORY', 'CLAUDE_CODE_SKIP_PROMPT_HISTORY', 'CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC')) { $ev[$k] = '1' }
  # npm's claude.cmd needs node.exe, which may also be missing from Chrome's old PATH.
  $ev['PATH'] = [string]::Join([string][IO.Path]::PathSeparator, (Get-PathDirs).ToArray())

  # Process writes stdin with Console.InputEncoding and may start with its BOM; bytes go to the
  # base stream below, and a BOM-less console encoding keeps the writer from adding one.
  try { [Console]::InputEncoding = $script:Utf8 } catch { }

  $p = New-Object System.Diagnostics.Process
  $p.StartInfo = $psi
  [void]$p.Start()
  return $p
}

function Stop-Tree($p) {
  try {
    if ($PSVersionTable.PSEdition -eq 'Core') {
      $p.Kill($true)
    } else {
      # .NET Framework has no Kill(entireProcessTree); taskkill /T also ends node.exe behind claude.cmd.
      $k = New-Object System.Diagnostics.ProcessStartInfo
      $k.FileName = Join-Path $env:SystemRoot 'System32\taskkill.exe'
      $k.Arguments = '/PID ' + $p.Id + ' /T /F'
      $k.UseShellExecute = $false
      $k.CreateNoWindow = $true
      $k.RedirectStandardOutput = $true
      $k.RedirectStandardError = $true
      $t = [System.Diagnostics.Process]::Start($k)
      [void]$t.WaitForExit(10000)
    }
  } catch { }
  try { if (-not $p.HasExited) { $p.Kill() } } catch { }
  try { [void]$p.WaitForExit(5000) } catch { }
}

# Feeds stdin, waits, and returns @{ state = exited|timeout|cancelled; out; err; code }.
# 'cancelled' means Chrome closed our stdin: the port is gone, so claude is stopped too.
function Wait-Claude($p, [byte[]]$stdinBytes, [long]$timeoutMs) {
  $outTask = $p.StandardOutput.ReadToEndAsync()
  $errTask = $p.StandardError.ReadToEndAsync()
  $writeTask = $null
  try {
    $writeTask = $p.StandardInput.BaseStream.WriteAsync($stdinBytes, 0, $stdinBytes.Length)
  } catch {
    try { $p.StandardInput.Close() } catch { }
  }
  $sw = [System.Diagnostics.Stopwatch]::StartNew()
  $state = 'exited'
  while ($true) {
    if ($null -ne $writeTask -and $writeTask.IsCompleted) {
      try { $p.StandardInput.Close() } catch { }
      $writeTask = $null
    }
    if ($p.WaitForExit(100)) { break }
    if ($sw.ElapsedMilliseconds -ge $timeoutMs) { $state = 'timeout'; break }
    if ((Read-Input 0) -eq 0) { $state = 'cancelled'; break }
  }
  if ($state -ne 'exited') { Stop-Tree $p }
  $out = ''
  $err = ''
  try { if ($outTask.Wait(5000)) { $out = [string]$outTask.Result } } catch { }
  try { if ($errTask.Wait(2000)) { $err = [string]$errTask.Result } } catch { }
  $code = $null
  try { if ($p.HasExited) { $code = $p.ExitCode } } catch { }
  return @{ state = $state; out = $out; err = $err; code = $code }
}

function Invoke-Short([string]$exe, [string]$arguments, [string]$cwd, [int]$timeoutMs) {
  $p = Start-Claude $exe $arguments $cwd
  return (Wait-Claude $p (New-Object byte[] 0) $timeoutMs)
}

# The last line that parses as a JSON object (claude -p --output-format json prints one).
function Read-Json([string]$text) {
  if (-not $text) { return $null }
  try { return (ConvertFrom-Json -InputObject $text) } catch { }
  $lines = $text -split "`r?`n"
  for ($i = $lines.Length - 1; $i -ge 0; $i--) {
    $l = $lines[$i].Trim()
    if ($l.StartsWith('{')) { try { return (ConvertFrom-Json -InputObject $l) } catch { } }
  }
  return $null
}

function Get-FirstLine([string]$text, [int]$max) {
  if (-not $text) { return '' }
  foreach ($l in ($text -split "`r?`n")) {
    $t = $l.Trim()
    if ($t) {
      if ($t.Length -gt $max) { $t = $t.Substring(0, $max) + '...' }
      return $t
    }
  }
  return ''
}

# Claude Code reports these as text ("Not logged in - Please run /login", "Claude AI usage limit
# reached|<time>", "... (oauth_org_not_allowed)"), so they are matched loosely.
function Get-ErrorKind([string]$text) {
  $t = $text.ToLowerInvariant()
  if ($t -match 'oauth_org_not_allowed|not allowed for this organi[sz]ation|organi[sz]ation (does not|doesn''t) have access|does not have access to claude code|not (available|included) (on|in|with) your (plan|subscription)|account_on_hold|account is on hold|disabled for your organi[sz]ation') { return 'no-access' }
  if ($t -match 'not logged in|run /login|invalid api key|authentication_failed|authentication failed|oauth token (has )?expired|token (has )?expired|unauthori[sz]ed|\b401\b|please log ?in|log in again|sign in again') { return 'not-signed-in' }
  if ($t -match 'usage limit|limit reached|hit your limit|rate.?limit|\b429\b|out of (extra )?usage|credit balance|weekly limit|5-hour limit|session limit|billing_error|quota') { return 'limit' }
  return 'failed'
}

# One run at a time for this Windows user, across host processes (sendNativeMessage starts one per
# message). A second request waits, inside its own time limit.
function Enter-RunLock([long]$timeoutMs, $sw) {
  $script:Mutex = New-Object System.Threading.Mutex($false, 'Local\PrismClaudeBridge')
  while ($true) {
    try {
      if ($script:Mutex.WaitOne(250)) { return 'ok' }
    } catch [System.Threading.AbandonedMutexException] {
      return 'ok'
    }
    if ($sw.ElapsedMilliseconds -ge $timeoutMs) { return 'timeout' }
    if ((Read-Input 0) -eq 0) { return 'cancelled' }
  }
}

function Exit-RunLock {
  if ($null -ne $script:Mutex) {
    try { $script:Mutex.ReleaseMutex() } catch { }
    try { $script:Mutex.Dispose() } catch { }
    $script:Mutex = $null
  }
}

# ---------------------------------------------------------------- requests

function Invoke-Ping {
  $r = [ordered]@{
    ok = $true; type = 'pong'; host = $script:HostVersion
    platform = $(if ($script:IsWin) { 'windows' } else { 'posix' })
    claude = [ordered]@{ found = $false; path = $null; version = $null }
    signedIn = $null; auth = $null
    apiKeyInEnv = [bool]($env:ANTHROPIC_API_KEY -or $env:ANTHROPIC_AUTH_TOKEN)
    ready = $false
  }
  $exe = Find-Claude
  if (-not $exe) {
    $r.error = 'not-installed'
    $r.message = $script:Messages['not-installed']
    return $r
  }
  $r.claude.found = $true
  $r.claude.path = $exe
  $dir = New-RunFolder
  try {
    $v = Invoke-Short $exe '--version' $dir 20000
    if ($v.state -eq 'cancelled') { return 'cancelled' }
    if ($v.state -eq 'exited' -and $v.code -eq 0) { $r.claude.version = Get-FirstLine $v.out 60 }
    # "Exits with code 0 if logged in, 1 if not", JSON with authMethod. Missing on old versions.
    $a = Invoke-Short $exe 'auth status' $dir 20000
    if ($a.state -eq 'cancelled') { return 'cancelled' }
    if ($a.state -eq 'exited') {
      $j = Read-Json $a.out
      if ($null -ne $j -and $null -ne $j.authMethod) { $r.auth = [string]$j.authMethod }
      if ($a.code -eq 0) { $r.signedIn = $true }
      elseif ($a.code -eq 1 -and $null -ne $j) { $r.signedIn = $false }
      if ($r.auth -eq 'none') { $r.signedIn = $false }
    }
  } finally {
    Remove-RunFolder $dir
  }
  if ($r.signedIn -eq $false) {
    $r.error = 'not-signed-in'
    $r.message = $script:Messages['not-signed-in']
  } else {
    $r.ready = $true
    $name = 'Claude Code'
    if ($r.claude.version) { $name = 'Claude Code ' + $r.claude.version }
    if ($r.signedIn) { $r.message = $name + ' is ready.' }
    else { $r.message = $name + " is installed. Prism couldn't check the sign-in; a test run will tell." }
  }
  return $r
}

function Get-Id($v) {
  if ($v -is [string] -and $v.Length -le 100) { return $v }
  if ($v -is [int] -or $v -is [long] -or $v -is [double] -or $v -is [decimal]) { return $v }
  return $null
}

function Invoke-Run($msg) {
  $id = Get-Id $msg.id
  $prompt = $msg.prompt
  $system = $msg.system
  $model = $msg.model
  if (-not ($prompt -is [string]) -or $prompt.Trim().Length -eq 0) { return (New-Failure $id 'unknown' $script:Messages['unknown']) }
  if ($null -ne $system -and -not ($system -is [string])) { return (New-Failure $id 'unknown' $script:Messages['unknown']) }
  if ($null -eq $model -or $model -eq '') { $model = '' }
  elseif (-not ($model -is [string]) -or $model -cnotmatch '^[a-z0-9][a-z0-9.-]{0,63}$') { return (New-Failure $id 'unknown' $script:Messages['unknown']) }
  $timeoutSec = 180
  if ($null -ne $msg.timeoutSec) {
    try { $timeoutSec = [int][Math]::Round([double]$msg.timeoutSec) } catch { return (New-Failure $id 'unknown' $script:Messages['unknown']) }
  }
  $timeoutSec = [Math]::Min(600, [Math]::Max(10, $timeoutSec))
  if (-not $system -or $system.Trim().Length -eq 0) { $system = 'Reply with the text the user asks for, and nothing else.' }

  $promptBytes = $script:Utf8.GetBytes($prompt)
  if ($promptBytes.Length + $script:Utf8.GetByteCount($system) -gt $script:MaxInput) {
    return (New-Failure $id 'too-large' $script:Messages['too-large'])
  }

  $sw = [System.Diagnostics.Stopwatch]::StartNew()
  $limitMs = [long]$timeoutSec * 1000
  $timeoutMessage = 'Claude Code took longer than ' + $timeoutSec + ' seconds, so Prism stopped it. Try again, or allow more time.'
  $lock = Enter-RunLock $limitMs $sw
  if ($lock -eq 'cancelled') { Exit-RunLock; return 'cancelled' }
  if ($lock -eq 'timeout') { Exit-RunLock; return (New-Failure $id 'timeout' 'Another Claude Code request was still running. Try again in a moment.') }
  $res = $null
  try {
    $exe = Find-Claude
    if (-not $exe) { return (New-Failure $id 'not-installed' $script:Messages['not-installed']) }
    $dir = New-RunFolder
    try {
      [IO.File]::WriteAllText((Join-Path $dir 'system.txt'), $system, $script:Utf8)
      [IO.File]::WriteAllText((Join-Path $dir 'mcp.json'), '{"mcpServers":{}}', $script:Utf8)
      try { $p = Start-Claude $exe (Get-RunArguments $model) $dir }
      catch { return (New-Failure $id 'failed' ("Prism couldn't start Claude Code: " + (Get-FirstLine $_.Exception.Message 160))) }
      $res = Wait-Claude $p $promptBytes ($limitMs - $sw.ElapsedMilliseconds)
    } finally {
      Remove-RunFolder $dir
    }
  } finally {
    Exit-RunLock
  }

  if ($res.state -eq 'cancelled') { return 'cancelled' }
  if ($res.state -eq 'timeout') { return (New-Failure $id 'timeout' $timeoutMessage) }
  $j = Read-Json $res.out
  $isResult = ($null -ne $j -and $j.type -eq 'result')
  if ($isResult -and $j.is_error -ne $true -and $res.code -eq 0 -and $j.result -is [string] -and $j.result.Trim().Length -gt 0) {
    $reply = [ordered]@{ ok = $true; id = $id; text = [string]$j.result; model = $model; ms = [long]$sw.ElapsedMilliseconds }
    try {
      $names = @($j.modelUsage.PSObject.Properties | ForEach-Object { $_.Name })
      if ($names.Count -gt 0) { $reply.model = [string]$names[0] }
    } catch { }
    if ($null -ne $j.usage) {
      $reply.usage = [ordered]@{ input_tokens = [long]$j.usage.input_tokens; output_tokens = [long]$j.usage.output_tokens }
    }
    if ($null -ne $j.total_cost_usd) { try { $reply.costUsd = [double]$j.total_cost_usd } catch { } }
    return $reply
  }

  $said = ''
  if ($isResult -and $j.result -is [string]) { $said = [string]$j.result }
  $all = $said + "`n" + $res.err + "`n" + $res.out
  if ($res.err -match 'unknown option|unknown command|unrecognized option') { return (New-Failure $id 'failed' $script:Messages['old']) }
  $kind = Get-ErrorKind $all
  if ($kind -ne 'failed') { return (New-Failure $id $kind $script:Messages[$kind]) }
  $detail = Get-FirstLine $said 160
  if (-not $detail) { $detail = Get-FirstLine $res.err 160 }
  if ($isResult -and $j.subtype -eq 'error_max_turns') { $detail = 'it stopped after one turn' }
  if ($isResult -and $j.is_error -ne $true -and $res.code -eq 0) { $detail = 'the answer was empty' }
  $message = "Claude Code couldn't finish this request."
  if ($detail) { $message = "Claude Code couldn't finish this request: " + $detail }
  return (New-Failure $id 'failed' $message)
}

function Invoke-Request([string]$text) {
  $msg = $null
  try { $msg = ConvertFrom-Json -InputObject $text } catch { $msg = $null }
  if ($null -eq $msg -or -not ($msg -is [System.Management.Automation.PSCustomObject])) {
    return (New-Failure $null 'unknown' $script:Messages['unknown'])
  }
  switch ([string]$msg.type) {
    'ping' { return (Invoke-Ping) }
    'run' { return (Invoke-Run $msg) }
    default { return (New-Failure (Get-Id $msg.id) 'unknown' $script:Messages['unknown']) }
  }
}

# Chrome passes the caller's origin as the first argument (the .cmd hands it over in PRISM_ORIGIN).
# Chrome already checks allowed_origins; this second check keeps any other caller out.
function Test-Origin([string]$origin) {
  if (-not $origin) { return $false }
  try {
    $m = ConvertFrom-Json -InputObject ([IO.File]::ReadAllText((Join-Path $script:HostDir 'com.prism.claude.json')))
    foreach ($o in @($m.allowed_origins)) { if ([string]$o -ceq $origin) { return $true } }
  } catch { }
  return $false
}

function Main([string]$origin) {
  if (-not (Test-Origin $origin)) { return 1 }
  Remove-OldRunFolders
  while ($true) {
    $frame = Read-Frame
    if ($frame.eof) { return 0 }
    if ($frame.tooLarge) {
      # The rest of an oversized frame is never read, so the stream can't continue after it.
      Send-Message (New-Failure $null 'too-large' $script:Messages['too-large'])
      return 0
    }
    $reply = Invoke-Request $frame.text
    # A stray value from any call would turn the reply into an array; keep the real reply.
    if ($reply -is [array]) { $reply = @($reply | Where-Object { $_ -is [System.Collections.IDictionary] -or $_ -eq 'cancelled' })[-1] }
    if ($reply -eq 'cancelled') { return 0 }
    Send-Message $reply
  }
}

$origin = $env:PRISM_ORIGIN
if (-not $origin -and $args.Count -gt 0) { $origin = [string]$args[0] }
$code = 0
try {
  $code = @(Main $origin)[-1]
} catch {
  # Last resort: a framed error instead of a broken pipe. No details, they could hold request text.
  try { Send-Message (New-Failure $null 'failed' 'The Prism helper hit an unexpected error.') } catch { }
  $code = 1
} finally {
  Exit-RunLock
}
exit $code
