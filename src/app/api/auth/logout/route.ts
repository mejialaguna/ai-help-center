import { deleteAuthSession } from '@/lib/auth';
import { clearCookie, parseCookies, SESSION_COOKIE } from '@/lib/cookies';
import { getDb } from '@/lib/db/client';
import { logEvent } from '@/lib/events';
import { isSameOrigin } from '@/lib/security/origin';
import { tokenSchema } from '@/lib/validation';

export async function POST(request: Request): Promise<Response> {
  if (!isSameOrigin(request)) {
    return Response.json({ error: 'Request refused.' }, { status: 403 });
  }
  const token = tokenSchema.safeParse(
    parseCookies(request.headers.get('cookie'))[SESSION_COOKIE],
  );
  if (token.success) {
    try {
      const db = await getDb();
      await deleteAuthSession(db, token.data);
      await logEvent(db, { type: 'auth.signout', status: 'ok' });
    } catch (error) {
      // eslint-disable-next-line no-console -- the cookie is cleared anyway
      console.error('Sign-out cleanup failed', error);
    }
  }
  return Response.json(
    { ok: true },
    { headers: { 'Set-Cookie': clearCookie(SESSION_COOKIE) } },
  );
}
