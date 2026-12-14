import type { ChannelAdapter } from './channel-adapter.js';
import { log } from './log.js';

export function createShutdownHandler(
  adapter: Pick<ChannelAdapter, 'stop'>,
  exit: (code: number) => void,
): (signal: NodeJS.Signals) => Promise<void> {
  let shuttingDown = false;
  return async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    log('info', 'shutting down', { signal });
    try {
      await adapter.stop();
    } catch (err) {
      log('error', 'error during shutdown', { err, signal });
      exit(1);
      return;
    }
    exit(0);
  };
}
