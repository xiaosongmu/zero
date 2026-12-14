import { Bot } from 'grammy';
import type { BotFullInfo } from 'grammy/types';
import { log } from './log.js';

export interface InboundMessage {
  text: string;
  senderId: number;
  chatId: number;
  receivedAt: Date;
}
export type MessageHandler = (msg: InboundMessage) => Promise<void> | void;

export interface ChannelAdapter {
  /** Resolves once polling has begun. */
  start(): Promise<void>;
  /** Idempotent; safe before start. */
  stop(): Promise<void>;
  onMessage(handler: MessageHandler): void;
  /** Always sends to the allowed chat. */
  sendMessage(text: string): Promise<void>;
}

export const TELEGRAM_MAX_TEXT = 4096;

/** Single-user DM allowlist: sender and chat must both be the allowed id. */
export function isAllowedSender(senderId: number | undefined, chatId: number, allowedChatId: number): boolean {
  return senderId === allowedChatId && chatId === allowedChatId;
}

export class TelegramAdapter implements ChannelAdapter {
  readonly bot: Bot;
  private readonly allowedChatId: number;
  private readonly onFatal: ((err: unknown) => void) | undefined;
  private readonly handlers: MessageHandler[] = [];

  constructor(opts: { token: string; allowedChatId: number; botInfo?: BotFullInfo;
    /** Called when long polling dies after start() resolved (e.g. 401/409), so the host can exit and let launchd restart. */
    onFatal?: (err: unknown) => void;
  }) {
    this.onFatal = opts.onFatal;
    this.allowedChatId = opts.allowedChatId;
    this.bot = new Bot(opts.token, opts.botInfo ? { botInfo: opts.botInfo } : {});

    // Backstop for long-polling; handleUpdate itself rethrows, so the gate
    // below also catches handler errors to keep one bad message from escaping.
    this.bot.catch((err) => {
      log('error', 'telegram update handling failed', { updateId: err.ctx.update.update_id, err: err.error });
    });

    // Allowlist gate for every update type. Unauthorized updates are dropped
    // silently (no reply, no reaction); only the sender id is logged, never content.
    this.bot.use(async (ctx, next) => {
      const senderId = ctx.from?.id;
      const chatId = ctx.chat?.id;
      if (chatId === undefined || !isAllowedSender(senderId, chatId, this.allowedChatId)) {
        log('warn', 'dropped update from unauthorized sender', {
          senderId: senderId ?? null,
          chatId: chatId ?? null,
          updateId: ctx.update.update_id,
        });
        return;
      }
      try {
        await next();
      } catch (err) {
        log('error', 'telegram update handling failed', { updateId: ctx.update.update_id, err });
      }
    });

    this.bot.on('message:text', async (ctx) => {
      const msg: InboundMessage = {
        text: ctx.message.text,
        senderId: ctx.from.id,
        chatId: ctx.chat.id,
        receivedAt: new Date(ctx.message.date * 1000),
      };
      for (const handler of this.handlers) await handler(msg);
    });
  }

  onMessage(handler: MessageHandler): void {
    this.handlers.push(handler);
  }

  async sendMessage(text: string): Promise<void> {
    const body = text.length > TELEGRAM_MAX_TEXT ? text.slice(0, TELEGRAM_MAX_TEXT - 1) + '…' : text;
    await this.bot.api.sendMessage(this.allowedChatId, body);
  }

  start(): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      let started = false;
      this.bot
        .start({
          drop_pending_updates: true,
          onStart: () => {
            started = true;
            resolve();
          },
        })
        .catch((err: unknown) => {
          log('error', 'telegram polling failed', { err });
          if (!started) reject(err);
          else this.onFatal?.(err);
        });
    });
  }

  async stop(): Promise<void> {
    await this.bot.stop();
  }
}
