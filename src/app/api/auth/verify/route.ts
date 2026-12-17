import {
  createAuthSession,
  redeemLoginToken,
  SESSION_TTL_SECONDS,
} from '@/lib/auth';
import { serializeCookie, SESSION_COOKIE } from '@/lib/cookies';
import { getDb } from '@/lib/db/client';
import { logEvent } from '@/lib/events';
import { isSameOrigin } from '@/lib/security/origin';
import { tokenSchema } from '@/lib/validation';

function redirect(request: Request, path: string, cookie?: string): Response {
  const headers = new Headers({
    Location: new URL(path, request.url).toString(),
  });
  if (cookie) {
    headers.append('Set-Cookie', cookie);
  }
  // 303: the browser follows with a GET, so a reload does not post again.
  return new Response(null, { status: 303, headers });
}

/**
 * Signs in with a link token. The email link opens /auth/verify, a page with
 * a button that posts here. A GET link that signed in by itself would be
 * used up by mail scanners that open every link to check it.
 */
export async function POST(request: Request): Promise<Response> {
  if (!isSameOrigin(request)) {
    return redirect(request, '/login?error=link');
  }
  const form = await request.formData().catch(() => null);
  const token = tokenSchema.safeParse(form?.get('token'));
  if (!token.success) {
    return redirect(request, '/login?error=link');
  }

  try {
    const db = await getDb();
    const user = await redeemLoginToken(db, token.data);
    if (!user) {
      await logEvent(db, { type: 'auth.signin', status: 'failed' });
      return redirect(request, '/login?error=link');
    }
    const session = await createAuthSession(db, user.id);
    await logEvent(db, {
      type: 'auth.signin',
      status: 'ok',
      actor: `user:${user.id}`,
    });
    return redirect(
      request,
      user.role === 'admin' ? '/admin/requests' : '/',
      serializeCookie(SESSION_COOKIE, session, SESSION_TTL_SECONDS),
    );
  } catch (error) {
    // eslint-disable-next-line no-console -- server log for a failed sign-in
    console.error('Sign-in failed', error);
    return redirect(request, '/login?error=unavailable');
  }
}
