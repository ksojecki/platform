import { buildAuthPageHref, safeNextPath } from './nextPath';

describe('safeNextPath', () => {
  it.each(['/a?b=1', '/search?term=a%2Fb&flag=true', '/?path=\\foo', '/a%5Cb'])(
    'preserves the original path and query %s',
    (path) => {
      expect(safeNextPath(path, '/account')).toBe(path);
    },
  );

  it.each([
    '//x',
    '/\\x',
    'https://x',
    'https://app.invalid/x',
    '',
    null,
    '/\t/x',
    '/\n\\x',
    '/x\r?b=1',
    '/\u0000/x',
    '/a\\b',
    '/%2e%2e//x',
  ])('rejects an unsafe path %s', (path) => {
    expect(safeNextPath(path, '/account')).toBe('/account');
  });

  it('uses the root if the fallback is not safe either', () => {
    expect(safeNextPath(null, '//foreign.example')).toBe('/');
  });
});

describe('buildAuthPageHref', () => {
  it('encodes the nested path and query as a single parameter', () => {
    const next = '/a?month=2026-11&search=%25+food';
    const href = buildAuthPageHref('/login', next);
    const url = new URL(href, 'https://app.invalid');

    expect(url.pathname).toBe('/login');
    expect([...url.searchParams]).toEqual([['next', next]]);
  });

  it('omits an unsafe return path', () => {
    expect(buildAuthPageHref('/register', '/\t/x')).toBe('/register');
  });
});
