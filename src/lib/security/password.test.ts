/** @jest-environment node */
import {
  hashPassword,
  needsRehash,
  temporaryPassword,
  verifyPassword,
} from './password';

describe('passwords', () => {
  it('verifies the right password and refuses a wrong one', async () => {
    const stored = await hashPassword('correct horse battery staple');
    expect(stored).toMatch(/^scrypt\$131072\$8\$1\$[^$]+\$[^$]+$/);
    expect(stored).not.toContain('correct horse');
    expect(await verifyPassword('correct horse battery staple', stored)).toBe(
      true,
    );
    expect(await verifyPassword('correct horse battery stapl', stored)).toBe(
      false,
    );
  });

  it('salts every hash, so equal passwords look different', async () => {
    expect(await hashPassword('same password')).not.toBe(
      await hashPassword('same password'),
    );
  });

  it('still verifies a hash made with the older settings, and flags it', async () => {
    const old = await hashPassword('an older password', 16384);
    expect(old).toMatch(/^scrypt\$16384\$/);
    expect(await verifyPassword('an older password', old)).toBe(true);
    expect(needsRehash(old)).toBe(true);
    expect(needsRehash(await hashPassword('a new password'))).toBe(false);
  });

  it('refuses a stored value it does not understand', async () => {
    expect(await verifyPassword('x', 'plaintext')).toBe(false);
    expect(await verifyPassword('x', 'md5$abc')).toBe(false);
  });

  it('makes readable temporary passwords with no look-alike characters', () => {
    const password = temporaryPassword();
    expect(password).toMatch(
      /^[A-Za-z2-9]{4}-[A-Za-z2-9]{4}-[A-Za-z2-9]{4}-[A-Za-z2-9]{4}$/,
    );
    expect(password).not.toMatch(/[01OIl]/);
    expect(temporaryPassword()).not.toBe(password);
  });
});
