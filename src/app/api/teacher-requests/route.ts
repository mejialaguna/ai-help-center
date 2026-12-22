import { z } from 'zod';

import { clientKey } from '@/lib/client-key';
import { getDb } from '@/lib/db/client';
import { logEvent } from '@/lib/events';
import { resolveIdentity } from '@/lib/identity';
import { SharedRateLimiter } from '@/lib/rate-limit';
import { isJson, isSameOrigin } from '@/lib/security/origin';
import {
  submitTeacherRequest,
  TEACHER_DETAILS_MAX_CHARS,
  TEACHER_TYPE_MAX_CHARS,
} from '@/lib/teachers/requests';

// The review runs in this request; a new teacher is built after the
// response (`after`), which shares this time limit.
export const maxDuration = 300;

const bodySchema = z
  .object({
    type: z.string().trim().min(2).max(TEACHER_TYPE_MAX_CHARS),
    details: z.string().trim().max(TEACHER_DETAILS_MAX_CHARS).default(''),
  })
  .strict();

// Each request is a paid review. A person asks far fewer than this.
const REQUESTS_PER_MINUTE = 5;
const limiter = new SharedRateLimiter(
  'teacher-request',
  REQUESTS_PER_MINUTE,
  60_000,
);

/**
 * "Request a teacher" on /learn. Signed-in learners only. Answers with the
 * text to show and, when a teacher the site has fits, that teacher.
 */
export async function POST(request: Request): Promise<Response> {
  if (!isSameOrigin(request) || !isJson(request)) {
    return Response.json({ error: 'Request refused.' }, { status: 403 });
  }
  const limit = await limiter.check(clientKey(request));
  if (!limit.allowed) {
    return Response.json(
      { error: 'Too many requests. Try again in a minute.' },
      {
        status: 429,
        headers: { 'Retry-After': String(limit.retryAfterSeconds) },
      },
    );
  }
  const body = bodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) {
    return Response.json(
      {
        error: `Name a teacher or subject (2 to ${TEACHER_TYPE_MAX_CHARS} characters), and say what you want to learn in up to ${TEACHER_DETAILS_MAX_CHARS} characters.`,
      },
      { status: 400 },
    );
  }

  try {
    const db = await getDb();
    const { identity } = await resolveIdentity(db, request);
    // Learn is for signed-in accounts. An account on a temporary password
    // counts as a visitor until it chooses its own.
    if (identity.kind !== 'user') {
      return Response.json(
        { error: 'Sign in to ask for a teacher.' },
        { status: 401 },
      );
    }
    // The role comes from the server's session, never from the body.
    const result = await submitTeacherRequest(db, identity.user.id, body.data, {
      isAdmin: identity.user.role === 'admin',
    });
    if (!result.ok) {
      await logEvent(db, {
        type: 'teacher.request',
        status: result.reason === 'busy' ? 'duplicate' : 'cap_reached',
        actor: `user:${identity.user.id}`,
      });
      return Response.json(
        { error: result.message, code: result.reason },
        { status: result.reason === 'busy' ? 409 : 429 },
      );
    }
    return Response.json(
      {
        status: result.status,
        message: result.message,
        ...(result.teacher ? { teacher: result.teacher } : {}),
      },
      { status: 201 },
    );
  } catch (error) {
    // eslint-disable-next-line no-console -- server log for a failed request
    console.error('Teacher request failed', error);
    return Response.json(
      { error: 'The service is not available right now. Try again.' },
      { status: 503 },
    );
  }
}
