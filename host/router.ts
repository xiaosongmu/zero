export function routeMessage(text: string, info: { env: string; host: string }): string {
  // Normalization policy: "ping" matches after trim, case-insensitively. Change here if desired.
  if (text.trim().toLowerCase() === 'ping') {
    return `Zero online (env=${info.env}, host=${info.host})`;
  }
  return `Zero heard: ${text}`;
}
