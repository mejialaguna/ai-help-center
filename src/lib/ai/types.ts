import type { Article } from '@/content/articles';

import type { Quiz } from './quiz';
import type { Teacher } from './teachers';

export type ProviderName = 'mock' | 'anthropic';

/** Tasks about one document. The answer comes only from the document. */
export type ArticleTask =
  | { kind: 'summary'; article: Article }
  | { kind: 'ask'; article: Article; question: string };

export const LESSON_LEVELS = ['kid', 'teen', 'adult'] as const;
export type LessonLevel = (typeof LESSON_LEVELS)[number];

/** An earlier message in a lesson chat, and its answer or quiz. */
export interface LessonExchange {
  question: string;
  answer: string;
  /** Set when the answer was a quiz. */
  quiz?: Quiz;
}

/**
 * Learn tasks. There is no document: the lesson comes from the model's own
 * knowledge, so it has no citations.
 */
export type LessonTask = { teacher?: Teacher } & (
  | { kind: 'lesson'; subject: string; level: LessonLevel }
  | {
      kind: 'followup';
      subject: string;
      level: LessonLevel;
      lesson: string;
      /** The whole lesson chat so far, oldest first. */
      history: LessonExchange[];
      question: string;
    }
);

export type AiTask = ArticleTask | LessonTask;

export function isLessonTask(task: AiTask): task is LessonTask {
  return task.kind === 'lesson' || task.kind === 'followup';
}

/** A quote from the article that supports part of the answer. */
export interface Citation {
  citedText: string;
  /** Index into `article.paragraphs`, or -1 when the quote was not found. */
  paragraph: number;
}

export interface AiUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

export type AiStatus = 'ok' | 'refused' | 'truncated';

/** What one provider call produced. */
export interface ProviderResult {
  text: string;
  citations: Citation[];
  usage: AiUsage;
  /** The model that served the request. A server-side fallback can change it. */
  model: string;
  status: AiStatus;
  /** A lesson follow-up the model answered with a quiz. */
  quiz?: Quiz;
}

export interface ProviderOptions {
  /** The model to ask. Unset: the provider's default (`AI_MODEL`). */
  model?: string;
  onText: (delta: string) => void;
  signal?: AbortSignal;
}

export interface AiProvider {
  name: ProviderName;
  run: (task: AiTask, options: ProviderOptions) => Promise<ProviderResult>;
}

/** What the app returns for one request, after cache and fallback. */
export interface AiOutcome extends ProviderResult {
  provider: ProviderName;
  /** False when the answer is "The article does not say." */
  answered: boolean;
  /** Served from the response cache. No model call was made. */
  cached: boolean;
  /** The model call failed and the extractive fallback answered. */
  degraded: boolean;
  /** Null when the model has no known price. */
  costUsd: number | null;
  ms: number;
  /** Time to first text. Null when no text was produced. */
  ttftMs: number | null;
}

/**
 * What a visitor or user has left today: a count of requests and a dollar
 * allowance. Null limit or budget: no cap (admins).
 */
export interface UsageInfo {
  kind: 'visitor' | 'user' | 'admin';
  limit: number | null;
  used: number;
  remaining: number | null;
  budgetUsd: number | null;
  spentUsd: number;
  budgetRemainingUsd: number | null;
  /** Set when a cap stops the next request: which one. */
  reached?: 'requests' | 'budget';
}

/** Why a request was refused before it ran. */
export type AiErrorCode =
  | 'cap_reached'
  | 'rate_limited'
  /** The lesson exists already: reload the page to show it. */
  | 'lesson_written'
  /** Another request is writing this lesson now. */
  | 'lesson_busy'
  /** The lesson has used all its questions. */
  | 'lesson_full'
  /** Another tab switched the teacher: the page is out of date. */
  | 'teacher_changed';

/** One line of the NDJSON stream from POST /api/ai. */
export type AiStreamEvent =
  | { type: 'text'; text: string }
  | {
      type: 'done';
      outcome: AiOutcome;
      usage?: UsageInfo;
      /** The site's daily AI budget is spent, so demo mode answered. */
      budgetReached?: boolean;
      /**
       * Another tab switched the lesson's teacher while this answer
       * streamed, so it was not saved. The page is out of date.
       */
      teacherChanged?: boolean;
    }
  | { type: 'error'; message: string; code?: AiErrorCode; usage?: UsageInfo };
