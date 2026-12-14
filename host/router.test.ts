import { describe, expect, it } from 'vitest';
import { routeMessage } from './router.js';

const info = { env: 'production', host: 'zero-mini' };

describe('routeMessage', () => {
  it.each(['ping', ' Ping ', 'PING'])('replies online to %j', (text) => {
    expect(routeMessage(text, info)).toBe('Zero online (env=production, host=zero-mini)');
  });

  it('echoes "ping me" (not an exact ping)', () => {
    expect(routeMessage('ping me', info)).toBe('Zero heard: ping me');
  });

  it('echoes other text', () => {
    expect(routeMessage('hello there', info)).toBe('Zero heard: hello there');
  });
});
