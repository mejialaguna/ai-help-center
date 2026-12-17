import { ACCEPTED, storeRequest } from '@/lib/account-requests';
import { afterResponse } from '@/lib/after-response';
import { findUserBySession } from '@/lib/auth';
import { clientKey } from '@/lib/client-key';
import { parseCookies, SESSION_COOKIE } from '@/lib/cookies';
import { getDb } from '@/lib/db/client';
import { hashIp } from '@/lib/security/ip';
import { isJson, isSameOrigin } from '@/lib/security/origin';
import { tokenSchema } from '@/lib/validation';

/**
 * A signed-in user asks the admin for a new temporary password. The email
 * comes from the session, so the user types nothing and no one can ask for
 * someone else.
 */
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

  try {
    const db = await getDb();
    const user = await findUserBySession(db, token.data);
    if (!user) {
      return Response.json({ error: 'Sign in first.' }, { status: 401 });
    }
    const ipHash = hashIp(clientKey(request));
    // One reset request per email per day: storeRequest drops repeats.
    await afterResponse(() => storeRequest(db, user.email, 'reset', ipHash));
    return Response.json(ACCEPTED.reset, { status: 202 });
  } catch (error) {
    // eslint-disable-next-line no-console -- server log for a failed request
    console.error('Reset request failed', error);
    return Response.json(
      { error: 'The service is not available right now. Try again.' },
      { status: 503 },
    );
  }
}
