import { afterEach, describe, expect, it, vi } from 'vitest';
import { log } from './log.js';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('log', () => {
  it('writes info as one JSON line to stdout', () => {
    const out = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    log('info', 'hi', { a: 1 });
    expect(out).toHaveBeenCalledTimes(1);
    const line = String(out.mock.calls[0]![0]);
    expect(line.endsWith('\n')).toBe(true);
    const parsed = JSON.parse(line);
    expect(parsed.level).toBe('info');
    expect(parsed.msg).toBe('hi');
    expect(parsed.a).toBe(1);
    expect(Number.isNaN(new Date(parsed.ts).getTime())).toBe(false);
  });

  it('writes error to stderr and serializes Error', () => {
    const err = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    log('error', 'boom', { err: new Error('x') });
    const parsed = JSON.parse(String(err.mock.calls[0]![0]));
    expect(parsed.level).toBe('error');
    expect(parsed.err.message).toBe('x');
    expect(typeof parsed.err.stack).toBe('string');
  });
});
