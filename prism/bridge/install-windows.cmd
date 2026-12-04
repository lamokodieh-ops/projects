@echo off
rem Prism: installs the Claude Code helper for this Windows user (no admin rights). Double-click it, or run
rem   install-windows.cmd <extension id>
rem The extension ID is shown in Prism Settings > Claude connection.
setlocal
set "PRISM_EXTENSION_ID=%~1"
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0install-windows.ps1"
echo.
pause
