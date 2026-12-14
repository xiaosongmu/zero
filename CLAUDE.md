# Zero — Project Rules & Invariants

Zero is a personal, always-on AI assistant & foundry running on a headless Mac mini (`zero-mini`).
Dev happens locally on MacBook (**Model A**); prod deploys to `zero-mini` via `make deploy`.

## Stack & Commands

- **Runtime:** Node 26, strict TypeScript (`strict: true`, ESM).
- **Tests:** Vitest (`npm test` must pass before any commit or deploy).
- **Lint/Typecheck:** `npm run typecheck` (`tsc --noEmit`).
- **Deploy:** `make deploy` (pushes `main` → runs `scripts/deploy.sh` on `zero-mini`).

## Architecture & Security Boundaries (HARD RULES)

1. **Strict** `host/` **vs** `core/` **split:**
   - `host/` (the repo directory) runs on macOS. Only code under `host/` may read `~/.zero-secrets/` (a directory in the user's home on the mini, outside the repo and never in git) or handle real credentials. It is also the only layer that may talk to Telegram/iMessage directly, run `launchd`/cron schedules, or swap surrogate tokens (`sentinel-proxy.ts`).
   - `core/` runs inside an isolated OrbStack container (Phase 2+) with NO direct internet access and ONLY surrogate/placeholder tokens. **Never** read `~/.zero-secrets/` or real API keys inside `core/`.
2. **Zero secrets in git:** NEVER commit tokens, `.env`, `zero.db`, or `media/`. Keep `.env.example` updated with dummy values only.
3. **Single-user allowlist:** `host/channel-adapter.ts` MUST silently drop all inbound messages whose sender ID does not match `ALLOWED_TELEGRAM_CHAT_ID`.
4. **Channel decoupling:** `core/` never imports `grammy` or Telegram types directly—all messaging goes through the `ChannelAdapter` interface.
5. **Deterministic first, LLM second:** Reminders (`reminders`), recurring cron cursors (`jobs`), and structured logs (`structured_logs`) live in SQLite (`zero.db`, WAL mode)—never rely on LLM memory for timers or cursors.

## Engineering Standards

- **Plan before large edits:** For any multi-file change, propose a short plan first and wait for approval.
- **Keep it lean:** Prefer simple, boring modules over heavy abstractions or extra dependencies.
- **Test coverage:** Every new tool, DB helper, and security/policy rule must include unit tests in `*.test.ts`.
- **No silent catches:** Log structured errors with context; never swallow failures silently.
- **Timezone:** Always interpret and format user-facing times in `America/Chicago` (Austin) unless told otherwise.