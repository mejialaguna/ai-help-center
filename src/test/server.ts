import { createAuthSession } from '@/lib/auth';
import type { User } from '@/lib/auth';
import { SESSION_COOKIE } from '@/lib/cookies';
import type { Db } from '@/lib/db/client';
import { users } from '@/lib/db/schema';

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

export async function makeUser(
  db: Db,
  email: string,
  role: 'user' | 'admin' = 'user',
): Promise<{ user: User; cookie: string }> {
  const [user] = await db.insert(users).values({ email, role }).returning();
  if (!user) {
    throw new Error('User not created');
  }
  const token = await createAuthSession(db, user.id);
  return {
    user: { id: user.id, email: user.email, role: user.role },
    cookie: `${SESSION_COOKIE}=${token}`,
  };
}
