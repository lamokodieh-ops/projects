# Prism: removes the Claude Code helper for the current Windows user.
# Deletes the HKEY_CURRENT_USER registrations for Chrome and Edge and the files in
# %LOCALAPPDATA%\Prism\bridge. Claude Code itself is not touched.
# Keep this file pure ASCII (PowerShell 5.1 reads a .ps1 without a BOM in the ANSI code page).

$ErrorActionPreference = 'Stop'
$HostName = 'com.prism.claude'
$RegKeys = @("Software\Google\Chrome\NativeMessagingHosts\$HostName", "Software\Microsoft\Edge\NativeMessagingHosts\$HostName")
$Files = @('prism-claude-host.ps1', 'prism-claude-host.cmd', "$HostName.json", 'uninstall-windows.ps1', 'uninstall.cmd')

foreach ($key in $RegKeys) {
  try { [Microsoft.Win32.Registry]::CurrentUser.DeleteSubKeyTree($key, $false) } catch { }
}

if ($env:LOCALAPPDATA) {
  $dir = Join-Path $env:LOCALAPPDATA 'Prism\bridge'
  # Only the helper's own files, so nothing else that happens to be there is lost.
  foreach ($name in $Files) {
    $path = Join-Path $dir $name
    try { if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path -Force } } catch { }
  }
  foreach ($d in @($dir, (Split-Path -Parent $dir))) {
    try { if ((Test-Path -LiteralPath $d) -and @(Get-ChildItem -LiteralPath $d -Force).Count -eq 0) { Remove-Item -LiteralPath $d -Force } } catch { }
  }
}

Write-Host ''
Write-Host 'The Prism helper for Claude Code is removed. Claude Code itself is still installed.'
Write-Host 'Prism will use claude.ai or your API key again, whichever you choose in Settings.'
exit 0
