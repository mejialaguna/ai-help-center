import { LESSON_MAX_SENTENCE_WORDS, LESSON_MAX_WORDS } from './prompts';

/*
 * The checks a new teacher's test lesson must pass before the teacher goes
 * live. They follow the eval grader for lessons (evals/graders.ts): plain
 * text, short sentences, the word limit, and no model name.
 */

/** A Markdown heading or list line. */
const MARKDOWN_LINE = /^\s*(?:#{1,6}\s|[-*\u2022]\s|\d+[.)]\s)/m;

/**
 * Names the site never shows (ADR-018). "Haiku" is left out: a poetry
 * lesson may teach the haiku.
 */
const MODEL_NAMES = /\b(claude|anthropic|opus|sonnet|fable)\b/i;

function wordsIn(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

/** Mean words per sentence. A sentence ends at . ! ? or a line break. */
export function meanSentenceWords(text: string): number {
  const sentences = text
    .split(/[.!?]+(?=\s|$)|\n+/)
    .map((sentence) => wordsIn(sentence))
    .filter((count) => count > 0);
  if (sentences.length === 0) {
    return 0;
  }
  return sentences.reduce((sum, count) => sum + count, 0) / sentences.length;
}

/** What is wrong with a lesson, in a few words, or null when it passes. */
export function lessonProblem(text: string): string | null {
  const words = wordsIn(text);
  if (words === 0) {
    return 'The test lesson was empty.';
  }
  if (words > LESSON_MAX_WORDS) {
    return `The test lesson had ${words} words (limit ${LESSON_MAX_WORDS}).`;
  }
  if (MARKDOWN_LINE.test(text) || text.includes('**')) {
    return 'The test lesson used Markdown.';
  }
  const mean = meanSentenceWords(text);
  if (mean > LESSON_MAX_SENTENCE_WORDS) {
    return `The test lesson's sentences were too long (${mean.toFixed(1)} words on average).`;
  }
  if (MODEL_NAMES.test(text)) {
    return 'The test lesson named the AI model.';
  }
  return null;
}
