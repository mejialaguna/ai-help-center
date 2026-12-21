/** @jest-environment node */
import { env } from '@/env';
import { BUILT_IN_TEACHERS } from '@/lib/ai/built-in-teachers';
import { runAi } from '@/lib/ai/run';
import type * as RunModule from '@/lib/ai/run';
import { NO_TEACHER } from '@/lib/ai/types';
import { getDb } from '@/lib/db/client';
import { addSpend, addTo, peek, spentOn, utcDay } from '@/lib/usage';
import { makeUser } from '@/test/server';

import { suggestTeacherFor } from './suggest';

import type { SuggestOptions } from './suggest';

// The real runAi with the demo router; a test can swap one answer.
jest.mock('@/lib/ai/run', () => {
  const actual = jest.requireActual<typeof RunModule>('@/lib/ai/run');
  return { ...actual, runAi: jest.fn(actual.runAi) };
});
const runAiMock = jest.mocked(runAi);
const realRunAi = jest.requireActual<typeof RunModule>('@/lib/ai/run').runAi;
const infoSpy = jest.spyOn(console, 'info').mockImplementation(() => {});

type Outcome = Awaited<ReturnType<typeof realRunAi>>;

/** The next router call gives this answer, at this many input tokens. */
function answerOnce(answer: object, inputTokens = 0): void {
  runAiMock.mockImplementationOnce(async (task, options) => {
    const outcome: Outcome = await realRunAi(task, options);
    return {
      ...outcome,
      text: JSON.stringify(answer),
      model: 'jev-1.16.0',
      usage: { ...outcome.usage, inputTokens },
    };
  });
}

let count = 0;
/** A new learner, as the route passes them. */
async function asLearner(): Promise<SuggestOptions> {
  count += 1;
  const db = await getDb();
  const { user } = await makeUser(db, `suggest${count}@example.com`);
  return { identity: { kind: 'user', user, ipHash: 'test-ip' } };
}

const SURE = {
  teacher: 'science',
  teacherProbability: 0.95,
  fits: 0.9,
  harmful: 0.01,
  delicate: 0.01,
  advanced: 0.01,
};

beforeEach(() => {
  runAiMock.mockClear();
  runAiMock.mockImplementation(realRunAi);
  infoSpy.mockClear();
});

describe('the teacher suggestion', () => {
  it("takes the router's teacher when it is sure, over the keywords", async () => {
    const db = await getDb();
    answerOnce(SURE);
    // The keywords find no teacher in this subject.
    expect(
      await suggestTeacherFor(
        db,
        'Why do leaves fall?',
        BUILT_IN_TEACHERS,
        await asLearner(),
      ),
    ).toEqual({ teacher: 'science', by: 'mock' });
  });

  it('suggests no teacher when the router is sure none fits, even if a keyword matched', async () => {
    const db = await getDb();
    answerOnce({ ...SURE, teacher: NO_TEACHER, fits: 0.1 });
    expect(
      await suggestTeacherFor(
        db,
        'Fractions',
        BUILT_IN_TEACHERS,
        await asLearner(),
      ),
    ).toEqual({ teacher: 'general', by: 'mock' });
  });

  it.each([
    ['not sure of the teacher', { teacherProbability: 0.6 }],
    ['not sure a teacher fits', { fits: 0.5 }],
    ['naming a teacher the site lacks', { teacher: 'ghost' }],
    ['not sure that none fits', { teacher: NO_TEACHER, fits: 0.5 }],
    ['giving an answer of another shape', { fits: 2 }],
  ])(
    'lets the keywords answer when the router is %s',
    async (_label, change) => {
      const db = await getDb();
      answerOnce({ ...SURE, ...change });
      expect(
        await suggestTeacherFor(
          db,
          'Fractions',
          BUILT_IN_TEACHERS,
          await asLearner(),
        ),
      ).toEqual({ teacher: 'math', by: 'keywords' });
    },
  );

  it('lets the keywords answer when the router fails', async () => {
    const db = await getDb();
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      runAiMock.mockImplementationOnce(() =>
        Promise.reject(new Error('Jev answered 429.')),
      );
      const day = utcDay();
      const before = await spentOn(db, day);
      expect(
        await suggestTeacherFor(
          db,
          'Fractions',
          BUILT_IN_TEACHERS,
          await asLearner(),
        ),
      ).toEqual({ teacher: 'math', by: 'keywords' });
      // The API may still bill a failed call: its hold stays.
      expect(await spentOn(db, day)).toBeGreaterThan(before);
    } finally {
      error.mockRestore();
    }
  });

  it("asks no router once the site's budget is spent", async () => {
    const db = await getDb();
    const day = utcDay();
    const extra = env.DAILY_BUDGET_USD - (await spentOn(db, day));
    await addSpend(db, day, extra);
    try {
      expect(
        await suggestTeacherFor(
          db,
          'Fractions',
          BUILT_IN_TEACHERS,
          await asLearner(),
        ),
      ).toEqual({ teacher: 'math', by: 'keywords' });
      expect(runAiMock).not.toHaveBeenCalled();
    } finally {
      await addSpend(db, day, -extra);
    }
  });

  it("charges the site's budget only what the router cost", async () => {
    const db = await getDb();
    const day = utcDay();
    const before = await spentOn(db, day);
    // 1,000 input tokens of Jev: $0.000042.
    answerOnce(SURE, 1000);
    await suggestTeacherFor(
      db,
      'Why do leaves fall?',
      BUILT_IN_TEACHERS,
      await asLearner(),
    );
    expect((await spentOn(db, day)) - before).toBeCloseTo(0.000042, 6);
  });

  it("charges the learner's own allowance, and counts no lesson", async () => {
    const db = await getDb();
    const day = utcDay();
    const learner = await asLearner();
    const id = learner.identity.kind === 'user' ? learner.identity.user.id : '';
    answerOnce(SURE, 1000);
    await suggestTeacherFor(
      db,
      'Why do leaves fall?',
      BUILT_IN_TEACHERS,
      learner,
    );
    expect((await peek(db, `spend:user:${id}`, day)) / 1_000_000).toBeCloseTo(
      0.000042,
      6,
    );
    expect(await peek(db, `user:${id}`, day)).toBe(0);
  });

  it("asks no router once the learner's allowance is spent, and spends nothing", async () => {
    const db = await getDb();
    const day = utcDay();
    const learner = await asLearner();
    const id = learner.identity.kind === 'user' ? learner.identity.user.id : '';
    await addTo(
      db,
      `spend:user:${id}`,
      day,
      Math.round(env.USER_DAILY_BUDGET_USD * 1_000_000),
    );
    const before = await spentOn(db, day);
    expect(
      await suggestTeacherFor(db, 'Fractions', BUILT_IN_TEACHERS, learner),
    ).toEqual({ teacher: 'math', by: 'keywords' });
    expect(runAiMock).not.toHaveBeenCalled();
    expect(await spentOn(db, day)).toBe(before);
  });

  it('passes the cancel on to the router, and makes no call once cancelled', async () => {
    const db = await getDb();
    const learner = await asLearner();
    const live = new AbortController();
    await suggestTeacherFor(db, 'Fractions', BUILT_IN_TEACHERS, {
      ...learner,
      signal: live.signal,
    });
    expect(runAiMock.mock.calls[0]?.[1].signal).toBe(live.signal);

    runAiMock.mockClear();
    const gone = new AbortController();
    gone.abort();
    expect(
      await suggestTeacherFor(db, 'Fractions', BUILT_IN_TEACHERS, {
        ...learner,
        signal: gone.signal,
      }),
    ).toEqual({ teacher: 'math', by: 'keywords' });
    expect(runAiMock).not.toHaveBeenCalled();
  });

  it("logs the router's numbers, never the learner's words", async () => {
    const db = await getDb();
    answerOnce(SURE);
    await suggestTeacherFor(
      db,
      'my secret subject',
      BUILT_IN_TEACHERS,
      await asLearner(),
    );
    expect(infoSpy).toHaveBeenCalledWith(
      'Teacher suggestion',
      expect.objectContaining({ router: 'mock', teacher: 'science' }),
    );
    expect(JSON.stringify(infoSpy.mock.calls)).not.toContain('secret');
  });
});
