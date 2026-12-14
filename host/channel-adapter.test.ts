import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BotFullInfo } from 'grammy/types';
import { GrammyError } from 'grammy';
import type { Update } from 'grammy/types';
import { isAllowedSender, TelegramAdapter, TELEGRAM_MAX_TEXT, type InboundMessage } from './channel-adapter.js';

const fakeBotInfo = {
  id: 1,
  is_bot: true,
  first_name: 'Zero',
  username: 'zero_bot',
  can_join_groups: false,
  can_read_all_group_messages: false,
  supports_inline_queries: false,
  can_connect_to_business: false,
  has_main_web_app: false,
  has_topics_enabled: false,
  allows_users_to_create_topics: false,
} as BotFullInfo;

let updateId = 0;
function textUpdate(o: { fromId?: number; chatId: number; text: string }) {
  return {
    update_id: ++updateId,
    message: {
      message_id: updateId,
      date: 1_700_000_000,
      chat: { id: o.chatId, type: 'private' as const, first_name: 'T' },
      ...(o.fromId === undefined ? {} : { from: { id: o.fromId, is_bot: false, first_name: 'T' } }),
      text: o.text,
    },
  } as Update;
}

function setup() {
  const adapter = new TelegramAdapter({ token: '1:x', allowedChatId: 42, botInfo: fakeBotInfo });
  const calls: { method: string; payload: unknown }[] = [];
  adapter.bot.api.config.use((_prev, method, payload) => {
    calls.push({ method, payload });
    return Promise.resolve({ ok: true, result: true } as never);
  });
  const received: InboundMessage[] = [];
  adapter.onMessage((m) => {
    received.push(m);
  });
  return { adapter, calls, received };
}

function spyLogs() {
  const err = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  return () => err.mock.calls.map((c) => String(c[0]));
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('isAllowedSender', () => {
  it.each([
    [42, 42, 42, true],
    [7, 42, 42, false],
    [42, 7, 42, false],
    [undefined, 42, 42, false],
  ])('(%s,%s,%s) -> %s', (sender, chat, allowed, expected) => {
    expect(isAllowedSender(sender, chat, allowed)).toBe(expected);
  });
});

describe('TelegramAdapter', () => {
  it('delivers allowed text to handler', async () => {
    const { adapter, received } = setup();
    await adapter.bot.handleUpdate(textUpdate({ fromId: 42, chatId: 42, text: 'hello' }));
    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({ text: 'hello', senderId: 42, chatId: 42 });
    expect(received[0]!.receivedAt).toBeInstanceOf(Date);
  });

  it('silently drops unauthorized sender', async () => {
    const logs = spyLogs();
    const { adapter, calls, received } = setup();
    await adapter.bot.handleUpdate(textUpdate({ fromId: 7, chatId: 7, text: 'secret-text' }));
    expect(received).toHaveLength(0);
    expect(calls).toEqual([]);
    const out = logs().join('');
    expect(out).toContain('"warn"');
    expect(out).toContain('"senderId":7');
    expect(out).not.toContain('secret-text');
  });

  it('drops message with matching chat but different sender', async () => {
    spyLogs();
    const { adapter, calls, received } = setup();
    await adapter.bot.handleUpdate(textUpdate({ fromId: 7, chatId: 42, text: 'hi' }));
    expect(received).toHaveLength(0);
    expect(calls).toEqual([]);
  });

  it('drops message with no from', async () => {
    const logs = spyLogs();
    spyLogs();
    const { adapter, calls, received } = setup();
    await adapter.bot.handleUpdate(textUpdate({ chatId: 42, text: 'hi' }));
    expect(received).toHaveLength(0);
    expect(calls).toEqual([]);
    expect(logs().join('')).toContain('"warn"');
  });

  it('ignores non-text messages', async () => {
    const { adapter, calls, received } = setup();
    await adapter.bot.handleUpdate({
      update_id: ++updateId,
      message: {
        message_id: 1,
        date: 1_700_000_000,
        chat: { id: 42, type: 'private', first_name: 'T' },
        from: { id: 42, is_bot: false, first_name: 'T' },
        photo: [{ file_id: 'a', file_unique_id: 'b', width: 1, height: 1 }],
      },
    });
    expect(received).toHaveLength(0);
    expect(calls).toEqual([]);
  });

  it('logs and survives handler errors', async () => {
    const logs = spyLogs();
    const adapter = new TelegramAdapter({ token: '1:x', allowedChatId: 42, botInfo: fakeBotInfo });
    let n = 0;
    const got: string[] = [];
    adapter.onMessage((m) => {
      if (n++ === 0) throw new Error('handler boom');
      got.push(m.text);
    });
    await expect(
      adapter.bot.handleUpdate(textUpdate({ fromId: 42, chatId: 42, text: 'one' })),
    ).resolves.toBeUndefined();
    const out = logs().join('');
    expect(out).toContain('"error"');
    expect(out).toContain('handler boom');
    await adapter.bot.handleUpdate(textUpdate({ fromId: 42, chatId: 42, text: 'two' }));
    expect(got).toEqual(['two']);
  });

  it('sendMessage targets allowed chat', async () => {
    const { adapter, calls } = setup();
    await adapter.sendMessage('yo');
    expect(calls[0]).toEqual({ method: 'sendMessage', payload: { chat_id: 42, text: 'yo' } });
  });

  it('truncates messages over 4096 chars', async () => {
    const { adapter, calls } = setup();
    await adapter.sendMessage('a'.repeat(5000));
    const text = (calls[0]!.payload as { text: string }).text;
    expect(text.length).toBe(TELEGRAM_MAX_TEXT);
    expect(text.endsWith('…')).toBe(true);
  });

  it('stop is idempotent before start', async () => {
    const { adapter } = setup();
    await adapter.stop();
    await adapter.stop();
  });

  it('start resolves on onStart and stop is idempotent after start', async () => {
    const adapter = new TelegramAdapter({ token: '1:x', allowedChatId: 42, botInfo: fakeBotInfo });
    const methods: string[] = [];
    adapter.bot.api.config.use((_prev, method, _payload, signal) => {
      methods.push(method);
      // stop() confirms the offset with a signal-less getUpdates; only the poll carries a signal.
      if (method !== 'getUpdates' || !signal) return Promise.resolve({ ok: true, result: true } as never);
      // Long-poll stand-in: hold until aborted by stop().
      return new Promise((resolve) => {
        const done = () => resolve({ ok: true, result: [] } as never);
        if (signal?.aborted) done();
        else signal?.addEventListener('abort', done);
      });
    });
    await adapter.start();
    expect(methods).toContain('deleteWebhook');
    await adapter.stop();
    await adapter.stop();
  });

  it('calls onFatal once when polling dies after start', async () => {
    const logs = spyLogs();
    const onFatal = vi.fn();
    const adapter = new TelegramAdapter({ token: '1:x', allowedChatId: 42, botInfo: fakeBotInfo, onFatal });
    const boom = new GrammyError('conflict', { ok: false, error_code: 409, description: 'Conflict' }, 'getUpdates', {});
    let failPoll: ((e: unknown) => void) | undefined;
    adapter.bot.api.config.use((_prev, method, _payload, signal) => {
      if (method !== 'getUpdates' || !signal) return Promise.resolve({ ok: true, result: true } as never);
      return new Promise((_resolve, reject) => {
        failPoll = reject;
      });
    });
    await adapter.start();
    expect(onFatal).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(failPoll).toBeDefined());
    failPoll!(boom);
    await vi.waitFor(() => expect(onFatal).toHaveBeenCalledTimes(1));
    expect(onFatal.mock.calls[0]![0]).toBe(boom);
    expect(logs().join('')).toContain('"error"');
  });

  it('start rejects if startup fails', async () => {
    const logs = spyLogs();
    const onFatal = vi.fn();
    const adapter = new TelegramAdapter({ token: '1:x', allowedChatId: 42, botInfo: fakeBotInfo, onFatal });
    adapter.bot.api.config.use(() => Promise.reject(new Error('net down')));
    await expect(adapter.start()).rejects.toThrow('net down');
    expect(onFatal).not.toHaveBeenCalled();
    expect(logs().join('')).toContain('"error"');
  });
});
