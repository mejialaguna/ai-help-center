import { usageStatus } from '@/lib/caps';
import { getDb } from '@/lib/db/client';
import { resolveIdentity } from '@/lib/identity';
import { uploadLimitsOf } from '@/lib/sources/limits';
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
        // For the upload form on /ask, a page that is the same for everyone.
        maxFileBytes: uploadLimitsOf(
          identity.kind === 'user' ? identity.user : null,
        ).maxBytes,
      },
      { headers },
    );
  } catch (error) {
    // eslint-disable-next-line no-console -- server log for a database failure
    console.error('Usage lookup failed', error);
    return Response.json({ error: 'Not available.' }, { status: 503 });
  }
}
