import {
  PERSONAL_ACCESS_TOKEN_MAX_TTL_DAYS,
  PERSONAL_ACCESS_TOKEN_NAME_MAX_LENGTH,
  type CreatePersonalAccessTokenRequestBody,
  type PersonalAccessTokenScope,
} from '@ksojecki/platform-shared/contracts';

export interface AccessTokenFormValues {
  name: string;
  readScope: boolean;
  writeScope: boolean;
  expiresInDays: number | null;
}

export type AccessTokenValidationResult =
  | { ok: true; payload: CreatePersonalAccessTokenRequestBody }
  | { ok: false; errorKey: string; errorParams?: Record<string, number> };

function collectScopes(readScope: boolean, writeScope: boolean): PersonalAccessTokenScope[] {
  return [...(readScope ? (['read'] as const) : []), ...(writeScope ? (['write'] as const) : [])];
}

export function validateAccessTokenForm(
  values: AccessTokenFormValues,
): AccessTokenValidationResult {
  const name = values.name.trim();
  if (name.length === 0) {
    return { ok: false, errorKey: 'accessTokens.nameRequired' };
  }
  if (name.length > PERSONAL_ACCESS_TOKEN_NAME_MAX_LENGTH) {
    return {
      ok: false,
      errorKey: 'accessTokens.nameTooLong',
      errorParams: { max: PERSONAL_ACCESS_TOKEN_NAME_MAX_LENGTH },
    };
  }
  const scopes = collectScopes(values.readScope, values.writeScope);
  if (scopes.length === 0) {
    return { ok: false, errorKey: 'accessTokens.scopeRequired' };
  }
  const days = values.expiresInDays;
  if (
    days === null ||
    !Number.isInteger(days) ||
    days < 1 ||
    days > PERSONAL_ACCESS_TOKEN_MAX_TTL_DAYS
  ) {
    return {
      ok: false,
      errorKey: 'accessTokens.expiryRange',
      errorParams: { max: PERSONAL_ACCESS_TOKEN_MAX_TTL_DAYS },
    };
  }
  return { ok: true, payload: { name, scopes, expiresInDays: days } };
}
