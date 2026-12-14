import os from 'node:os';
import { pathToFileURL } from 'node:url';
import { TelegramAdapter } from './channel-adapter.js';
import { loadConfig, loadEnvFile } from './config.js';
import { log } from './log.js';
import { routeMessage } from './router.js';
import { createShutdownHandler } from './shutdown.js';

export async function main(): Promise<void> {
  loadEnvFile(process.env);
  const cfg = loadConfig(process.env);
  const adapter = new TelegramAdapter({
    token: cfg.telegramBotToken,
    allowedChatId: cfg.allowedChatId,
    onFatal: (err) => {
      log('error', 'polling died; exiting so launchd restarts', { err });
      process.exit(1);
    },
  });
  const host = os.hostname();
  adapter.onMessage((m) => adapter.sendMessage(routeMessage(m.text, { env: cfg.nodeEnv, host })));

  const shutdown = createShutdownHandler(adapter, (code) => process.exit(code));
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  await adapter.start();
  log('info', 'zero online', { env: cfg.nodeEnv, host });
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    log('error', 'fatal startup', { err });
    process.exit(1);
  });
}
