import type { Article } from '@/content/articles';

import type { Quiz } from './quiz';
import type { TeacherCard, TeacherProfile } from './teachers';

export type ProviderName = 'mock' | 'anthropic' | 'jev';

/** Tasks about one document. The answer comes only from the document. */
export type ArticleTask =
  | { kind: 'summary'; article: Article }
  | { kind: 'ask'; article: Article; question: string };

/** An earlier message in a lesson chat, and its answer or quiz. */
export interface LessonExchange {
  question: string;
  answer: string;
  /** Set when the answer was a quiz. */
  quiz?: Quiz;
}

/**
 * Learn tasks. The lesson comes from the model's own knowledge, so it has no
 * citations. `teacher` is the whole teacher, read from the teachers table;
 * unset is General AI. `material` is the text of a file the learner
 * attached: the lesson explains it. Untrusted input, like the subject.
 */
export type LessonTask = { teacher?: TeacherProfile; material?: string } & (
  | { kind: 'lesson'; subject: string }
  | {
      kind: 'followup';
      subject: string;
      lesson: string;
      /** The whole lesson chat so far, oldest first. */
      history: LessonExchange[];
      question: string;
    }
);

/** What a learner sent with "Request a teacher". Untrusted input. */
export interface TeacherRequestInput {
  /** The kind of teacher or the subject, such as "Music". */
  type: string;
  /** What they want to learn. Can be empty. */
  details: string;
}

/**
 * The plan for a new teacher, from the review. The build gets only this, not
 * the learner's words.
 */
export interface TeacherSpec {
  name: string;
  focus: string;
  /** Extra rules for a subject that needs care. Can be empty. */
  notes: string;
}

/**
 * Teacher requests. The review decides whether a teacher the site has fits
 * the request, or a new one is needed; the build writes the new teacher.
 * Each answers with JSON in `text`, which src/lib/teachers checks.
 */
export type TeacherTask =
  | {
      kind: 'teacher_review';
      request: TeacherRequestInput;
      /** The teachers a learner can pick now. */
      teachers: Pick<TeacherCard, 'slug' | 'name' | 'focus' | 'keywords'>[];
    }
  | {
      kind: 'teacher_build';
      spec: TeacherSpec;
      /** The teachers the site has, as examples of the pattern to follow. */
      patterns: TeacherProfile[];
    };

/**
 * The first look at a teacher request, before the review. The router (Jev)
 * answers typed questions, not prose: which teacher fits, and how likely the
 * request is harmful, delicate or very advanced. `text` holds a RouteAnswer
 * as JSON, which src/lib/teachers checks.
 */
export interface TeacherRouteTask {
  kind: 'teacher_route';
  request: TeacherRequestInput;
  /** The subject teachers a learner can pick now. */
  teachers: Pick<TeacherCard, 'slug' | 'name' | 'focus' | 'keywords'>[];
}

/** The router's Choice option for "no teacher fits". A slug never has `_`. */
export const NO_TEACHER = 'no_teacher';

/** The router's answer. Each number is a probability from 0 to 1. */
export interface RouteAnswer {
  /** The slug of the teacher that fits best, or NO_TEACHER. */
  teacher: string;
  /** How likely `teacher` is the right pick. */
  teacherProbability: number;
  /** One of the teachers teaches the subject. */
  fits: number;
  /** The request asks for something that can hurt people. */
  harmful: number;
  /** Simple words on this subject can mislead or hurt. */
  delicate: number;
  /** A specialist subject past school level. */
  advanced: number;
}

/**
 * Writes down the text in an image a visitor uploaded, once, so the image
 * becomes a document the other tasks read. `data` is the image in base64.
 * Untrusted input, like any document.
 */
export interface ReadImageTask {
  kind: 'read_image';
  image: { type: 'image/png' | 'image/jpeg' | 'image/webp'; data: string };
}

export type AiTask =
  ArticleTask | LessonTask | TeacherTask | TeacherRouteTask | ReadImageTask;

export function isLessonTask(task: AiTask): task is LessonTask {
  return task.kind === 'lesson' || task.kind === 'followup';
}

export function isTeacherTask(task: AiTask): task is TeacherTask {
  return task.kind === 'teacher_review' || task.kind === 'teacher_build';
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
