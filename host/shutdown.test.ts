import { describe, expect, it, vi } from 'vitest';
import { createShutdownHandler } from './shutdown.js';

vi.mock('./log.js', () => ({ log: vi.fn() }));

describe('createShutdownHandler', () => {
  it('stops then exits 0', async () => {
    const stop = vi.fn().mockResolvedValue(undefined);
    const exit = vi.fn();
    await createShutdownHandler({ stop }, exit)('SIGTERM');
    expect(stop).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(0);
  });

  it('exits 1 when stop rejects', async () => {
    const stop = vi.fn().mockRejectedValue(new Error('boom'));
    const exit = vi.fn();
    await createShutdownHandler({ stop }, exit)('SIGINT');
    expect(exit).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(1);
  });

  it('second signal is a no-op', async () => {
    const stop = vi.fn().mockResolvedValue(undefined);
    const exit = vi.fn();
    const handler = createShutdownHandler({ stop }, exit);
    await handler('SIGTERM');
    await handler('SIGINT');
    expect(stop).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledTimes(1);
  });
});
