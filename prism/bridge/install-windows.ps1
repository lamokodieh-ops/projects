# Prism: installs the helper that lets Prism use Claude Code on this computer.
# For the current Windows user only, with no admin rights:
#   - writes the helper to %LOCALAPPDATA%\Prism\bridge
#   - registers it with Chrome and Edge under HKEY_CURRENT_USER (native messaging host com.prism.claude)
#   - asks the helper whether Claude Code is installed and signed in, and says what to do next.
# It changes no system settings and no execution policy.
#
# Two ways to run it:
#   install-windows.cmd [extension id]     from Prism's bridge folder (reads the files next to it)
#   Prism-Claude-Setup.cmd                 the one-file download from Prism Settings, which embeds
#                                          this script and the helper files (see make-setup.mjs)
# Keep this file pure ASCII (PowerShell 5.1 reads a .ps1 without a BOM in the ANSI code page).

param(
  [string]$ExtensionId = '',
  [string]$SourceDir = '',
  [string]$SetupFile = ''
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$HostName = 'com.prism.claude'
$Utf8 = New-Object System.Text.UTF8Encoding($false)
$Files = @('prism-claude-host.ps1', 'prism-claude-host.cmd', 'uninstall-windows.ps1')
$RegKeys = @("Software\Google\Chrome\NativeMessagingHosts\$HostName", "Software\Microsoft\Edge\NativeMessagingHosts\$HostName")

function Say([string]$text) { Write-Host $text }
function Stop-Setup([string]$text) {
  Say ''
  Say $text
  Say 'Nothing else was changed.'
  exit 1
}

# ---- 1. Which extension may use the helper

if (-not $ExtensionId -and $env:PRISM_EXTENSION_ID) { $ExtensionId = $env:PRISM_EXTENSION_ID }
if (-not $ExtensionId -or $ExtensionId -match '\{\{') {
  if ($SetupFile) { Stop-Setup 'This setup file has no extension ID in it. Download it again from Prism Settings > Claude connection.' }
  Say 'Prism needs its extension ID. You can find it in Prism Settings > Claude connection,'
  Say 'or on chrome://extensions with Developer mode on.'
  $ExtensionId = Read-Host 'Extension ID'
}
$ids = @($ExtensionId -split '[\s,;]+' | Where-Object { $_ })
if ($ids.Count -eq 0) { Stop-Setup 'No extension ID was given.' }
foreach ($id in $ids) {
  if ($id -cnotmatch '^[a-p]{32}$') { Stop-Setup ('"' + $id + '" is not an extension ID. An ID is 32 letters from a to p.') }
}
$origins = @($ids | ForEach-Object { 'chrome-extension://' + $_ + '/' })

# ---- 2. The helper files

$texts = @{}
if ($SetupFile) {
  # Sections of the one-file setup: a FILE marker line with the file name, then the file, up to the
  # next marker. The markers are built from two parts so this script never contains one itself.
  $all = [IO.File]::ReadAllText($SetupFile)
  $mark = '#' + 'PRISM:'
  foreach ($name in $Files) {
    $start = $all.IndexOf($mark + 'FILE ' + $name)
    if ($start -lt 0) { Stop-Setup "This setup file is damaged ($name is missing). Download it again from Prism Settings." }
    $start = $all.IndexOf("`n", $start) + 1
    $end = $all.IndexOf($mark, $start)
    if ($end -lt 0) { Stop-Setup 'This setup file is damaged. Download it again from Prism Settings.' }
    $texts[$name] = $all.Substring($start, $end - $start)
  }
} else {
  if (-not $SourceDir) { $SourceDir = $PSScriptRoot }
  foreach ($name in $Files) {
    $path = Join-Path $SourceDir $name
    if (-not (Test-Path -LiteralPath $path)) { Stop-Setup "$name is missing next to this installer." }
    # Read and write the text instead of copying, so no downloaded-file mark comes along.
    $texts[$name] = [IO.File]::ReadAllText($path)
  }
}

# ---- 3. Write them to %LOCALAPPDATA%\Prism\bridge

if (-not $env:LOCALAPPDATA) { Stop-Setup 'LOCALAPPDATA is not set, so there is no place to put the helper.' }
$dest = Join-Path $env:LOCALAPPDATA 'Prism\bridge'
[void][IO.Directory]::CreateDirectory($dest)
foreach ($name in $Files) {
  $text = ($texts[$name] -replace "`r?`n", "`r`n")
  [IO.File]::WriteAllText((Join-Path $dest $name), $text, $Utf8)
}
# uninstall.cmd: one line, so cmd.exe has read all of it before the uninstaller deletes the file.
$uninstallCmd = '@"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0uninstall-windows.ps1" & pause & exit /b' + "`r`n"
[IO.File]::WriteAllText((Join-Path $dest 'uninstall.cmd'), $uninstallCmd, $Utf8)

$hostCmd = Join-Path $dest 'prism-claude-host.cmd'
$manifestPath = Join-Path $dest "$HostName.json"
$manifest = [ordered]@{
  name = $HostName
  description = 'Prism helper: runs Claude Code (claude -p) with no tools for the Prism extension'
  path = $hostCmd
  type = 'stdio'
  allowed_origins = $origins
}
# Chrome's manifest reader wants plain UTF-8 without a BOM (Set-Content -Encoding UTF8 would add one).
[IO.File]::WriteAllText($manifestPath, (ConvertTo-Json -InputObject $manifest -Depth 3), $Utf8)

# ---- 4. Register with Chrome and Edge (current user only)

foreach ($key in $RegKeys) {
  $k = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey($key)
  $k.SetValue('', $manifestPath)
  $k.Close()
}

Say ''
Say 'The Prism helper is installed.'
Say "  Folder:   $dest"
Say '  Browsers: Chrome and Edge, for this Windows user only'
Say ''
Say 'Checking Claude Code...'

# ---- 5. Self-test: talk to the installed helper the way Chrome does

function Read-Exactly($stream, [int]$n, [System.Diagnostics.Stopwatch]$sw, [int]$limitMs) {
  $buf = New-Object byte[] $n
  $got = 0
  while ($got -lt $n) {
    $task = $stream.ReadAsync($buf, $got, $n - $got)
    $left = [Math]::Max(1, $limitMs - [int]$sw.ElapsedMilliseconds)
    if (-not $task.Wait($left)) { return $null }
    if ($task.Result -le 0) { return $null }
    $got += $task.Result
  }
  return ,$buf
}

function Invoke-SelfTest {
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = Join-Path $env:SystemRoot 'System32\cmd.exe'
  $psi.Arguments = '/d /s /c ""' + $hostCmd + '" ' + $origins[0] + ' --parent-window=0"'
  $psi.UseShellExecute = $false
  $psi.CreateNoWindow = $true
  $psi.RedirectStandardInput = $true
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  $p = [System.Diagnostics.Process]::Start($psi)
  $errTask = $p.StandardError.ReadToEndAsync()
  try {
    $body = $Utf8.GetBytes('{"type":"ping"}')
    $in = $p.StandardInput.BaseStream
    $in.Write([BitConverter]::GetBytes([int]$body.Length), 0, 4)
    $in.Write($body, 0, $body.Length)
    $in.Flush()
    # Keep stdin open until the reply: the helper treats a closed stdin as "Chrome went away".
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    $out = $p.StandardOutput.BaseStream
    $head = Read-Exactly $out 4 $sw 90000
    if ($null -eq $head) { return @{ problem = 'the helper did not answer' } }
    $n = [BitConverter]::ToInt32($head, 0)
    if ($n -le 0 -or $n -gt 1048576) { return @{ problem = 'the helper wrote something that is not a framed message' } }
    $body = Read-Exactly $out $n $sw 90000
    if ($null -eq $body) { return @{ problem = 'the helper stopped in the middle of its answer' } }
    try { $pong = ConvertFrom-Json -InputObject $Utf8.GetString($body) } catch { return @{ problem = 'the helper answered with broken JSON' } }
    return @{ pong = $pong }
  } finally {
    try { $p.StandardInput.Close() } catch { }
    if (-not $p.WaitForExit(10000)) { try { $p.Kill() } catch { } }
  }
}

$test = $null
try { $test = Invoke-SelfTest } catch { $test = @{ problem = $_.Exception.Message } }
$pong = $test.pong
Say ''
if ($null -eq $pong) {
  Say ('The helper is installed, but its self-test failed: ' + $test.problem + '.')
  Say 'Prism Settings > Claude connection > Test will show more. Running this setup again can help.'
} elseif ($pong.ready -and $pong.signedIn) {
  Say ('Claude Code ' + $pong.claude.version + ' is installed and signed in. Prism can use it now.')
} elseif ($pong.ready) {
  Say ('Claude Code ' + $pong.claude.version + ' is installed. Prism will check the sign-in when you press Test.')
} elseif ($pong.error -eq 'not-installed') {
  Say 'Claude Code is not installed yet (or not where Prism looks for it).'
  Say '  1. Install it: see https://code.claude.com/docs/en/setup (no admin rights needed).'
  Say '  2. Open a new terminal, run: claude    and sign in with your Claude account.'
  Say '  Claude Code needs a paid Claude plan (Pro, Max, Team or Enterprise); a school plan may or may not include it.'
} elseif ($pong.error -eq 'not-signed-in') {
  Say 'Claude Code is installed but not signed in.'
  Say '  Open a terminal, run: claude    and sign in with your Claude account.'
} else {
  Say ('The helper answered: ' + $pong.message)
}
if ($null -ne $pong -and $pong.apiKeyInEnv) {
  Say ''
  Say 'Note: ANTHROPIC_API_KEY is set on this computer. Prism leaves it out of its Claude Code runs,'
  Say 'so they use your Claude plan, not API billing.'
}
Say ''
Say 'Next: go back to Prism Settings > Claude connection and press Test.'
Say "To remove the helper later, run uninstall.cmd in $dest"
exit 0
