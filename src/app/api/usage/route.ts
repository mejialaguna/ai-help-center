import { usageStatus } from '@/lib/caps';
import { getDb } from '@/lib/db/client';
import { resolveIdentity } from '@/lib/identity';
import { textLimitsOf, uploadLimitsOf } from '@/lib/sources/limits';
import { utcDay } from '@/lib/usage';

export const dynamic = 'force-dynamic';

/** What the visitor or user has left today, and who they are signed in as. */
export async function GET(request: Request): Promise<Response> {
  try {
    const db = await getDb();
    const { identity, setCookies, sessionUser } = await resolveIdentity(
      db,
      request,
    );
    const usage = await usageStatus(db, identity, utcDay());
    const user = identity.kind === 'user' ? identity.user : null;
    const limits = uploadLimitsOf(user);
    const headers = new Headers({ 'Cache-Control': 'no-store' });
    for (const cookie of setCookies) {
      headers.append('Set-Cookie', cookie);
    }
    return Response.json(
      {
        usage,
        user: sessionUser
          ? {
              username: sessionUser.username,
              role: sessionUser.role,
              mustChangePassword: sessionUser.mustChangePassword,
            }
          : null,
        // For the form on /ask, a page that is the same for everyone.
        maxFileBytes: limits.maxBytes,
        maxTextChars: limits.maxChars,
        // For the question boxes on /help/<slug> and /learn/<slug>.
        textLimits: textLimitsOf(user),
      },
      { headers },
    );
  } catch (error) {
    // eslint-disable-next-line no-console -- server log for a database failure
    console.error('Usage lookup failed', error);
    return Response.json({ error: 'Not available.' }, { status: 503 });
  }
}
