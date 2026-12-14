#!/usr/bin/env bash
# Deploy Zero on zero-mini: pull, verify, render launchd plist, (re)start.
# Any failure before the launchctl phase leaves the running service untouched.
set -euo pipefail
cd "$(dirname "$0")/.."

LABEL="com.zero.agent"
TARGET="gui/$(id -u)/${LABEL}"
INSTALLED="$HOME/Library/LaunchAgents/${LABEL}.plist"

if [ "$(whoami)" != "zero" ] && [ "${ZERO_DEPLOY_ANY_USER:-}" != "1" ]; then
  echo "refusing to deploy as $(whoami); run as 'zero' (or set ZERO_DEPLOY_ANY_USER=1)" >&2
  exit 1
fi

echo "==> git pull"
git pull --ff-only origin main

echo "==> npm ci"
npm ci

echo "==> typecheck"
npm run typecheck

echo "==> test"
npm test

echo "==> render plist"
mkdir -p logs "$HOME/Library/LaunchAgents"
NODE_BIN="$(command -v node)"
RENDERED="$(mktemp -t zero-plist)"
trap 'rm -f "$RENDERED"' EXIT
sed -e "s|__HOME__|$HOME|g" \
    -e "s|__NODE_DIR__|$(dirname "$NODE_BIN")|g" \
    -e "s|__NODE__|$NODE_BIN|g" \
    deploy/com.zero.agent.plist > "$RENDERED"
plutil -lint "$RENDERED"

CHANGED=1
if [ -f "$INSTALLED" ] && cmp -s "$RENDERED" "$INSTALLED"; then
  CHANGED=0
fi
if [ "$CHANGED" = 1 ]; then
  cp "$RENDERED" "$INSTALLED"
  echo "plist installed: $INSTALLED"
else
  echo "plist unchanged"
fi

echo "==> launchctl"
if launchctl print "$TARGET" >/dev/null 2>&1; then
  if [ "$CHANGED" = 1 ]; then
    echo "reloading (bootout + bootstrap)"
    launchctl bootout "$TARGET"
    launchctl bootstrap "gui/$(id -u)" "$INSTALLED"
  else
    echo "restarting (kickstart -k)"
    launchctl kickstart -k "$TARGET"
  fi
else
  echo "not loaded; bootstrapping"
  launchctl bootstrap "gui/$(id -u)" "$INSTALLED"
fi
echo "==> deployed"
