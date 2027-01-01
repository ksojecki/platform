import { createHash, timingSafeEqual } from 'node:crypto';
import type { PersonalAccessTokenScope } from '@ksojecki/platform-shared';

const PKCE_VERIFIER_PATTERN = /^[A-Za-z0-9._~-]{43,128}$/;
const PKCE_CHALLENGE_PATTERN = /^[A-Za-z0-9_-]{43,128}$/;
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
const MAX_REDIRECT_URI_LENGTH = 2048;
const MAX_REDIRECT_URIS = 10;
const MAX_CLIENT_NAME_LENGTH = 100;

export function isValidCodeChallenge(challenge: string): boolean {
  return PKCE_CHALLENGE_PATTERN.test(challenge);
}

export function verifyPkceS256(codeVerifier: string, codeChallenge: string): boolean {
  if (!PKCE_VERIFIER_PATTERN.test(codeVerifier) || !PKCE_CHALLENGE_PATTERN.test(codeChallenge)) {
    return false;
  }
  const computed = createHash('sha256').update(codeVerifier, 'ascii').digest('base64url');
  const computedBuf = Buffer.from(computed, 'utf8');
  const challengeBuf = Buffer.from(codeChallenge, 'utf8');
  if (computedBuf.length !== challengeBuf.length) {
    return false;
  }
  return timingSafeEqual(computedBuf, challengeBuf);
}

function parseUri(uri: string): URL | undefined {
  if (uri.length === 0 || uri.length > MAX_REDIRECT_URI_LENGTH) {
    return undefined;
  }
  try {
    return new URL(uri);
  } catch {
    return undefined;
  }
}

export function isAllowedRedirectUri(uri: string): boolean {
  const parsed = parseUri(uri);
  if (!parsed || parsed.hash.length > 0) {
    return false;
  }
  if (parsed.protocol === 'https:') {
    return parsed.hostname.length > 0;
  }
  return parsed.protocol === 'http:' && LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase());
}

export function validateRedirectUris(uris: unknown): string[] | undefined {
  if (!Array.isArray(uris) || uris.length === 0 || uris.length > MAX_REDIRECT_URIS) {
    return undefined;
  }
  const normalized: string[] = [];
  for (const item of uris) {
    if (typeof item !== 'string' || !isAllowedRedirectUri(item)) {
      return undefined;
    }
    if (!normalized.includes(item)) {
      normalized.push(item);
    }
  }
  return normalized;
}

export function validateClientName(raw: unknown, fallbackUri: string): string | undefined {
  if (raw === undefined || raw === null) {
    return new URL(fallbackUri).host.slice(0, MAX_CLIENT_NAME_LENGTH);
  }
  if (typeof raw !== 'string') {
    return undefined;
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_CLIENT_NAME_LENGTH) {
    return undefined;
  }
  return trimmed;
}

export function parseOAuthScopes(
  scopeParam: string | undefined,
): PersonalAccessTokenScope[] | undefined {
  if (scopeParam === undefined || scopeParam.trim().length === 0) {
    return ['read'];
  }
  const parts = scopeParam.trim().split(/\s+/);
  const scopes: PersonalAccessTokenScope[] = [];
  for (const part of parts) {
    if (part !== 'read' && part !== 'write') {
      return undefined;
    }
    if (!scopes.includes(part)) {
      scopes.push(part);
    }
  }
  return scopes.length > 0 ? scopes : undefined;
}
