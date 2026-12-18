import { adminFromCookieHeader, resetUserPassword } from '@/lib/admin';
import { getDb } from '@/lib/db/client';
import { logEvent } from '@/lib/events';
import { isSameOrigin } from '@/lib/security/origin';
import { uuidSchema } from '@/lib/validation';

interface RouteContext {
  params: Promise<{ id: string }>;
}

/** Gives a user a new temporary password. Admins only. */
export async function POST(
  request: Request,
  context: RouteContext,
): Promise<Response> {
  if (!isSameOrigin(request)) {
    return Response.json({ error: 'Request refused.' }, { status: 403 });
  }
  const id = uuidSchema.safeParse((await context.params).id);
  if (!id.success) {
    return Response.json({ error: 'Invalid request.' }, { status: 400 });
  }
  try {
    const db = await getDb();
    const admin = await adminFromCookieHeader(
      db,
      request.headers.get('cookie'),
    );
    if (!admin) {
      await logEvent(db, { type: 'admin.reset', status: 'forbidden' });
      return Response.json({ error: 'Admins only.' }, { status: 403 });
    }
    const result = await resetUserPassword(db, id.data);
    const failed = typeof result === 'string';
    await logEvent(db, {
      type: 'admin.reset',
      status: failed ? 'failed' : 'ok',
      actor: `user:${admin.id}`,
      detail: failed
        ? { userId: id.data, reason: result }
        : { userId: id.data },
    });
    if (result === 'not_found') {
      return Response.json(
        { error: 'That user does not exist.' },
        { status: 404 },
      );
    }
    if (result === 'admin_protected') {
      return Response.json(
        {
          error:
            'Admin passwords are not reset here. Run npm run admin:create on the server.',
        },
        { status: 403 },
      );
    }
    return Response.json(result);
  } catch (error) {
    // eslint-disable-next-line no-console -- server log for a failed reset
    console.error('Password reset failed', error);
    return Response.json(
      { error: 'The service is not available right now. Try again.' },
      { status: 503 },
    );
  }
}
