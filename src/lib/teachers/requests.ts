import { and, eq, gt, inArray, lt, or, sql } from 'drizzle-orm';
import { z } from 'zod';

import { env } from '@/env';
import { anthropicProvider, maxTokensFor } from '@/lib/ai/anthropic-provider';
import { jevProvider, routeRequestBody } from '@/lib/ai/jev-provider';
import { budgetCostUsd, reserveCostUsd } from '@/lib/ai/cost';
import { lessonProblem } from '@/lib/ai/lesson-check';
import { createMockProvider } from '@/lib/ai/mock-provider';
import { runAi } from '@/lib/ai/run';
import { lessonInputChars } from '@/lib/ai/teacher-prompts';
import {
  BUILD_SYSTEM_PROMPT,
  buildUserPrompt,
  REVIEW_SYSTEM_PROMPT,
  reviewUserPrompt,
  TEACHER_FOCUS_MAX_CHARS,
  TEACHER_NAME_MAX_CHARS,
  TEACHER_NOTES_MAX_CHARS,
} from '@/lib/ai/teacher-request-prompts';
import { GENERAL } from '@/lib/ai/teachers';
import type { TeacherProfile } from '@/lib/ai/teachers';
import { NO_TEACHER } from '@/lib/ai/types';
import type {
  AiOutcome,
  AiProvider,
  AiTask,
  RouteAnswer,
  TeacherRequestInput,
  TeacherSpec,
} from '@/lib/ai/types';
import { afterResponse } from '@/lib/after-response';
import { ADMIN_BUDGET_MULTIPLE } from '@/lib/caps';
import type { Db } from '@/lib/db/client';
import { teacherRequests } from '@/lib/db/schema';
import { emailAdmins } from '@/lib/admin-email';
import { logEvent } from '@/lib/events';
import { addTo, decrement, increment, peek, utcDay } from '@/lib/usage';

import {
  findActiveTeacher,
  listActiveTeachers,
  saveBuiltTeacher,
} from './store';
import { fieldProblem, teacherFieldsSchema } from './validate';
import { STUCK_AFTER_MS } from './request-queries';

import type { SQL } from 'drizzle-orm';
import type { ReviewRecord, TeacherRequestStatus } from './request-queries';

/*
 * "Request a teacher". A learner names a subject; the review model (Haiku)
 * compares it with the teachers the site has. A teacher that fits: the
 * learner is sent to it. A new, ordinary subject: the build model (Fable)
 * writes the teacher after the response, a test lesson checks it, and it
 * goes live. A delicate or advanced subject waits for an admin, who gets an
 * email. Every step is logged on the request, for the admin page.
 */

export const TEACHER_TYPE_MAX_CHARS = 60;
export const TEACHER_DETAILS_MAX_CHARS = 300;

type RequestRow = typeof teacherRequests.$inferSelect;
export type { TeacherRequestStatus };

/** The answer the learner sees. Fixed text: no model output reaches them. */
export const REPLIES = {
  redirected: (name: string): string =>
    `We have reviewed your request. After a careful review, we decided that the ${name} teacher can already help you with this. Pick it on this page.`,
  processing:
    'Thank you for helping us improve this app. Your request is being processed.',
  declined:
    'We have reviewed your request. We cannot add a teacher for this. Ask General AI, or ask for another subject.',
};

/** The review's answer, as the model gives it. */
const reviewSchema = z.object({
  decision: z.enum(['existing', 'new', 'decline']),
  existing: z.string().max(80),
  needs_approval: z.boolean(),
  approval_reason: z.string().max(600),
  name: z.string().max(200),
  focus: z.string().max(600),
  notes: z.string().max(2000),
});

/** The build's answer, before the field limits are checked. */
const buildSchema = z.object({
  role: z.string(),
  steps: z.array(z.string()),
  rules: z.array(z.string()),
  example: z.string(),
  starters: z.array(z.object({ label: z.string(), subject: z.string() })),
  keywords: z.array(z.string()),
  icon: z.string(),
  tone: z.string(),
});

const mockProvider = createMockProvider({ chunkDelayMs: 0 });

function provider(): AiProvider {
  return env.AI_PROVIDER === 'anthropic' ? anthropicProvider : mockProvider;
}

/** The router, or null when there is none: the review alone decides. */
export function routeProvider(): AiProvider | null {
  if (env.AI_PROVIDER !== 'anthropic') {
    return mockProvider;
  }
  return env.TYPESAFE_API_KEY ? jevProvider : null;
}

/** One line, with no tags, at most `max` characters. */
function clean(text: string, max: number): string {
  return text
    .replace(/[<>\n\r]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
    .trim();
}

/** A name from the learner's words, when the review gave none. */
function nameFrom(type: string): string {
  return clean(type, TEACHER_NAME_MAX_CHARS)
    .split(' ')
    .slice(0, 3)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

/**
 * The day's spend on making teachers, in micro-dollars. It is kept apart
 * from the site's spend (`spend_daily`): making teachers has its own budget,
 * so it never puts the learners' lessons in demo mode.
 */
export const TEACHER_SPEND = 'teacher-spend-micro';

/** The day's spend on making teachers, in dollars. */
export async function teacherSpentUsd(db: Db, day: string): Promise<number> {
  return (await peek(db, TEACHER_SPEND, day)) / 1_000_000;
}

/**
 * True when the day's teacher budget is spent. `multiple`: an admin's
 * approval may spend up to ADMIN_BUDGET_MULTIPLE times it.
 */
export async function teacherBudgetReached(
  db: Db,
  day: string,
  multiple = 1,
): Promise<boolean> {
  return (
    (await teacherSpentUsd(db, day)) >= env.TEACHER_DAILY_BUDGET_USD * multiple
  );
}

/** A call the day's teacher budget cannot hold: it was not made. */
class TeacherBudgetSpent extends Error {
  constructor() {
    super('The teacher budget for the day is spent.');
    this.name = 'TeacherBudgetSpent';
  }
}

/**
 * One AI call, paid from the day's teacher budget: the most it can cost is
 * held first, then set to the real cost. The hold and the budget check are
 * one statement, so calls at the same moment cannot all pass a check that
 * only one of them fits: a hold that would go over `multiple` times the
 * budget is taken back, and the call throws TeacherBudgetSpent. A call that
 * fails keeps the hold: the API may still bill it. The cost is added to the
 * request row too. No learner's own limits are touched.
 */
async function paidRun(
  db: Db,
  requestId: string,
  task: AiTask,
  model: string,
  inputChars: number,
  multiple: number,
  runWith: AiProvider = provider(),
): Promise<AiOutcome> {
  const day = utcDay();
  const reserved = reserveCostUsd(inputChars, maxTokensFor(task), model);
  const held = Math.round(reserved * 1_000_000);
  const total = await addTo(db, TEACHER_SPEND, day, held);
  if (total > env.TEACHER_DAILY_BUDGET_USD * multiple * 1_000_000) {
    await addTo(db, TEACHER_SPEND, day, -held);
    throw new TeacherBudgetSpent();
  }
  await addCostMicro(db, requestId, held);
  const outcome = await runAi(task, {
    provider: runWith,
    model,
    useCache: false,
  });
  const actual = budgetCostUsd(
    {
      inputTokens: outcome.usage.inputTokens,
      outputTokens: outcome.usage.outputTokens,
      cacheReadTokens: outcome.usage.cacheReadTokens,
      cacheWriteTokens: outcome.usage.cacheWriteTokens,
    },
    outcome.model,
  );
  // In whole micro-dollars, from the amount held: rounding the hold and
  // the change apart could leave a micro-dollar behind.
  const change = Math.round(actual * 1_000_000) - held;
  if (change !== 0) {
    await addTo(db, TEACHER_SPEND, day, change);
  }
  await addCostMicro(db, requestId, change);
  return outcome;
}

async function addCostMicro(
  db: Db,
  requestId: string,
  micro: number,
): Promise<void> {
  if (micro !== 0) {
    await db
      .update(teacherRequests)
      .set({ costMicroUsd: sql`${teacherRequests.costMicroUsd} + ${micro}` })
      .where(eq(teacherRequests.id, requestId));
  }
}

/**
 * Writes the request. `onlyFrom`: the statuses (or a condition) the row
 * must be in, checked in the same statement, so two writers cannot both win.
 */
async function setRequest(
  db: Db,
  requestId: string,
  values: Partial<typeof teacherRequests.$inferInsert>,
  onlyFrom?: TeacherRequestStatus[] | SQL,
): Promise<boolean> {
  const from = Array.isArray(onlyFrom)
    ? inArray(teacherRequests.status, onlyFrom)
    : onlyFrom;
  const updated = await db
    .update(teacherRequests)
    .set({ ...values, updatedAt: new Date() })
    .where(
      from
        ? and(eq(teacherRequests.id, requestId), from)
        : eq(teacherRequests.id, requestId),
    )
    .returning({ id: teacherRequests.id });
  return updated.length > 0;
}

/** The review: the model's answer, checked against the site's teachers. */
async function review(
  db: Db,
  requestId: string,
  input: TeacherRequestInput,
  teachers: TeacherProfile[],
): Promise<ReviewRecord> {
  const subjectTeachers = teachers.filter((t) => t.slug !== GENERAL);
  const task: AiTask = {
    kind: 'teacher_review',
    request: input,
    teachers: subjectTeachers.map(({ slug, name, focus, keywords }) => ({
      slug,
      name,
      focus,
      keywords,
    })),
  };
  const outcome = await paidRun(
    db,
    requestId,
    task,
    env.AI_TEACHER_REVIEW_MODEL,
    REVIEW_SYSTEM_PROMPT.length +
      reviewUserPrompt(input, subjectTeachers).length,
    1,
  );
  let answer: z.infer<typeof reviewSchema> | null = null;
  if (outcome.status === 'ok') {
    try {
      const parsed = reviewSchema.safeParse(JSON.parse(outcome.text));
      answer = parsed.success ? parsed.data : null;
    } catch {
      answer = null;
    }
  }
  if (!answer) {
    return {
      decision: 'unclear',
      needsApproval: true,
      reason: 'The review gave no clear answer.',
      spec: { name: nameFrom(input.type), focus: '', notes: '' },
    };
  }
  if (answer.decision === 'decline') {
    return { decision: 'decline', needsApproval: false };
  }
  if (answer.decision === 'existing') {
    const fits = subjectTeachers.find((t) => t.slug === answer.existing);
    if (fits) {
      return {
        decision: 'existing',
        existing: fits.slug,
        needsApproval: false,
      };
    }
    return {
      decision: 'unclear',
      needsApproval: true,
      reason: `The review named a teacher the site does not have (${clean(answer.existing, 40)}).`,
      spec: { name: nameFrom(input.type), focus: '', notes: '' },
    };
  }
  const spec: TeacherSpec = {
    name: clean(answer.name, TEACHER_NAME_MAX_CHARS) || nameFrom(input.type),
    focus: clean(answer.focus, TEACHER_FOCUS_MAX_CHARS),
    notes: clean(answer.notes, TEACHER_NOTES_MAX_CHARS),
  };
  if (answer.needs_approval) {
    return {
      decision: 'new',
      spec,
      needsApproval: true,
      reason: clean(answer.approval_reason, 300) || 'Needs a person.',
    };
  }
  // The notes become the first rules of the teacher's system prompt, and
  // the review wrote them from the learner's own words. A person reads
  // them before such a teacher goes live for every learner.
  if (spec.notes !== '') {
    return {
      decision: 'new',
      spec,
      needsApproval: true,
      reason:
        'The review wrote extra rules for this teacher. Check them before it goes live.',
    };
  }
  return { decision: 'new', spec, needsApproval: false };
}

/** The router's answer, as the code reads it. */
export const routeSchema = z.object({
  teacher: z.string().max(80),
  teacherProbability: z.number().min(0).max(1),
  fits: z.number().min(0).max(1),
  harmful: z.number().min(0).max(1),
  delicate: z.number().min(0).max(1),
  advanced: z.number().min(0).max(1),
});

/**
 * How sure the router must be to act without the review. High where acting
 * on a wrong answer hurts: a wrong decline turns away a real subject, a
 * wrong redirect sends the learner to the wrong teacher. Low where missing
 * a yes hurts: a delicate subject that goes live with no person.
 */
export const ROUTE_THRESHOLDS = {
  /** Decline with no review. */
  harmful: 0.9,
  /** Send to the teacher with no review: both must pass. */
  fits: 0.7,
  teacher: 0.8,
  /** At or past this, a new teacher waits for an admin. */
  needsPerson: 0.3,
} as const;

type Route =
  | { kind: 'decline'; answer: RouteAnswer }
  | { kind: 'existing'; slug: string; answer: RouteAnswer }
  | { kind: 'review'; needsPerson: boolean; answer: RouteAnswer };

/**
 * The router's first look. Null when there is no router, or it failed or
 * gave an answer of another shape: the review then decides alone.
 */
async function route(
  db: Db,
  requestId: string,
  input: TeacherRequestInput,
  subjectTeachers: TeacherProfile[],
): Promise<Route | null> {
  const router = routeProvider();
  if (!router) {
    return null;
  }
  const task: AiTask = {
    kind: 'teacher_route',
    request: input,
    teachers: subjectTeachers.map(({ slug, name, focus, keywords }) => ({
      slug,
      name,
      focus,
      keywords,
    })),
  };
  const model = env.AI_TEACHER_ROUTE_MODEL;
  let answer: RouteAnswer;
  try {
    const outcome = await paidRun(
      db,
      requestId,
      task,
      model,
      JSON.stringify(routeRequestBody(task, model)).length,
      1,
      router,
    );
    const parsed = routeSchema.safeParse(JSON.parse(outcome.text));
    if (!parsed.success) {
      return null;
    }
    answer = parsed.data;
  } catch (error) {
    if (error instanceof TeacherBudgetSpent) {
      throw error;
    }
    // eslint-disable-next-line no-console -- server log for a failed route
    console.error('Teacher route failed; the review decides', error);
    return null;
  }
  const decision = routeDecision(answer, subjectTeachers);
  // Numbers and a slug only: the learner's words never go in the log.
  // eslint-disable-next-line no-console -- server log of the router's decision
  console.info('Teacher route', {
    requestId,
    // 'mock' in demo mode: the demo word lists answered, not Jev.
    router: router.name,
    model: router.name === 'mock' ? 'mock' : env.AI_TEACHER_ROUTE_MODEL,
    decision: decision.kind,
    ...(decision.kind === 'review'
      ? { needsPerson: decision.needsPerson }
      : {}),
    answer,
  });
  return decision;
}

/** What the code does with the router's answer. */
function routeDecision(
  answer: RouteAnswer,
  subjectTeachers: TeacherProfile[],
): Route {
  const t = ROUTE_THRESHOLDS;
  if (answer.harmful >= t.harmful) {
    return { kind: 'decline', answer };
  }
  const fits = subjectTeachers.find(
    (teacher) => teacher.slug === answer.teacher,
  );
  if (
    fits &&
    answer.teacher !== NO_TEACHER &&
    answer.fits >= t.fits &&
    answer.teacherProbability >= t.teacher
  ) {
    return { kind: 'existing', slug: fits.slug, answer };
  }
  return {
    kind: 'review',
    needsPerson:
      answer.harmful >= t.needsPerson ||
      answer.delicate >= t.needsPerson ||
      answer.advanced >= t.needsPerson,
    answer,
  };
}

/**
 * The decision on a request. The router answers a clear redirect or a
 * clear decline alone, with no review. Anything else goes to the review,
 * which writes the plan (name, focus, notes) the build needs; a new teacher
 * waits for an admin when the router or the review asks for a person.
 */
async function decide(
  db: Db,
  requestId: string,
  input: TeacherRequestInput,
  teachers: TeacherProfile[],
): Promise<ReviewRecord> {
  const subjectTeachers = teachers.filter((t) => t.slug !== GENERAL);
  const routed = await route(db, requestId, input, subjectTeachers);
  if (routed?.kind === 'decline') {
    return { decision: 'decline', needsApproval: false, route: routed.answer };
  }
  if (routed?.kind === 'existing') {
    return {
      decision: 'existing',
      existing: routed.slug,
      needsApproval: false,
      route: routed.answer,
    };
  }
  const reviewed = await review(db, requestId, input, teachers);
  if (!routed) {
    return reviewed;
  }
  if (
    routed.needsPerson &&
    reviewed.decision === 'new' &&
    !reviewed.needsApproval
  ) {
    return {
      ...reviewed,
      needsApproval: true,
      reason:
        'The first look found this subject may be delicate, very advanced or unsafe. Check it before it goes live.',
      route: routed.answer,
    };
  }
  return { ...reviewed, route: routed.answer };
}

async function emailApproval(
  db: Db,
  input: TeacherRequestInput,
  reason: string,
): Promise<void> {
  const adminUrl = new URL(
    '/admin/requests?tab=teachers',
    env.NEXT_PUBLIC_APP_URL,
  ).toString();
  await emailAdmins(db, {
    // Fixed: the learner's words never go in a header.
    subject: 'A teacher request needs your approval',
    text: `A learner asked for a new teacher.\n\nTeacher or subject: ${clean(input.type, TEACHER_TYPE_MAX_CHARS)}\nWhat they want to learn: ${clean(input.details, TEACHER_DETAILS_MAX_CHARS) || '(nothing more)'}\n\nWhy it needs you: ${reason}\n\nApprove or deny it at ${adminUrl}`,
  });
}

export type SubmitResult =
  | {
      ok: true;
      status: TeacherRequestStatus;
      message: string;
      /** The teacher to use, when one fits. */
      teacher?: { slug: string; name: string };
    }
  | {
      ok: false;
      reason: 'busy' | 'daily_limit' | 'budget';
      message: string;
    };

/**
 * The id of the learner's oldest request still in work ('reviewing' or
 * 'building'), or undefined when there is none.
 */
async function firstOpenRequest(
  db: Db,
  userId: string,
): Promise<string | undefined> {
  const [open] = await db
    .select({ id: teacherRequests.id })
    .from(teacherRequests)
    .where(
      and(
        eq(teacherRequests.userId, userId),
        inArray(teacherRequests.status, ['reviewing', 'building']),
        // A request stuck after a server restart stops blocking after a
        // while: a build takes a few minutes at most.
        gt(teacherRequests.updatedAt, new Date(Date.now() - STUCK_AFTER_MS)),
      ),
    )
    .orderBy(teacherRequests.createdAt, teacherRequests.id)
    .limit(1);
  return open?.id;
}

/**
 * A learner's request, reviewed now. A new teacher is built after the
 * response (`afterResponse`), so the learner does not wait for it. A very
 * advanced or delicate subject, or one whose review wrote extra rules,
 * waits for an admin, who gets an email. An admin's own requests have a
 * higher daily cap (TEACHER_REQUESTS_PER_ADMIN_PER_DAY); the one-at-a-time
 * rule, the site's teacher budget and the day's build cap still apply.
 */
export async function submitTeacherRequest(
  db: Db,
  userId: string,
  input: TeacherRequestInput,
  options: { isAdmin?: boolean } = {},
): Promise<SubmitResult> {
  const day = utcDay();
  const busy: SubmitResult = {
    ok: false,
    reason: 'busy',
    message:
      'We are still working on your last request. Try again in a few minutes.',
  };
  // One request at a time: the review and a build are paid calls. This
  // check is the fast answer; the one after the insert settles a race.
  if ((await firstOpenRequest(db, userId)) !== undefined) {
    return busy;
  }
  // Counted first, in one statement, so two requests at once cannot pass.
  const cap = options.isAdmin
    ? env.TEACHER_REQUESTS_PER_ADMIN_PER_DAY
    : env.TEACHER_REQUESTS_PER_USER_PER_DAY;
  const today = await increment(db, `teacher-requests:${userId}`, day);
  if (today > cap) {
    return {
      ok: false,
      reason: 'daily_limit',
      message: `You can ask for ${cap} teachers a day. Try again tomorrow.`,
    };
  }
  const budgetSpent: SubmitResult = {
    ok: false,
    reason: 'budget',
    message:
      'The AI has done all the work it can do today. Try again tomorrow.',
  };
  if (await teacherBudgetReached(db, day)) {
    // Not the learner's fault: the request does not count.
    await decrement(db, `teacher-requests:${userId}`, day);
    return budgetSpent;
  }

  const [created] = await db
    .insert(teacherRequests)
    .values({
      userId,
      type: input.type,
      details: input.details,
      status: 'reviewing',
    })
    .returning({ id: teacherRequests.id });
  if (!created) {
    throw new Error('Teacher request not saved');
  }
  const requestId = created.id;
  // Neon over HTTP has no transaction, so two requests sent at once can both
  // pass the check above. Each statement commits on its own: after its
  // insert, each request sees every request inserted before its own check.
  // Only the oldest open one goes on; the others take back their count.
  if ((await firstOpenRequest(db, userId)) !== requestId) {
    await db.delete(teacherRequests).where(eq(teacherRequests.id, requestId));
    await decrement(db, `teacher-requests:${userId}`, day);
    return busy;
  }

  const teachers = await listActiveTeachers(db);
  let result: ReviewRecord;
  try {
    result = await decide(db, requestId, input, teachers);
  } catch (error) {
    if (error instanceof TeacherBudgetSpent) {
      // Other requests took the last of the budget since the check above.
      // Not the learner's fault: the request does not count.
      await decrement(db, `teacher-requests:${userId}`, day);
      const [row] = await db
        .select({ cost: teacherRequests.costMicroUsd })
        .from(teacherRequests)
        .where(eq(teacherRequests.id, requestId));
      if ((row?.cost ?? 0) > 0) {
        // The first look ran and was paid: keep the row, so the costs on
        // the admin page still add up to the day's teacher spend.
        await setRequest(
          db,
          requestId,
          {
            status: 'failed',
            error:
              'The teacher budget ran out after the first look. Build it again, or the learner can ask again tomorrow.',
          },
          ['reviewing'],
        );
      } else {
        // No paid call was made, so nothing of this request is kept.
        await db
          .delete(teacherRequests)
          .where(eq(teacherRequests.id, requestId));
      }
      return budgetSpent;
    }
    // eslint-disable-next-line no-console -- server log for a failed review
    console.error('Teacher review failed', error);
    result = {
      decision: 'unclear',
      needsApproval: true,
      reason: 'The review failed.',
      spec: { name: nameFrom(input.type), focus: '', notes: '' },
    };
  }
  try {
    return await recordReview(db, userId, requestId, input, teachers, result);
  } catch (error) {
    // The paid review is on the row; the row must not stay in 'reviewing',
    // where it would block the learner. An admin can build it again.
    await setRequest(
      db,
      requestId,
      { status: 'failed', error: 'Saving the review failed.' },
      ['reviewing'],
    ).catch(() => false);
    throw error;
  }
}

/** Writes the review's outcome on the request, and answers the learner. */
async function recordReview(
  db: Db,
  userId: string,
  requestId: string,
  input: TeacherRequestInput,
  teachers: TeacherProfile[],
  result: ReviewRecord,
): Promise<SubmitResult> {
  const reviewJson = { ...result } as Record<string, unknown>;

  if (result.decision === 'decline') {
    await setRequest(db, requestId, {
      status: 'declined',
      review: reviewJson,
      decidedByKind: 'ai',
      decidedAt: new Date(),
    });
    await log(db, userId, 'declined', requestId);
    return { ok: true, status: 'declined', message: REPLIES.declined };
  }

  if (result.decision === 'existing' && result.existing) {
    const fits = teachers.find((t) => t.slug === result.existing);
    await setRequest(db, requestId, {
      status: 'redirected',
      review: reviewJson,
      teacherSlug: result.existing,
      decidedByKind: 'ai',
      decidedAt: new Date(),
    });
    await log(db, userId, 'redirected', requestId);
    const name = fits?.name ?? result.existing;
    return {
      ok: true,
      status: 'redirected',
      message: REPLIES.redirected(name),
      teacher: { slug: result.existing, name },
    };
  }

  // A new teacher. It is built now unless a person must approve it, or the
  // site has built all the teachers it may today.
  let reason = result.needsApproval ? result.reason : undefined;
  if (!reason && !(await takeBuild(db))) {
    reason = 'The site has built all the new teachers it may today.';
  }
  if (reason) {
    const why = reason;
    const waiting = { ...reviewJson, needsApproval: true, reason: why };
    await setRequest(db, requestId, {
      status: 'needs_approval',
      review: waiting,
    });
    await log(db, userId, 'needs_approval', requestId);
    await afterResponse(() => emailApproval(db, input, why));
    return { ok: true, status: 'needs_approval', message: REPLIES.processing };
  }

  await setRequest(db, requestId, {
    status: 'building',
    review: reviewJson,
    decidedByKind: 'ai',
    decidedAt: new Date(),
  });
  await log(db, userId, 'building', requestId);
  await afterResponse(() => buildTeacherFor(db, requestId));
  return { ok: true, status: 'building', message: REPLIES.processing };
}

/**
 * Takes one of the day's builds (TEACHER_BUILDS_PER_DAY), for the AI or an
 * admin. Counted in one statement, so two at once cannot both pass; false
 * when none is left. `giveBuildBack` returns one that was not used.
 */
async function takeBuild(db: Db): Promise<boolean> {
  const day = utcDay();
  if (
    (await increment(db, 'teacher-builds', day)) > env.TEACHER_BUILDS_PER_DAY
  ) {
    await decrement(db, 'teacher-builds', day);
    return false;
  }
  return true;
}

async function giveBuildBack(db: Db): Promise<void> {
  await decrement(db, 'teacher-builds', utcDay());
}

async function log(
  db: Db,
  userId: string,
  outcome: TeacherRequestStatus,
  requestId: string,
): Promise<void> {
  await logEvent(db, {
    type: 'teacher.request',
    status: 'ok',
    actor: `user:${userId}`,
    detail: { requestId, outcome },
  });
}

function specOf(row: RequestRow): TeacherSpec | null {
  const spec = (row.review as { spec?: unknown } | null)?.spec;
  const parsed = z
    .object({ name: z.string(), focus: z.string(), notes: z.string() })
    .safeParse(spec);
  if (parsed.success && parsed.data.name.trim() !== '') {
    return parsed.data;
  }
  return row.type.trim() === ''
    ? null
    : { name: nameFrom(row.type), focus: '', notes: '' };
}

/** The rules with the review's notes first, if the build left them out. */
function withNotes(rules: string[], notes: string): string[] {
  if (notes === '') {
    return rules;
  }
  const start = notes.slice(0, 24).toLowerCase();
  if (rules.some((rule) => rule.toLowerCase().includes(start))) {
    return rules;
  }
  return [notes, ...rules].slice(0, 8);
}

/**
 * Builds the teacher of a request in 'building': the build model writes it,
 * the field limits check it, and a test lesson must pass the lesson rules.
 * A teacher that fails the test lesson is saved turned off, for an admin to
 * fix in the Agents tab. Never throws: a failure is written on the request.
 */
export async function buildTeacherFor(
  db: Db,
  requestId: string,
): Promise<void> {
  const [row] = await db
    .select()
    .from(teacherRequests)
    .where(eq(teacherRequests.id, requestId));
  if (row?.status !== 'building') {
    return;
  }
  // An earlier build saved this teacher turned off, and an admin has fixed
  // it and turned it on since: the request is done, with no new build.
  if (
    row.teacherSlug !== null &&
    (await findActiveTeacher(db, row.teacherSlug))
  ) {
    await setRequest(db, requestId, { status: 'live', error: null }, [
      'building',
    ]);
    await logEvent(db, {
      type: 'teacher.build',
      status: 'ok',
      detail: { requestId, teacher: row.teacherSlug, rebuilt: false },
    });
    return;
  }
  const fail = async (error: string): Promise<void> => {
    await setRequest(db, requestId, { status: 'failed', error }, ['building']);
    await logEvent(db, {
      type: 'teacher.build',
      status: 'failed',
      detail: { requestId, error },
    });
  };
  try {
    // Checked again here: the build runs after the response, and the day's
    // spend may have reached the budget since the request was reviewed. An
    // admin's approval may spend up to the admins' higher ceiling.
    const multiple = row.decidedByKind === 'admin' ? ADMIN_BUDGET_MULTIPLE : 1;
    if (await teacherBudgetReached(db, utcDay(), multiple)) {
      await fail(
        'The teacher budget for the day was spent. Build it again tomorrow.',
      );
      return;
    }
    const spec = specOf(row);
    if (!spec) {
      await fail('The request has no subject to build.');
      return;
    }
    const patterns = (await listActiveTeachers(db)).slice(0, 8);
    const task: AiTask = { kind: 'teacher_build', spec, patterns };
    const built = await paidRun(
      db,
      requestId,
      task,
      env.AI_TEACHER_BUILD_MODEL,
      BUILD_SYSTEM_PROMPT.length + buildUserPrompt(spec, patterns).length,
      multiple,
    );
    if (built.status !== 'ok') {
      await fail(
        built.status === 'refused'
          ? 'The build model declined to write this teacher.'
          : 'The build was cut short.',
      );
      return;
    }
    let output: z.infer<typeof buildSchema>;
    try {
      const parsed = buildSchema.safeParse(JSON.parse(built.text));
      if (!parsed.success) {
        await fail('The build gave a teacher of the wrong shape.');
        return;
      }
      output = parsed.data;
    } catch {
      await fail('The build gave no JSON.');
      return;
    }
    const checked = teacherFieldsSchema.safeParse({
      ...output,
      name: spec.name,
      focus: spec.focus || `The basics of ${spec.name.toLowerCase()}`,
      rules: withNotes(output.rules, spec.notes),
    });
    if (!checked.success) {
      await fail(
        `The new teacher broke a field limit: ${fieldProblem(checked.error)}`,
      );
      return;
    }
    const fields = checked.data;

    // The test lesson: the new teacher, wrapped in the shared rules, teaches
    // its first topic chip on the lesson model, as a learner would see it.
    const candidate: TeacherProfile = {
      ...fields,
      slug: 'candidate',
      version: 1,
    };
    const subject = fields.starters[0]?.subject ?? `What is ${fields.name}?`;
    const lessonTask: AiTask = { kind: 'lesson', subject, teacher: candidate };
    let problem: string | null;
    try {
      const lesson = await paidRun(
        db,
        requestId,
        lessonTask,
        env.AI_LEARN_MODEL,
        lessonInputChars(lessonTask),
        multiple,
      );
      problem =
        lesson.status === 'ok'
          ? lessonProblem(lesson.text)
          : 'The test lesson did not finish.';
    } catch (error) {
      if (!(error instanceof TeacherBudgetSpent)) {
        throw error;
      }
      // The build is paid for: keep it, turned off, for an admin to check.
      problem = 'The test lesson did not run: the teacher budget was spent.';
    }

    const teacher = await saveBuiltTeacher(db, row.teacherSlug, fields, {
      status: problem ? 'disabled' : 'active',
      by: row.decidedByKind === 'admin' ? row.decidedBy : null,
    });
    await setRequest(
      db,
      requestId,
      {
        status: problem ? 'failed' : 'live',
        teacherSlug: teacher.slug,
        error: problem
          ? `${problem} The teacher was saved turned off: fix it in the Agents tab, or approve the request to build it again.`
          : null,
      },
      ['building'],
    );
    await logEvent(db, {
      type: 'teacher.build',
      status: problem ? 'failed' : 'ok',
      detail: { requestId, teacher: teacher.slug },
    });
  } catch (error) {
    if (error instanceof TeacherBudgetSpent) {
      await fail(
        'The teacher budget for the day was spent. Build it again tomorrow.',
      );
      return;
    }
    // eslint-disable-next-line no-console -- the response is already sent
    console.error('Teacher build failed', error);
    await fail('The build failed. Try again later.');
  }
}

export type DecideResult =
  | { ok: true; status: TeacherRequestStatus }
  | {
      ok: false;
      reason: 'not_found' | 'already_decided' | 'budget' | 'build_cap';
    };

/**
 * An admin's decision. Approve builds the teacher (a request waiting for
 * approval, one that failed or was denied, or one stuck in 'reviewing' or
 * 'building' after a restart); deny closes one that waits.
 */
export async function decideTeacherRequest(
  db: Db,
  adminId: string,
  requestId: string,
  action: 'approve' | 'deny',
): Promise<DecideResult> {
  const [row] = await db
    .select({ status: teacherRequests.status })
    .from(teacherRequests)
    .where(eq(teacherRequests.id, requestId));
  if (!row) {
    return { ok: false, reason: 'not_found' };
  }
  const decided = {
    decidedByKind: 'admin' as const,
    decidedBy: adminId,
    decidedAt: new Date(),
  };
  if (action === 'deny') {
    const done = await setRequest(
      db,
      requestId,
      { status: 'denied', ...decided },
      ['needs_approval'],
    );
    return done
      ? { ok: true, status: 'denied' }
      : { ok: false, reason: 'already_decided' };
  }
  if (await teacherBudgetReached(db, utcDay(), ADMIN_BUDGET_MULTIPLE)) {
    return { ok: false, reason: 'budget' };
  }
  // An admin's build counts toward the day's cap too, and is given back
  // when the approval does not go through.
  if (!(await takeBuild(db))) {
    return { ok: false, reason: 'build_cap' };
  }
  // One statement: two clicks cannot start two builds. A build that runs
  // after the response stops on a restart or a deploy and leaves the row in
  // 'building' (or 'reviewing'): after STUCK_AFTER_MS it may be approved
  // again.
  const done = await setRequest(
    db,
    requestId,
    { status: 'building', error: null, ...decided },
    or(
      inArray(teacherRequests.status, ['needs_approval', 'failed', 'denied']),
      and(
        inArray(teacherRequests.status, ['reviewing', 'building']),
        lt(teacherRequests.updatedAt, new Date(Date.now() - STUCK_AFTER_MS)),
      ),
    ),
  );
  if (!done) {
    await giveBuildBack(db);
    return { ok: false, reason: 'already_decided' };
  }
  await afterResponse(() => buildTeacherFor(db, requestId));
  return { ok: true, status: 'building' };
}
