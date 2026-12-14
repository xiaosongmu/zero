export type LogLevel = 'info' | 'warn' | 'error';

function serialize(ctx: Record<string, unknown>): Record<string, unknown> {
  const { err, ...rest } = ctx;
  if (err instanceof Error) {
    return { ...rest, err: { name: err.name, message: err.message, stack: err.stack } };
  }
  return ctx;
}

export function log(level: LogLevel, msg: string, ctx: Record<string, unknown> = {}): void {
  const line = JSON.stringify({ ts: new Date().toISOString(), level, msg, ...serialize(ctx) }) + '\n';
  if (level === 'info') process.stdout.write(line);
  else process.stderr.write(line);
}
