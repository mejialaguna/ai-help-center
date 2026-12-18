import type { Article } from '@/content/articles';

export type ProviderName = 'mock' | 'anthropic';

export type AiTask =
  | { kind: 'summary'; article: Article }
  | { kind: 'ask'; article: Article; question: string };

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

/** What a visitor or user has left today. Null limit: no cap (admins). */
export interface UsageInfo {
  kind: 'visitor' | 'user' | 'admin';
  limit: number | null;
  used: number;
  remaining: number | null;
}

/** Why a request was refused before it ran. */
export type AiErrorCode = 'cap_reached' | 'rate_limited';

/** One line of the NDJSON stream from POST /api/ai. */
export type AiStreamEvent =
  | { type: 'text'; text: string }
  | {
      type: 'done';
      outcome: AiOutcome;
      usage?: UsageInfo;
      /** The site's daily AI budget is spent, so demo mode answered. */
      budgetReached?: boolean;
    }
  | { type: 'error'; message: string; code?: AiErrorCode; usage?: UsageInfo };
