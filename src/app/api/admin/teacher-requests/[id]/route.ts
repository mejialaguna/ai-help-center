import { z } from 'zod';

import { adminFromCookieHeader } from '@/lib/admin';
import { getDb } from '@/lib/db/client';
import { logEvent } from '@/lib/events';
import { isJson, isSameOrigin } from '@/lib/security/origin';
import { decideTeacherRequest } from '@/lib/teachers/requests';
import { uuidSchema } from '@/lib/validation';

// An approval builds the teacher after the response (`after`), which shares
// this time limit.
export const maxDuration = 300;

const bodySchema = z.object({ action: z.enum(['approve', 'deny']) }).strict();

const REFUSALS = {
  not_found: { error: 'That request does not exist.', status: 404 },
  already_decided: {
    error: 'That request changed. Reload the page.',
    status: 409,
  },
  budget: {
    error:
      'The site has spent its teacher budget for today. Try again tomorrow.',
    status: 429,
  },
  build_cap: {
    error:
      'The site has built all the new teachers it may today. Try again tomorrow.',
    status: 429,
  },
} as const;

interface RouteContext {
  params: Promise<{ id: string }>;
}

/** Approve (build the teacher) or deny one teacher request. Admins only. */
export async function POST(
  request: Request,
  context: RouteContext,
): Promise<Response> {
  if (!isSameOrigin(request) || !isJson(request)) {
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
      await logEvent(db, { type: 'admin.teacher', status: 'forbidden' });
      return Response.json({ error: 'Admins only.' }, { status: 403 });
    }
    const result = await decideTeacherRequest(
      db,
      admin.id,
      id.data,
      body.data.action,
    );
    await logEvent(db, {
      type: 'admin.teacher',
      status: result.ok ? 'ok' : 'failed',
      actor: `user:${admin.id}`,
      detail: result.ok
        ? { requestId: id.data, decision: result.status }
        : { requestId: id.data, reason: result.reason },
    });
    if (!result.ok) {
      const { error, status } = REFUSALS[result.reason];
      return Response.json({ error }, { status });
    }
    return Response.json(result);
  } catch (error) {
    // eslint-disable-next-line no-console -- server log for a failed decision
    console.error('Teacher request decision failed', error);
    return Response.json(
      { error: 'The service is not available right now. Try again.' },
      { status: 503 },
    );
  }
}
