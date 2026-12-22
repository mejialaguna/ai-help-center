import { z } from 'zod';

import { GENERAL } from '@/lib/ai/teachers';
import type { Teacher } from '@/lib/ai/teachers';
import { cleanupIfDue } from '@/lib/cleanup';
import { clientKey } from '@/lib/client-key';
import { getDb } from '@/lib/db/client';
import { loggable } from '@/lib/db/loggable';
import { logEvent } from '@/lib/events';
import type { EventStatus } from '@/lib/events';
import { actorOf, resolveIdentity } from '@/lib/identity';
import { ownerOf, requestOwner } from '@/lib/owner';
import { SharedRateLimiter } from '@/lib/rate-limit';
import { isJson, isSameOrigin } from '@/lib/security/origin';
import {
  documentLength,
  extractFromHtml,
  extractFromText,
} from '@/lib/sources/extract';
import type { ExtractedDocument } from '@/lib/sources/extract';
import { fetchPage, PageFetchError } from '@/lib/sources/fetch-page';
import {
  cleanFileName,
  extractFromPdf,
  FileReadError,
  fileTitle,
  imageTextToDocument,
  sniffFileType,
} from '@/lib/sources/file';
import type { UploadedFile } from '@/lib/sources/file';
import {
  MAX_DIRECT_BYTES,
  MAX_PASTE_CHARS,
  MIN_DOCUMENT_CHARS,
  sizeProblem,
  TEXT_CEILING_CHARS,
  textLimitsOf,
  UPLOAD_CEILING_BYTES,
  uploadLimitsOf,
} from '@/lib/sources/limits';
import type { PageFetchErrorCode } from '@/lib/sources/fetch-page';
import { readImage } from '@/lib/sources/read-image';
import {
  createLesson,
  createSession,
  isPartial,
  MAX_NEW_SESSIONS_PER_DAY,
  MAX_SEARCH_CHARS,
  removeSession,
  saveSessionFile,
  searchSessions,
} from '@/lib/sources/sessions';
import type { HelpSession, SessionSource } from '@/lib/sources/sessions';
import { takeUpload } from '@/lib/sources/upload-parts';
import { findActiveTeacher, listActiveCards } from '@/lib/teachers/store';
import { suggestTeacherFor } from '@/lib/teachers/suggest';
import type { Db } from '@/lib/db/client';
import type { Identity } from '@/lib/identity';
import { increment, utcDay } from '@/lib/usage';

const bodySchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('url'), url: z.string().trim().min(1).max(2048) }),
  z.object({
    type: z.literal('text'),
    // Longer text is accepted and cut to this person's own limit, with a
    // warning on the page. A browser cut would lose the end with no warning.
    text: z.string().trim().min(MIN_DOCUMENT_CHARS).max(MAX_PASTE_CHARS),
  }),
  // A Learn lesson. The AI writes it when its page asks, as a normal AI
  // request, so the cap and the budget apply there.
  // Any short teacher name is read, so a page that still shows a teacher
  // the site no longer has (English, History) is told to reload, as in
  // /api/ai.
  z.object({
    type: z.literal('lesson'),
    // The most any learner's own limit can be. Theirs is checked in POST.
    subject: z.string().trim().min(2).max(TEXT_CEILING_CHARS),
    teacher: z.string().max(40).optional(),
  }),
]);

/** Enough for MAX_PASTE_CHARS of any text, with JSON escapes. */
const MAX_BODY_BYTES = 3 * 1024 * 1024;

/**
 * An upload is a form (multipart/form-data): a file, `type` ('file' for a
 * session on /ask, 'lesson' for /learn), and for a lesson an optional
 * subject and teacher. The subject may be empty: the file name stands in.
 *
 * A file over MAX_DIRECT_BYTES was sent in pieces to POST /api/uploads. Its
 * form has no `file`, but the upload's id, the file's name and its size.
 */
const uploadSchema = z
  .object({
    type: z.enum(['file', 'lesson']),
    subject: z.string().trim().max(TEXT_CEILING_CHARS).optional(),
    teacher: z.string().max(40).optional(),
    upload: z.uuid().optional(),
    name: z.string().max(1000).optional(),
    size: z.coerce.number().int().min(1).max(UPLOAD_CEILING_BYTES).optional(),
  })
  .strict();

/** The file, plus room for the other fields and the form's own lines. */
const MAX_UPLOAD_BYTES = MAX_DIRECT_BYTES + 64 * 1024;

/** The file as it came: its bytes, or where its pieces are. */
type Received =
  | { name: string; bytes: Uint8Array }
  | { name: string; uploadId: string; size: number };

type Upload =
  | { type: 'file'; received: Received }
  | {
      type: 'lesson';
      subject: string;
      teacher?: string;
      received: Received;
    };

const UPLOAD_HELP = 'Choose one PDF, PNG, JPG or WebP file.';

function isMultipart(request: Request): boolean {
  return (request.headers.get('content-type') ?? '')
    .toLowerCase()
    .startsWith('multipart/form-data');
}

/**
 * The upload's form, checked: one file, or one upload sent in pieces, and
 * the fields. `openFile` checks the file itself, once it is known who asks.
 */
async function parseUpload(
  request: Request,
): Promise<Upload | { status: number; message: string }> {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return { status: 400, message: UPLOAD_HELP };
  }
  const fields: Record<string, string> = {};
  let file: File | undefined;
  for (const [key, value] of form.entries()) {
    if (key === 'file') {
      if (typeof value === 'string' || file) {
        return { status: 400, message: UPLOAD_HELP };
      }
      file = value;
    } else if (typeof value !== 'string' || key in fields) {
      return { status: 400, message: UPLOAD_HELP };
    } else {
      fields[key] = value;
    }
  }
  const parsed = uploadSchema.safeParse(fields);
  if (!parsed.success) {
    return { status: 400, message: UPLOAD_HELP };
  }
  const { upload, name, size } = parsed.data;
  let received: Received;
  if (file && upload === undefined) {
    if (file.size === 0 || file.size > MAX_DIRECT_BYTES) {
      return { status: 413, message: UPLOAD_HELP };
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!sniffFileType(bytes)) {
      return { status: 415, message: UPLOAD_HELP };
    }
    received = { name: cleanFileName(file.name), bytes };
  } else if (!file && upload !== undefined && size !== undefined) {
    received = { name: cleanFileName(name ?? ''), uploadId: upload, size };
  } else {
    return { status: 400, message: UPLOAD_HELP };
  }
  if (parsed.data.type === 'file') {
    return { type: 'file', received };
  }
  // No subject: the lesson is about the file, named for it.
  const subject = parsed.data.subject || fileTitle(received.name);
  return {
    type: 'lesson',
    subject: subject.length >= 2 ? subject : `${subject} (file)`,
    ...(parsed.data.teacher === undefined
      ? {}
      : { teacher: parsed.data.teacher }),
    received,
  };
}

/**
 * The uploaded file, within this person's own limits, or why it is refused.
 * Pieces are joined here: only a signed-in user has any.
 */
async function openFile(
  db: Db,
  received: Received,
  identity: Identity,
): Promise<UploadedFile | { status: number; message: string }> {
  const user = identity.kind === 'user' ? identity.user : null;
  const { maxBytes } = uploadLimitsOf(user);
  const size = 'bytes' in received ? received.bytes.length : received.size;
  const tooBig = sizeProblem(size, false, maxBytes);
  if (tooBig) {
    return { status: 413, message: tooBig };
  }
  let bytes: Uint8Array | null;
  if ('bytes' in received) {
    bytes = received.bytes;
  } else {
    bytes = user
      ? await takeUpload(db, user.id, received.uploadId, received.size)
      : null;
  }
  if (!bytes) {
    return {
      status: 409,
      message: 'Part of the file did not arrive. Try again.',
    };
  }
  const type = sniffFileType(bytes);
  if (!type) {
    return { status: 415, message: UPLOAD_HELP };
  }
  const tooBigImage = sizeProblem(size, type !== 'application/pdf', maxBytes);
  if (tooBigImage) {
    return { status: 413, message: tooBigImage };
  }
  return { name: received.name, type, bytes };
}

// Each session can fetch a page from the internet, so the limit is lower
// than the one for AI requests.
const SESSIONS_PER_MINUTE = 5;
const limiter = new SharedRateLimiter(
  'session-create',
  SESSIONS_PER_MINUTE,
  60_000,
);

// The My sessions search box sends one search a short pause after typing.
const SEARCHES_PER_MINUTE = 60;
const searchLimiter = new SharedRateLimiter(
  'session-search',
  SEARCHES_PER_MINUTE,
  60_000,
);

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

/**
 * The statuses a site answers when it does not let our page reader in: a
 * login (401), a refusal (403), or a limit on bots (429). The link is fine,
 * so the visitor is told to paste the text, not to check the link.
 */
const BLOCKED_BY_SITE = new Set([401, 403, 429]);

const READER_BLOCKED =
  'That site does not let us read the page. Copy the text from the page and paste it instead.';

/** The status and message for a failed page fetch. */
function fetchErrorFor(caught: PageFetchError): {
  status: number;
  message: string;
} {
  const known = FETCH_ERRORS[caught.code];
  if (
    caught.code === 'http_status' &&
    caught.status !== undefined &&
    BLOCKED_BY_SITE.has(caught.status)
  ) {
    return { status: known.status, message: READER_BLOCKED };
  }
  return known;
}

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

/**
 * Saves the uploaded file with its new session. Neon over HTTP has no
 * transaction, so a failed save deletes the session again: a session never
 * says it has a file that is not there.
 */
async function keepFile(
  db: Db,
  sessionId: string,
  file: UploadedFile,
): Promise<void> {
  try {
    await saveSessionFile(db, sessionId, file);
  } catch (caught) {
    await removeSession(db, sessionId).catch(() => undefined);
    throw caught;
  }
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

/** A file read into text, ready to save with its session or lesson. */
interface ReadUpload {
  document: ExtractedDocument;
  pageCut: boolean;
  file: UploadedFile;
}

const NO_FILE_TEXT =
  'We found no text in that file. A scanned PDF has none: upload a photo of the page, or paste the text.';

/**
 * The text of an uploaded file. A PDF is read on the server, for free. An
 * image is read by the AI once (`readImage`): one AI request, paid like any
 * other, refused in demo mode. The text is cut at this person's own limit.
 */
async function readUpload(
  request: Request,
  file: UploadedFile,
  /** Whose upload it is. They pay for an image read. */
  identity: Identity,
): Promise<ReadUpload | Response> {
  const { maxChars } = uploadLimitsOf(
    identity.kind === 'user' ? identity.user : null,
  );
  if (file.type === 'application/pdf') {
    try {
      const { pageCut, ...document } = await extractFromPdf(
        file.bytes,
        file.name,
        maxChars,
      );
      return { document, pageCut, file };
    } catch (caught) {
      const reason =
        caught instanceof FileReadError ? caught.code : 'unexpected';
      if (!(caught instanceof FileReadError)) {
        // eslint-disable-next-line no-console -- server log for a failed PDF read
        console.error('Reading an uploaded PDF failed', caught);
      }
      await log('failed', { source: 'file', reason });
      return error(
        422,
        'We could not read that PDF. It may be damaged or protected. Try another file, or paste the text.',
      );
    }
  }
  let result: Awaited<ReturnType<typeof readImage>>;
  try {
    result = await readImage(
      await getDb(),
      identity,
      { type: file.type, data: Buffer.from(file.bytes).toString('base64') },
      { signal: request.signal },
    );
  } catch (caught) {
    // eslint-disable-next-line no-console -- server log for a database failure
    console.error('Database unavailable', caught);
    await log('failed', { source: 'file', reason: 'database' });
    return error(503, 'The service is not available right now. Try again.');
  }
  if (!result.ok) {
    await log(
      result.reason === 'cap' ? 'cap_reached' : 'failed',
      { source: 'file', reason: result.reason },
      actorOf(identity),
    );
    switch (result.reason) {
      case 'demo':
        return error(
          422,
          'Reading an image needs the AI, and demo mode has none. Upload a PDF, or paste the text.',
        );
      case 'budget':
        return error(
          429,
          'The site has used its AI budget for today, so it cannot read images until midnight UTC. Upload a PDF, or paste the text.',
        );
      case 'cap':
        return Response.json(
          {
            error:
              'Reading an image uses one AI request, and you have none left today. They refill at midnight UTC.',
            code: 'cap_reached',
            usage: result.usage,
          },
          { status: 429 },
        );
      case 'failed':
        return error(
          502,
          'The AI could not read that image. Try again, or upload a PDF.',
        );
    }
  }
  return {
    document: imageTextToDocument(result.text, file.name, maxChars),
    pageCut: result.truncated,
    file,
  };
}

type Resolved = Awaited<ReturnType<typeof resolveIdentity>>;

async function saveLesson(
  request: Request,
  subject: string,
  teacher?: Teacher,
  attached?: ReadUpload,
  /** Who the lesson is for, when the caller already looked it up. */
  resolved?: Resolved,
): Promise<Response> {
  let session: HelpSession;
  let cookies: string[];
  try {
    const db = await getDb();
    const { identity, setCookies } =
      resolved ?? (await resolveIdentity(db, request));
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
      ...(attached
        ? { material: attached.document, materialCut: attached.pageCut }
        : {}),
    });
    if (attached) {
      await keepFile(db, session.id, attached.file);
    }
    cookies = setCookies;
    await cleanupIfDue(db).catch(() => false);
    await log(
      'ok',
      {
        source: 'lesson',
        chars: subject.length,
        ...(attached ? { file: attached.file.type } : {}),
      },
      actorOf(identity),
    );
  } catch (caught) {
    // eslint-disable-next-line no-console -- server log; holds no file or text
    console.error('Lesson save failed', loggable(caught));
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
  // Only this site's own requests: JSON, or the upload form. A form is a
  // request another site can send, so the Origin check is what stops it, as
  // in /api/ai.
  const upload = isMultipart(request);
  if (!isSameOrigin(request) || !(upload || isJson(request))) {
    await log('invalid', { reason: 'origin' });
    return error(403, 'Request refused.');
  }
  if (
    Number(request.headers.get('content-length') ?? 0) >
    (upload ? MAX_UPLOAD_BYTES : MAX_BODY_BYTES)
  ) {
    await log('invalid', { reason: 'too_large' });
    return error(413, upload ? UPLOAD_HELP : 'That is too much text.');
  }
  let body: z.infer<typeof bodySchema> | Upload;
  if (upload) {
    const parsedUpload = await parseUpload(request);
    if ('status' in parsedUpload) {
      await log('invalid', { source: 'file' });
      return error(parsedUpload.status, parsedUpload.message);
    }
    body = parsedUpload;
  } else {
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      await log('invalid');
      return error(
        400,
        `Enter a URL, paste between ${MIN_DOCUMENT_CHARS} and ${MAX_PASTE_CHARS.toLocaleString('en-US')} characters of text, or enter a subject of up to ${TEXT_CEILING_CHARS.toLocaleString('en-US')} characters.`,
      );
    }
    body = parsed.data;
  }

  const limit = await limiter.check(clientKey(request));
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
  // The owner of an upload or a pasted text is looked up once, here: their
  // limits hold for it, an image read is paid by them, and the session is
  // saved for them, so a new visitor's id is made only once.
  let uploaded: { file: UploadedFile; resolved: Resolved } | undefined;
  let pastedBy: Resolved | undefined;
  try {
    const db = await getDb();
    // Learn is for signed-in accounts. Refused before the count, so a
    // refused lesson uses none of the site's new sessions for the day.
    if (body.type === 'lesson') {
      const { identity } = await resolveIdentity(db, request);
      if (identity.kind !== 'user') {
        return error(401, 'Sign in to start a lesson.');
      }
      const most = textLimitsOf(identity.user).subject;
      if (body.subject.length > most) {
        await log('invalid', { source: 'lesson' }, actorOf(identity));
        return error(
          400,
          `Your subject can have up to ${most.toLocaleString('en-US')} characters.`,
        );
      }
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
    if ('received' in body) {
      const resolved = await resolveIdentity(db, request);
      const file = await openFile(db, body.received, resolved.identity);
      if ('status' in file) {
        await log('invalid', { source: 'file' }, actorOf(resolved.identity));
        return error(file.status, file.message);
      }
      uploaded = { file, resolved };
    } else if (body.type === 'text') {
      pastedBy = await resolveIdentity(db, request);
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
    if (!uploaded) {
      return saveLesson(request, body.subject, body.teacher);
    }
    const learner = uploaded.resolved;
    if (learner.identity.kind !== 'user') {
      return error(401, 'Sign in to start a lesson.');
    }
    const read = await readUpload(request, uploaded.file, learner.identity);
    if (read instanceof Response) {
      return read;
    }
    // A lesson can be about a short text, such as one sum in a photo.
    if (documentLength(read.document) === 0) {
      await log('failed', { source: 'lesson', reason: 'no_text' });
      return error(422, NO_FILE_TEXT);
    }
    return saveLesson(request, body.subject, body.teacher, read, learner);
  }

  let result: Created;
  const file = uploaded?.file;
  if (uploaded) {
    const read = await readUpload(
      request,
      uploaded.file,
      uploaded.resolved.identity,
    );
    if (read instanceof Response) {
      return read;
    }
    result = {
      document: read.document,
      source: { kind: 'file', name: read.file.name },
      pageCut: read.pageCut,
    };
  } else if (body.type === 'file') {
    // An upload always has its file by now. This is for the type checker.
    return error(400, UPLOAD_HELP);
  } else {
    try {
      result =
        body.type === 'url'
          ? await fromUrl(body.url, request.signal)
          : {
              document: extractFromText(
                body.text,
                uploadLimitsOf(
                  pastedBy?.identity.kind === 'user'
                    ? pastedBy.identity.user
                    : null,
                ).maxChars,
              ),
              source: { kind: 'text' },
              pageCut: false,
            };
    } catch (caught) {
      if (caught instanceof PageFetchError) {
        const { status, message } = fetchErrorFor(caught);
        await log('failed', { source: body.type, reason: caught.code });
        return error(status, message);
      }
      // eslint-disable-next-line no-console -- server log for a failed page read
      console.error('Session creation failed', caught);
      await log('failed', { source: body.type, reason: 'unexpected' });
      return error(502, FETCH_ERRORS.network.message);
    }
  }

  if (documentLength(result.document) < MIN_DOCUMENT_CHARS) {
    await log('failed', { source: body.type, reason: 'no_text' });
    return error(422, file ? NO_FILE_TEXT : NO_TEXT);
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
    const { identity, setCookies } =
      uploaded?.resolved ?? pastedBy ?? (await resolveIdentity(db, request));
    const session = await createSession(
      db,
      ownerOf(identity),
      result.document,
      result.source,
      { pageCut: result.pageCut },
    );
    if (file) {
      await keepFile(db, session.id, file);
    }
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
        ...(file ? { file: file.type } : {}),
      },
      saved.actor,
    );
  } catch (caught) {
    // eslint-disable-next-line no-console -- server log; holds no file or text
    console.error('Session save failed', loggable(caught));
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
  const limit = await searchLimiter.check(clientKey(request));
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
