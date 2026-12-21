import { z } from 'zod';

import { adminFromCookieHeader } from '@/lib/admin';
import { getDb } from '@/lib/db/client';
import { logEvent } from '@/lib/events';
import { isJson, isSameOrigin } from '@/lib/security/origin';
import { toCard, updateTeacher } from '@/lib/teachers/store';
import { fieldProblem, teacherFieldsSchema } from '@/lib/teachers/validate';
import { uuidSchema } from '@/lib/validation';

const bodySchema = teacherFieldsSchema
  .extend({ status: z.enum(['active', 'disabled']) })
  .strict();

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * An admin's edit of a teacher: every field, and on or off. It saves a new
 * version; the next lesson with this teacher uses it.
 */
export async function PATCH(
  request: Request,
  context: RouteContext,
): Promise<Response> {
  if (!isSameOrigin(request) || !isJson(request)) {
    return Response.json({ error: 'Request refused.' }, { status: 403 });
  }
  const id = uuidSchema.safeParse((await context.params).id);
  if (!id.success) {
    return Response.json({ error: 'Invalid request.' }, { status: 400 });
  }
  const body = bodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) {
    return Response.json({ error: fieldProblem(body.error) }, { status: 400 });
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
    const { status, ...fields } = body.data;
    const saved = await updateTeacher(db, id.data, fields, status, admin.id);
    await logEvent(db, {
      type: 'admin.teacher',
      status: saved ? 'ok' : 'failed',
      actor: `user:${admin.id}`,
      detail: { teacherId: id.data, edit: true },
    });
    if (!saved) {
      return Response.json(
        { error: 'That teacher does not exist.' },
        { status: 404 },
      );
    }
    return Response.json({ teacher: toCard(saved), version: saved.version });
  } catch (error) {
    // eslint-disable-next-line no-console -- server log for a failed edit
    console.error('Teacher edit failed', error);
    return Response.json(
      { error: 'The service is not available right now. Try again.' },
      { status: 503 },
    );
  }
}
