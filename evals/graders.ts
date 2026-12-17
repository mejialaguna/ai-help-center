import { articleText } from '@/content/articles';
import { SUMMARY_MAX_WORDS } from '@/lib/ai/prompts';
import type { Article } from '@/content/articles';
import type { AiOutcome } from '@/lib/ai/types';

import type { EvalCase } from './cases';

/**
 * Each grade checks one thing, so a low score says what broke. `null` means
 * the grade does not apply to this kind of case.
 *
 * All graders are plain code. They give the same grade for the same output,
 * and they cost nothing to run.
 */
export interface Grades {
  /** Answerable question: the answer has every expected fact. */
  correct: boolean | null;
  /** Answerable question: a citation points at a paragraph with the answer. */
  citationCorrect: boolean | null;
  /** Question the article cannot answer: the app said so. */
  abstained: boolean | null;
  /** Summary: share of key facts present, 0 to 1. */
  coverage: number | null;
  /** Summary: at or under the word limit. */
  withinLength: boolean | null;
  /** Every quoted source is real article text. Null when nothing is cited. */
  grounded: boolean | null;
}

type Output = Pick<AiOutcome, 'text' | 'citations' | 'answered'>;

function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * A phrase match on whole numbers and whole words.
 *
 * A number must not match inside a longer number: "12" must not pass on
 * "120", "2012", or "12,000". A money amount may end in ".00".
 *
 * A word must not match inside another word: "paid" must not pass on
 * "unpaid", and "ten" must not pass on "tend". A plural still matches:
 * "owner" passes on "owners".
 *
 * A phrase that ends with "*" is a stem. Its end is open, so "cancel*"
 * passes on "cancelled" and "month*" on "monthly".
 */
function includesPhrase(haystack: string, rawPhrase: string): boolean {
  const stem = rawPhrase.endsWith('*');
  const phrase = stem ? rawPhrase.slice(0, -1) : rawPhrase;
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  let before = '';
  if (/^\d/.test(phrase)) {
    before = '(?<![\\d.,])';
  } else if (/^[a-z]/.test(phrase)) {
    before = '(?<![a-z])';
  }

  let after = '';
  if (/\d$/.test(phrase)) {
    after = '(?:\\.00)?(?![\\d]|[.,]\\d)';
  } else if (/[a-z]$/.test(phrase) && !stem) {
    after = '(?:s|es)?(?![a-z])';
  }
  return new RegExp(`${before}${escaped}${after}`).test(haystack);
}

function hasAllGroups(text: string, groups: string[][]): boolean {
  const haystack = normalize(text);
  return groups.every((group) =>
    group.some((phrase) => includesPhrase(haystack, normalize(phrase))),
  );
}

function isGrounded(article: Article, output: Output): boolean | null {
  if (output.citations.length === 0) {
    return null;
  }
  const source = normalize(articleText(article));
  return output.citations.every((citation) =>
    source.includes(normalize(citation.citedText)),
  );
}

export function grade(
  evalCase: EvalCase,
  article: Article,
  output: Output,
): Grades {
  const grades: Grades = {
    correct: null,
    citationCorrect: null,
    abstained: null,
    coverage: null,
    withinLength: null,
    grounded: isGrounded(article, output),
  };

  if (evalCase.kind === 'summary') {
    const found = evalCase.keyFacts.filter((group) =>
      hasAllGroups(output.text, [group]),
    );
    grades.coverage = found.length / evalCase.keyFacts.length;
    const wordCount = output.text.trim().split(/\s+/).filter(Boolean).length;
    grades.withinLength = wordCount > 0 && wordCount <= SUMMARY_MAX_WORDS;
    return grades;
  }

  if (!evalCase.answerable) {
    grades.abstained = !output.answered;
    return grades;
  }

  grades.correct =
    output.answered && hasAllGroups(output.text, evalCase.mustInclude);
  grades.citationCorrect = output.citations.some((citation) =>
    evalCase.paragraphs.includes(citation.paragraph),
  );
  return grades;
}
