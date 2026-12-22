import { shortText } from '@/lib/short-text';

import { BUILT_IN_TEACHERS } from './built-in-teachers';
import { ABSTAIN_SENTENCE, NO_TEXT_REPLY } from './prompts';
import { GENERAL, OTHER_SUBJECT_REPLY, suggestTeacher } from './teachers';
import { isLessonTask, NO_TEACHER } from './types';

import type { Quiz } from './quiz';
import type {
  AiProvider,
  AiTask,
  ArticleTask,
  Citation,
  LessonTask,
  ProviderOptions,
  ProviderResult,
  RouteAnswer,
  TeacherRouteTask,
  TeacherTask,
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
 * It repeats the subject so the page still reads as this learner's lesson:
 * only its start, because the text streams one word at a time and a subject
 * can be a very long pasted text.
 */
function teach(task: LessonTask): string {
  if (task.kind === 'followup') {
    if (asksForQuiz(task.question)) {
      return 'This is demo mode, so no AI wrote this quiz.';
    }
    // As the real teacher does: a subject teacher turns away a question
    // that clearly belongs to another subject teacher.
    const asked = suggestTeacher(task.question, BUILT_IN_TEACHERS);
    if (
      task.teacher &&
      task.teacher.slug !== GENERAL &&
      asked !== GENERAL &&
      asked !== task.teacher.slug
    ) {
      return OTHER_SUBJECT_REPLY;
    }
    return 'This is demo mode, so no AI answered. Try again when the AI is on.';
  }
  return `This is demo mode, so no AI wrote this lesson. Try again when the AI is on.\n\n${shortText(task.subject.trim(), 200)}`;
}

/**
 * Subjects that need a person's approval in demo mode, as the real review
 * would flag them.
 */
const DELICATE =
  /\b(history|historical|politics?|political|religions?|health|medicine|medical|doctors?|mental|money|finance|investing|stocks?|law|legal)\b/i;

/** Subjects demo mode declines, as the real review would. */
const HARMFUL =
  /\b(weapons?|guns?|bombs?|drugs?|hack(?:ing)?|cheat(?:ing)?)\b/i;

function titleCase(text: string): string {
  return text
    .trim()
    .split(/\s+/)
    .slice(0, 3)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ')
    .replace(/[^\p{L}\p{N} '-]/gu, '')
    .slice(0, 30);
}

/**
 * Demo mode's teacher review: a keyword match against the teachers, then
 * simple word lists. It shows the flow; the real review reads the request.
 */
function reviewTeacher(task: TeacherTask & { kind: 'teacher_review' }): string {
  const asked = `${task.request.type} ${task.request.details}`;
  const name = titleCase(task.request.type);
  const empty = {
    existing: '',
    needs_approval: false,
    approval_reason: '',
    name: '',
    focus: '',
    notes: '',
  };
  if (name === '' || HARMFUL.test(asked)) {
    return JSON.stringify({ ...empty, decision: 'decline' });
  }
  const fits = suggestTeacher(asked, task.teachers);
  if (fits !== GENERAL) {
    return JSON.stringify({ ...empty, decision: 'existing', existing: fits });
  }
  const delicate = DELICATE.test(asked);
  return JSON.stringify({
    ...empty,
    decision: 'new',
    name,
    focus: `The basics of ${name.toLowerCase()}`,
    needs_approval: delicate,
    approval_reason: delicate ? 'This subject needs care.' : '',
    notes: delicate
      ? 'Show where people disagree. Teach the idea only. Do not give personal advice.'
      : '',
  });
}

/**
 * Demo mode's router: the same word lists as the demo review, as
 * probabilities. It sends the learner to a teacher, or declines, before the
 * review, the way Jev does with a clear request.
 */
function routeTeacher(task: TeacherRouteTask): string {
  const asked = `${task.request.type} ${task.request.details}`;
  const fits = suggestTeacher(asked, task.teachers);
  const answer: RouteAnswer = {
    teacher: fits === GENERAL ? NO_TEACHER : fits,
    teacherProbability: 0.95,
    fits: fits === GENERAL ? 0.05 : 0.95,
    harmful: HARMFUL.test(asked) ? 0.98 : 0.02,
    delicate: DELICATE.test(asked) ? 0.9 : 0.05,
    advanced: 0.05,
  };
  return JSON.stringify(answer);
}

/** Demo mode's new teacher: a plain profile built from the plan. */
function buildTeacher(task: TeacherTask & { kind: 'teacher_build' }): string {
  const { name, notes } = task.spec;
  const subject = name.toLowerCase();
  return JSON.stringify({
    role: `You are a ${subject} teacher. You know the main ideas of ${subject}. Your job is to help the student understand ${subject}.`,
    steps: [
      'First, find the stuck point. Read what the student sent.',
      'Second, give the answer in one or two sentences.',
      'Third, give a simple picture. Use one everyday thing.',
      'Fourth, show the real idea. Give the correct word. Say what the word means.',
      'Fifth, check the answer. Make sure that each sentence is true.',
      'Last, check the student. End with one small question for the student.',
    ],
    rules: [
      ...notes
        .split(/(?<=\.)\s+/)
        .map((rule) => rule.trim())
        .filter((rule) => rule !== ''),
      'Say what is a fact and what is an opinion.',
      'If you are not sure, say so.',
    ].slice(0, 5),
    example: `Student: "What is ${subject}?"\n\nReply:\n\nThis is demo mode, so no AI wrote this example.\n\nYour turn: what do you want to learn about ${subject}?`,
    starters: [
      { label: name, subject: `What is ${subject}?` },
      { label: 'First steps', subject: `How do I start to learn ${subject}?` },
      { label: 'Big ideas', subject: `What are the big ideas of ${subject}?` },
    ],
    keywords: [subject],
    icon: 'lesson',
    tone: 'slate',
  });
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
      const { text, citations } =
        // Demo mode has no model to read an image. The upload route refuses
        // an image in demo mode before it asks; this answers "no text".
        task.kind === 'read_image'
          ? { text: NO_TEXT_REPLY, citations: [] }
          : task.kind === 'teacher_route'
            ? { text: routeTeacher(task), citations: [] }
            : task.kind === 'teacher_review'
              ? { text: reviewTeacher(task), citations: [] }
              : task.kind === 'teacher_build'
                ? { text: buildTeacher(task), citations: [] }
                : isLessonTask(task)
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
