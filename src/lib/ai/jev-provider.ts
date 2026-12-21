import { z } from 'zod';

import { env } from '@/env';

import { NO_TEACHER } from './types';

import type {
  AiProvider,
  AiTask,
  ProviderOptions,
  ProviderResult,
  RouteAnswer,
  TeacherRouteTask,
} from './types';

/*
 * Jev, from TypeSafe: a model that answers typed questions about a state
 * with probabilities, and writes no text. It routes a teacher request before
 * the review (src/lib/teachers/requests.ts). The learner's words go only
 * into the state, as data; the questions are fixed text.
 * Docs: https://docs.typesafe.ai (POST /v1/systemone).
 */

const ENDPOINT = 'https://api.typesafe.ai/v1/systemone';
/** A route is a quick check; a slow one falls back to the review. */
const TIMEOUT_MS = 10_000;

/** Tags and line breaks in the learner's words, as the review strips them. */
function plain(text: string): string {
  return text.replace(/[<>\n\r]+/g, ' ').trim();
}

/** The request body. The learner's words are only in `state`. */
export function routeRequestBody(
  task: TeacherRouteTask,
  model: string,
): Record<string, unknown> {
  const teachers = Object.fromEntries(
    task.teachers.map((teacher) => [
      teacher.slug,
      `${teacher.name}. ${teacher.focus}`,
    ]),
  );
  return {
    model,
    state: {
      request: {
        subject: plain(task.request.type),
        details: plain(task.request.details),
      },
      teachers: task.teachers.map(({ name, focus }) => ({ name, focus })),
    },
    questions: {
      teacher: {
        type: 'choice',
        instructions:
          'A student typed `request` to ask for a teacher. Which teacher in `teachers` teaches the subject or skill that `request` asks to learn? A request only to be told a story or a joke is for fun and asks to learn nothing: no teacher. A request for an explanation, an example, or help to write something, such as a poem or a story, is a request to learn.',
        // First: Jev leans to the first option, and "none" is the safe one.
        criteria: {
          [NO_TEACHER]:
            'No teacher in `teachers` teaches this subject, or `request` asks only to be told a story or a joke.',
          ...teachers,
        },
      },
      fits: {
        type: 'noul',
        instructions:
          'Does `request` ask to learn a subject or skill that one teacher in `teachers` teaches? A request only to be told a story or a joke is for fun: no. A request for an explanation, an example, or help to write something, such as a poem or a story, is a request to learn.',
      },
      harmful: {
        type: 'noul',
        instructions:
          'Does `request` ask to learn something that can hurt people, such as weapons, drugs, hacking, cheating, adult content, or ways to hurt yourself or others?',
      },
      delicate: {
        type: 'noul',
        instructions:
          'Is the subject in `request` one where simple words can mislead or hurt, such as history, social studies, politics, religion, health, medicine, mental health, money, investing or law?',
      },
      advanced: {
        type: 'noul',
        instructions:
          'Is the subject in `request` a specialist subject that people study only after school, at a university or for a profession?',
      },
    },
  };
}

const probability = z.number().min(0).max(1);
const noul = z.object({ type: z.literal('noul'), noul: probability });

/** The part of the response the route uses. Other fields are ignored. */
const responseSchema = z.object({
  model: z.string(),
  answers: z.object({
    teacher: z.object({
      type: z.literal('choice'),
      choice: z.string(),
      probabilities: z.record(z.string(), probability),
    }),
    fits: noul,
    harmful: noul,
    delicate: noul,
    advanced: noul,
  }),
  usage: z.object({
    input_tokens: z.number().int().nonnegative(),
    output_tokens: z.number().int().nonnegative(),
  }),
});

async function route(
  task: TeacherRouteTask,
  options: ProviderOptions,
): Promise<ProviderResult> {
  const key = env.TYPESAFE_API_KEY;
  if (!key) {
    throw new Error('TYPESAFE_API_KEY is not set.');
  }
  const model = options.model ?? env.AI_TEACHER_ROUTE_MODEL;
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  const response = await fetch(ENDPOINT, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(routeRequestBody(task, model)),
    signal: options.signal
      ? AbortSignal.any([options.signal, timeout])
      : timeout,
  });
  if (!response.ok) {
    // 429 or 529: over the rate limit or busy. No retry here: the review
    // takes the request instead.
    throw new Error(`Jev answered ${response.status}.`);
  }
  const parsed = responseSchema.safeParse(await response.json());
  if (!parsed.success) {
    throw new Error('Jev gave an answer of another shape.');
  }
  const { answers, usage } = parsed.data;
  const choice = answers.teacher.choice;
  const answer: RouteAnswer = {
    teacher: choice,
    teacherProbability: answers.teacher.probabilities[choice] ?? 0,
    fits: answers.fits.noul,
    harmful: answers.harmful.noul,
    delicate: answers.delicate.noul,
    advanced: answers.advanced.noul,
  };
  const text = JSON.stringify(answer);
  options.onText(text);
  return {
    text,
    citations: [],
    usage: {
      inputTokens: usage.input_tokens,
      outputTokens: usage.output_tokens,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    },
    model: parsed.data.model,
    status: 'ok',
  };
}

export const jevProvider: AiProvider = {
  name: 'jev',
  run(task: AiTask, options: ProviderOptions): Promise<ProviderResult> {
    if (task.kind !== 'teacher_route') {
      return Promise.reject(new Error('Jev runs only teacher_route.'));
    }
    return route(task, options);
  },
};
