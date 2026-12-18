import { z } from 'zod';

import {
  createAuthSession,
  isDeactivated,
  isTemporaryPasswordExpired,
  SESSION_TTL_SECONDS,
  verifyCredentials,
} from '@/lib/auth';
import { clientKey } from '@/lib/client-key';
import {
  parseCookies,
  serializeCookie,
  SESSION_COOKIE,
  VISITOR_COOKIE,
} from '@/lib/cookies';
import { getDb } from '@/lib/db/client';
import { logEvent } from '@/lib/events';
import {
  counterKey,
  countAttempt,
  FAILURES_PER_USERNAME,
  FAILURES_PER_USERNAME_AND_NETWORK,
  LOCKED,
} from '@/lib/login-guard';
import { hashIp } from '@/lib/security/ip';
import { isJson, isSameOrigin } from '@/lib/security/origin';
import { claimVisitorSessions } from '@/lib/sources/sessions';
import {
  passwordInputSchema,
  usernameSchema,
  uuidSchema,
} from '@/lib/validation';

const bodySchema = z.object({
  username: usernameSchema,
  password: passwordInputSchema,
});

/** Wrong guesses allowed per network per day: stops trying many accounts. */
const FAILURES_PER_IP = 30;

const WRONG = 'Wrong username or password.';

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
    const network = hashIp(clientKey(request));
    const attempt = await countAttempt(db, [
      { key: `login-ip:${network}`, max: FAILURES_PER_IP },
      {
        key: counterKey('login-user-ip', username, network),
        max: FAILURES_PER_USERNAME_AND_NETWORK,
      },
      { key: counterKey('login-user', username), max: FAILURES_PER_USERNAME },
    ]);
    if (!attempt.allowed) {
      await logEvent(db, { type: 'auth.signin', status: 'rate_limited' });
      return Response.json({ error: LOCKED }, { status: 429 });
    }

    const user = await verifyCredentials(db, username, password);
    if (!user) {
      // Already counted as a failure above.
      await logEvent(db, { type: 'auth.signin', status: 'failed' });
      return Response.json({ error: WRONG }, { status: 401 });
    }
    await attempt.undo();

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

    if (
      user.mustChangePassword &&
      (await isTemporaryPasswordExpired(db, user.id))
    ) {
      await logEvent(db, {
        type: 'auth.signin',
        status: 'expired',
        actor: `user:${user.id}`,
      });
      return Response.json(
        {
          error:
            'This temporary password has expired. Ask the admin for a new one.',
        },
        { status: 403 },
      );
    }

    const session = await createAuthSession(db, user.id);
    // Sessions this browser made before signing in become the user's. A user
    // on a temporary password has no account rights yet, so not then.
    const visitor = uuidSchema.safeParse(
      parseCookies(request.headers.get('cookie'))[VISITOR_COOKIE],
    );
    if (visitor.success && !user.mustChangePassword) {
      await claimVisitorSessions(db, visitor.data, user.id).catch(
        (error: unknown) => {
          // eslint-disable-next-line no-console -- server log; sign-in goes on
          console.error('Moving visitor sessions failed', error);
        },
      );
    }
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
