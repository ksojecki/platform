import { createHash, randomBytes } from 'node:crypto';

const OPAQUE_TOKEN_BYTES = 32;

export function generateOpaqueToken(prefix?: string): string {
  const randomPart = randomBytes(OPAQUE_TOKEN_BYTES).toString('base64url');
  return prefix ? `${prefix}${randomPart}` : randomPart;
}

export function hashOpaqueToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}
