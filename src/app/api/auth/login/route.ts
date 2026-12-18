import { createHash } from 'node:crypto';

import { z } from 'zod';

import {
  createAuthSession,
  isDeactivated,
  SESSION_TTL_SECONDS,
  verifyCredentials,
} from '@/lib/auth';
import { clientKey } from '@/lib/client-key';
import { serializeCookie, SESSION_COOKIE } from '@/lib/cookies';
import { getDb } from '@/lib/db/client';
import { logEvent } from '@/lib/events';
import { hashIp } from '@/lib/security/ip';
import { isJson, isSameOrigin } from '@/lib/security/origin';
import { increment, peek, utcDay } from '@/lib/usage';
import { passwordInputSchema, usernameSchema } from '@/lib/validation';

const bodySchema = z.object({
  username: usernameSchema,
  password: passwordInputSchema,
});

/** Wrong guesses allowed per username per day: stops guessing one account. */
const FAILURES_PER_USERNAME = 10;
/** Wrong guesses allowed per network per day: stops trying many accounts. */
const FAILURES_PER_IP = 30;

const WRONG = 'Wrong username or password.';
const LOCKED =
  'Too many wrong passwords today. Try again tomorrow, or ask the admin to reset your password.';

function usernameKey(username: string): string {
  // A hash, so the counter table does not list usernames.
  return `login-user:${createHash('sha256').update(username).digest('hex').slice(0, 32)}`;
}

/** Signs in with a username and password. */
export async function POST(request: Request): Promise<Response> {
  if (!isSameOrigin(request) || !isJson(request)) {
    return Response.json({ error: 'Request refused.' }, { status: 403 });
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    // Same answer as a wrong password: the form does not say which part failed.
    return Response.json({ error: WRONG }, { status: 401 });
  }
  const { username, password } = parsed.data;

  try {
    const db = await getDb();
    const day = utcDay();
    const ipKey = `login-ip:${hashIp(clientKey(request))}`;
    const userKey = usernameKey(username);
    const [ipFailures, userFailures] = await Promise.all([
      peek(db, ipKey, day),
      peek(db, userKey, day),
    ]);
    if (
      ipFailures >= FAILURES_PER_IP ||
      userFailures >= FAILURES_PER_USERNAME
    ) {
      await logEvent(db, { type: 'auth.signin', status: 'rate_limited' });
      return Response.json({ error: LOCKED }, { status: 429 });
    }

    const user = await verifyCredentials(db, username, password);
    if (!user) {
      await Promise.all([
        increment(db, ipKey, day),
        increment(db, userKey, day),
      ]);
      await logEvent(db, { type: 'auth.signin', status: 'failed' });
      return Response.json({ error: WRONG }, { status: 401 });
    }

    // Checked only after the right password, so a stranger cannot learn
    // which accounts are deactivated.
    if (await isDeactivated(db, user.id)) {
      await logEvent(db, {
        type: 'auth.signin',
        status: 'deactivated',
        actor: `user:${user.id}`,
      });
      return Response.json(
        { error: 'This account is deactivated. Contact the admin.' },
        { status: 403 },
      );
    }

    const session = await createAuthSession(db, user.id);
    await logEvent(db, {
      type: 'auth.signin',
      status: 'ok',
      actor: `user:${user.id}`,
      detail: { temporaryPassword: user.mustChangePassword },
    });
    return Response.json(
      { mustChangePassword: user.mustChangePassword, role: user.role },
      {
        headers: {
          'Set-Cookie': serializeCookie(
            SESSION_COOKIE,
            session,
            SESSION_TTL_SECONDS,
          ),
        },
      },
    );
  } catch (error) {
    // eslint-disable-next-line no-console -- server log for a failed sign-in
    console.error('Sign-in failed', error);
    return Response.json(
      { error: 'Sign-in is not available right now. Try again soon.' },
      { status: 503 },
    );
  }
}
