import { randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';

import type { ScryptOptions } from 'node:crypto';

/**
 * Password hashing with scrypt, built into Node. scrypt is slow and needs a
 * lot of memory on purpose: someone who steals the table cannot try billions
 * of guesses per second. Each password gets its own random salt, so two equal
 * passwords have different hashes.
 *
 * Stored format: scrypt$N$r$p$<salt base64>$<hash base64>. The parameters
 * are stored with the hash, so they can be raised later without breaking
 * old passwords.
 */
// OWASP's minimum for scrypt: N=2^17, r=8, p=1. That needs 128 MiB per
// hash, so maxmem (32 MiB by default in Node) is raised to fit it.
const N = 131072;
const R = 8;
const P = 1;
const KEY_LENGTH = 64;
const MAXMEM = 256 * 1024 * 1024;

function derive(
  password: string,
  salt: Buffer,
  options: ScryptOptions,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(
      password.normalize('NFKC'),
      salt,
      KEY_LENGTH,
      { ...options, maxmem: MAXMEM },
      (error, key) => {
        if (error) {
          reject(error);
        } else {
          resolve(key);
        }
      },
    );
  });
}

/** `cost` is for tests that need a hash made with older settings. */
export async function hashPassword(
  password: string,
  cost: number = N,
): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, { N: cost, r: R, p: P });
  return [
    'scrypt',
    cost,
    R,
    P,
    salt.toString('base64'),
    key.toString('base64'),
  ].join('$');
}

export async function verifyPassword(
  password: string,
  stored: string,
): Promise<boolean> {
  const [scheme, n, r, p, salt, hash] = stored.split('$');
  if (scheme !== 'scrypt' || !n || !r || !p || !salt || !hash) {
    return false;
  }
  const expected = Buffer.from(hash, 'base64');
  const key = await derive(password, Buffer.from(salt, 'base64'), {
    N: Number(n),
    r: Number(r),
    p: Number(p),
  });
  // Compares in constant time, so the answer time does not leak how many
  // leading bytes matched.
  return key.length === expected.length && timingSafeEqual(key, expected);
}

/** Whether a stored hash uses older settings and should be made again. */
export function needsRehash(stored: string): boolean {
  const [scheme, n, r, p] = stored.split('$');
  return (
    scheme !== 'scrypt' || Number(n) !== N || Number(r) !== R || Number(p) !== P
  );
}

/**
 * A hash of a random password, checked when a username does not exist. The
 * sign-in then takes as long for an unknown username as for a wrong
 * password, so the timing does not reveal which usernames exist.
 */
let decoy: Promise<string> | undefined;
export function decoyHash(): Promise<string> {
  decoy ??= hashPassword(randomBytes(16).toString('hex'));
  return decoy;
}

// No 0/O, 1/l/I: the admin may read the password out or copy it by hand.
const ALPHABET = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** A temporary password: 4 groups of 4, about 92 bits of randomness. */
export function temporaryPassword(): string {
  const groups = Array.from({ length: 4 }, () =>
    Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join(
      '',
    ),
  );
  return groups.join('-');
}
