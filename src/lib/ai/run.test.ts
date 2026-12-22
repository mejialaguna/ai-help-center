/** @jest-environment node */
import { articles } from '@/content/articles';

import { builtInTeacher } from './built-in-teachers';
import { createMockProvider } from './mock-provider';
import { ABSTAIN_SENTENCE } from './prompts';
import { runAi } from './run';

import type { AiProvider, AiTask, ProviderResult } from './types';

const article = articles[0];
if (!article) {
  throw new Error('Test needs at least one article');
}
const summaryTask: AiTask = { kind: 'summary', article };

const usage = {
  inputTokens: 1000,
  outputTokens: 100,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
};

function fakeProvider(
  run: AiProvider['run'],
  name: AiProvider['name'] = 'anthropic',
): AiProvider & { run: jest.Mock } {
  return { name, run: jest.fn(run) };
}

function result(overrides: Partial<ProviderResult> = {}): ProviderResult {
  return {
    text: 'A summary.',
    citations: [],
    usage,
    model: 'claude-opus-5-5',
    status: 'ok',
    ...overrides,
  };
}

const mock = createMockProvider({ chunkDelayMs: 0 });

describe('runAi', () => {
  it('streams text and prices the call from token usage', async () => {
    const provider = fakeProvider(async (_task, { onText }) => {
      onText('A summary.');
      return result();
    });
    const chunks: string[] = [];

    const outcome = await runAi(summaryTask, {
      provider,
      useCache: false,
      onText: (delta) => chunks.push(delta),
    });

    expect(chunks.join('')).toBe('A summary.');
    // 1000 input at $4/M + 100 output at $20/M.
    expect(outcome.costUsd).toBeCloseTo(0.006);
    expect(outcome).toMatchObject({
      provider: 'anthropic',
      cached: false,
      degraded: false,
      answered: true,
    });
    expect(outcome.ttftMs).not.toBeNull();
  });

  it('serves a repeat request from the cache with no second call', async () => {
    const provider = fakeProvider(async () => result({ text: 'Cached text.' }));
    const task: AiTask = { kind: 'ask', article, question: 'Cache me once?' };

    await runAi(task, { provider });
    const second = await runAi(
      // Same question with different case and spacing.
      { ...task, question: '  cache me   ONCE? ' },
      { provider },
    );

    expect(provider.run).toHaveBeenCalledTimes(1);
    expect(second).toMatchObject({
      text: 'Cached text.',
      cached: true,
      costUsd: 0,
    });
  });

  it('passes the model to the provider and keeps each model in its own cache entry', async () => {
    const provider = fakeProvider(async () => result());
    const task: AiTask = { kind: 'ask', article, question: 'Two models?' };

    await runAi(task, { provider, model: 'claude-haiku-5-5' });
    await runAi(task, { provider, model: 'claude-opus-5-5' });

    expect(provider.run).toHaveBeenCalledTimes(2);
    expect(provider.run.mock.calls[0]?.[1]).toMatchObject({
      model: 'claude-haiku-5-5',
    });
    expect(provider.run.mock.calls[1]?.[1]).toMatchObject({
      model: 'claude-opus-5-5',
    });
  });

  it('does not cache a declined answer', async () => {
    const provider = fakeProvider(async () =>
      result({ text: '', status: 'refused' }),
    );
    const task: AiTask = { kind: 'ask', article, question: 'Decline this?' };

    const first = await runAi(task, { provider });
    await runAi(task, { provider });

    expect(first.answered).toBe(false);
    expect(provider.run).toHaveBeenCalledTimes(2);
  });

  it('falls back to article quotes when the model call fails', async () => {
    const provider = fakeProvider(async () => {
      throw new Error('API down');
    });

    const outcome = await runAi(summaryTask, {
      provider,
      fallback: mock,
      useCache: false,
    });

    expect(outcome).toMatchObject({ provider: 'mock', degraded: true });
    expect(article.paragraphs.join(' ')).toContain(
      outcome.citations[0]?.citedText,
    );
  });

  it('does not fall back after the reader has seen partial text', async () => {
    const provider = fakeProvider(async (_task, { onText }) => {
      onText('Half an ans');
      throw new Error('Connection lost');
    });

    await expect(
      runAi(summaryTask, { provider, fallback: mock, useCache: false }),
    ).rejects.toThrow('Connection lost');
  });

  it('throws when there is no fallback, so evals see the failure', async () => {
    const provider = fakeProvider(async () => {
      throw new Error('API down');
    });

    await expect(
      runAi(summaryTask, { provider, useCache: false }),
    ).rejects.toThrow('API down');
  });

  it('marks "does not say" as not answered', async () => {
    const provider = fakeProvider(async () =>
      result({ text: ABSTAIN_SENTENCE }),
    );

    const outcome = await runAi(summaryTask, { provider, useCache: false });

    expect(outcome.answered).toBe(false);
  });

  it('keeps teachers apart in the lesson cache, but not letter case or spacing', async () => {
    const provider = fakeProvider(async () => result());
    const lesson = {
      kind: 'lesson',
      teacher: builtInTeacher('general'),
      subject: 'Neutron  Stars',
    } as const;
    await runAi(lesson, { provider });
    await runAi(
      { ...lesson, teacher: builtInTeacher('science') },
      { provider },
    );
    expect(provider.run).toHaveBeenCalledTimes(2);
    // An edited teacher (a new version) writes the lesson again.
    await runAi(
      { ...lesson, teacher: { ...builtInTeacher('science'), version: 2 } },
      { provider },
    );
    expect(provider.run).toHaveBeenCalledTimes(3);
    // Same words, other case and spacing: served from the cache.
    const again = await runAi(
      { ...lesson, subject: '  neutron   STARS ' },
      { provider },
    );
    expect(provider.run).toHaveBeenCalledTimes(3);
    expect(again.cached).toBe(true);
  });

  it('caches a lesson by subject, and never a follow-up', async () => {
    const provider = fakeProvider(async () => result({ text: 'A lesson.' }));
    const lesson: AiTask = {
      kind: 'lesson',
      subject: 'Black holes',
    };
    const followup: AiTask = {
      kind: 'followup',
      subject: 'Black holes',
      lesson: 'A lesson.',
      history: [],
      question: 'Can light get out?',
    };

    await runAi(lesson, { provider });
    const repeat = await runAi(lesson, { provider });
    await runAi({ ...lesson, subject: 'White dwarfs' }, { provider });
    await runAi(followup, { provider });
    const followupAgain = await runAi(followup, { provider });

    expect(repeat.cached).toBe(true);
    expect(followupAgain.cached).toBe(false);
    // First lesson, the lesson on another subject, and both follow-ups.
    expect(provider.run).toHaveBeenCalledTimes(4);
  });

  it('never caches a long pasted subject or question', async () => {
    const provider = fakeProvider(async () => ({
      text: 'An answer.',
      citations: [],
      usage,
      model: 'claude-opus-5-5',
      status: 'ok',
    }));
    const long = 'long '.repeat(300);
    const tasks: AiTask[] = [
      {
        kind: 'lesson',
        subject: long,
        teacher: builtInTeacher('general'),
      },
      { kind: 'ask', article, question: long },
    ];
    for (const task of tasks) {
      await runAi(task, { provider });
      expect((await runAi(task, { provider })).cached).toBe(false);
    }
    expect(provider.run).toHaveBeenCalledTimes(4);
  });

  it('never caches a lesson on an attached file, or an image read: each is one person’s file', async () => {
    const provider = fakeProvider(async () => result({ text: 'A lesson.' }));
    const lesson: AiTask = {
      kind: 'lesson',
      subject: 'My homework',
      material: 'Question 3: what is 7 times 8?',
    };
    const image: AiTask = {
      kind: 'read_image',
      image: { type: 'image/png', data: 'iVBORw0KGgo=' },
    };

    await runAi(lesson, { provider });
    const again = await runAi(lesson, { provider });
    await runAi(image, { provider });
    const imageAgain = await runAi(image, { provider });

    expect(again.cached).toBe(false);
    expect(imageAgain.cached).toBe(false);
    expect(provider.run).toHaveBeenCalledTimes(4);
  });
});
