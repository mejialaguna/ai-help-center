import { z } from 'zod';

import { GENERAL } from '@/lib/ai/teachers';
import type { Teacher } from '@/lib/ai/teachers';
import { cleanupIfDue } from '@/lib/cleanup';
import { clientKey } from '@/lib/client-key';
import { getDb } from '@/lib/db/client';
import { logEvent } from '@/lib/events';
import type { EventStatus } from '@/lib/events';
import { actorOf, resolveIdentity } from '@/lib/identity';
import { ownerOf, requestOwner } from '@/lib/owner';
import { RateLimiter } from '@/lib/rate-limit';
import { isJson, isSameOrigin } from '@/lib/security/origin';
import {
  documentLength,
  extractFromHtml,
  extractFromText,
} from '@/lib/sources/extract';
import type { ExtractedDocument } from '@/lib/sources/extract';
import { fetchPage, PageFetchError } from '@/lib/sources/fetch-page';
import { MAX_PASTE_CHARS, MIN_DOCUMENT_CHARS } from '@/lib/sources/limits';
import type { PageFetchErrorCode } from '@/lib/sources/fetch-page';
import {
  createLesson,
  createSession,
  isPartial,
  MAX_NEW_SESSIONS_PER_DAY,
  MAX_SEARCH_CHARS,
  MAX_SUBJECT_CHARS,
  searchSessions,
} from '@/lib/sources/sessions';
import type { HelpSession, SessionSource } from '@/lib/sources/sessions';
import { findActiveTeacher, listActiveCards } from '@/lib/teachers/store';
import { suggestTeacherFor } from '@/lib/teachers/suggest';
import type { Db } from '@/lib/db/client';
import type { Identity } from '@/lib/identity';
import { increment, utcDay } from '@/lib/usage';

const bodySchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('url'), url: z.string().trim().min(1).max(2048) }),
  z.object({
    type: z.literal('text'),
    // Longer text is accepted and cut to MAX_DOCUMENT_CHARS, with a warning
    // on the page. A browser cut would lose the end with no warning.
    text: z.string().trim().min(MIN_DOCUMENT_CHARS).max(MAX_PASTE_CHARS),
  }),
  // A Learn lesson. The AI writes it when its page asks, as a normal AI
  // request, so the cap and the budget apply there.
  // Any short teacher name is read, so a page that still shows a teacher
  // the site no longer has (English, History) is told to reload, as in
  // /api/ai.
  z.object({
    type: z.literal('lesson'),
    subject: z.string().trim().min(2).max(MAX_SUBJECT_CHARS),
    teacher: z.string().max(40).optional(),
  }),
]);

/** Enough for MAX_PASTE_CHARS of any text, with JSON escapes. */
const MAX_BODY_BYTES = 1024 * 1024;

// Each session can fetch a page from the internet, so the limit is lower
// than the one for AI requests.
const SESSIONS_PER_MINUTE = 5;
const limiter = new RateLimiter(SESSIONS_PER_MINUTE, 60_000);

// The My sessions search box sends one search a short pause after typing.
const SEARCHES_PER_MINUTE = 60;
const searchLimiter = new RateLimiter(SEARCHES_PER_MINUTE, 60_000);

const NO_TEXT =
  'We found no readable text on that page. It may need JavaScript or a login. Copy the text from the page and choose ‘Text you paste’.';

const FETCH_ERRORS: Record<
  PageFetchErrorCode,
  { status: number; message: string }
> = {
  invalid_url: {
    status: 400,
    message: 'Enter a full web address that starts with http:// or https://.',
  },
  blocked: {
    status: 400,
    message: 'That address is not allowed. Use a page on the public internet.',
  },
  timeout: {
    status: 504,
    message: 'The page took too long to load. Try again, or paste the text.',
  },
  not_html: {
    status: 422,
    message: 'That link is not a web page. Paste the text instead.',
  },
  http_status: {
    status: 502,
    message:
      'The page answered with an error. Check the link, or paste the text.',
  },
  too_many_redirects: {
    status: 502,
    message: 'The page redirects too many times. Paste the text instead.',
  },
  network: {
    status: 502,
    message: 'We could not load that page. Check the link, or paste the text.',
  },
};

interface Created {
  document: ExtractedDocument;
  source: SessionSource;
  pageCut: boolean;
}

function error(status: number, message: string): Response {
  return Response.json({ error: message }, { status });
}

async function fromUrl(url: string, signal: AbortSignal): Promise<Created> {
  const page = await fetchPage(url, { signal });
  const document =
    page.kind === 'html'
      ? await extractFromHtml(page.body, page.url)
      : extractFromText(page.body);
  return {
    document,
    source: { kind: 'url', url: page.url },
    pageCut: page.cut,
  };
}

/** Logs the outcome. A logging failure is ignored. */
async function log(
  status: EventStatus,
  detail: Record<string, unknown> = {},
  actor?: string,
): Promise<void> {
  const db = await getDb().catch(() => null);
  await logEvent(db, {
    type: 'session.create',
    status,
    detail,
    ...(actor ? { actor } : {}),
  });
}

function withCookies(cookies: string[]): Headers {
  const headers = new Headers();
  for (const cookie of cookies) {
    headers.append('Set-Cookie', cookie);
  }
  return headers;
}

// How long a new lesson waits for Jev's teacher pick. Past it, none is
// saved. Usually no wait: the answer the field showed is remembered.
const SUGGESTION_WAIT_MS = 3_000;

/**
 * The teacher a new General AI lesson may switch to once, saved with it so
 * the lesson page and the switch check agree with Jev. Only a router's pick
 * is saved. Jev not sure, a timeout, or a failure saves none, and the
 * keywords decide on the page and on the server alike. A failure here does
 * not stop the lesson.
 */
async function lessonSuggestionFor(
  db: Db,
  subject: string,
  identity: Identity,
  signal: AbortSignal,
): Promise<Teacher | undefined> {
  try {
    const suggestion = await suggestTeacherFor(
      db,
      subject,
      await listActiveCards(db),
      {
        identity,
        signal: AbortSignal.any([
          signal,
          AbortSignal.timeout(SUGGESTION_WAIT_MS),
        ]),
      },
    );
    return suggestion.by === 'keywords' ? undefined : suggestion.teacher;
  } catch (caught) {
    // eslint-disable-next-line no-console -- server log; the lesson goes on
    console.error('Lesson teacher suggestion failed', caught);
    return undefined;
  }
}

async function saveLesson(
  request: Request,
  subject: string,
  teacher?: Teacher,
): Promise<Response> {
  let session: HelpSession;
  let cookies: string[];
  try {
    const db = await getDb();
    const { identity, setCookies } = await resolveIdentity(db, request);
    // Learn is for signed-in accounts only. An account on a temporary
    // password counts as a visitor until it chooses its own.
    if (identity.kind !== 'user') {
      return error(401, 'Sign in to start a lesson.');
    }
    // Only General AI switches, so only its lesson asks for a suggestion.
    const suggestedTeacher =
      (teacher ?? GENERAL) === GENERAL
        ? await lessonSuggestionFor(db, subject, identity, request.signal)
        : undefined;
    session = await createLesson(db, ownerOf(identity), subject, {
      ...(teacher ? { teacher } : {}),
      ...(suggestedTeacher ? { suggestedTeacher } : {}),
    });
    cookies = setCookies;
    await cleanupIfDue(db).catch(() => false);
    await log(
      'ok',
      { source: 'lesson', chars: subject.length },
      actorOf(identity),
    );
  } catch (caught) {
    // eslint-disable-next-line no-console -- server log for a failed save
    console.error('Lesson save failed', caught);
    await log('failed', { source: 'lesson', reason: 'database' });
    return error(503, 'The service is not available right now. Try again.');
  }
  return Response.json(
    { slug: session.article.slug },
    { status: 201, headers: withCookies(cookies) },
  );
}

/**
 * Turns a URL or pasted text into a session the AI features can use, saved
 * for its owner, and returns its slug. The page lives at /help/<slug>. A
 * lesson needs no page or text: it is saved at once, and lives at
 * /learn/<slug>.
 */
export async function POST(request: Request): Promise<Response> {
  // Only this site's own JSON requests: see the same check in /api/ai.
  if (!isSameOrigin(request) || !isJson(request)) {
    await log('invalid', { reason: 'origin' });
    return error(403, 'Request refused.');
  }
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) {
    await log('invalid', { reason: 'too_large' });
    return error(413, 'That is too much text.');
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    await log('invalid');
    return error(
      400,
      `Enter a URL, paste between ${MIN_DOCUMENT_CHARS} and ${MAX_PASTE_CHARS.toLocaleString('en-US')} characters of text, or enter a subject of up to ${MAX_SUBJECT_CHARS} characters.`,
    );
  }
  const body = parsed.data;

  const limit = limiter.check(clientKey(request));
  if (!limit.allowed) {
    await log('rate_limited', { source: body.type });
    return Response.json(
      { error: 'Too many new sessions. Try again in a minute.' },
      {
        status: 429,
        headers: { 'Retry-After': String(limit.retryAfterSeconds) },
      },
    );
  }

  // The site-wide daily cap, checked before any page is fetched. Counted
  // first, in one statement, so requests at the same moment cannot all pass.
  try {
    const db = await getDb();
    // Learn is for signed-in accounts. Refused before the count, so a
    // refused lesson uses none of the site's new sessions for the day.
    if (
      body.type === 'lesson' &&
      (await requestOwner(db, request))?.kind !== 'user'
    ) {
      return error(401, 'Sign in to start a lesson.');
    }
    // A teacher a learner cannot pick now (removed or turned off) comes
    // from a page loaded before that change. Checked before the count, so
    // the reload the reader is asked for uses none of the day's sessions.
    if (
      body.type === 'lesson' &&
      body.teacher !== undefined &&
      !(await findActiveTeacher(db, body.teacher))
    ) {
      await log('invalid', { reason: 'teacher' });
      return Response.json(
        {
          error:
            'This page is out of date. Reload it to see the teachers you can choose.',
          code: 'teacher_changed',
        },
        { status: 409 },
      );
    }
    const today = await increment(db, 'sessions-total', utcDay());
    if (today > MAX_NEW_SESSIONS_PER_DAY) {
      await log('cap_reached', { source: body.type });
      return error(
        429,
        'The site has saved all the new sessions it can today. Try again tomorrow (UTC).',
      );
    }
  } catch (caught) {
    // eslint-disable-next-line no-console -- server log for a database failure
    console.error('Database unavailable', caught);
    return error(503, 'The service is not available right now. Try again.');
  }

  if (body.type === 'lesson') {
    return saveLesson(request, body.subject, body.teacher);
  }

  let result: Created;
  try {
    result =
      body.type === 'url'
        ? await fromUrl(body.url, request.signal)
        : {
            document: extractFromText(body.text),
            source: { kind: 'text' },
            pageCut: false,
          };
  } catch (caught) {
    if (caught instanceof PageFetchError) {
      const { status, message } = FETCH_ERRORS[caught.code];
      await log('failed', { source: body.type, reason: caught.code });
      return error(status, message);
    }
    // eslint-disable-next-line no-console -- server log for a failed page read
    console.error('Session creation failed', caught);
    await log('failed', { source: body.type, reason: 'unexpected' });
    return error(502, FETCH_ERRORS.network.message);
  }

  if (documentLength(result.document) < MIN_DOCUMENT_CHARS) {
    await log('failed', { source: body.type, reason: 'no_text' });
    return error(422, NO_TEXT);
  }

  // Sessions are saved for their owner: a signed-in user, or this browser.
  let saved: {
    slug: string;
    partial: boolean;
    actor: string;
    cookies: string[];
  };
  try {
    const db = await getDb();
    const { identity, setCookies } = await resolveIdentity(db, request);
    const session = await createSession(
      db,
      ownerOf(identity),
      result.document,
      result.source,
      { pageCut: result.pageCut },
    );
    // Deletes expired sessions (and other old rows), at most once an hour.
    // Here because new sessions are what fills the table.
    await cleanupIfDue(db).catch(() => false);
    saved = {
      slug: session.article.slug,
      partial: isPartial(session.limits),
      actor: actorOf(identity),
      cookies: setCookies,
    };
    await log(
      'ok',
      {
        source: body.type,
        partial: saved.partial,
        chars: session.limits.keptChars,
      },
      saved.actor,
    );
  } catch (caught) {
    // eslint-disable-next-line no-console -- server log for a failed save
    console.error('Session save failed', caught);
    await log('failed', { source: body.type, reason: 'database' });
    return error(503, 'The service is not available right now. Try again.');
  }

  return Response.json(
    { slug: saved.slug, partial: saved.partial },
    { status: 201, headers: withCookies(saved.cookies) },
  );
}

/**
 * Searches your sessions: GET /api/sessions?q=refund answers with the slugs
 * of the sessions whose name, title, web address, questions or answers hold
 * the text. It reads only the caller's own sessions, from their cookie, and
 * sends no CORS headers, so another site cannot read the answer.
 */
export async function GET(request: Request): Promise<Response> {
  const query = new URL(request.url).searchParams.get('q') ?? '';
  if (query.length > MAX_SEARCH_CHARS) {
    return error(400, `Search for up to ${MAX_SEARCH_CHARS} characters.`);
  }
  const limit = searchLimiter.check(clientKey(request));
  if (!limit.allowed) {
    return Response.json(
      { error: 'Too many searches. Try again in a minute.' },
      {
        status: 429,
        headers: { 'Retry-After': String(limit.retryAfterSeconds) },
      },
    );
  }
  try {
    const db = await getDb();
    const owner = await requestOwner(db, request);
    return Response.json({ slugs: await searchSessions(db, owner, query) });
  } catch (caught) {
    // eslint-disable-next-line no-console -- server log for a failed search
    console.error('Session search failed', caught);
    return error(503, 'The service is not available right now. Try again.');
  }
}
