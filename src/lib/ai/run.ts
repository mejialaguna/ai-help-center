import { ResponseCache } from './cache';
import { costUsd } from './cost';
import { isAbstention } from './prompts';

import type { AiOutcome, AiProvider, AiTask, ProviderResult } from './types';

const CACHE_MAX_ENTRIES = 200;
const CACHE_TTL_MS = 60 * 60 * 1000;
/**
 * A longer subject or question is one person's pasted text. No one else sends
 * the same one, and as a cache key it would fill the memory.
 */
const MAX_CACHED_CHARS = 1000;

const responseCache = new ResponseCache<ProviderResult>(
  CACHE_MAX_ENTRIES,
  CACHE_TTL_MS,
);

function normalized(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Null: never cached. A follow-up depends on its whole lesson, so two
 * learners almost never send the same one.
 */
function cacheKey(
  task: AiTask,
  provider: AiProvider,
  model: string | undefined,
): string | null {
  const start = [provider.name, model ?? '', task.kind];
  switch (task.kind) {
    case 'followup':
      return null;
    // A teacher request is one learner's words, and each build must be new.
    case 'teacher_route':
    case 'teacher_review':
    case 'teacher_build':
      return null;
    // An uploaded image, or a lesson on an uploaded file, is one person's
    // private file: its answer is never shared.
    case 'read_image':
      return null;
    case 'lesson':
      if (
        task.material !== undefined ||
        task.subject.length > MAX_CACHED_CHARS
      ) {
        return null;
      }
      // A subject is prose: "Black holes" and "black  holes" share one paid
      // lesson. Each teacher writes its own, and an edited teacher (a new
      // version) writes it again.
      return [
        ...start,
        `${task.teacher?.slug ?? 'general'}@${task.teacher?.version ?? 1}`,
        normalized(task.subject),
      ].join('|');
    case 'summary':
      return [...start, task.article.slug, ''].join('|');
    case 'ask':
      if (task.question.length > MAX_CACHED_CHARS) {
        return null;
      }
      return [...start, task.article.slug, normalized(task.question)].join('|');
  }
}

export interface RunOptions {
  provider: AiProvider;
  /** The model to ask. Unset: the provider's default. */
  model?: string;
  /** Answers when `provider` fails before it sends any text. */
  fallback?: AiProvider;
  /** Evals turn the cache off so every case is a real call. */
  useCache?: boolean;
  onText?: (delta: string) => void;
  signal?: AbortSignal;
}

/**
 * The one entry point for AI work. The API route and the evals both call it,
 * so the evals measure the same code that serves readers.
 */
export async function runAi(
  task: AiTask,
  options: RunOptions,
): Promise<AiOutcome> {
  const { provider, model, fallback, useCache = true, signal } = options;
  const start = performance.now();
  let ttftMs: number | null = null;
  const onText = (delta: string): void => {
    ttftMs ??= performance.now() - start;
    options.onText?.(delta);
  };

  const finish = (
    result: ProviderResult,
    served: { provider: AiProvider; cached: boolean; degraded: boolean },
  ): AiOutcome => ({
    ...result,
    provider: served.provider.name,
    answered: result.status !== 'refused' && !isAbstention(result.text),
    cached: served.cached,
    degraded: served.degraded,
    costUsd: served.cached ? 0 : costUsd(result.usage, result.model),
    ms: performance.now() - start,
    ttftMs,
  });

  const key = useCache ? cacheKey(task, provider, model) : null;
  if (key) {
    const hit = responseCache.get(key);
    if (hit) {
      onText(hit.text);
      return finish(hit, { provider, cached: true, degraded: false });
    }
  }

  let result: ProviderResult;
  try {
    result = await provider.run(task, {
      onText,
      signal,
      ...(model ? { model } : {}),
    });
  } catch (error) {
    // After the first text the reader has seen a partial answer, and a second
    // answer on top of it would be wrong. A cancelled request needs no answer.
    if (!fallback || ttftMs !== null || signal?.aborted) {
      throw error;
    }
    const degraded = await fallback.run(task, { onText, signal });
    return finish(degraded, {
      provider: fallback,
      cached: false,
      degraded: true,
    });
  }

  if (key && result.status === 'ok') {
    responseCache.set(key, result);
  }
  return finish(result, { provider, cached: false, degraded: false });
}
