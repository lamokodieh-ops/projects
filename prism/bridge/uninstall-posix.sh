#!/bin/sh
# Prism: removes the Claude Code helper on macOS or Linux (the files install-posix.sh wrote).
# Claude Code itself is not touched. PRISM_BRIDGE_DIR and PRISM_NMH_DIRS work as in install-posix.sh.
set -eu
dest="${PRISM_BRIDGE_DIR:-$HOME/.local/share/prism-bridge}"
if [ -n "${PRISM_NMH_DIRS:-}" ]; then
  dirs=$PRISM_NMH_DIRS
elif [ "$(uname)" = Darwin ]; then
  base="$HOME/Library/Application Support"
  dirs="$base/Google/Chrome/NativeMessagingHosts:$base/Chromium/NativeMessagingHosts:$base/Microsoft Edge/NativeMessagingHosts:$base/BraveSoftware/Brave-Browser/NativeMessagingHosts"
else
  base="${XDG_CONFIG_HOME:-$HOME/.config}"
  dirs="$base/google-chrome/NativeMessagingHosts:$base/chromium/NativeMessagingHosts:$base/microsoft-edge/NativeMessagingHosts:$base/BraveSoftware/Brave-Browser/NativeMessagingHosts"
fi
old_ifs=$IFS; IFS=:
for d in $dirs; do rm -f "$d/com.prism.claude.json"; done
IFS=$old_ifs
rm -f "$dest/prism-claude-host.py" "$dest/com.prism.claude.json" "$dest/run.lock"
rmdir "$dest" 2>/dev/null || true
echo "The Prism helper for Claude Code is removed. Claude Code itself is still installed."
