import { z } from 'zod';

import { clientKey } from '@/lib/client-key';
import { getDb } from '@/lib/db/client';
import { logEvent } from '@/lib/events';
import { actorOf, resolveIdentity } from '@/lib/identity';
import { ownerOf } from '@/lib/owner';
import type { Owner } from '@/lib/owner';
import { RateLimiter } from '@/lib/rate-limit';
import { isJson, isSameOrigin } from '@/lib/security/origin';
import {
  deleteSession,
  MAX_NAME_CHARS,
  renameSession,
  SESSION_SLUG,
} from '@/lib/sources/sessions';
import type { Db } from '@/lib/db/client';

interface RouteContext {
  params: Promise<{ slug: string }>;
}

// An empty name goes back to the document title.
const patchSchema = z.object({ name: z.string().max(MAX_NAME_CHARS) });

const GONE = { error: 'That session does not exist.' };

// Each call reads and writes the database and logs an event, so a script in
// a loop must not get unlimited calls. A person renaming and deleting stays
// far below this.
const CHANGES_PER_MINUTE = 30;
const limiter = new RateLimiter(CHANGES_PER_MINUTE, 60_000);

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

/** Renames one of your sessions. */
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
      { error: `Use a name of up to ${MAX_NAME_CHARS} characters.` },
      { status: 400 },
    );
  }
  return asOwner(request, context, async (db, owner, actor, slug) => {
    const ok = await renameSession(db, slug, owner, body.data.name);
    await logEvent(db, {
      type: 'session.rename',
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
