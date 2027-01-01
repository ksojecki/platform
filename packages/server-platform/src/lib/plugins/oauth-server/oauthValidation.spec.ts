import { describe, expect, it } from 'vitest';
import { generatePKCE } from '../oauth/pkce';
import {
  isAllowedRedirectUri,
  isValidCodeChallenge,
  parseOAuthScopes,
  validateClientName,
  validateRedirectUris,
  verifyPkceS256,
} from './oauthValidation';

describe('oauthValidation', () => {
  it('verifies valid PKCE S256 verifier and challenge pairs', () => {
    const { codeVerifier, codeChallenge } = generatePKCE();
    expect(isValidCodeChallenge(codeChallenge)).toBe(true);
    expect(verifyPkceS256(codeVerifier, codeChallenge)).toBe(true);
    expect(verifyPkceS256(`${codeVerifier}x`, codeChallenge)).toBe(false);
    expect(verifyPkceS256('too-short', codeChallenge)).toBe(false);
  });

  it('allows https and loopback http redirect URIs without fragments', () => {
    expect(isAllowedRedirectUri('https://claude.ai/api/mcp/auth_callback')).toBe(true);
    expect(isAllowedRedirectUri('http://localhost:8080/callback')).toBe(true);
    expect(isAllowedRedirectUri('http://127.0.0.1:4200/cb')).toBe(true);
    expect(isAllowedRedirectUri('http://[::1]:4200/cb')).toBe(true);
    expect(isAllowedRedirectUri('http://example.com/callback')).toBe(false);
    expect(isAllowedRedirectUri('https://claude.ai/cb#frag')).toBe(false);
    expect(isAllowedRedirectUri('javascript:alert(1)')).toBe(false);
  });

  it('deduplicates valid redirect URIs and rejects invalid lists', () => {
    expect(
      validateRedirectUris([
        'https://claude.ai/api/mcp/auth_callback',
        'https://claude.ai/api/mcp/auth_callback',
      ]),
    ).toEqual(['https://claude.ai/api/mcp/auth_callback']);
    expect(validateRedirectUris([])).toBeUndefined();
    expect(validateRedirectUris(['http://example.com/cb'])).toBeUndefined();
  });

  it('validates client names and falls back to redirect URI host when omitted', () => {
    expect(validateClientName('Claude', 'https://claude.ai/cb')).toBe('Claude');
    expect(validateClientName(undefined, 'https://claude.ai/cb')).toBe('claude.ai');
    expect(validateClientName('   ', 'https://claude.ai/cb')).toBeUndefined();
    expect(validateClientName('x'.repeat(101), 'https://claude.ai/cb')).toBeUndefined();
  });

  it('parses valid scopes and rejects unknown scopes', () => {
    expect(parseOAuthScopes(undefined)).toEqual(['read']);
    expect(parseOAuthScopes('')).toEqual(['read']);
    expect(parseOAuthScopes('read write read')).toEqual(['read', 'write']);
    expect(parseOAuthScopes('read admin')).toBeUndefined();
  });
});
