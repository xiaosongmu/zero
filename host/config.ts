import fs from 'node:fs';
import dotenv from 'dotenv';
import { z } from 'zod';

const schema = z.object({
  TELEGRAM_BOT_TOKEN: z.string().min(1),
  ALLOWED_TELEGRAM_CHAT_ID: z
    .string()
    .regex(/^-?\d+$/)
    .transform(Number)
    .refine((n) => n !== 0, { message: 'must be a real chat id, not 0 (placeholder)' }),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
});

export type Config = {
  telegramBotToken: string;
  allowedChatId: number;
  nodeEnv: 'development' | 'production' | 'test';
};

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const result = schema.safeParse(env);
  if (!result.success) {
    const details = result.error.issues
      .map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('; ');
    throw new Error(`Invalid configuration: ${details}`);
  }
  return {
    telegramBotToken: result.data.TELEGRAM_BOT_TOKEN,
    allowedChatId: result.data.ALLOWED_TELEGRAM_CHAT_ID,
    nodeEnv: result.data.NODE_ENV,
  };
}

export function loadEnvFile(env: NodeJS.ProcessEnv): void {
  const explicit = env.ZERO_ENV_FILE;
  if (explicit !== undefined && !fs.existsSync(explicit)) {
    throw new Error(`ZERO_ENV_FILE points to a missing file: ${explicit}`);
  }
  const { error } = dotenv.config({ path: explicit ?? '.env', quiet: true });
  if (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (explicit === undefined && code === 'ENOENT') return;
    throw new Error(`Failed to load env file ${explicit ?? '.env'} (ZERO_ENV_FILE)`, { cause: error });
  }
}
