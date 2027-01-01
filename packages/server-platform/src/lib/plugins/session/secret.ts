export function resolveSessionCookieSecret(env = process.env): string {
  const configuredSecret = env.SESSION_COOKIE_SECRET?.trim();
  if (env.NODE_ENV === 'production') {
    if (!configuredSecret || Buffer.byteLength(configuredSecret, 'utf8') < 32) {
      throw new Error('Production requires SESSION_COOKIE_SECRET with at least 32 bytes.');
    }
    return configuredSecret;
  }
  return configuredSecret || 'secret';
}
