import { z } from 'zod';

import { SUBJECT_TEACHERS } from '@/lib/ai/teachers';
import { clientKey } from '@/lib/client-key';
import { getDb } from '@/lib/db/client';
import { logEvent } from '@/lib/events';
import { actorOf, resolveIdentity } from '@/lib/identity';
import { ownerOf, requestOwner } from '@/lib/owner';
import type { Owner } from '@/lib/owner';
import { RateLimiter } from '@/lib/rate-limit';
import { isJson, isSameOrigin } from '@/lib/security/origin';
import {
  deleteSession,
  favoriteSession,
  getSession,
  listTurns,
  MAX_NAME_CHARS,
  renameSession,
  SESSION_SLUG,
  switchLessonTeacher,
  toPreview,
} from '@/lib/sources/sessions';
import type { Db } from '@/lib/db/client';

interface RouteContext {
  params: Promise<{ slug: string }>;
}

// One change per request: a new name (empty goes back to the document
// title), saving to favorites and taking out, or a General AI lesson's one
// switch to a subject teacher.
const patchSchema = z.union([
  z.object({ name: z.string().max(MAX_NAME_CHARS) }).strict(),
  z.object({ favorite: z.boolean() }).strict(),
  z.object({ teacher: z.enum(SUBJECT_TEACHERS) }).strict(),
]);

const GONE = { error: 'That session does not exist.' };

// Each call reads and writes the database and logs an event, so a script in
// a loop must not get unlimited calls. A person renaming and deleting stays
// far below this.
const CHANGES_PER_MINUTE = 30;
const limiter = new RateLimiter(CHANGES_PER_MINUTE, 60_000);

// Opening a session on the My sessions page reads it once.
const READS_PER_MINUTE = 60;
const readLimiter = new RateLimiter(READS_PER_MINUTE, 60_000);

/** Checks origin and slug, finds the owner, and hands the work to `act`. */
async function asOwner(
  request: Request,
  context: RouteContext,
  act: (db: Db, owner: Owner, actor: string, slug: string) => Promise<Response>,
): Promise<Response> {
  if (!isSameOrigin(request)) {
    return Response.json({ error: 'Request refused.' }, { status: 403 });
  }
  const limit = limiter.check(clientKey(request));
  if (!limit.allowed) {
    return Response.json(
      { error: 'Too many changes. Try again in a minute.' },
      {
        status: 429,
        headers: { 'Retry-After': String(limit.retryAfterSeconds) },
      },
    );
  }
  const { slug } = await context.params;
  if (!SESSION_SLUG.test(slug)) {
    return Response.json(GONE, { status: 404 });
  }
  try {
    const db = await getDb();
    const { identity } = await resolveIdentity(db, request);
    return await act(db, ownerOf(identity), actorOf(identity), slug);
  } catch (error) {
    // eslint-disable-next-line no-console -- server log for a failed change
    console.error('Session change failed', error);
    return Response.json(
      { error: 'The service is not available right now. Try again.' },
      { status: 503 },
    );
  }
}

/**
 * The summary (or lesson) and the questions and answers of one of your
 * sessions, for the preview on My sessions. Read-only, from the caller's own
 * cookies; no CORS headers, so another site cannot read it.
 */
export async function GET(
  request: Request,
  context: RouteContext,
): Promise<Response> {
  const limit = readLimiter.check(clientKey(request));
  if (!limit.allowed) {
    return Response.json(
      { error: 'Too many requests. Try again in a minute.' },
      {
        status: 429,
        headers: { 'Retry-After': String(limit.retryAfterSeconds) },
      },
    );
  }
  const { slug } = await context.params;
  try {
    const db = await getDb();
    const session = await getSession(db, slug, await requestOwner(db, request));
    if (!session) {
      return Response.json(GONE, { status: 404 });
    }
    return Response.json(toPreview(await listTurns(db, session.id)));
  } catch (error) {
    // eslint-disable-next-line no-console -- server log for a failed read
    console.error('Session read failed', error);
    return Response.json(
      { error: 'The service is not available right now. Try again.' },
      { status: 503 },
    );
  }
}

/** Renames one of your sessions, or saves it to your favorites. */
export async function PATCH(
  request: Request,
  context: RouteContext,
): Promise<Response> {
  if (!isJson(request)) {
    return Response.json({ error: 'Request refused.' }, { status: 403 });
  }
  const body = patchSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) {
    return Response.json(
      {
        error: `Send a name of up to ${MAX_NAME_CHARS} characters, favorite true or false, or a subject teacher.`,
      },
      { status: 400 },
    );
  }
  const change = body.data;
  return asOwner(request, context, async (db, owner, actor, slug) => {
    if ('teacher' in change) {
      const result = await switchLessonTeacher(db, slug, owner, change.teacher);
      await logEvent(db, {
        type: 'session.teacher',
        status: result === 'switched' ? 'ok' : 'failed',
        actor,
      });
      if (result === 'not_found') {
        return Response.json(GONE, { status: 404 });
      }
      return result === 'switched'
        ? Response.json({ ok: true })
        : Response.json(
            {
              error:
                'This session keeps its teacher. Start a new session to use another teacher.',
              code: 'teacher_locked',
            },
            { status: 409 },
          );
    }
    const ok =
      'favorite' in change
        ? await favoriteSession(db, slug, owner, change.favorite)
        : await renameSession(db, slug, owner, change.name);
    await logEvent(db, {
      type: 'favorite' in change ? 'session.favorite' : 'session.rename',
      status: ok ? 'ok' : 'failed',
      actor,
    });
    return ok
      ? Response.json({ ok: true })
      : Response.json(GONE, { status: 404 });
  });
}

/** Deletes one of your sessions, with its questions and answers. */
export async function DELETE(
  request: Request,
  context: RouteContext,
): Promise<Response> {
  return asOwner(request, context, async (db, owner, actor, slug) => {
    const ok = await deleteSession(db, slug, owner);
    await logEvent(db, {
      type: 'session.delete',
      status: ok ? 'ok' : 'failed',
      actor,
    });
    return ok
      ? Response.json({ ok: true })
      : Response.json(GONE, { status: 404 });
  });
}
