import { createAuthSession } from '@/lib/auth';
import type { User } from '@/lib/auth';
import { SESSION_COOKIE } from '@/lib/cookies';
import type { Db } from '@/lib/db/client';
import { users } from '@/lib/db/schema';
import { hashPassword } from '@/lib/security/password';

// Helpers for route tests. Each test file gets its own in-memory database
// (PGlite), because Jest gives each file its own globalThis.

let ip = 0;

/** A new documentation-range IP address for each call. */
export function nextIp(): string {
  ip += 1;
  return `203.0.113.${ip % 250}`;
}

export function jsonRequest(
  url: string,
  body: unknown,
  headers: Record<string, string> = {},
): Request {
  return new Request(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      origin: new URL(url).origin,
      'x-forwarded-for': nextIp(),
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

export const TEST_PASSWORD = 'correct horse battery staple';

// One hash per test file: scrypt is slow on purpose, and the hashes are
// interchangeable for tests.
let testHash: Promise<string> | undefined;

export async function makeUser(
  db: Db,
  email: string,
  role: 'user' | 'admin' = 'user',
  options: { mustChangePassword?: boolean } = {},
): Promise<{ user: User; cookie: string; token: string }> {
  const [row] = await db
    .insert(users)
    .values({
      email,
      role,
      username: email.split('@')[0]?.replace(/[^a-z0-9._-]/g, '') ?? 'user',
      passwordHash: await (testHash ??= hashPassword(TEST_PASSWORD)),
      mustChangePassword: options.mustChangePassword ?? false,
    })
    .returning();
  if (!row) {
    throw new Error('User not created');
  }
  const token = await createAuthSession(db, row.id);
  return {
    user: {
      id: row.id,
      email: row.email,
      username: row.username,
      role: row.role,
      mustChangePassword: row.mustChangePassword,
      dailyBudgetMicroUsd: row.dailyBudgetMicroUsd,
      uploadCapped: row.uploadCapped,
      uploadMaxBytes: row.uploadMaxBytes,
      uploadMaxChars: row.uploadMaxChars,
      questionMaxChars: row.questionMaxChars,
      subjectMaxChars: row.subjectMaxChars,
      followupMaxChars: row.followupMaxChars,
    },
    cookie: `${SESSION_COOKIE}=${token}`,
    token,
  };
}
