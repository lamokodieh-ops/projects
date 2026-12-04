@echo off
rem Prism helper for Claude Code. Chrome or Edge starts this file (native messaging host com.prism.claude).
rem It runs prism-claude-host.ps1 from this folder with Windows PowerShell 5.1. Nothing here may print to
rem stdout: only the host's framed replies may go there.
rem Chrome passes the caller's origin as the first argument; the host checks it against com.prism.claude.json.
set "PRISM_ORIGIN=%~1"
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "%~dp0prism-claude-host.ps1"
