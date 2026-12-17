import { createHash, randomBytes } from 'node:crypto';

/** 256 random bits, URL-safe: 43 characters. */
export function newToken(): string {
  return randomBytes(32).toString('base64url');
}

/**
 * The database keeps only this hash. Someone who reads the table cannot sign
 * in with what they find there.
 */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
