# TODOs

Deferred work. Newest at the bottom.

- [ ] **Support iMessage** as a messaging channel: add an iMessage `ChannelAdapter` in `host/` (read `~/Library/Messages/chat.db`, send via Messages.app), allowlisting by phone number / Apple ID. Update the Telegram-specific parts of CLAUDE.md and SPEC.md (`ALLOWED_TELEGRAM_CHAT_ID`, rule #3).
- [ ] **Log rotation** for `~/zero/logs/zero.out.log` and `zero.err.log` on `zero-mini`. launchd only ever appends to them, so a crash loop (a restart every 10s, each with a stack trace) can grow them without limit. Likely fix: a `newsyslog` entry in `/etc/newsyslog.d/`, installed by `deploy.sh` or once by hand.
