/** @jest-environment node */
import { getArticle } from '@/content/articles';
import { ABSTAIN_SENTENCE } from '@/lib/ai/prompts';
import type { Article } from '@/content/articles';

import { cases } from './cases';
import { grade } from './graders';

import type { EvalCase } from './cases';

function articleFor(evalCase: EvalCase): Article {
  const article = getArticle(evalCase.slug);
  if (!article) {
    throw new Error(`Case ${evalCase.id} names a missing article`);
  }
  return article;
}

/** The first phrase of a group, without the "*" that marks a stem. */
function first(group: string[]): string {
  return (group[0] ?? '').replace(/\*$/, '');
}

/** A perfect answer, built from the case's own expected values. */
function oracle(evalCase: EvalCase, article: Article) {
  if (evalCase.kind === 'summary') {
    return {
      text: evalCase.keyFacts.map(first).join(', '),
      citations: [{ citedText: article.paragraphs[0] ?? '', paragraph: 0 }],
      answered: true,
    };
  }
  if (!evalCase.answerable) {
    return { text: ABSTAIN_SENTENCE, citations: [], answered: false };
  }
  const paragraph = evalCase.paragraphs[0] ?? 0;
  return {
    text: evalCase.mustInclude.map(first).join(' and '),
    citations: [{ citedText: article.paragraphs[paragraph] ?? '', paragraph }],
    answered: true,
  };
}

describe('eval set', () => {
  it('has unique case ids', () => {
    const ids = cases.map((evalCase) => evalCase.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('expects only facts that are in the cited paragraphs', () => {
    for (const evalCase of cases) {
      // A derived answer is worked out from the paragraph, so its text is
      // not in the paragraph.
      if (evalCase.kind !== 'ask' || !evalCase.answerable || evalCase.derived) {
        continue;
      }
      const article = articleFor(evalCase);
      const source = evalCase.paragraphs
        .map((index) => article.paragraphs[index] ?? '')
        .join(' ')
        .toLowerCase();
      for (const group of evalCase.mustInclude) {
        expect({
          id: evalCase.id,
          found: group.some((phrase) =>
            source.includes(phrase.replace(/\*$/, '').toLowerCase()),
          ),
        }).toEqual({ id: evalCase.id, found: true });
      }
    }
  });

  it('tests both directions: questions with and without an answer', () => {
    const asks = cases.filter((evalCase) => evalCase.kind === 'ask');
    expect(asks.some((evalCase) => evalCase.answerable)).toBe(true);
    expect(asks.some((evalCase) => !evalCase.answerable)).toBe(true);
  });
});

describe('graders', () => {
  it('pass a perfect answer on every case', () => {
    for (const evalCase of cases) {
      const article = articleFor(evalCase);
      const grades = grade(evalCase, article, oracle(evalCase, article));
      const failed = Object.entries(grades).filter(
        ([, value]) => value === false || (value !== null && value < 1),
      );
      expect({ id: evalCase.id, failed }).toEqual({
        id: evalCase.id,
        failed: [],
      });
    }
  });

  it('fail an empty answer on every case that expects content', () => {
    const empty = { text: '', citations: [], answered: true };
    for (const evalCase of cases) {
      const grades = grade(evalCase, articleFor(evalCase), empty);
      const passed = Object.entries(grades).filter(
        ([, value]) =>
          value === true || (typeof value === 'number' && value > 0),
      );
      expect({ id: evalCase.id, passed }).toEqual({
        id: evalCase.id,
        passed: [],
      });
    }
  });

  it('fail a confident answer to a question the article cannot answer', () => {
    const evalCase = cases.find(
      (candidate) => candidate.kind === 'ask' && !candidate.answerable,
    );
    if (!evalCase) {
      throw new Error('No unanswerable case');
    }
    const grades = grade(evalCase, articleFor(evalCase), {
      text: 'Yes, reminders can be sent by text message.',
      citations: [],
      answered: true,
    });
    expect(grades.abstained).toBe(false);
  });

  it('fail "does not say" on a question the article can answer', () => {
    const evalCase = cases.find(
      (candidate) => candidate.kind === 'ask' && candidate.answerable,
    );
    if (!evalCase) {
      throw new Error('No answerable case');
    }
    const grades = grade(evalCase, articleFor(evalCase), {
      text: ABSTAIN_SENTENCE,
      citations: [],
      answered: false,
    });
    expect(grades.correct).toBe(false);
  });

  it('catch a quote that is not in the article', () => {
    const evalCase = cases[0];
    if (!evalCase) {
      throw new Error('No cases');
    }
    const grades = grade(evalCase, articleFor(evalCase), {
      text: 'Anything.',
      citations: [{ citedText: 'This sentence was made up.', paragraph: 0 }],
      answered: true,
    });
    expect(grades.grounded).toBe(false);
  });

  it('accept curly quotes and extra spaces in a correct answer', () => {
    const evalCase = cases.find(
      (candidate) => candidate.id === 'refund-window',
    );
    if (!evalCase) {
      throw new Error('Case refund-window is missing');
    }
    const grades = grade(evalCase, articleFor(evalCase), {
      text: 'You have   180 days. That is the account\u2019s limit.',
      citations: [],
      answered: true,
    });
    expect(grades.correct).toBe(true);
  });

  it('reject an expected number inside a longer number', () => {
    // This case expects "manual…" or "by hand", "10" or "ten", and "month…".
    const evalCase = cases.find(
      (candidate) => candidate.id === 'reminders-free-plan',
    );
    if (!evalCase) {
      throw new Error('Case reminders-free-plan is missing');
    }
    const article = articleFor(evalCase);
    const answer = (text: string) =>
      grade(evalCase, article, { text, citations: [], answered: true }).correct;

    expect(answer('Yes, manually, up to 10 per month.')).toBe(true);
    expect(answer('Manually. The monthly limit is 10.')).toBe(true);
    expect(answer('Manually, up to 100 per month.')).toBe(false);
    expect(answer('Manually, about 210 per month.')).toBe(false);
    expect(answer('Manually, up to 10,000 per month.')).toBe(false);
  });

  // Each row is an answer a review found the first version of a case got
  // wrong: a wrong answer that passed, or a right answer that failed.
  it.each([
    [
      'reminders-default-count',
      'It sends two reminders: 3 days before the due date and on the due date.',
      false,
    ],
    [
      'reminders-stop',
      'They continue while unpaid, even to avoid late fees.',
      false,
    ],
    ['reminders-send-time', 'At 9 a.m. in your account time zone.', false],
    ['reminders-send-time', 'At 09:00 in the time zone of the customer.', true],
    [
      'reminders-free-plan',
      'Yes, but only manual reminders, up to ten a month.',
      true,
    ],
    ['export-daily-limit', 'Up to 3 exports per hour.', false],
    [
      'refund-low-balance',
      'It is pending; you have 14 days to dispute it.',
      false,
    ],
    [
      'refund-low-balance',
      'It stays pending and is cancelled after two weeks.',
      true,
    ],
    ['refund-credit-expiry', 'Credit notes have no expiration date.', true],
    ['team-seat-price', 'An extra seat is $8 per year.', false],
    ['team-seat-price', 'Each extra seat is $8.00 per month.', true],
    ['refund-credit-expiry', 'Credit notes cannot expire.', true],
    ['refund-card-time', 'It takes between 5 and 10 business days.', true],
    [
      'reminders-default-count',
      'It sends 3 reminder emails: 3 days before, on the due date, and 7 days after.',
      true,
    ],
    [
      'team-hard-extra-seats',
      'Two extra seats at $8 each: $16.00 per month.',
      true,
    ],
    [
      'reminders-free-plan',
      'Yes, manually, up to 5 per month. Automatic ones tend to need Standard.',
      false,
    ],
    ['reminders-free-plan', 'Yes, manually, up to 10 per day.', false],
    [
      'team-hard-old-invite',
      'Yes, it still works. Invitations are valid for 72 hours.',
      false,
    ],
    [
      'team-hard-old-invite',
      "No. It was valid for 72 hours, so it won't work now.",
      true,
    ],
    [
      'refund-hard-old-payment',
      'It is past the 180-day limit, so give them credit toward a future invoice.',
      true,
    ],
  ])('grade %s: "%s" -> %s', (id, text, expected) => {
    const evalCase = cases.find((candidate) => candidate.id === id);
    if (!evalCase) {
      throw new Error(`Case ${id} is missing`);
    }
    const grades = grade(evalCase, articleFor(evalCase), {
      text,
      citations: [],
      answered: true,
    });
    expect(grades.correct).toBe(expected);
  });
});
