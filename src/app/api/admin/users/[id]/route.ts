import { z } from 'zod';

import {
  adminFromCookieHeader,
  deleteUser,
  MAX_DAILY_BUDGET_USD,
  setDailyBudget,
  setSeatActive,
  setTextCap,
  setUploadCap,
} from '@/lib/admin';
import type { SeatChangeResult } from '@/lib/admin';
import type { User } from '@/lib/auth';
import { getDb } from '@/lib/db/client';
import type { Db } from '@/lib/db/client';
import { logEvent } from '@/lib/events';
import { isJson, isSameOrigin } from '@/lib/security/origin';
import {
  TEXT_CEILING_CHARS,
  TEXT_FLOOR_CHARS,
  UPLOAD_CEILING_BYTES,
  UPLOAD_CEILING_CHARS,
  UPLOAD_FLOOR_BYTES,
  UPLOAD_FLOOR_CHARS,
} from '@/lib/sources/limits';
import { uuidSchema } from '@/lib/validation';

interface RouteContext {
  params: Promise<{ id: string }>;
}

const textChars = z
  .number()
  .int()
  .min(TEXT_FLOOR_CHARS)
  .max(TEXT_CEILING_CHARS)
  .nullable();

// One change per request: the seat, the daily AI allowance (null goes back to
// the default), the file upload cap (a null size is the default), or the text
// limits (null is the default).
const patchSchema = z.union([
  z.object({ active: z.boolean() }).strict(),
  z
    .object({
      dailyBudgetUsd: z
        .number()
        .min(0)
        .max(MAX_DAILY_BUDGET_USD)
        .multipleOf(0.01)
        .nullable(),
    })
    .strict(),
  z
    .object({
      uploadCap: z
        .object({
          uploadCapped: z.boolean(),
          uploadMaxBytes: z
            .number()
            .int()
            .min(UPLOAD_FLOOR_BYTES)
            .max(UPLOAD_CEILING_BYTES)
            .nullable(),
          uploadMaxChars: z
            .number()
            .int()
            .min(UPLOAD_FLOOR_CHARS)
            .max(UPLOAD_CEILING_CHARS)
            .nullable(),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      textCap: z
        .object({
          questionMaxChars: textChars,
          subjectMaxChars: textChars,
          followupMaxChars: textChars,
        })
        .strict(),
    })
    .strict(),
]);

function unavailable(): Response {
  return Response.json(
    { error: 'The service is not available right now. Try again.' },
    { status: 503 },
  );
}

/** Checks origin, id and admin; hands the work to `act`. */
async function asAdmin(
  request: Request,
  context: RouteContext,
  act: (db: Db, admin: User, id: string) => Promise<Response>,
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
      await logEvent(db, { type: 'admin.user', status: 'forbidden' });
      return Response.json({ error: 'Admins only.' }, { status: 403 });
    }
    return await act(db, admin, id.data);
  } catch (error) {
    // eslint-disable-next-line no-console -- server log for a failed change
    console.error('User change failed', error);
    return unavailable();
  }
}

function answer(result: SeatChangeResult, body: object): Response {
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
          'Admin accounts cannot be deactivated or deleted, and have no AI allowance to set.',
      },
      { status: 409 },
    );
  }
  return Response.json(body);
}

/**
 * Activates or deactivates a user's seat, or sets their daily AI allowance,
 * their file upload cap or their text limits. Admins only. On an admin
 * account only the last two can change.
 */
export async function PATCH(
  request: Request,
  context: RouteContext,
): Promise<Response> {
  if (!isJson(request)) {
    return Response.json({ error: 'Request refused.' }, { status: 403 });
  }
  const body = patchSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) {
    return Response.json({ error: 'Invalid request.' }, { status: 400 });
  }
  const change = body.data;
  if ('dailyBudgetUsd' in change) {
    const usd = change.dailyBudgetUsd;
    return asAdmin(request, context, async (db, admin, id) => {
      const result = await setDailyBudget(db, id, usd);
      await logEvent(db, {
        type: 'admin.user',
        status: result === 'ok' ? 'ok' : 'failed',
        actor: `user:${admin.id}`,
        detail: {
          userId: id,
          action: 'budget',
          dailyBudgetUsd: usd,
          ...(result === 'ok' ? {} : { reason: result }),
        },
      });
      return answer(result, { dailyBudgetUsd: usd });
    });
  }
  if ('uploadCap' in change) {
    const { uploadCap } = change;
    return asAdmin(request, context, async (db, admin, id) => {
      const result = await setUploadCap(db, id, uploadCap);
      await logEvent(db, {
        type: 'admin.user',
        status: result === 'ok' ? 'ok' : 'failed',
        actor: `user:${admin.id}`,
        detail: {
          userId: id,
          action: 'upload_cap',
          ...uploadCap,
          ...(result === 'ok' ? {} : { reason: result }),
        },
      });
      return answer(result, { uploadCap });
    });
  }
  if ('textCap' in change) {
    const { textCap } = change;
    return asAdmin(request, context, async (db, admin, id) => {
      const result = await setTextCap(db, id, textCap);
      await logEvent(db, {
        type: 'admin.user',
        status: result === 'ok' ? 'ok' : 'failed',
        actor: `user:${admin.id}`,
        detail: {
          userId: id,
          action: 'text_cap',
          ...textCap,
          ...(result === 'ok' ? {} : { reason: result }),
        },
      });
      return answer(result, { textCap });
    });
  }
  const { active } = change;
  return asAdmin(request, context, async (db, admin, id) => {
    const result = await setSeatActive(db, id, active);
    await logEvent(db, {
      type: 'admin.user',
      status: result === 'ok' ? 'ok' : 'failed',
      actor: `user:${admin.id}`,
      detail: {
        userId: id,
        action: active ? 'activate' : 'deactivate',
        ...(result === 'ok' ? {} : { reason: result }),
      },
    });
    return answer(result, { active });
  });
}

/** Deletes a user and their requests for good. Admins only. */
export async function DELETE(
  request: Request,
  context: RouteContext,
): Promise<Response> {
  return asAdmin(request, context, async (db, admin, id) => {
    const result = await deleteUser(db, id);
    await logEvent(db, {
      type: 'admin.user',
      status: result === 'ok' ? 'ok' : 'failed',
      actor: `user:${admin.id}`,
      detail: {
        userId: id,
        action: 'delete',
        ...(result === 'ok' ? {} : { reason: result }),
      },
    });
    return answer(result, { deleted: true });
  });
}
