#!/usr/bin/env bash
# Deploy Zero on zero-mini: pull, verify, render launchd plist, (re)start.
# Any failure before the launchctl phase leaves the running service untouched.
set -euo pipefail

# Everything lives in main() so bash parses the whole file before `git pull` can rewrite it.
main() {
  cd "$(dirname "$0")/.."

  # Non-interactive ssh has a minimal PATH; make Homebrew node/npm findable.
  PATH="${ZERO_NODE_BIN_DIR:+$ZERO_NODE_BIN_DIR:}/opt/homebrew/bin:/usr/local/bin:$PATH"
  export PATH
  for tool in node npm; do
    if ! command -v "$tool" >/dev/null 2>&1; then
      echo "$tool not found on PATH ($PATH); set ZERO_NODE_BIN_DIR" >&2
      exit 1
    fi
  done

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

  is_loaded() { launchctl print "$TARGET" >/dev/null 2>&1; }

  echo "==> launchctl"
  if is_loaded && [ "$CHANGED" = 0 ]; then
    echo "plist unchanged; restarting (kickstart -k)"
    launchctl kickstart -k "$TARGET"
    echo "==> deployed"
    exit 0
  fi

  if is_loaded; then
    echo "plist changed; bootout"
    launchctl bootout "$TARGET"
    for _ in $(seq 1 20); do
      is_loaded || break
      sleep 0.5
    done
    if is_loaded; then
      echo "service still loaded 10s after bootout; aborting" >&2
      exit 1
    fi
  fi

  # Install atomically only after the old service is unloaded.
  TMP_INSTALL="$(mktemp "$HOME/Library/LaunchAgents/.${LABEL}.XXXXXX")"
  cp "$RENDERED" "$TMP_INSTALL"
  mv "$TMP_INSTALL" "$INSTALLED"
  echo "plist installed: $INSTALLED"

  echo "bootstrap"
  for attempt in 1 2 3 4 5; do
    if launchctl bootstrap "gui/$(id -u)" "$INSTALLED"; then
      echo "==> deployed"
      exit 0
    fi
    echo "bootstrap attempt $attempt failed" >&2
    sleep 1
  done
  # Remove so the next deploy sees the plist as changed rather than stale.
  rm -f "$INSTALLED"
  echo "bootstrap failed after 5 attempts; removed installed plist" >&2
  exit 1
}

main "$@"
