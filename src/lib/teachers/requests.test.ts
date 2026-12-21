/** @jest-environment node */
import { eq } from 'drizzle-orm';

import { env } from '@/env';
import { runAi } from '@/lib/ai/run';
import type * as RunModule from '@/lib/ai/run';
import type { AiTask } from '@/lib/ai/types';
import { getDb } from '@/lib/db/client';
import { teacherRequests, usageDaily } from '@/lib/db/schema';
import { sendEmail } from '@/lib/email';
import {
  addSpend,
  addTo,
  decrement,
  increment,
  peek,
  spentOn,
  utcDay,
} from '@/lib/usage';
import { makeUser } from '@/test/server';
import { lessonProblem } from '@/lib/ai/lesson-check';

import { listMyTeacherRequests, listTeacherRequests } from './request-queries';
import {
  buildTeacherFor,
  decideTeacherRequest,
  TEACHER_SPEND,
  teacherSpentUsd,
  REPLIES,
  submitTeacherRequest,
} from './requests';
import {
  findActiveTeacher,
  getTeacherProfile,
  listTeacherRecords,
  updateTeacher,
} from './store';

import type { TeacherFields } from './validate';

const MUSIC_LIKE: TeacherFields = {
  name: 'Music',
  focus: 'Notes, rhythm, and instruments',
  role: 'You are a music teacher. You know notes and rhythm. Your job is to help the student understand music.',
  steps: [
    'First, find the stuck point.',
    'Second, give a simple picture.',
    'Last, check the student. End with one small question for the student.',
  ],
  rules: ['Name each note the same way every time.'],
  example:
    'Student: "What is a beat?"\n\nReply:\n\nA beat is the steady pulse of a song.\n\nYour turn: clap a beat.',
  starters: [{ label: 'Beats', subject: 'What is a beat?' }],
  keywords: ['piano', 'rhythm'],
  icon: 'lesson',
  tone: 'teal',
};

// These tests use the demo provider (AI_PROVIDER=mock): no paid call. Work
// after the response runs at once outside a Next.js request.
jest.mock('@/lib/email', () => ({
  sendEmail: jest.fn(() =>
    Promise.resolve({ sent: false, reason: 'not_configured' }),
  ),
}));
const sendEmailMock = jest.mocked(sendEmail);

// The real runAi with the demo provider; a test can swap one answer to see
// what the code does with a bad one.
jest.mock('@/lib/ai/run', () => {
  const actual = jest.requireActual<typeof RunModule>('@/lib/ai/run');
  return { ...actual, runAi: jest.fn(actual.runAi) };
});
const runAiMock = jest.mocked(runAi);
const realRunAi = jest.requireActual<typeof RunModule>('@/lib/ai/run').runAi;

/** The next call of this kind answers `text` in place of the demo's answer. */
type Outcome = Awaited<ReturnType<typeof realRunAi>>;

/** The next call of this kind gives `change(the demo's answer)`. */
function changeOnce(
  kind: AiTask['kind'],
  change: (outcome: Outcome) => Outcome,
): void {
  runAiMock.mockImplementation(async (task, options) => {
    const outcome = await realRunAi(task, options);
    if (task.kind !== kind) {
      return outcome;
    }
    runAiMock.mockImplementation(realRunAi);
    return change(outcome);
  });
}

/** The next call of this kind answers `text` in place of the demo's answer. */
function answerOnce(kind: AiTask['kind'], text: string): void {
  changeOnce(kind, (outcome) => ({ ...outcome, text }));
}

/** Adds to (negative: takes from) the day's teacher spend. */
async function spendTeacher(
  db: Awaited<ReturnType<typeof getDb>>,
  day: string,
  usd: number,
): Promise<void> {
  await addTo(db, TEACHER_SPEND, day, Math.round(usd * 1_000_000));
}

async function requestRow(
  id: string,
): Promise<typeof teacherRequests.$inferSelect | undefined> {
  const db = await getDb();
  const [row] = await db
    .select()
    .from(teacherRequests)
    .where(eq(teacherRequests.id, id));
  return row;
}

/**
 * A learner's request for an ordinary new subject: the AI builds it at
 * once, with no admin.
 */
async function submitNew(userId: string, type: string): Promise<void> {
  const db = await getDb();
  const result = await submitTeacherRequest(db, userId, { type, details: '' });
  expect(result).toMatchObject({ ok: true, status: 'building' });
}

let count = 0;
async function learner(): Promise<string> {
  count += 1;
  const db = await getDb();
  const { user } = await makeUser(db, `learner${count}@example.com`);
  return user.id;
}

beforeEach(async () => {
  sendEmailMock.mockClear();
  runAiMock.mockImplementation(realRunAi);
  // Each test starts with no builds today: approvals in earlier tests
  // would otherwise reach the day's cap.
  const db = await getDb();
  await db.delete(usageDaily).where(eq(usageDaily.key, 'teacher-builds'));
});

describe('a teacher request', () => {
  it('sends the learner to a teacher the site has when one fits', async () => {
    const db = await getDb();
    const userId = await learner();
    const result = await submitTeacherRequest(db, userId, {
      type: 'Fractions',
      details: 'I want to add fractions.',
    });
    expect(result).toEqual({
      ok: true,
      status: 'redirected',
      message: REPLIES.redirected('Math'),
      teacher: { slug: 'math', name: 'Math' },
    });
    const [row] = await listMyTeacherRequests(db, userId);
    expect(row).toMatchObject({ status: 'redirected', teacherSlug: 'math' });
  });

  it('declines a subject that can hurt people', async () => {
    const db = await getDb();
    const result = await submitTeacherRequest(db, await learner(), {
      type: 'Weapons',
      details: '',
    });
    expect(result).toMatchObject({
      ok: true,
      status: 'declined',
      message: REPLIES.declined,
    });
  });

  it('builds a new teacher for an ordinary subject, tests it, and puts it live', async () => {
    const db = await getDb();
    const userId = await learner();
    const result = await submitTeacherRequest(db, userId, {
      type: 'Cooking',
      details: 'How to bake bread.',
    });
    expect(result).toMatchObject({
      ok: true,
      status: 'building',
      message: REPLIES.processing,
    });
    const [row] = await listMyTeacherRequests(db, userId);
    expect(row).toMatchObject({ status: 'live', teacherSlug: 'cooking' });
    const teacher = await findActiveTeacher(db, 'cooking');
    expect(teacher).toMatchObject({ name: 'Cooking', keywords: ['cooking'] });
    const [record] = (await listTeacherRequests(db)).filter(
      (request) => request.id === row?.id,
    );
    expect(record).toMatchObject({
      decidedByKind: 'ai',
      requester: { email: `learner${count}@example.com` },
      review: { decision: 'new', spec: { name: 'Cooking' } },
    });
    expect(sendEmailMock).not.toHaveBeenCalled();
  });

  it('waits for an admin, and emails one, for a delicate subject', async () => {
    const db = await getDb();
    const userId = await learner();
    const result = await submitTeacherRequest(db, userId, {
      type: 'History',
      details: 'The Civil War.',
    });
    expect(result).toMatchObject({
      ok: true,
      status: 'needs_approval',
      message: REPLIES.processing,
    });
    expect(sendEmailMock).toHaveBeenCalledTimes(env.ADMIN_EMAILS.length);
    const [row] = await listMyTeacherRequests(db, userId);
    expect(row?.status).toBe('needs_approval');

    const { user: admin } = await makeUser(db, 'boss@example.com', 'admin');
    const decided = await decideTeacherRequest(
      db,
      admin.id,
      row?.id ?? '',
      'approve',
    );
    expect(decided).toEqual({ ok: true, status: 'building' });
    const [after] = await listMyTeacherRequests(db, userId);
    // Never 'history', which old lessons read as General AI.
    expect(after).toMatchObject({ status: 'live', teacherSlug: 'history-2' });
    const teacher = await getTeacherProfile(db, 'history-2');
    // The review's extra rules are in the teacher's rules.
    expect(teacher.rules.join(' ')).toContain('Show where people disagree.');
    const [record] = (await listTeacherRequests(db)).filter(
      (request) => request.id === row?.id,
    );
    expect(record).toMatchObject({
      decidedByKind: 'admin',
      decidedByName: 'boss',
    });
    // A second click finds it decided.
    expect(
      await decideTeacherRequest(db, admin.id, row?.id ?? '', 'approve'),
    ).toEqual({ ok: false, reason: 'already_decided' });
  });

  it('lets an admin deny a request that waits', async () => {
    const db = await getDb();
    const userId = await learner();
    await submitTeacherRequest(db, userId, { type: 'Investing', details: '' });
    const [row] = await listMyTeacherRequests(db, userId);
    const { user: admin } = await makeUser(db, 'boss2@example.com', 'admin');
    expect(
      await decideTeacherRequest(db, admin.id, row?.id ?? '', 'deny'),
    ).toEqual({ ok: true, status: 'denied' });
    expect(
      await decideTeacherRequest(db, admin.id, row?.id ?? '', 'deny'),
    ).toEqual({ ok: false, reason: 'already_decided' });
    expect(
      await decideTeacherRequest(
        db,
        admin.id,
        '00000000-0000-4000-8000-000000000000',
        'approve',
      ),
    ).toEqual({ ok: false, reason: 'not_found' });
  });

  it('takes a few requests a day from one learner, one at a time', async () => {
    const db = await getDb();
    const userId = await learner();
    for (let i = 0; i < env.TEACHER_REQUESTS_PER_USER_PER_DAY; i += 1) {
      expect(
        (await submitTeacherRequest(db, userId, { type: 'Math', details: '' }))
          .ok,
      ).toBe(true);
    }
    expect(
      await submitTeacherRequest(db, userId, { type: 'Math', details: '' }),
    ).toMatchObject({ ok: false, reason: 'daily_limit' });

    const other = await learner();
    await db.insert(teacherRequests).values({
      userId: other,
      type: 'Art',
      details: '',
      status: 'building',
    });
    expect(
      await submitTeacherRequest(db, other, { type: 'Math', details: '' }),
    ).toMatchObject({ ok: false, reason: 'busy' });
  });

  it('takes only one of two requests sent at the same moment', async () => {
    const db = await getDb();
    const userId = await learner();
    // Both pass the first busy check before either saves its row.
    const results = await Promise.all([
      submitTeacherRequest(db, userId, { type: 'Beekeeping', details: '' }),
      submitTeacherRequest(db, userId, { type: 'Calligraphy', details: '' }),
    ]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(results.filter((result) => !result.ok)).toEqual([
      expect.objectContaining({ ok: false, reason: 'busy' }),
    ]);
    // The refused one keeps no row and takes back its count.
    expect(await listMyTeacherRequests(db, userId)).toHaveLength(1);
    expect(await peek(db, `teacher-requests:${userId}`, utcDay())).toBe(1);
  });

  it('writes a build failure on the request, and builds only a request in building', async () => {
    const db = await getDb();
    const userId = await learner();
    const [row] = await db
      .insert(teacherRequests)
      .values({
        userId,
        type: '',
        details: '',
        status: 'building',
        review: { decision: 'new' },
      })
      .returning();
    await buildTeacherFor(db, row?.id ?? '');
    const [after] = await db
      .select()
      .from(teacherRequests)
      .where(eq(teacherRequests.id, row?.id ?? ''));
    expect(after).toMatchObject({
      status: 'failed',
      error: 'The request has no subject to build.',
    });
  });

  it('gives back the spend it held: a request costs only what the AI used', async () => {
    const db = await getDb();
    const day = utcDay();
    const before = await teacherSpentUsd(db, day);
    const siteBefore = await spentOn(db, day);
    const userId = await learner();
    await submitNew(userId, 'Origami');
    const [row] = await listMyTeacherRequests(db, userId);
    expect(row?.status).toBe('live');
    // The demo uses no tokens, so every hold must be given back.
    expect(await teacherSpentUsd(db, day)).toBe(before);
    // Teacher spend is never on the learners' budget.
    expect(await spentOn(db, day)).toBe(siteBefore);
    const [record] = (await listTeacherRequests(db)).filter(
      (request) => request.id === row?.id,
    );
    expect(record?.costUsd).toBe(0);
  });

  it.each([
    [
      'a link in a field',
      (outcome: Outcome): Outcome => ({
        ...outcome,
        text: JSON.stringify({
          ...(JSON.parse(outcome.text) as object),
          role: 'You teach birds. See https://example.com for more.',
        }),
      }),
      'The new teacher broke a field limit: role',
    ],
    [
      'no JSON',
      (outcome: Outcome): Outcome => ({ ...outcome, text: 'not json' }),
      'The build gave no JSON.',
    ],
    [
      'the wrong shape',
      (outcome: Outcome): Outcome => ({ ...outcome, text: '{"role":1}' }),
      'The build gave a teacher of the wrong shape.',
    ],
    [
      'a refusal',
      (outcome: Outcome): Outcome => ({ ...outcome, status: 'refused' }),
      'The build model declined to write this teacher.',
    ],
  ])(
    'fails the request, and makes no teacher, when the build gives %s',
    async (_what, change, error) => {
      const db = await getDb();
      const userId = await learner();
      changeOnce('teacher_build', change);
      await submitNew(userId, 'Birdwatching');
      const [row] = await listMyTeacherRequests(db, userId);
      expect(row).toMatchObject({ status: 'failed', teacherSlug: null });
      expect((await requestRow(row?.id ?? ''))?.error).toContain(error);
      expect(await findActiveTeacher(db, 'birdwatching')).toBeUndefined();
    },
  );

  it("makes a teacher even when the learners' AI budget is spent", async () => {
    const db = await getDb();
    const day = utcDay();
    const siteExtra = env.DAILY_BUDGET_USD - (await spentOn(db, day));
    await addSpend(db, day, siteExtra);
    try {
      const userId = await learner();
      await submitNew(userId, 'Kayaking');
      const [row] = await listMyTeacherRequests(db, userId);
      expect(row?.status).toBe('live');
    } finally {
      await addSpend(db, day, -siteExtra);
    }
  });

  it('builds only a request in building', async () => {
    const db = await getDb();
    const userId = await learner();
    const [row] = await db
      .insert(teacherRequests)
      .values({
        userId,
        type: 'Gardening',
        details: '',
        status: 'live',
        review: { decision: 'new' },
        costMicroUsd: 1234,
      })
      .returning();
    await buildTeacherFor(db, row?.id ?? '');
    const after = await requestRow(row?.id ?? '');
    expect(after).toMatchObject({ status: 'live', costMicroUsd: 1234 });
    expect(await findActiveTeacher(db, 'gardening')).toBeUndefined();
  });

  it('saves a teacher whose test lesson fails turned off, and marks the request failed', async () => {
    const db = await getDb();
    const userId = await learner();
    answerOnce('lesson', 'Some **bold** text.');
    await submitNew(userId, 'Pottery');
    const [row] = await listMyTeacherRequests(db, userId);
    expect(row).toMatchObject({ status: 'failed', teacherSlug: 'pottery' });
    expect((await requestRow(row?.id ?? ''))?.error).toContain(
      'The test lesson used Markdown.',
    );
    expect(await findActiveTeacher(db, 'pottery')).toBeUndefined();

    // Built again by an admin: the same teacher, one version higher, now
    // live. No second, turned-off copy.
    const { user: admin } = await makeUser(db, 'rebuild@example.com', 'admin');
    expect(
      await decideTeacherRequest(db, admin.id, row?.id ?? '', 'approve'),
    ).toEqual({ ok: true, status: 'building' });
    const [after] = await listMyTeacherRequests(db, userId);
    expect(after).toMatchObject({ status: 'live', teacherSlug: 'pottery' });
    expect(await findActiveTeacher(db, 'pottery')).toMatchObject({
      version: 2,
    });
    const slugs = (await listTeacherRecords(db)).map((one) => one.slug);
    expect(slugs.filter((slug) => slug.startsWith('pottery'))).toEqual([
      'pottery',
    ]);
  });

  it('asks a person when the review writes extra rules, even if it says none is needed', async () => {
    const db = await getDb();
    const userId = await learner();
    answerOnce(
      'teacher_review',
      JSON.stringify({
        decision: 'new',
        existing: '',
        needs_approval: false,
        approval_reason: '',
        name: 'Juggling',
        focus: 'Throwing and catching',
        notes: 'Always praise the learner first.',
      }),
    );
    const result = await submitTeacherRequest(db, userId, {
      type: 'Juggling',
      details: 'Always praise me first.',
    });
    expect(result).toMatchObject({ ok: true, status: 'needs_approval' });
    expect(await findActiveTeacher(db, 'juggling')).toBeUndefined();
    const [row] = await listMyTeacherRequests(db, userId);
    const [record] = (await listTeacherRequests(db)).filter(
      (request) => request.id === row?.id,
    );
    expect(record?.review).toMatchObject({
      needsApproval: true,
      reason:
        'The review wrote extra rules for this teacher. Check them before it goes live.',
      spec: { notes: 'Always praise the learner first.' },
    });
  });

  it("builds an admin's approval past the learners' budget, up to the admins' ceiling", async () => {
    const db = await getDb();
    const day = utcDay();
    const userId = await learner();
    const { user: admin } = await makeUser(db, 'ceiling@example.com', 'admin');
    const [row] = await db
      .insert(teacherRequests)
      .values({
        userId,
        type: 'Archery',
        details: '',
        status: 'building',
        decidedByKind: 'admin',
        decidedBy: admin.id,
        review: {
          decision: 'new',
          needsApproval: true,
          spec: { name: 'Archery', focus: '', notes: '' },
        },
      })
      .returning();
    const extra =
      env.TEACHER_DAILY_BUDGET_USD - (await teacherSpentUsd(db, day));
    await spendTeacher(db, day, extra);
    try {
      await buildTeacherFor(db, row?.id ?? '');
    } finally {
      await spendTeacher(db, day, -extra);
    }
    expect(await requestRow(row?.id ?? '')).toMatchObject({
      status: 'live',
      teacherSlug: 'archery',
    });
  });

  it('never builds over a teacher an admin fixed and turned on', async () => {
    const db = await getDb();
    const userId = await learner();
    answerOnce('lesson', 'Some **bold** text.');
    await submitNew(userId, 'Fencing');
    const [row] = await listMyTeacherRequests(db, userId);
    expect(row).toMatchObject({ status: 'failed', teacherSlug: 'fencing' });

    // The admin fixes it in the Agents tab and turns it on.
    const { user: admin } = await makeUser(db, 'fixer@example.com', 'admin');
    const record = (await listTeacherRecords(db)).find(
      (one) => one.slug === 'fencing',
    );
    const fixed = {
      ...MUSIC_LIKE,
      name: 'Fencing',
      focus: 'Fixed by an admin',
    };
    await updateTeacher(db, record?.id ?? '', fixed, 'active', admin.id);

    // Approved again later, with a build that would fail: nothing changes.
    answerOnce('lesson', 'Some **bold** text.');
    expect(
      await decideTeacherRequest(db, admin.id, row?.id ?? '', 'approve'),
    ).toEqual({ ok: true, status: 'building' });
    const [after] = await listMyTeacherRequests(db, userId);
    expect(after).toMatchObject({ status: 'live', teacherSlug: 'fencing' });
    expect(await findActiveTeacher(db, 'fencing')).toMatchObject({
      focus: 'Fixed by an admin',
      version: 2,
    });
    const slugs = (await listTeacherRecords(db)).map((one) => one.slug);
    expect(slugs.filter((slug) => slug.startsWith('fencing'))).toEqual([
      'fencing',
    ]);
  });

  it("stops a build when the day's budget was spent after the review", async () => {
    const db = await getDb();
    const day = utcDay();
    const userId = await learner();
    const [row] = await db
      .insert(teacherRequests)
      .values({
        userId,
        type: 'Rowing',
        details: '',
        status: 'building',
        decidedByKind: 'ai',
        review: {
          decision: 'new',
          needsApproval: false,
          spec: { name: 'Rowing', focus: '', notes: '' },
        },
      })
      .returning();
    const extra =
      env.TEACHER_DAILY_BUDGET_USD - (await teacherSpentUsd(db, day));
    await spendTeacher(db, day, extra);
    try {
      await buildTeacherFor(db, row?.id ?? '');
    } finally {
      await spendTeacher(db, day, -extra);
    }
    expect(await requestRow(row?.id ?? '')).toMatchObject({
      status: 'failed',
      costMicroUsd: 0,
    });
    expect((await requestRow(row?.id ?? ''))?.error).toContain(
      'teacher budget',
    );
    expect(await findActiveTeacher(db, 'rowing')).toBeUndefined();
  });

  it('asks a person when the review gives no JSON, or names a teacher the site lacks', async () => {
    const db = await getDb();
    for (const [answer, reason] of [
      ['not json', 'The review gave no clear answer.'],
      [
        JSON.stringify({
          decision: 'existing',
          existing: 'general',
          needs_approval: false,
          approval_reason: '',
          name: '',
          focus: '',
          notes: '',
        }),
        'The review named a teacher the site does not have (general).',
      ],
    ] as const) {
      const userId = await learner();
      answerOnce('teacher_review', answer);
      const result = await submitTeacherRequest(db, userId, {
        type: 'Chess',
        details: '',
      });
      expect(result).toMatchObject({ ok: true, status: 'needs_approval' });
      const [row] = await listMyTeacherRequests(db, userId);
      expect(row).toMatchObject({
        status: 'needs_approval',
        teacherSlug: null,
      });
      const [record] = (await listTeacherRequests(db)).filter(
        (request) => request.id === row?.id,
      );
      expect(record?.review).toMatchObject({ decision: 'unclear', reason });
    }
  });

  it('waits for an admin once the site has built all the teachers it may today', async () => {
    const db = await getDb();
    const day = utcDay();
    await addTo(db, 'teacher-builds', day, env.TEACHER_BUILDS_PER_DAY);
    const userId = await learner();
    expect(
      await submitTeacherRequest(db, userId, { type: 'Quilting', details: '' }),
    ).toMatchObject({ ok: true, status: 'needs_approval' });
    expect(await findActiveTeacher(db, 'quilting')).toBeUndefined();
    const [row] = await listMyTeacherRequests(db, userId);
    const [record] = (await listTeacherRequests(db)).filter(
      (request) => request.id === row?.id,
    );
    expect(record?.review?.reason).toBe(
      'The site has built all the new teachers it may today.',
    );
    // The refused build took its count back.
    expect(await peek(db, 'teacher-builds', day)).toBe(
      env.TEACHER_BUILDS_PER_DAY,
    );
  });

  it('refuses an approval once the site has built all the teachers it may today', async () => {
    const db = await getDb();
    const day = utcDay();
    const key = 'teacher-builds';
    const userId = await learner();
    // A delicate subject: it waits for an admin.
    await submitTeacherRequest(db, userId, { type: 'Investing', details: '' });
    const [row] = await listMyTeacherRequests(db, userId);
    const { user: admin } = await makeUser(db, 'knit@example.com', 'admin');
    let added = 0;
    while ((await increment(db, key, day)) < env.TEACHER_BUILDS_PER_DAY) {
      added += 1;
    }
    added += 1;
    try {
      expect(
        await decideTeacherRequest(db, admin.id, row?.id ?? '', 'approve'),
      ).toEqual({ ok: false, reason: 'build_cap' });
      expect((await requestRow(row?.id ?? ''))?.status).toBe('needs_approval');
      // The refused approval took its count back.
      expect(await peek(db, key, day)).toBe(env.TEACHER_BUILDS_PER_DAY);
    } finally {
      for (let i = 0; i < added; i += 1) {
        await decrement(db, key, day);
      }
    }
  });

  it('does not count a request against the learner when the teacher budget is spent', async () => {
    const db = await getDb();
    const day = utcDay();
    const userId = await learner();
    const extra =
      env.TEACHER_DAILY_BUDGET_USD - (await teacherSpentUsd(db, day));
    await spendTeacher(db, day, extra);
    try {
      expect(
        await submitTeacherRequest(db, userId, { type: 'Poetry', details: '' }),
      ).toMatchObject({ ok: false, reason: 'budget' });
    } finally {
      await spendTeacher(db, day, -extra);
    }
    expect(await peek(db, `teacher-requests:${userId}`, day)).toBe(0);
  });

  it('holds the budget and checks it in one step: a review that would go over it is not made', async () => {
    const db = await getDb();
    const day = utcDay();
    const userId = await learner();
    // Just under the budget: the quick check passes, the review's hold
    // does not fit.
    const extra =
      env.TEACHER_DAILY_BUDGET_USD -
      0.000001 -
      (await teacherSpentUsd(db, day));
    await spendTeacher(db, day, extra);
    try {
      expect(
        await submitTeacherRequest(db, userId, {
          type: 'Origami',
          details: '',
        }),
      ).toMatchObject({ ok: false, reason: 'budget' });
      expect(await teacherSpentUsd(db, day)).toBeCloseTo(
        env.TEACHER_DAILY_BUDGET_USD - 0.000001,
        6,
      );
    } finally {
      await spendTeacher(db, day, -extra);
    }
    expect(await listMyTeacherRequests(db, userId)).toEqual([]);
    expect(await peek(db, `teacher-requests:${userId}`, day)).toBe(0);
  });

  it('does not leave a request in reviewing when saving the review fails', async () => {
    const db = await getDb();
    const userId = await learner();
    // The review writes its cost twice (the hold, then the real cost);
    // the third write, the review's outcome, fails.
    const realUpdate = db.update.bind(db);
    let writes = 0;
    const spy = jest.spyOn(db, 'update').mockImplementation((table) => {
      writes += 1;
      if (writes === 3) {
        throw new Error('database gone');
      }
      return realUpdate(table);
    });
    try {
      await expect(
        submitTeacherRequest(db, userId, { type: 'Origami', details: '' }),
      ).rejects.toThrow('database gone');
    } finally {
      spy.mockRestore();
    }
    const [row] = await listMyTeacherRequests(db, userId);
    expect(row?.status).toBe('failed');
  });

  it("refuses a request, and an approval, when the day's budget is spent", async () => {
    const db = await getDb();
    const day = utcDay();
    const userId = await learner();
    await submitTeacherRequest(db, userId, { type: 'Investing', details: '' });
    const [waiting] = await listMyTeacherRequests(db, userId);
    expect(waiting?.status).toBe('needs_approval');
    const { user: admin } = await makeUser(db, 'boss3@example.com', 'admin');

    const extra =
      env.TEACHER_DAILY_BUDGET_USD * 10 - (await teacherSpentUsd(db, day));
    await spendTeacher(db, day, extra);
    try {
      expect(
        await submitTeacherRequest(db, await learner(), {
          type: 'Poetry',
          details: '',
        }),
      ).toMatchObject({ ok: false, reason: 'budget' });
      expect(
        await decideTeacherRequest(db, admin.id, waiting?.id ?? '', 'approve'),
      ).toEqual({ ok: false, reason: 'budget' });
    } finally {
      await spendTeacher(db, day, -extra);
    }
  });

  it('lets an admin build again a request a restart left in building', async () => {
    const db = await getDb();
    const userId = await learner();
    const { user: admin } = await makeUser(db, 'boss4@example.com', 'admin');
    const insert = (minutesAgo: number) =>
      db
        .insert(teacherRequests)
        .values({
          userId,
          type: 'Sailing',
          details: '',
          status: 'building',
          review: {
            decision: 'new',
            needsApproval: false,
            spec: { name: 'Sailing', focus: '', notes: '' },
          },
          updatedAt: new Date(Date.now() - minutesAgo * 60 * 1000),
        })
        .returning();

    const [recent] = await insert(1);
    expect(
      await decideTeacherRequest(db, admin.id, recent?.id ?? '', 'approve'),
    ).toEqual({ ok: false, reason: 'already_decided' });
    const [listedRecent] = (await listTeacherRequests(db)).filter(
      (request) => request.id === recent?.id,
    );
    expect(listedRecent?.stuck).toBe(false);

    const [stuck] = await insert(20);
    const [listedStuck] = (await listTeacherRequests(db)).filter(
      (request) => request.id === stuck?.id,
    );
    expect(listedStuck?.stuck).toBe(true);
    expect(
      await decideTeacherRequest(db, admin.id, stuck?.id ?? '', 'approve'),
    ).toEqual({ ok: true, status: 'building' });
    expect(await requestRow(stuck?.id ?? '')).toMatchObject({
      status: 'live',
      teacherSlug: 'sailing',
      decidedByKind: 'admin',
    });
  });
});

describe('the test lesson check', () => {
  const plain =
    'A seed is a baby plant. It sleeps in the soil. Water wakes it up. Then a root grows down.';

  it('passes a plain lesson', () => {
    expect(lessonProblem(plain)).toBeNull();
  });

  it.each([
    ['', 'The test lesson was empty.'],
    ['word '.repeat(400), 'The test lesson had 400 words'],
    ['- one\n- two', 'The test lesson used Markdown.'],
    ['# A title\nText.', 'The test lesson used Markdown.'],
    ['Some **bold** text.', 'The test lesson used Markdown.'],
    [
      `${'long '.repeat(40)}sentence.`,
      "The test lesson's sentences were too long",
    ],
    [`${plain} Claude wrote this.`, 'The test lesson named the AI model.'],
  ])('finds the problem in %j', (text, problem) => {
    expect(lessonProblem(text)).toContain(problem);
  });
});
