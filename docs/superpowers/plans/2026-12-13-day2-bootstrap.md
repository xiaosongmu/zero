# Day 2: Repo Bootstrap, ChannelAdapter & 1-Command Deploy — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A strict-TS/Vitest skeleton, a Telegram echo bot behind `ChannelAdapter` with a tested single-user allowlist, and `make deploy` that ships `main` to `zero-mini` and restarts launchd.

**Architecture:** Everything lives in `host/` (no `core/` yet). Pure logic (config parsing, allowlist check, reply routing, shutdown) is split into small modules so it can be unit-tested without the network; `TelegramAdapter` is tested by feeding grammy fake updates via `bot.handleUpdate()` and capturing outbound API calls with an API transformer. Runs from TypeScript source with `node --import tsx` (no build step). Deploy is a bash script on the mini that pulls, installs, verifies, renders the launchd plist template and kickstarts the service.

**Tech Stack:** Node 26, TypeScript (strict, ESM, `NodeNext`), tsx, Vitest, grammy, zod, dotenv, bash, launchd, make.

**Spec:** `SPEC.md`

## Global Constraints

- `package.json`: `"type": "module"`, `"engines": { "node": ">=26" }`; deps: `grammy`, `zod`, `dotenv`, `tsx`; devDeps: `vitest`, `typescript`, `@types/node`. `tsx` is a runtime dependency (prod runs via it).
- Scripts: `"typecheck": "tsc --noEmit"`, `"test": "vitest run"`, `"start": "node --import tsx host/index.ts"`.
- `tsconfig.json`: `strict: true`, `module`/`moduleResolution: "NodeNext"`, `target: "ES2024"`, `noEmit: true`, `noUncheckedIndexedAccess: true`.
- `.gitignore` must include `.env`, `*.db`, `media/`, `dist/`, `node_modules/`, `logs/`.
- `.env.example` dummy values only: `TELEGRAM_BOT_TOKEN=123456:replace-me`, `ALLOWED_TELEGRAM_CHAT_ID=000000000`, `NODE_ENV=development`.
- Real credentials are never read from the repo in prod: the plist sets `ZERO_ENV_FILE=__HOME__/.zero-secrets/zero.env`; dev defaults to `./.env`.
- Ping reply exact copy: `Zero online (env=<NODE_ENV>, host=<hostname>)`. Echo exact copy: `Zero heard: <text>`.
- Unauthorized senders are dropped **silently** (no reply, no reaction); log a `warn` with sender id only — never message text.
- No silent catches: every catch logs via `log('error', msg, ctx)`.
- launchd label `com.zero.agent`; logs at `~/zero/logs/zero.out.log` and `~/zero/logs/zero.err.log`; `KeepAlive: true`.
- Deploy target: `ssh zero@zero-mini 'cd ~/zero && ./scripts/deploy.sh'`.
- **Local note:** this MacBook currently has Node v24.1.0. `engines` only warns under `npm ci`, but upgrade local Node to 26 before relying on dev parity.

## Review Focus

1. **Non-private chats / missing sender** — a message in a group the bot was added to, or a channel post with no `from`, must be dropped even if the chat id happens to match. Pinned in Task 3 (`drops message with matching chat but different sender`, `drops message with no from`).
2. **Non-text messages** (photo, sticker, voice) from the allowed user — must not crash or echo `undefined`; ignored for now. Pinned in Task 3 (`ignores non-text messages`).
3. **Handler throws / Telegram API errors** — polling must keep running and the error must be logged with context. Pinned in Task 3 (`logs and survives handler errors`).
4. **Bad config** (missing token, non-numeric chat id) — fail fast at startup with a message naming the variable, not a grammy 401 later. Pinned in Task 2. (launchd crash-loop is softened by `ThrottleInterval` in Task 5.)
5. **Oversized echo** — a 4096-char message makes `Zero heard: …` exceed Telegram's 4096 limit and the send fails. `sendMessage` truncates to 4096 with a trailing `…`. Pinned in Task 3 (`truncates messages over 4096 chars`).

---

### Task 1: Project scaffold

**Files:**
- Create: `package.json`, `package-lock.json` (via npm), `tsconfig.json`, `.gitignore`, `.env.example`, `vitest.config.ts`, `host/log.ts`, `host/log.test.ts`
- Commit also: existing `CLAUDE.md` changes and `SPEC.md`

**Interfaces:**
- Produces: `log(level: 'info' | 'warn' | 'error', msg: string, ctx?: Record<string, unknown>): void` — writes one JSON line `{ ts, level, msg, ...ctx }` (`ts` ISO-8601 UTC) to stdout (`info`) or stderr (`warn`/`error`). If `ctx.err` is an `Error`, serialize it as `{ name, message, stack }`.

- [ ] **Step 1:** Write `package.json`, `tsconfig.json` (include `host/**/*.ts`, `vitest.config.ts`), `.gitignore`, `.env.example` per Global Constraints; `npm install grammy zod dotenv tsx && npm install -D vitest typescript @types/node`.
- [ ] **Step 2: Failing test** `host/log.test.ts`:
  - `writes info as one JSON line to stdout` — spy `process.stdout.write`; `log('info','hi',{a:1})`; parsed line has `level:'info'`, `msg:'hi'`, `a:1`, and `ts` parses as a Date.
  - `writes error to stderr and serializes Error` — `log('error','boom',{err:new Error('x')})`; stderr line has `err.message === 'x'` and `err.stack` is a string.
- [ ] **Step 3:** `npm test` → FAIL (module not found).
- [ ] **Step 4:** Implement `host/log.ts`.
- [ ] **Step 5:** `npm run typecheck && npm test` → both pass.
- [ ] **Step 6: Commit**
```bash
git add package.json package-lock.json tsconfig.json .gitignore .env.example vitest.config.ts host/log.ts host/log.test.ts CLAUDE.md SPEC.md docs/
git commit -m "chore: bootstrap TS/Vitest project skeleton"
```

### Task 2: Config loading

**Files:**
- Create: `host/config.ts`, `host/config.test.ts`

**Interfaces:**
- Produces:
  - `type Config = { telegramBotToken: string; allowedChatId: number; nodeEnv: 'development' | 'production' | 'test' }`
  - `loadConfig(env: NodeJS.ProcessEnv): Config` — zod-validated; throws `Error` whose message contains the offending variable name. `nodeEnv` defaults to `'development'`.
  - `loadEnvFile(env: NodeJS.ProcessEnv): void` — `dotenv.config({ path: env.ZERO_ENV_FILE ?? '.env' })`; if `ZERO_ENV_FILE` is set and the file is missing, throw (prod must not start without secrets); a missing default `.env` is fine.

- [ ] **Step 1: Failing tests** `host/config.test.ts`:
  - `parses valid env` — `{TELEGRAM_BOT_TOKEN:'1:abc', ALLOWED_TELEGRAM_CHAT_ID:'42', NODE_ENV:'production'}` → `{telegramBotToken:'1:abc', allowedChatId:42, nodeEnv:'production'}`.
  - `defaults nodeEnv to development`.
  - `rejects missing token` → `toThrow(/TELEGRAM_BOT_TOKEN/)`.
  - `rejects non-numeric chat id` — `'abc'` → `toThrow(/ALLOWED_TELEGRAM_CHAT_ID/)`; also `''` throws.
  - `accepts negative chat id` — `'-100123'` → `-100123` (Telegram group ids are negative; parsing must not choke even though the allowlist targets a DM).
  - `loadEnvFile throws when ZERO_ENV_FILE points to a missing file`.
- [ ] **Step 2:** `npx vitest run host/config.test.ts` → FAIL.
- [ ] **Step 3:** Implement `host/config.ts` (zod: `z.string().regex(/^-?\d+$/).transform(Number)` for the id).
- [ ] **Step 4:** Run → PASS; `npm run typecheck` passes.
- [ ] **Step 5: Commit** `feat(host): validated config loading`

### Task 3: ChannelAdapter + TelegramAdapter with allowlist

**Files:**
- Create: `host/channel-adapter.ts`, `host/channel-adapter.test.ts`

**Interfaces:**
- Consumes: `log` (Task 1).
- Produces:
```ts
export interface InboundMessage { text: string; senderId: number; chatId: number; receivedAt: Date }
export type MessageHandler = (msg: InboundMessage) => Promise<void> | void;
export interface ChannelAdapter {
  start(): Promise<void>;          // resolves once polling has begun
  stop(): Promise<void>;           // idempotent; safe before start
  onMessage(handler: MessageHandler): void;
  sendMessage(text: string): Promise<void>; // always to the allowed chat
}
export const TELEGRAM_MAX_TEXT = 4096;
export function isAllowedSender(senderId: number | undefined, chatId: number, allowedChatId: number): boolean;
export class TelegramAdapter implements ChannelAdapter {
  constructor(opts: { token: string; allowedChatId: number; botInfo?: UserFromGetMe });
  readonly bot: Bot; // exposed for tests
}
```
  `isAllowedSender` is true only when `senderId === allowedChatId && chatId === allowedChatId` (single-user DM).
  `start()` calls `bot.start({ drop_pending_updates: true, onStart })` without awaiting the long-poll promise; resolve on `onStart`; attach `.catch` to the poll promise that logs `error` and rejects `start()` if not yet started. Register `bot.catch` to log handler/API errors with `update_id`.

- [ ] **Step 1: Failing tests** — test harness: `new TelegramAdapter({ token:'1:x', allowedChatId: 42, botInfo: fakeBotInfo })`; `adapter.bot.api.config.use((_prev, method, payload) => { calls.push({ method, payload }); return Promise.resolve({ ok: true, result: true } as any) })`; feed updates with `await adapter.bot.handleUpdate(update)`. Helper `textUpdate({ fromId, chatId, text })`.
  - `isAllowedSender` table: `(42,42,42)→true`, `(7,42,42)→false`, `(42,7,42)→false`, `(undefined,42,42)→false`.
  - `delivers allowed text to handler` — handler receives `{ text:'hello', senderId:42, chatId:42 }`.
  - `silently drops unauthorized sender` — fromId 7: handler not called, `calls` is empty, and a `warn` log mentions `senderId: 7` but not the text.
  - `drops message with matching chat but different sender` — chat 42, from 7.
  - `drops message with no from` — handler not called.
  - `ignores non-text messages` — photo message from 42: handler not called, no throw.
  - `logs and survives handler errors` — handler throws; `handleUpdate` does not reject (bot.catch), an `error` log is written, and a following valid update still reaches a handler.
  - `sendMessage targets allowed chat` — `calls[0]` is `{ method:'sendMessage', payload:{ chat_id:42, text:'yo' } }`.
  - `truncates messages over 4096 chars` — 5000-char input → sent text length `=== 4096`, ends with `…`.
  - `stop is idempotent before start` — `await adapter.stop(); await adapter.stop()` resolves.
- [ ] **Step 2:** `npx vitest run host/channel-adapter.test.ts` → FAIL.
- [ ] **Step 3:** Implement `host/channel-adapter.ts`. Only the adapter file imports `grammy`.
- [ ] **Step 4:** Run → PASS; `npm run typecheck` passes.
- [ ] **Step 5: Commit** `feat(host): ChannelAdapter interface and Telegram adapter with allowlist`

### Task 4: Router, shutdown, entrypoint

**Files:**
- Create: `host/router.ts`, `host/router.test.ts`, `host/shutdown.ts`, `host/shutdown.test.ts`, `host/index.ts`

**Interfaces:**
- Consumes: `loadEnvFile`, `loadConfig` (Task 2); `ChannelAdapter`, `TelegramAdapter` (Task 3); `log`.
- Produces:
  - `routeMessage(text: string, info: { env: string; host: string }): string` — **user-contribution point** (see note).
  - `createShutdownHandler(adapter: Pick<ChannelAdapter, 'stop'>, exit: (code: number) => void): (signal: NodeJS.Signals) => Promise<void>` — first call logs signal, awaits `stop()`, then `exit(0)`; if `stop()` rejects, log error and `exit(1)`; second+ calls are no-ops.
  - `host/index.ts` `main()`: `loadEnvFile(process.env)` → `loadConfig` → `new TelegramAdapter` → `onMessage(m => adapter.sendMessage(routeMessage(m.text, { env: cfg.nodeEnv, host: os.hostname() })))` → register handler for `SIGINT` and `SIGTERM` → `await start()` → log `info 'zero online'`. Top-level: `main().catch(err => { log('error','fatal startup',{err}); process.exit(1) })`.

- [ ] **Step 1: Failing tests**
  - `host/router.test.ts`: `ping → "Zero online (env=production, host=zero-mini)"` with `{env:'production',host:'zero-mini'}`; `echoes other text → "Zero heard: hello there"`; plus whichever normalization cases the user decides (`" Ping "`, `"PING"`, `"ping me"`).
  - `host/shutdown.test.ts`: `stops then exits 0`; `exits 1 when stop rejects`; `second signal is a no-op` (stop called once, exit called once).
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement `host/shutdown.ts` and `host/index.ts`. Scaffold `host/router.ts` with the signature and a `TODO(user)`; the user writes the ~5-line body (decision: exact match vs trim/case-insensitive for `ping`).
- [ ] **Step 4:** `npm run typecheck && npm test` → PASS.
- [ ] **Step 5: Commit** `feat(host): ping/echo routing and graceful shutdown`

### Task 5: Deploy pipeline

**Files:**
- Create: `scripts/deploy.sh` (chmod +x), `deploy/com.zero.agent.plist`, `Makefile`

**Interfaces:**
- Consumes: npm scripts (Task 1), `ZERO_ENV_FILE` (Task 2), `host/index.ts` (Task 4).
- Produces: `make dev`, `make deploy`, `make test`, `make typecheck`.

Details:
- **Plist template** (placeholders `__HOME__`, `__NODE__`): `Label com.zero.agent`; `ProgramArguments [__NODE__, --import, tsx, host/index.ts]`; `WorkingDirectory __HOME__/zero`; `EnvironmentVariables { NODE_ENV=production, ZERO_ENV_FILE=__HOME__/.zero-secrets/zero.env, PATH=<dir of __NODE__>:/usr/bin:/bin }`; `RunAtLoad true`; `KeepAlive true`; `ThrottleInterval 10`; `StandardOutPath __HOME__/zero/logs/zero.out.log`; `StandardErrorPath __HOME__/zero/logs/zero.err.log`. (launchd agents run as the owning user, so "runs as `zero`" = installed in `zero`'s `~/Library/LaunchAgents`; no `UserName` key, which is only valid for daemons.)
- **`scripts/deploy.sh`**: `set -euo pipefail`; `cd "$(dirname "$0")/.."`; refuse if `whoami` ≠ `zero` unless `ZERO_DEPLOY_ANY_USER=1`; `git pull --ff-only origin main`; `npm ci`; `npm run typecheck`; `npm test`; `mkdir -p logs`; render template with `sed` into `~/Library/LaunchAgents/com.zero.agent.plist` (`__NODE__` = `command -v node`); `plutil -lint` it; if `launchctl print gui/$UID/com.zero.agent` succeeds → `launchctl bootout` then `bootstrap` when the plist changed, else `launchctl kickstart -k gui/$UID/com.zero.agent`; if not loaded → `bootstrap`. Echo each phase. Any failure before the launchctl phase leaves the running service untouched.
- **Makefile** (`.PHONY` all): `dev: NODE_ENV=development npx tsx watch host/index.ts` (uses local `.env` with `@zero_dev_bot` token); `test`, `typecheck`; `deploy: git push origin main && ssh zero@zero-mini 'cd ~/zero && ./scripts/deploy.sh'`.

- [ ] **Step 1:** Write the three files.
- [ ] **Step 2: Verify** `bash -n scripts/deploy.sh` (and `shellcheck scripts/deploy.sh` if installed) → clean; `sed -e "s#__HOME__#$HOME#g" -e "s#__NODE__#$(command -v node)#g" deploy/com.zero.agent.plist | plutil -lint -` → `OK`; `make -n deploy` prints the push + ssh command.
- [ ] **Step 3: Commit** `feat(deploy): launchd agent, deploy script, Makefile`

### Task 6: Exit-criteria verification (manual, with the user)

Requires real tokens; Claude does not handle them.

- [ ] **Step 1:** User creates local `.env` from `.env.example` with the `@zero_dev_bot` token and their chat id. `make dev`; text `ping` → `Zero online (env=development, host=<macbook>)`; text `hi` → `Zero heard: hi`; message from another account → no reply. Ctrl-C exits cleanly (log shows signal + exit 0).
- [ ] **Step 2: One-time mini setup** (user): Node 26 for user `zero`; `git clone git@github.com:xiaosongmu/zero.git ~/zero`; `~/.zero-secrets/zero.env` (mode 600) with `@zero_prod_bot` token; `zero` auto-login enabled so the `gui/<uid>` launchd domain exists on the headless mini.
- [ ] **Step 3:** `make deploy` → push, typecheck + tests pass on the mini, service restarted; `ping` to `@zero_prod_bot` → `Zero online (env=production, host=zero-mini…)`.
