import { z } from 'zod';

import { adminFromCookieHeader, decideRequest } from '@/lib/admin';
import { getDb } from '@/lib/db/client';
import { logEvent } from '@/lib/events';
import { isSameOrigin } from '@/lib/security/origin';
import { uuidSchema } from '@/lib/validation';

const bodySchema = z.object({ action: z.enum(['approve', 'deny']) });

const REFUSALS = {
  not_found: { error: 'That request does not exist.', status: 404 },
  already_decided: { error: 'That request was already decided.', status: 409 },
  account_mismatch: {
    error:
      'The account changed since this request was sent: a seat request for an email that has an account, or a reset for one that has none. Deny it.',
    status: 409,
  },
  admin_protected: {
    error:
      'Admin passwords are not reset here. Deny this request and run npm run admin:create on the server.',
    status: 403,
  },
} as const;

interface RouteContext {
  params: Promise<{ id: string }>;
}

/** Approve or deny one account request. Admins only. */
export async function POST(
  request: Request,
  context: RouteContext,
): Promise<Response> {
  if (!isSameOrigin(request)) {
    return Response.json({ error: 'Request refused.' }, { status: 403 });
  }
  const id = uuidSchema.safeParse((await context.params).id);
  const body = bodySchema.safeParse(await request.json().catch(() => null));
  if (!id.success || !body.success) {
    return Response.json({ error: 'Invalid request.' }, { status: 400 });
  }

  try {
    const db = await getDb();
    const admin = await adminFromCookieHeader(
      db,
      request.headers.get('cookie'),
    );
    if (!admin) {
      await logEvent(db, { type: 'admin.decision', status: 'forbidden' });
      return Response.json({ error: 'Admins only.' }, { status: 403 });
    }

    const result = await decideRequest(db, admin, id.data, body.data.action);
    await logEvent(db, {
      type: 'admin.decision',
      status: result.ok ? 'ok' : 'failed',
      actor: `user:${admin.id}`,
      detail: result.ok
        ? {
            requestId: id.data,
            decision: result.status,
            emailed: result.emailed,
          }
        : { requestId: id.data, reason: result.reason },
    });
    if (!result.ok) {
      const { error, status } = REFUSALS[result.reason];
      return Response.json({ error }, { status });
    }
    return Response.json(result);
  } catch (error) {
    // eslint-disable-next-line no-console -- server log for a failed decision
    console.error('Admin decision failed', error);
    return Response.json(
      { error: 'The service is not available right now. Try again.' },
      { status: 503 },
    );
  }
}
