# SPEC — Day 2: Repo Bootstrap, ChannelAdapter & 1-Command Deploy

## Goal
Stand up the TypeScript/Vitest skeleton, a minimal Telegram echo bot behind `ChannelAdapter`, and a working `make deploy` pipeline from MacBook -> `zero-mini`.

## Deliverables
1. **Project setup:** `package.json` (ESM, Node 26, `tsx`, `vitest`, `grammy`, `zod`, `dotenv`), `tsconfig.json` (`strict: true`), `.gitignore` (ignore `.env`, `*.db`, `media/`, `dist/`), and `.env.example`.
2. **`host/channel-adapter.ts`:**
   - Export a clean `ChannelAdapter` interface: `start()`, `stop()`, `onMessage(handler)`, `sendMessage(text)`.
   - Implement `TelegramAdapter` using `grammy` in long-polling mode.
   - Enforce `ALLOWED_TELEGRAM_CHAT_ID` allowlist (silently ignore unauthorized senders; cover with unit test).
3. **`host/index.ts`:**
   - Wire `TelegramAdapter` so texting `"ping"` replies `"Zero online (env=<NODE_ENV>, host=<hostname>)"` and any other text echoes `"Zero heard: <text>"`.
   - Handle `SIGINT`/`SIGTERM` cleanly.
4. **Deployment (`scripts/deploy.sh`, `deploy/com.zero.agent.plist`, `Makefile`):**
   - `scripts/deploy.sh`: runs on `zero-mini`; executes `git pull --ff-only origin main`, `npm ci`, `npm run typecheck`, `npm test` (aborts on failure), and restarts the `launchd` service (`com.zero.agent`).
   - `deploy/com.zero.agent.plist`: template `launchd` agent running under user `xiaosongmu` (the mini's main, auto-login account) with `KeepAlive: true` and logs in `<repo>/logs/` (repo at `~/Development/zero` on the mini).
   - `Makefile`: `make dev` (runs locally against `@zero_dev_bot`) and `make deploy` (`git push origin main && ssh xiaosongmu@zero-mini 'cd ~/Development/zero && ./scripts/deploy.sh'`).

## Exit Criteria
- `npm run typecheck` and `npm test` pass locally.
- `make dev` responds to `"ping"` via `@zero_dev_bot`.
- `make deploy` pushes `main`, passes tests on `zero-mini`, restarts `launchd`, and `"ping"` to `@zero_prod_bot` returns `"Zero online"`.