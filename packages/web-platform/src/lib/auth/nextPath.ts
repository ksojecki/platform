const baseUrl = 'https://app.invalid';

function isSafeNextPath(value: string | null | undefined): value is string {
  if (
    value === null ||
    value === undefined ||
    !value.startsWith('/') ||
    value.startsWith('//') ||
    /\p{Cc}/u.test(value) ||
    value.split(/[?#]/u, 1)[0]?.includes('\\') === true
  ) {
    return false;
  }

  // A dot segment can leave the normalized pathname starting with two slashes.
  const url = new URL(value, baseUrl);
  return url.origin === baseUrl && !url.pathname.startsWith('//');
}

export function safeNextPath(value: string | null | undefined, fallback: string): string {
  return isSafeNextPath(value) ? value : isSafeNextPath(fallback) ? fallback : '/';
}

export function buildAuthPageHref(path: string, next: string | null | undefined): string {
  if (!isSafeNextPath(next)) {
    return path;
  }

  const search = new URLSearchParams({ next });
  return path + '?' + search.toString();
}
