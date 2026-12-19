/** @jest-environment node */
import { getArticle } from '@/content/articles';

import { createMockProvider, DEMO_QUIZ } from './mock-provider';
import { ABSTAIN_SENTENCE, QUIZ_ME_MESSAGE } from './prompts';
import { parseQuiz } from './quiz';

import type { AiTask } from './types';

const article = getArticle('payment-reminders');
if (!article) {
  throw new Error('Test article is missing');
}

const provider = createMockProvider({ chunkDelayMs: 0 });

function ask(question: string): AiTask {
  return {
    kind: 'ask',
    article: article as NonNullable<typeof article>,
    question,
  };
}

describe('mock provider', () => {
  it('quotes the sentence that best matches the question', async () => {
    const result = await provider.run(ask('When do reminders stop?'), {
      onText: () => {},
    });

    expect(result.text).toBe(
      'Reminders stop as soon as an invoice is marked paid or void.',
    );
    expect(result.citations).toEqual([
      { citedText: result.text, paragraph: 2 },
    ]);
  });

  it('says the article does not say when only one word matches', async () => {
    // "reminders" is the only shared word. One word is too weak a match, and
    // a wrong quote is worse than no answer.
    const result = await provider.run(ask('Do reminders cost extra money?'), {
      onText: () => {},
    });

    expect(result.text).toBe(ABSTAIN_SENTENCE);
  });

  it('says the article does not say when nothing matches', async () => {
    const result = await provider.run(ask('What is the weather on Mars?'), {
      onText: () => {},
    });

    expect(result.text).toBe(ABSTAIN_SENTENCE);
    expect(result.citations).toEqual([]);
  });

  it('streams the same text it returns', async () => {
    const chunks: string[] = [];

    const result = await provider.run(
      { kind: 'summary', article },
      { onText: (delta) => chunks.push(delta) },
    );

    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.join('')).toBe(result.text);
  });

  it('stops when the request is cancelled', async () => {
    const slow = createMockProvider({ chunkDelayMs: 50 });
    const controller = new AbortController();
    const pending = slow.run(
      { kind: 'summary', article },
      { onText: () => controller.abort(), signal: controller.signal },
    );

    await expect(pending).rejects.toBeDefined();
  });

  it('says no AI wrote a lesson, and names the subject and level', async () => {
    const lesson = await provider.run(
      { kind: 'lesson', subject: '  Volcanoes ', level: 'teen' },
      { onText: () => {} },
    );
    const followup = await provider.run(
      {
        kind: 'followup',
        subject: 'Volcanoes',
        level: 'teen',
        lesson: lesson.text,
        history: [],
        question: 'Why do they erupt?',
      },
      { onText: () => {} },
    );

    expect(lesson.text).toContain('no AI wrote this lesson');
    expect(lesson.text).toContain('Teen level');
    expect(lesson.text).toContain('Volcanoes');
    expect(lesson.citations).toEqual([]);
    expect(followup.text).toContain('no AI answered');
    expect(followup).not.toHaveProperty('quiz');
  });

  it('answers a quiz request with the demo quiz, a valid quiz', async () => {
    const result = await provider.run(
      {
        kind: 'followup',
        subject: 'Volcanoes',
        level: 'teen',
        lesson: 'Hot rock.',
        history: [],
        question: QUIZ_ME_MESSAGE,
      },
      { onText: () => {} },
    );

    expect(result.quiz).toEqual(DEMO_QUIZ);
    expect(parseQuiz(DEMO_QUIZ)).toEqual(DEMO_QUIZ);
    expect(result.text).toContain('no AI wrote this quiz');
  });
});
