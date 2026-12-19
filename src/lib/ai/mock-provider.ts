import { ABSTAIN_SENTENCE, LEVELS } from './prompts';
import { OTHER_SUBJECT_REPLY, suggestTeacher } from './teachers';
import { isLessonTask } from './types';

import type { Quiz } from './quiz';
import type {
  AiProvider,
  AiTask,
  ArticleTask,
  Citation,
  LessonTask,
  ProviderOptions,
  ProviderResult,
} from './types';

/**
 * An extractive stand-in for the model. It quotes article sentences and
 * never writes new text.
 *
 * It has three jobs: the demo runs with no API key, tests and CI cost
 * nothing, and it is the fallback when the model call fails. It is also the
 * baseline in the evals: the model must beat simple sentence matching.
 */

const STOP_WORDS = new Set(
  'a an and are as at be by did do does for from had has have how in is it its many much of on or that the their there this to was were what when where which who why will with'.split(
    ' ',
  ),
);

interface Sentence {
  text: string;
  paragraph: number;
}

function sentences(task: ArticleTask): Sentence[] {
  return task.article.paragraphs.flatMap((paragraph, index) =>
    paragraph
      .split(/(?<=[.!?])\s+(?=[A-Z])/)
      .map((text) => ({ text: text.trim(), paragraph: index })),
  );
}

function words(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter(
    (word) => !STOP_WORDS.has(word),
  );
}

function summarize(task: ArticleTask): { text: string; citations: Citation[] } {
  // A help article opens with what the feature does, so the lead sentences
  // are a fair extractive summary.
  const picked = task.article.paragraphs.slice(0, 2).map((paragraph, index) => {
    const first = paragraph.split(/(?<=[.!?])\s+(?=[A-Z])/)[0] ?? paragraph;
    return { text: first.trim(), paragraph: index };
  });
  return {
    text: picked.map((s) => s.text).join(' '),
    citations: picked.map((s) => ({
      citedText: s.text,
      paragraph: s.paragraph,
    })),
  };
}

function answer(task: ArticleTask & { kind: 'ask' }): {
  text: string;
  citations: Citation[];
} {
  const queryWords = new Set(words(task.question));
  let best: Sentence | undefined;
  let bestScore = 0;
  for (const sentence of sentences(task)) {
    const sentenceWords = new Set(words(sentence.text));
    let score = 0;
    for (const word of queryWords) {
      if (sentenceWords.has(word)) {
        score += 1;
      }
    }
    if (score > bestScore) {
      best = sentence;
      bestScore = score;
    }
  }

  // Require two shared words and half of the question's words. Below that
  // the match is noise, and a wrong quote is worse than no answer.
  const enough = bestScore >= 2 && bestScore >= queryWords.size / 2;
  if (!best || !enough) {
    return { text: ABSTAIN_SENTENCE, citations: [] };
  }
  return {
    text: best.text,
    citations: [{ citedText: best.text, paragraph: best.paragraph }],
  };
}

/** A follow-up that asks for a quiz. The model decides; demo mode guesses. */
export function asksForQuiz(question: string): boolean {
  return /\b(quiz|test me|test my)\b/i.test(question);
}

/**
 * The demo quiz. No AI wrote it, so it asks about demo mode itself and
 * shows how a quiz works.
 */
export const DEMO_QUIZ: Quiz = {
  questions: [
    {
      type: 'true_false',
      question: 'An AI wrote this quiz.',
      choices: ['True', 'False'],
      answer: 1,
      why: 'This is demo mode. The AI is off, so the site shows this sample quiz.',
    },
    {
      type: 'multiple_choice',
      question: 'With the AI on, what is a quiz about?',
      choices: ['Your lesson', 'The weather', 'Nothing'],
      answer: 0,
      why: 'With the AI on, the questions come from your lesson and your chat.',
    },
  ],
};

/**
 * A lesson has no document to quote, so demo mode says what the AI would do.
 * It repeats the subject so the page still reads as this learner's lesson.
 */
function teach(task: LessonTask): string {
  if (task.kind === 'followup') {
    if (asksForQuiz(task.question)) {
      return 'This is demo mode, so no AI wrote this quiz.';
    }
    // As the real teacher does: a subject teacher turns away a question
    // that clearly belongs to another subject teacher.
    const asked = suggestTeacher(task.question);
    if (
      task.teacher &&
      task.teacher !== 'general' &&
      asked !== 'general' &&
      asked !== task.teacher
    ) {
      return OTHER_SUBJECT_REPLY;
    }
    return 'This is demo mode, so no AI answered. Try again when the AI is on.';
  }
  return `This is demo mode, so no AI wrote this lesson. You chose the ${LEVELS[task.level].label} level. Try again when the AI is on.\n\n${task.subject.trim()}`;
}

function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      // One wait per word: without this, listeners pile up on the signal.
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export function createMockProvider(config: {
  /** Delay between words, so the demo shows streaming. Use 0 in tests. */
  chunkDelayMs: number;
}): AiProvider {
  return {
    name: 'mock',
    async run(task: AiTask, options: ProviderOptions): Promise<ProviderResult> {
      const { text, citations } = isLessonTask(task)
        ? { text: teach(task), citations: [] }
        : task.kind === 'summary'
          ? summarize(task)
          : answer(task);

      for (const chunk of text.match(/\S+\s*/g) ?? []) {
        // An 'abort' listener never fires on a signal that is already
        // aborted, so check before each wait.
        options.signal?.throwIfAborted();
        if (config.chunkDelayMs > 0) {
          await wait(config.chunkDelayMs, options.signal);
        }
        options.onText(chunk);
      }

      const quiz =
        task.kind === 'followup' && asksForQuiz(task.question)
          ? DEMO_QUIZ
          : undefined;

      return {
        text,
        citations,
        ...(quiz ? { quiz } : {}),
        usage: {
          inputTokens: 0,
          outputTokens: 0,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
        },
        model: 'mock',
        status: 'ok',
      };
    },
  };
}
