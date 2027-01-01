import { platformResources } from './platformResources';

function collectKeys(value: unknown, prefix = ''): string[] {
  if (value === null || typeof value !== 'object') {
    return [prefix];
  }

  return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) =>
    collectKeys(child, prefix === '' ? key : `${prefix}.${key}`),
  );
}

describe('platformResources', () => {
  it.each(['auth', 'account', 'common'] as const)(
    'keeps en and pl %s key sets in sync',
    (namespace) => {
      const en = collectKeys(platformResources.en[namespace]);
      const pl = collectKeys(platformResources.pl[namespace]);

      expect(new Set(pl)).toEqual(new Set(en));
      expect(pl).toHaveLength(en.length);
    },
  );

  it('provides the copy the shared auth components read', () => {
    expect(platformResources.en.auth.emailLabel).toBe('Email');
    expect(platformResources.en.auth.register.passwordLabel).toBe('Password');
    expect(platformResources.pl.auth.register.passwordLabel).toBe('Hasło');
  });

  it('provides the copy the shared account components read', () => {
    expect(platformResources.en.account.authentication.connected).toBe('Connected');
    expect(platformResources.pl.account.password.confirmMismatch).toBeTruthy();
  });
});
