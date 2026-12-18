import { z } from 'zod';

import { changePassword, findUserBySession } from '@/lib/auth';
import { parseCookies, SESSION_COOKIE } from '@/lib/cookies';
import { getDb } from '@/lib/db/client';
import { logEvent } from '@/lib/events';
import { claimBrowserSessions } from '@/lib/owner';
import {
  counterKey,
  countAttempt,
  FAILURES_PER_PASSWORD_CHANGE,
  LOCKED,
} from '@/lib/login-guard';
import { isJson, isSameOrigin } from '@/lib/security/origin';
import {
  newPasswordSchema,
  passwordInputSchema,
  tokenSchema,
} from '@/lib/validation';

const bodySchema = z.object({
  currentPassword: passwordInputSchema,
  newPassword: newPasswordSchema,
});

/** Changes the signed-in user's password. Required after a temporary one. */
export async function POST(request: Request): Promise<Response> {
  if (!isSameOrigin(request) || !isJson(request)) {
    return Response.json({ error: 'Request refused.' }, { status: 403 });
  }
  const token = tokenSchema.safeParse(
    parseCookies(request.headers.get('cookie'))[SESSION_COOKIE],
  );
  if (!token.success) {
    return Response.json({ error: 'Sign in first.' }, { status: 401 });
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    const issue = parsed.error.issues.find((i) => i.path[0] === 'newPassword');
    return Response.json(
      { error: issue ? `New password: ${issue.message}` : 'Invalid request.' },
      { status: 400 },
    );
  }

  try {
    const db = await getDb();
    const user = await findUserBySession(db, token.data);
    if (!user) {
      return Response.json({ error: 'Sign in first.' }, { status: 401 });
    }
    // Wrong current passwords have a daily limit too, so a stolen session
    // cookie cannot be used to guess the password.
    const attempt = await countAttempt(db, [
      {
        key: counterKey('password-change', user.id),
        max: FAILURES_PER_PASSWORD_CHANGE,
      },
    ]);
    if (!attempt.allowed) {
      await logEvent(db, {
        type: 'auth.password',
        status: 'rate_limited',
        actor: `user:${user.id}`,
      });
      return Response.json({ error: LOCKED }, { status: 429 });
    }
    const result = await changePassword(
      db,
      user,
      parsed.data.currentPassword,
      parsed.data.newPassword,
      token.data,
    );
    if (result !== 'wrong_current') {
      await attempt.undo();
    }
    if (result === 'ok' && user.mustChangePassword) {
      // The user gets account rights now, so this browser's visitor
      // sessions become theirs, as at a normal sign-in.
      await claimBrowserSessions(db, request.headers.get('cookie'), user.id);
    }
    await logEvent(db, {
      type: 'auth.password',
      status: result === 'ok' ? 'ok' : 'failed',
      actor: `user:${user.id}`,
      ...(result === 'ok' ? {} : { detail: { reason: result } }),
    });
    if (result === 'wrong_current') {
      return Response.json(
        { error: 'The current password is wrong.' },
        { status: 400 },
      );
    }
    if (result === 'temporary_expired') {
      return Response.json(
        {
          error:
            'This temporary password has expired. Ask the admin for a new one.',
        },
        { status: 403 },
      );
    }
    if (result === 'same_as_current') {
      return Response.json(
        { error: 'Choose a password that is different from the current one.' },
        { status: 400 },
      );
    }
    return Response.json({ ok: true });
  } catch (error) {
    // eslint-disable-next-line no-console -- server log for a failed change
    console.error('Password change failed', error);
    return Response.json(
      { error: 'The service is not available right now. Try again.' },
      { status: 503 },
    );
  }
}
