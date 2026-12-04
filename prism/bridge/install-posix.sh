#!/bin/sh
# Prism: installs the Claude Code helper on macOS or Linux for the current user (no sudo).
#   sh install-posix.sh <extension id>[,<another id>]
# Copies prism-claude-host.py to ~/.local/share/prism-bridge (with the absolute path of python3 on
# its first line, because Chrome started from the Dock has a short PATH) and writes the host
# manifest com.prism.claude.json there and into the user-level NativeMessagingHosts folder of each
# Chrome-family browser that is present. Tests point it elsewhere with PRISM_BRIDGE_DIR and
# PRISM_NMH_DIRS (folders separated by ":").
set -eu

ids=$(printf '%s' "${1:-}" | tr ',;' '  ')
[ -n "$ids" ] || { echo "Usage: sh install-posix.sh <extension id>   (Prism Settings > Claude connection shows it)"; exit 1; }
origins=""
for id in $ids; do
  printf '%s' "$id" | grep -Eq '^[a-p]{32}$' || { echo "\"$id\" is not an extension ID (32 letters from a to p)."; exit 1; }
  origins="$origins${origins:+, }\"chrome-extension://$id/\""
done

python=$(command -v python3 || true)
[ -n "$python" ] || { echo "python3 is needed for the helper. Install Python 3, then run this again."; exit 1; }

src=$(cd "$(dirname "$0")" && pwd)
dest="${PRISM_BRIDGE_DIR:-$HOME/.local/share/prism-bridge}"
mkdir -p "$dest"
host="$dest/prism-claude-host.py"
{ echo "#!$python"; tail -n +2 "$src/prism-claude-host.py"; } > "$host"
chmod 755 "$host"

manifest=$(printf '{\n  "name": "com.prism.claude",\n  "description": "Prism helper: runs Claude Code (claude -p) with no tools for the Prism extension",\n  "path": "%s",\n  "type": "stdio",\n  "allowed_origins": [%s]\n}\n' "$host" "$origins")
printf '%s\n' "$manifest" > "$dest/com.prism.claude.json"

if [ -n "${PRISM_NMH_DIRS:-}" ]; then
  dirs=$PRISM_NMH_DIRS
elif [ "$(uname)" = Darwin ]; then
  base="$HOME/Library/Application Support"
  dirs="$base/Google/Chrome/NativeMessagingHosts:$base/Chromium/NativeMessagingHosts:$base/Microsoft Edge/NativeMessagingHosts:$base/BraveSoftware/Brave-Browser/NativeMessagingHosts"
else
  base="${XDG_CONFIG_HOME:-$HOME/.config}"
  dirs="$base/google-chrome/NativeMessagingHosts:$base/chromium/NativeMessagingHosts:$base/microsoft-edge/NativeMessagingHosts:$base/BraveSoftware/Brave-Browser/NativeMessagingHosts"
fi

registered=""
old_ifs=$IFS; IFS=:
for d in $dirs; do
  # Only browsers that exist here (their profile folder), unless the folders were given.
  if [ -n "${PRISM_NMH_DIRS:-}" ] || [ -d "$(dirname "$d")" ]; then
    mkdir -p "$d"
    printf '%s\n' "$manifest" > "$d/com.prism.claude.json"
    registered="$registered
  $d"
  fi
done
IFS=$old_ifs

echo "The Prism helper is installed in $dest"
if [ -n "$registered" ]; then echo "Registered for:$registered"; else echo "No Chrome, Chromium, Edge or Brave profile folder was found, so nothing was registered."; fi
if command -v claude >/dev/null 2>&1 || [ -x "$HOME/.local/bin/claude" ]; then
  echo "Claude Code is installed. If you haven't yet, run: claude   once to sign in."
else
  echo "Claude Code is not installed yet: see https://code.claude.com/docs/en/setup, then run: claude   once to sign in."
fi
echo "Next: Prism Settings > Claude connection > Test. To remove the helper: sh uninstall-posix.sh"
