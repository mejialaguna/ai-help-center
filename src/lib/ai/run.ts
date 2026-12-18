import { ResponseCache } from './cache';
import { costUsd } from './cost';
import { isAbstention } from './prompts';

import type { AiOutcome, AiProvider, AiTask, ProviderResult } from './types';

const CACHE_MAX_ENTRIES = 200;
const CACHE_TTL_MS = 60 * 60 * 1000;

const responseCache = new ResponseCache<ProviderResult>(
  CACHE_MAX_ENTRIES,
  CACHE_TTL_MS,
);

function cacheKey(
  task: AiTask,
  provider: AiProvider,
  model: string | undefined,
): string {
  const question =
    task.kind === 'ask'
      ? task.question.trim().toLowerCase().replace(/\s+/g, ' ')
      : '';
  return [
    provider.name,
    model ?? '',
    task.kind,
    task.article.slug,
    question,
  ].join('|');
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

  const key = cacheKey(task, provider, model);
  if (useCache) {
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

  if (useCache && result.status === 'ok') {
    responseCache.set(key, result);
  }
  return finish(result, { provider, cached: false, degraded: false });
}
