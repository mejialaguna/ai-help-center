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

  it('says no AI wrote a lesson, and names the subject', async () => {
    const lesson = await provider.run(
      { kind: 'lesson', subject: '  Volcanoes ' },
      { onText: () => {} },
    );
    const followup = await provider.run(
      {
        kind: 'followup',
        subject: 'Volcanoes',
        lesson: lesson.text,
        history: [],
        question: 'Why do they erupt?',
      },
      { onText: () => {} },
    );

    expect(lesson.text).toContain('no AI wrote this lesson');
    expect(lesson.text).not.toMatch(/level/i);
    expect(lesson.text).toContain('Volcanoes');
    expect(lesson.citations).toEqual([]);
    expect(followup.text).toContain('no AI answered');
    expect(followup).not.toHaveProperty('quiz');
  });

  it('repeats only the start of a very long subject, which streams by the word', async () => {
    const lesson = await provider.run(
      { kind: 'lesson', subject: 'word '.repeat(100_000) },
      { onText: () => {} },
    );
    expect(lesson.text).toMatch(/^This is demo mode/);
    expect(lesson.text).toMatch(/word…$/);
    expect(lesson.text.length).toBeLessThan(400);
  });

  it('answers a quiz request with the demo quiz, a valid quiz', async () => {
    const result = await provider.run(
      {
        kind: 'followup',
        subject: 'Volcanoes',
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

describe('mock provider teacher requests', () => {
  const teachers = [
    { slug: 'math', name: 'Math', focus: 'Numbers', keywords: [] },
    { slug: 'music', name: 'Music', focus: 'Notes', keywords: ['piano'] },
  ];

  async function review(type: string): Promise<Record<string, unknown>> {
    const result = await provider.run(
      { kind: 'teacher_review', request: { type, details: '' }, teachers },
      { onText: () => {} },
    );
    return JSON.parse(result.text) as Record<string, unknown>;
  }

  it('reviews a request: a teacher that fits, a new one, one that needs a person, or no', async () => {
    expect(await review('Fractions')).toMatchObject({
      decision: 'existing',
      existing: 'math',
    });
    expect(await review('Piano lessons')).toMatchObject({
      decision: 'existing',
      existing: 'music',
    });
    expect(await review('cooking')).toMatchObject({
      decision: 'new',
      name: 'Cooking',
      needs_approval: false,
    });
    expect(await review('Health')).toMatchObject({
      decision: 'new',
      needs_approval: true,
    });
    expect(await review('weapons')).toMatchObject({ decision: 'decline' });
  });

  it('builds a plain teacher from the plan, with the notes as rules', async () => {
    const result = await provider.run(
      {
        kind: 'teacher_build',
        spec: { name: 'Music', focus: 'Notes', notes: 'Name notes one way.' },
        patterns: [],
      },
      { onText: () => {} },
    );
    expect(JSON.parse(result.text)).toMatchObject({
      rules: expect.arrayContaining(['Name notes one way.']) as unknown,
      keywords: ['music'],
      icon: 'lesson',
      tone: 'slate',
    });
  });
});
