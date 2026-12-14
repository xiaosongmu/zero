# TODOs

Deferred work. Newest at the bottom.

- [ ] **Support iMessage** as a messaging channel: add an iMessage `ChannelAdapter` in `host/` (read `~/Library/Messages/chat.db`, send via Messages.app), allowlisting by phone number / Apple ID. Update the Telegram-specific parts of CLAUDE.md and SPEC.md (`ALLOWED_TELEGRAM_CHAT_ID`, rule #3).
- [ ] **Log rotation** for `~/Development/zero/logs/zero.out.log` and `zero.err.log` on `zero-mini`. launchd only ever appends to them, so a crash loop (a restart every 10s, each with a stack trace) can grow them without limit. Likely fix: a `newsyslog` entry in `/etc/newsyslog.d/`, installed by `deploy.sh` or once by hand.
- [ ] **Entry-module guard breaks under symlinks.** `host/index.ts` starts `main()` only when `import.meta.url` equals `process.argv[1]`. If the bot is ever started through a symlinked path, those differ and the process exits 0 with no log output. launchd then restarts it every 10s, silently, forever. Nothing imports `index.ts`, so the simplest fix is to drop the guard and call `main()` unconditionally. Alternatively, compare against `fs.realpathSync(process.argv[1])`.
- [ ] **Deploy rollback edge cases** in `scripts/deploy.sh`: (1) if the rollback's own `git reset`/`npm ci` fails, it still prints "rolled back to <sha>"; (2) Ctrl-C/SIGTERM during the verify phase doesn't trigger the rollback (it uses only the ERR trap), leaving the pulled, unverified tree live for the next restart. Manual fix on the mini: `git reset --hard <sha> && npm ci`.
- [ ] **Emoji-safe truncation.** `TelegramAdapter.sendMessage` truncates to 4096 UTF-16 code units and can split a surrogate pair (emoji) at the cut point. Use `Array.from(text)` or `Intl.Segmenter` to cut on a character boundary.
