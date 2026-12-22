/** @jest-environment node */
import { env } from '@/env';
import { budgetCostUsd } from '@/lib/ai/cost';
import {
  NO_TEXT_REPLY,
  READ_IMAGE_PROMPT,
  READ_IMAGE_SYSTEM_PROMPT,
} from '@/lib/ai/prompts';
import type { AiProvider, AiTask, ProviderResult } from '@/lib/ai/types';
import { usageStatus } from '@/lib/caps';
import { getDb } from '@/lib/db/client';
import type { Identity } from '@/lib/identity';
import { addSpend, spentOn, utcDay } from '@/lib/usage';
import { makeUser } from '@/test/server';

import { IMAGE_HOLD_TOKENS, readImage } from './read-image';

const IMAGE = { type: 'image/png' as const, data: 'iVBORw0KGgo=' };
const USAGE = {
  inputTokens: 1_200,
  outputTokens: 300,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
};

/** A provider that answers once, and keeps the task it was given. */
function fakeProvider(answer: Partial<ProviderResult> | Error): AiProvider & {
  tasks: AiTask[];
} {
  const tasks: AiTask[] = [];
  return {
    name: 'anthropic',
    tasks,
    run(task) {
      tasks.push(task);
      if (answer instanceof Error) {
        return Promise.reject(answer);
      }
      return Promise.resolve({
        text: 'Invoice 42\n\nTotal due: $120',
        citations: [],
        usage: USAGE,
        model: env.AI_FILE_MODEL,
        status: 'ok',
        ...answer,
      });
    },
  };
}

let count = 0;
async function learner(): Promise<Identity> {
  count += 1;
  const { user } = await makeUser(await getDb(), `reader${count}@example.com`);
  return { kind: 'user', user, ipHash: `hash-${count}` };
}

describe('the image hold', () => {
  it('covers the largest image and both prompts', () => {
    // The most tokens one image can take on Claude 4.7 and later models.
    const largestImage = 4_784;
    const prompts = Math.ceil(
      (READ_IMAGE_SYSTEM_PROMPT.length + READ_IMAGE_PROMPT.length) / 3,
    );
    expect(IMAGE_HOLD_TOKENS).toBeGreaterThanOrEqual(largestImage + prompts);
  });
});

describe('readImage', () => {
  it('reads the text once, as one AI request, and charges the real cost', async () => {
    const db = await getDb();
    const identity = await learner();
    const day = utcDay();
    const siteBefore = await spentOn(db, day);
    const provider = fakeProvider({});

    const result = await readImage(db, identity, IMAGE, { provider });

    expect(result).toEqual({
      ok: true,
      text: 'Invoice 42\n\nTotal due: $120',
      truncated: false,
    });
    expect(provider.tasks).toEqual([{ kind: 'read_image', image: IMAGE }]);
    const real = budgetCostUsd(USAGE, env.AI_FILE_MODEL);
    const usage = await usageStatus(db, identity, day);
    expect(usage.used).toBe(1);
    expect(usage.spentUsd).toBeCloseTo(real, 6);
    expect((await spentOn(db, day)) - siteBefore).toBeCloseTo(real, 6);
  });

  it('gives an empty text for an image with nothing to read', async () => {
    const db = await getDb();
    const result = await readImage(db, await learner(), IMAGE, {
      provider: fakeProvider({ text: NO_TEXT_REPLY }),
    });
    expect(result).toEqual({ ok: true, text: '', truncated: false });
  });

  it('marks a reply cut at the output limit', async () => {
    const db = await getDb();
    const result = await readImage(db, await learner(), IMAGE, {
      provider: fakeProvider({ status: 'truncated' }),
    });
    expect(result).toMatchObject({ ok: true, truncated: true });
  });

  it('gives the person their hold back when the call fails, and the site keeps its own', async () => {
    const db = await getDb();
    const identity = await learner();
    const day = utcDay();
    const siteBefore = await spentOn(db, day);
    const logged = jest.spyOn(console, 'error').mockImplementation(() => {});

    const result = await readImage(db, identity, IMAGE, {
      provider: fakeProvider(new Error('overloaded')),
    });
    expect(logged).toHaveBeenCalledWith(
      'Reading an uploaded image failed',
      new Error('overloaded'),
    );
    logged.mockRestore();

    expect(result).toEqual({ ok: false, reason: 'failed' });
    expect((await usageStatus(db, identity, day)).spentUsd).toBe(0);
    expect(await spentOn(db, day)).toBeGreaterThan(siteBefore);
  });

  it('keeps the person’s hold when the reader cancels: the API may still bill it', async () => {
    const db = await getDb();
    const identity = await learner();
    const controller = new AbortController();
    controller.abort();

    const result = await readImage(db, identity, IMAGE, {
      provider: fakeProvider(new Error('aborted')),
      signal: controller.signal,
    });

    expect(result).toEqual({ ok: false, reason: 'failed' });
    expect(
      (await usageStatus(db, identity, utcDay())).spentUsd,
    ).toBeGreaterThan(0);
  });

  it('refuses a declined image and still charges the billed call', async () => {
    const db = await getDb();
    const identity = await learner();
    const result = await readImage(db, identity, IMAGE, {
      provider: fakeProvider({ status: 'refused', text: '' }),
    });
    expect(result).toEqual({ ok: false, reason: 'failed' });
    expect((await usageStatus(db, identity, utcDay())).spentUsd).toBeCloseTo(
      budgetCostUsd(USAGE, env.AI_FILE_MODEL),
      6,
    );
  });

  it('asks nothing in demo mode', async () => {
    const db = await getDb();
    expect(env.AI_PROVIDER).toBe('mock');
    expect(await readImage(db, await learner(), IMAGE)).toEqual({
      ok: false,
      reason: 'demo',
    });
  });

  it('asks nothing when the person has no requests left', async () => {
    const db = await getDb();
    const identity = await learner();
    const day = utcDay();
    // Spend the whole allowance first.
    const { chargePerson } = await import('@/lib/caps');
    await chargePerson(db, identity, day, env.USER_DAILY_BUDGET_USD);
    const provider = fakeProvider({});

    const result = await readImage(db, identity, IMAGE, { provider });

    expect(result).toMatchObject({ ok: false, reason: 'cap' });
    expect(provider.tasks).toEqual([]);
  });

  it('asks nothing when the site has spent its budget for today', async () => {
    const db = await getDb();
    const day = utcDay();
    const identity = await learner();
    const provider = fakeProvider({});
    const spent = await spentOn(db, day);
    await addSpend(db, day, env.DAILY_BUDGET_USD - spent);
    try {
      expect(await readImage(db, identity, IMAGE, { provider })).toEqual({
        ok: false,
        reason: 'budget',
      });
      expect(provider.tasks).toEqual([]);
    } finally {
      await addSpend(db, day, spent - env.DAILY_BUDGET_USD);
    }
  });
});
