#!/usr/bin/env bash
# Deploy Zero on zero-mini: pull, verify, render launchd plist, (re)start.
# git pull / npm ci mutate the service's working tree, so until verification
# (npm ci + typecheck + test) passes, any failure rolls the tree back to the
# previous commit (git reset --hard + npm ci) and exits non-zero. After tests
# pass the rollback is disarmed: launchctl-phase failures never reset the tree.
# After (re)start, the script checks the job is still running (else prints the
# tail of logs/zero.err.log and exits 1).
# -E lets the ERR trap fire inside main().
set -Eeuo pipefail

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

  NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
  if [ "$NODE_MAJOR" -lt 26 ]; then
    echo "node >= 26 required; found $(node -v) at $(command -v node)" >&2
    exit 1
  fi

  LABEL="com.zero.agent"
  TARGET="gui/$(id -u)/${LABEL}"
  INSTALLED="$HOME/Library/LaunchAgents/${LABEL}.plist"

  if [ "$(whoami)" != "xiaosongmu" ] && [ "${ZERO_DEPLOY_ANY_USER:-}" != "1" ]; then
    echo "refusing to deploy as $(whoami); run as 'xiaosongmu' (or set ZERO_DEPLOY_ANY_USER=1)" >&2
    exit 1
  fi

  PREV="$(git rev-parse HEAD)"
  rollback() {
    local rc=$?
    trap - ERR
    set +e
    echo "==> verification failed; rolling back to $PREV" >&2
    git reset --hard "$PREV" >&2
    npm ci >&2
    echo "deploy failed; rolled back to $PREV" >&2
    exit "$rc"
  }
  trap rollback ERR

  echo "==> git pull"
  git pull --ff-only origin main

  echo "==> npm ci"
  npm ci

  echo "==> typecheck"
  npm run typecheck

  echo "==> test"
  npm test

  # Verified: from here on, failures must not reset the tree.
  trap - ERR

  echo "==> render plist"
  mkdir -p logs "$HOME/Library/LaunchAgents"
  NODE_BIN="$(command -v node)"
  RENDERED="$(mktemp -t zero-plist)"
  trap 'rm -f "$RENDERED"' EXIT
  sed -e "s|__REPO__|$PWD|g" \
      -e "s|__HOME__|$HOME|g" \
      -e "s|__NODE_DIR__|$(dirname "$NODE_BIN")|g" \
      -e "s|__NODE__|$NODE_BIN|g" \
      deploy/com.zero.agent.plist > "$RENDERED"
  plutil -lint "$RENDERED"

  CHANGED=1
  if [ -f "$INSTALLED" ] && cmp -s "$RENDERED" "$INSTALLED"; then
    CHANGED=0
  fi

  is_loaded() { launchctl print "$TARGET" >/dev/null 2>&1; }

  verify_running() {
    sleep 5
    # Capture first: `print | grep -q` under pipefail can fail with SIGPIPE (141) on a healthy service.
    local status
    status="$(launchctl print "$TARGET" 2>/dev/null || true)"
    if grep -Eq 'state = running' <<<"$status"; then
      return 0
    fi
    echo "service not running 5s after start; last 20 lines of logs/zero.err.log:" >&2
    tail -n 20 "$PWD/logs/zero.err.log" >&2 || true
    exit 1
  }

  echo "==> launchctl"
  if is_loaded && [ "$CHANGED" = 0 ]; then
    echo "plist unchanged; restarting (kickstart -k)"
    launchctl kickstart -k "$TARGET"
    verify_running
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
      verify_running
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
