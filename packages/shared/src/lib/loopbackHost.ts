/** True for a URL hostname that names this machine (`localhost`, `127.0.0.1` or `[::1]`). */
export function isLoopbackHostname(hostname: string): boolean {
  const normalized = hostname.toLowerCase();
  return normalized === 'localhost' || normalized === '127.0.0.1' || normalized === '[::1]';
}
