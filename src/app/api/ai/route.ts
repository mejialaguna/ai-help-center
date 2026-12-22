import { z } from 'zod';

import { env } from '@/env';
import { anthropicProvider, maxTokensFor } from '@/lib/ai/anthropic-provider';
import { budgetCostUsd, reserveCostUsd } from '@/lib/ai/cost';
import { lessonQuestionLimit } from '@/lib/ai/prompts';
import { lessonInputChars } from '@/lib/ai/teacher-prompts';
import { createMockProvider } from '@/lib/ai/mock-provider';
import { runAi } from '@/lib/ai/run';
import type {
  AiErrorCode,
  AiStreamEvent,
  AiTask,
  LessonExchange,
  LessonTask,
  UsageInfo,
} from '@/lib/ai/types';
import {
  ADMIN_BUDGET_MULTIPLE,
  budgetReached,
  chargePerson,
  consumeAiRequest,
  usageStatus,
} from '@/lib/caps';
import { clientKey } from '@/lib/client-key';
import { getDb } from '@/lib/db/client';
import type { Db } from '@/lib/db/client';
import { loggable } from '@/lib/db/loggable';
import { articleText, getArticle } from '@/content/articles';
import { findDocument } from '@/lib/documents';
import type { FoundDocument } from '@/lib/documents';
import { logEvent } from '@/lib/events';
import { actorOf, resolveIdentity } from '@/lib/identity';
import type { Identity } from '@/lib/identity';
import { ownerOf } from '@/lib/owner';
import {
  MAX_CHAT_CHARS,
  TEXT_CEILING_CHARS,
  textLimitsOf,
} from '@/lib/sources/limits';
import { addTurn, listTurns, SESSION_SLUG } from '@/lib/sources/sessions';
import { recordMetric } from '@/lib/metrics';
import { getTeacherProfile } from '@/lib/teachers/store';
import { SharedRateLimiter } from '@/lib/rate-limit';
import { isJson, isSameOrigin } from '@/lib/security/origin';
import { addSpend, utcDay } from '@/lib/usage';

// The length limits bound cost and the room for prompt tricks. This is the
// most any person's own limit can be; `admit` checks theirs, once it is known
// who asks.
const question = z.string().trim().min(3).max(TEXT_CEILING_CHARS);

const bodySchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('summary'), slug: z.string().max(80) }),
  z.object({ kind: z.literal('ask'), slug: z.string().max(80), question }),
  // The subject was saved when the lesson was made. `teacher`, on a lesson
  // and a follow-up, is the one the reader's page shows. A different one
  // means another tab switched it, and the page is out of date. Any short
  // name is read, so a page that still shows a teacher the site no longer
  // has (English, History) is told to reload, as for a switch.
  z.object({
    kind: z.literal('lesson'),
    slug: z.string().max(80),
    teacher: z.string().max(40).optional(),
  }),
  z.object({
    kind: z.literal('followup'),
    slug: z.string().max(80),
    question,
    teacher: z.string().max(40).optional(),
  }),
]);

type Body = z.infer<typeof bodySchema>;

/**
 * Lessons being written now, by session id. Two tabs opened on a new lesson
 * would otherwise both pass the "no lesson yet" check and pay for two. This
 * guards one server instance; across instances the caps bound the cost.
 */
const writingLessons = new Set<string>();

const mockProvider = createMockProvider({ chunkDelayMs: 20 });
const provider =
  env.AI_PROVIDER === 'anthropic' ? anthropicProvider : mockProvider;
const fallback = provider === mockProvider ? undefined : mockProvider;

const limiter = new SharedRateLimiter(
  'ai',
  env.AI_RATE_LIMIT_PER_MINUTE,
  60_000,
);

function refuse(
  status: number,
  message: string,
  code: AiErrorCode | undefined,
  headers: Headers = new Headers(),
  extra: Record<string, unknown> = {},
): Response {
  headers.set('Content-Type', 'application/json');
  return new Response(JSON.stringify({ error: message, code, ...extra }), {
    status,
    headers,
  });
}

interface Prepared {
  task: AiTask;
  model: string;
  /** Characters of input, for the cost held before the call. */
  inputChars: number;
  /** Set for a new lesson: its session id in `writingLessons`. */
  lessonLock?: string;
  /**
   * A lesson's teacher as the session stores it. The answer is saved only
   * if the session still has it (a switch in another tab drops it).
   */
  lessonTeacher?: string;
}

/** Frees a lesson for writing again. Safe to call more than once. */
function release(prepared: Prepared): void {
  if (prepared.lessonLock) {
    writingLessons.delete(prepared.lessonLock);
  }
}

interface Refusal {
  status: number;
  message: string;
  code?: AiErrorCode;
}

function dollars(usd: number | null): string {
  return `$${(usd ?? 0).toFixed(2)}`;
}

/** Which cap stopped the request, in words a visitor or user can act on. */
function capMessage(usage: UsageInfo): string {
  const after =
    usage.kind === 'visitor'
      ? 'It refills at midnight UTC, or sign in for more.'
      : 'It refills at midnight UTC. Ask the admin if you need more.';
  if (usage.reached === 'budget') {
    return `You have used today's ${dollars(usage.budgetUsd)} AI allowance. ${after}`;
  }
  return `You have used all ${usage.limit ?? 0} of today's AI requests. ${after}`;
}

const NOT_FOUND: Refusal = { status: 404, message: 'Article not found.' };

/** A lesson's task. The lesson text and earlier follow-ups come from its turns. */
async function prepareLesson(
  db: Db,
  document: FoundDocument & { kind: 'lesson' },
  body: Body,
  /** An admin gets a higher limit on a lesson's questions. */
  isAdmin: boolean,
): Promise<Prepared | Refusal> {
  if (body.kind !== 'lesson' && body.kind !== 'followup') {
    return NOT_FOUND;
  }
  const { teacher } = document;
  // First, so a stale page learns why, even before the new lesson exists.
  // The page would otherwise show the new teacher's lesson or answer under
  // the old teacher's name.
  if (body.teacher !== undefined && body.teacher !== teacher) {
    return {
      status: 409,
      message:
        'This session changed in another tab or window. Reload the page to see it.',
      code: 'teacher_changed',
    };
  }
  // Both reads at once: neither needs the other. The whole teacher, as it is
  // now: an admin's edit applies to the next request. A disabled teacher
  // still teaches its old lessons.
  const [turns, profile] = await Promise.all([
    listTurns(db, document.session.id),
    getTeacherProfile(db, teacher),
  ]);
  // A lesson that demo mode wrote is a placeholder, and one that was cut
  // short is half a lesson: either can be asked for again, and a follow-up
  // has nothing sound to build on. A declined subject stays declined.
  const lesson = turns.findLast(
    (turn) =>
      turn.kind === 'lesson' && !turn.fallback && turn.status !== 'truncated',
  );
  // As saved: the learner's own limit was checked when the lesson was made.
  const subject = document.session.article.title.slice(0, TEXT_CEILING_CHARS);
  // The text of a file the learner attached, kept as the lesson's
  // paragraphs. Every request of the lesson sends it.
  const paragraphs = document.session.article.paragraphs;
  const material = paragraphs.length > 0 ? paragraphs.join('\n\n') : undefined;
  const model = env.AI_LEARN_MODEL;

  if (body.kind === 'lesson') {
    if (lesson) {
      return {
        status: 409,
        message: 'This lesson is already written.',
        code: 'lesson_written',
      };
    }
    if (writingLessons.has(document.session.id)) {
      return {
        status: 409,
        message: 'This lesson is being written in another tab or window.',
        code: 'lesson_busy',
      };
    }
    // No await between the check and this line, so a second request sees it.
    writingLessons.add(document.session.id);
    const task: LessonTask = {
      kind: 'lesson',
      subject,
      teacher: profile,
      ...(material === undefined ? {} : { material }),
    };
    return {
      task,
      model,
      inputChars: lessonInputChars(task),
      lessonLock: document.session.id,
      lessonTeacher: teacher,
    };
  }

  if (!lesson || lesson.status !== 'ok') {
    return { status: 409, message: 'Wait for the lesson before you ask.' };
  }
  const asked = turns.filter(
    (turn) =>
      turn.kind === 'ask' &&
      turn.question !== null &&
      turn.createdAt >= lesson.createdAt,
  );
  // The lesson itself is one of the limit, so follow-ups get one fewer.
  const limit = lessonQuestionLimit(isAdmin);
  if (asked.length >= limit - 1) {
    return {
      status: 409,
      message: `This lesson has had all ${limit} of its questions. Start a new lesson to keep learning.`,
      code: 'lesson_full',
    };
  }
  // The whole chat, so "why was the second one wrong?" makes sense. Answers
  // that failed, were cut short, or came from demo mode are left out.
  const history: LessonExchange[] = asked
    .filter((turn) => turn.status === 'ok' && !turn.fallback)
    .map((turn) => ({
      question: turn.question ?? '',
      answer: turn.answer,
      ...(turn.quiz ? { quiz: turn.quiz } : {}),
    }));
  const task: LessonTask = {
    kind: 'followup',
    subject,
    teacher: profile,
    ...(material === undefined ? {} : { material }),
    lesson: lesson.answer,
    history,
    question: body.question,
  };
  const inputChars = lessonInputChars(task);
  if (inputChars > MAX_CHAT_CHARS) {
    return {
      status: 409,
      message:
        'This chat is too long for the AI. Ask a shorter question, or start a new lesson.',
    };
  }
  return { task, model, inputChars, lessonTeacher: teacher };
}

/**
 * The task for this request, its model, and its size. A request that does
 * not fit its document (a summary of a lesson, a lesson of an article) is
 * refused before it uses any cap.
 */
async function prepare(
  db: Db,
  document: FoundDocument,
  body: Body,
  isAdmin: boolean,
): Promise<Prepared | Refusal> {
  if (document.kind === 'lesson') {
    return prepareLesson(db, document, body, isAdmin);
  }
  const { article } = document;
  // The invented demo articles go to the small model; a visitor's own page
  // goes to the main one.
  const model = document.kind === 'demo' ? env.AI_DEMO_MODEL : env.AI_MODEL;
  const inputChars = articleText(article).length;
  if (body.kind === 'summary') {
    return { task: { kind: 'summary', article }, model, inputChars };
  }
  if (body.kind === 'ask') {
    return {
      task: { kind: 'ask', article, question: body.question },
      model,
      inputChars: inputChars + body.question.length,
    };
  }
  return NOT_FOUND;
}

/**
 * Who is asking, the document (a session only for its owner), whether their
 * cap allows it, and whether to use demo mode. No document, or a request
 * that does not fit it: no cap used.
 */
async function admit(
  db: Db,
  request: Request,
  body: Body,
  day: string,
): Promise<
  | { found: false; refusal: Refusal; headers: Headers }
  | {
      found: true;
      document: FoundDocument;
      prepared: Prepared;
      identity: Identity;
      actor: string;
      cap: Awaited<ReturnType<typeof consumeAiRequest>>;
      headers: Headers;
      overBudget: boolean;
    }
> {
  const { identity, setCookies } = await resolveIdentity(db, request);
  const headers = new Headers();
  for (const cookie of setCookies) {
    headers.append('Set-Cookie', cookie);
  }
  if (body.kind === 'ask' || body.kind === 'followup') {
    const limits = textLimitsOf(
      identity.kind === 'user' ? identity.user : null,
    );
    const most = body.kind === 'ask' ? limits.question : limits.followup;
    if (body.question.length > most) {
      return {
        found: false,
        refusal: {
          status: 400,
          message: `Your question can have up to ${most.toLocaleString('en-US')} characters.`,
        },
        headers,
      };
    }
  }
  const document = await findDocument(db, body.slug, ownerOf(identity));
  if (!document) {
    return { found: false, refusal: NOT_FOUND, headers };
  }
  // An admin has no daily cap, a higher lesson question limit, and keeps the
  // AI model past the site's daily budget, up to ADMIN_BUDGET_MULTIPLE times it.
  const isAdmin = identity.kind === 'user' && identity.user.role === 'admin';
  const prepared = await prepare(db, document, body, isAdmin);
  if (!('task' in prepared)) {
    return { found: false, refusal: prepared, headers };
  }
  let cap: Awaited<ReturnType<typeof consumeAiRequest>>;
  let overBudget: boolean;
  try {
    // The most this call can cost, held against the person's allowance as
    // part of the cap check. Demo mode costs nothing.
    const hold =
      provider === mockProvider
        ? 0
        : reserveCostUsd(
            prepared.inputChars,
            maxTokensFor(prepared.task),
            prepared.model,
          );
    cap = await consumeAiRequest(db, identity, day, hold);
    // Past the daily budget, the whole site answers in demo mode until the
    // next UTC day. Demo mode costs nothing, so the person's hold goes back.
    overBudget =
      cap.allowed &&
      provider !== mockProvider &&
      (await budgetReached(db, day, isAdmin ? ADMIN_BUDGET_MULTIPLE : 1));
    if (overBudget && cap.heldUsd > 0) {
      await chargePerson(db, identity, day, 0 - cap.heldUsd);
      cap = { ...cap, heldUsd: 0 };
    }
  } catch (error) {
    release(prepared);
    throw error;
  }
  return {
    found: true,
    document,
    prepared,
    identity,
    actor: actorOf(identity),
    cap,
    headers,
    overBudget,
  };
}

export async function POST(request: Request): Promise<Response> {
  // Another site can make a browser send a plain-text POST here with no
  // preflight. Lax cookies stay home, but the IP count and the spend would
  // still go up. Only this site's own JSON requests pass.
  if (!isSameOrigin(request) || !isJson(request)) {
    return refuse(403, 'Request refused.', undefined);
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return refuse(400, 'Invalid request.', undefined);
  }
  const body = parsed.data;

  // A slug that can be neither a demo article nor a session: no database.
  if (!getArticle(body.slug) && !SESSION_SLUG.test(body.slug)) {
    return refuse(404, 'Article not found.', undefined);
  }

  const limit = await limiter.check(clientKey(request));
  if (!limit.allowed) {
    recordMetric({
      at: Date.now(),
      kind: body.kind,
      slug: body.slug,
      status: 'rate_limited',
    });
    return refuse(
      429,
      'Too many requests. Try again in a minute.',
      'rate_limited',
      new Headers({ 'Retry-After': String(limit.retryAfterSeconds) }),
    );
  }

  // The cap and the budget live in the database. Without it, refuse: an
  // open door here would be an open API bill.
  const day = utcDay();
  let db: Db;
  let gate: Awaited<ReturnType<typeof admit>>;
  try {
    db = await getDb();
    gate = await admit(db, request, body, day);
  } catch (error) {
    // eslint-disable-next-line no-console -- server log for a database failure
    console.error('Database unavailable', error);
    return refuse(
      503,
      'The service is not available right now. Try again.',
      undefined,
    );
  }
  if (!gate.found) {
    return refuse(
      gate.refusal.status,
      gate.refusal.message,
      gate.refusal.code,
      gate.headers,
    );
  }
  const { document, prepared, identity, actor, cap, headers, overBudget } =
    gate;
  const { task, model } = prepared;

  if (!cap.allowed) {
    release(prepared);
    await logEvent(db, {
      type: 'ai.request',
      status: 'cap_reached',
      actor,
      detail: {
        kind: body.kind,
        slug: body.slug,
        reached: cap.usage.reached,
        limit: cap.usage.limit,
        budgetUsd: cap.usage.budgetUsd,
      },
    });
    return refuse(429, capMessage(cap.usage), 'cap_reached', headers, {
      usage: cap.usage,
    });
  }

  const served = overBudget ? mockProvider : provider;

  // Hold the most this call can cost against today's site budget before it
  // runs; the person's allowance already holds it (`cap.heldUsd`). Requests
  // in flight then count. Both are corrected to the real cost on success. A
  // call that fails or is cancelled keeps the site's hold, since the API may
  // bill it. The person gets theirs back when the call fails, since they got
  // no AI answer; a cancelled call keeps it, since it may still be billed.
  const reserved =
    served === mockProvider
      ? 0
      : reserveCostUsd(prepared.inputChars, maxTokensFor(task), model);
  const personHeld = cap.heldUsd;
  try {
    await addSpend(db, day, reserved);
  } catch (error) {
    release(prepared);
    await chargePerson(db, identity, day, 0 - personHeld).catch(
      () => undefined,
    );
    // eslint-disable-next-line no-console -- server log for a database failure
    console.error('Database unavailable', error);
    return refuse(
      503,
      'The service is not available right now. Try again.',
      undefined,
    );
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller): Promise<void> {
      // finally: after the lesson turn is saved, or after a failure, a new
      // request for this lesson may go ahead.
      try {
        const send = (event: AiStreamEvent): void => {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        };

        // Set once any answer text has reached the person: after that they
        // keep the charge, even if the call or the bookkeeping fails later.
        let answered = false;
        try {
          const outcome = await runAi(task, {
            provider: served,
            model,
            fallback: overBudget ? undefined : fallback,
            signal: request.signal,
            onText: (text) => {
              send({ type: 'text', text });
              answered = true;
            },
          });
          answered = true;
          recordMetric({
            at: Date.now(),
            kind: body.kind,
            slug: body.slug,
            status: outcome.status,
            outcome,
          });
          let teacherChanged = false;
          if (document.kind !== 'demo') {
            // Saved for the owner's history. A failure here must not lose the
            // answer the reader already has.
            const saved = await addTurn(
              db,
              document.session.id,
              {
                kind:
                  body.kind === 'followup'
                    ? 'ask'
                    : body.kind === 'lesson'
                      ? 'lesson'
                      : body.kind,
                question:
                  body.kind === 'ask' || body.kind === 'followup'
                    ? body.question
                    : null,
                answer: outcome.text,
                citedParagraphs: [
                  ...new Set(
                    outcome.citations
                      .map((citation) => citation.paragraph)
                      .filter((paragraph) => paragraph >= 0),
                  ),
                ].sort((a, b) => a - b),
                status: outcome.status,
                // Over the budget the mock provider answers; on a failed call
                // the fallback does. Either way no AI model wrote it. A lesson
                // has no citations.
                fallback: outcome.degraded || overBudget,
                quiz: outcome.quiz ?? null,
              },
              // A lesson turn is kept only if its teacher still teaches the
              // session: a switch in another tab drops it.
              prepared.lessonTeacher === undefined
                ? {}
                : { teacher: prepared.lessonTeacher },
            ).catch((error: unknown) => {
              // eslint-disable-next-line no-console -- server log; holds no question or answer
              console.error('Saving the answer failed', loggable(error));
              return 'failed' as const;
            });
            teacherChanged = saved === 'dropped';
          }
          if (reserved > 0) {
            if (outcome.degraded) {
              // The model call failed: the site keeps its hold, and the
              // person, who got no AI answer, pays nothing.
              await chargePerson(db, identity, day, 0 - personHeld);
            } else {
              const actual = outcome.cached
                ? 0
                : budgetCostUsd(outcome.usage, outcome.model);
              await addSpend(db, day, actual - reserved);
              await chargePerson(db, identity, day, actual - personHeld);
            }
          }
          await logEvent(db, {
            type: 'ai.request',
            status: overBudget ? 'budget_demo' : 'ok',
            actor,
            detail: {
              kind: body.kind,
              slug: body.slug,
              provider: outcome.provider,
              result: outcome.status,
              cached: outcome.cached,
              degraded: outcome.degraded,
              costUsd: outcome.costUsd,
            },
          });
          send({
            type: 'done',
            outcome,
            // After the real cost, so the counter shows what is left now.
            usage: await usageStatus(db, identity, day).catch(() => cap.usage),
            ...(overBudget ? { budgetReached: true } : {}),
            // The answer was dropped: the reader's page must say so.
            ...(teacherChanged ? { teacherChanged: true } : {}),
          });
          controller.close();
        } catch (error) {
          if (request.signal.aborted) {
            // The reader left. There is no one to answer and nothing failed.
            return;
          }
          // eslint-disable-next-line no-console -- server log for a failed AI call
          console.error('AI request failed', error);
          if (!answered) {
            // No text reached the person: their hold goes back.
            await chargePerson(db, identity, day, 0 - personHeld).catch(
              () => undefined,
            );
          }
          recordMetric({
            at: Date.now(),
            kind: body.kind,
            slug: body.slug,
            status: 'error',
          });
          await logEvent(db, {
            type: 'ai.request',
            status: 'failed',
            actor,
            detail: { kind: body.kind, slug: body.slug },
          });
          send({
            type: 'error',
            message: 'The AI service is not available right now. Try again.',
          });
          controller.close();
        }
      } finally {
        release(prepared);
      }
    },
  });

  headers.set('Content-Type', 'application/x-ndjson; charset=utf-8');
  headers.set('Cache-Control', 'no-store');
  return new Response(stream, { headers });
}
