import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig, loadEnvFile } from './config.js';

const base = { TELEGRAM_BOT_TOKEN: '1:abc', ALLOWED_TELEGRAM_CHAT_ID: '42' };

describe('loadConfig', () => {
  it('parses valid env', () => {
    expect(loadConfig({ ...base, NODE_ENV: 'production' })).toEqual({
      telegramBotToken: '1:abc',
      allowedChatId: 42,
      nodeEnv: 'production',
    });
  });

  it('defaults nodeEnv to development', () => {
    expect(loadConfig(base).nodeEnv).toBe('development');
  });

  it('rejects missing token', () => {
    expect(() => loadConfig({ ALLOWED_TELEGRAM_CHAT_ID: '42' })).toThrow(/TELEGRAM_BOT_TOKEN/);
  });

  it('rejects non-numeric chat id', () => {
    expect(() => loadConfig({ ...base, ALLOWED_TELEGRAM_CHAT_ID: 'abc' })).toThrow(/ALLOWED_TELEGRAM_CHAT_ID/);
    expect(() => loadConfig({ ...base, ALLOWED_TELEGRAM_CHAT_ID: '' })).toThrow(/ALLOWED_TELEGRAM_CHAT_ID/);
  });

  it('rejects placeholder chat id 0', () => {
    expect(() => loadConfig({ ...base, ALLOWED_TELEGRAM_CHAT_ID: '000000000' })).toThrow(/ALLOWED_TELEGRAM_CHAT_ID/);
    expect(() => loadConfig({ ...base, ALLOWED_TELEGRAM_CHAT_ID: '0' })).toThrow(/ALLOWED_TELEGRAM_CHAT_ID/);
  });

  it('accepts negative chat id', () => {
    expect(loadConfig({ ...base, ALLOWED_TELEGRAM_CHAT_ID: '-100123' }).allowedChatId).toBe(-100123);
  });
});

describe('loadEnvFile', () => {
  it('throws when ZERO_ENV_FILE points to a missing file', () => {
    const missing = path.join(os.tmpdir(), 'zero-nonexistent-dir', 'zero.env');
    expect(() => loadEnvFile({ ZERO_ENV_FILE: missing })).toThrow(/ZERO_ENV_FILE/);
  });

  it('throws when ZERO_ENV_FILE is unreadable (a directory)', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zero-env-'));
    try {
      expect(() => loadEnvFile({ ZERO_ENV_FILE: dir })).toThrow(/ZERO_ENV_FILE/);
    } finally {
      fs.rmdirSync(dir);
    }
  });
});
