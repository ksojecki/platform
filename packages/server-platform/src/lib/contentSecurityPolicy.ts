export interface ContentSecurityPolicyOptions {
  scriptSrc?: readonly string[];
  connectSrc?: readonly string[];
}

/**
 * Helmet `contentSecurityPolicy` option shared by platform servers.
 * Disabled outside production: the Vite dev server needs an inline preamble and an HMR websocket.
 */
export function helmetContentSecurityPolicy(
  options?: ContentSecurityPolicyOptions,
): false | { directives: Record<string, string[] | null> } {
  if (process.env.NODE_ENV !== 'production') {
    return false;
  }
  return {
    directives: {
      'img-src': ["'self'", 'data:', 'blob:'],
      'script-src': ["'self'", ...(options?.scriptSrc ?? [])],
      'connect-src': ["'self'", ...(options?.connectSrc ?? [])],
      'upgrade-insecure-requests': null,
    },
  };
}
