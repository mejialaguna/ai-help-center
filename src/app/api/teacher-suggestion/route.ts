import { z } from 'zod';

import { clientKey } from '@/lib/client-key';
import { getDb } from '@/lib/db/client';
import { resolveIdentity } from '@/lib/identity';
import { SharedRateLimiter } from '@/lib/rate-limit';
import { isJson, isSameOrigin } from '@/lib/security/origin';
import { TEXT_CEILING_CHARS } from '@/lib/sources/limits';
import { listActiveCards } from '@/lib/teachers/store';
import { suggestTeacherFor } from '@/lib/teachers/suggest';

// The most any learner's own limit can be. `suggestTeacherFor` reads only the
// start of a long subject, so a high limit does not make this call cost more.
const bodySchema = z
  .object({ subject: z.string().trim().min(2).max(TEXT_CEILING_CHARS) })
  .strict();

// The page asks once the learner stops typing for a moment. A person who
// types and pauses often stays far under this.
const REQUESTS_PER_MINUTE = 30;
const limiter = new SharedRateLimiter(
  'teacher-suggestion',
  REQUESTS_PER_MINUTE,
  60_000,
);

/**
 * The teacher that fits a lesson subject, for the suggestion on /learn
 * before the lesson starts. Signed-in learners only. Answers with a slug:
 * a teacher the learner can pick, or `general` when none fits, and `ai`:
 * true when the AI (Jev) chose it, false when the keyword rules or the demo
 * router did.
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
      { error: `Type 2 to ${TEXT_CEILING_CHARS} characters.` },
      { status: 400 },
    );
  }

  try {
    const db = await getDb();
    const { identity } = await resolveIdentity(db, request);
    // Learn is for signed-in accounts, as on the page itself.
    if (identity.kind !== 'user') {
      return Response.json(
        { error: 'Sign in to get a teacher suggestion.' },
        { status: 401 },
      );
    }
    const suggestion = await suggestTeacherFor(
      db,
      body.data.subject,
      await listActiveCards(db),
      // The page cancels its call when the learner types on: so does Jev's.
      { identity, signal: request.signal },
    );
    return Response.json({
      teacher: suggestion.teacher,
      // The AI chose (the page shows its badge). Not the keyword rules, and
      // not the demo router: demo mode says it has no AI.
      ai: suggestion.by === 'jev',
    });
  } catch (error) {
    // eslint-disable-next-line no-console -- server log for a failed request
    console.error('Teacher suggestion failed', error);
    return Response.json(
      { error: 'The service is not available right now.' },
      { status: 503 },
    );
  }
}
