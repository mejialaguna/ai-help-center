import type { AiUsage } from './types';

interface Price {
  /** US dollars per one million tokens. */
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  /** The rate for a prompt of over LONG_PROMPT_TOKENS, when it differs. */
  long?: Omit<Price, 'long'>;
}

/** Past this many input tokens, cached ones included, Haiku costs more. */
const LONG_PROMPT_TOKENS = 100_000;

/**
 * Anthropic list prices, checked 2026-12. Cache writes use the 5-minute rate
 * (1.25x input). Check https://platform.claude.com/docs/en/pricing before
 * you rely on these numbers.
 *
 * The fallback models are here because a server-side fallback can serve a
 * request, and cost must follow the model that ran.
 */
const PRICES: Record<string, Price> = {
  // Builds new teachers (AI_TEACHER_BUILD_MODEL). A cache read is 2.5% of
  // input on Fable, not 10% (Fable 5.2 model page, checked 2026-12-21).
  'claude-fable-5-2': { input: 8, output: 40, cacheRead: 0.2, cacheWrite: 10 },
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  'claude-opus-5': { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  'claude-opus-4-8': { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  'claude-sonnet-5-5': {
    input: 2,
    output: 10,
    cacheRead: 0.1,
    cacheWrite: 2.5,
  },
  // Two rates, by the length of the prompt (Haiku 5.5 model page, checked
  // 2026-12-22). A user with a raised upload cap can pass 100K tokens.
  'claude-haiku-5-5': {
    input: 0.1,
    output: 0.5,
    cacheRead: 0.01,
    cacheWrite: 0.125,
    long: { input: 0.5, output: 2.5, cacheRead: 0.05, cacheWrite: 0.625 },
  },
  // The teacher-request router (AI_TEACHER_ROUTE_MODEL), from TypeSafe. The
  // standard rate, the same for every Jev version: output is free, and it
  // has no cache (Jev models page, checked 2026-12-21).
  'jev-1.16.0': { input: 0.042, output: 0, cacheRead: 0, cacheWrite: 0 },
  mock: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
};

/**
 * The API can answer with a dated snapshot id ("some-model-20260101") for the
 * id that was asked for. Both name the same model.
 */
export function baseModelId(model: string): string {
  return model.replace(/-\d{8}$/, '');
}

const HIGHEST: Price = Object.values(PRICES).reduce((max, price) => ({
  input: Math.max(max.input, price.input),
  output: Math.max(max.output, price.output),
  cacheRead: Math.max(max.cacheRead, price.cacheRead),
  cacheWrite: Math.max(max.cacheWrite, price.cacheWrite),
}));

function priced(usage: AiUsage, base: Price): number {
  const prompt =
    usage.inputTokens + usage.cacheReadTokens + usage.cacheWriteTokens;
  const price = prompt > LONG_PROMPT_TOKENS ? (base.long ?? base) : base;
  return (
    (usage.inputTokens * price.input +
      usage.outputTokens * price.output +
      usage.cacheReadTokens * price.cacheRead +
      usage.cacheWriteTokens * price.cacheWrite) /
    1_000_000
  );
}

/**
 * Cost for the daily budget. A model with no known price is charged at the
 * highest known price: an unknown model must never look free to the budget.
 */
/**
 * The price of a model id. Every Jev version has one price, so an alias or
 * another version that Jev answers with ("jev-latest", "jev-1.14.0") is
 * priced as Jev, not as an unknown model.
 */
function priceOf(model: string): Price | undefined {
  const id = baseModelId(model);
  return (
    PRICES[id] ?? (id.startsWith('jev-') ? PRICES['jev-1.16.0'] : undefined)
  );
}

export function budgetCostUsd(usage: AiUsage, model: string): number {
  return priced(usage, priceOf(model) ?? HIGHEST);
}

/**
 * The most one request can cost, held against the budget before the call.
 * A request that fails or is cancelled keeps this charge: the API may still
 * bill it. Rough on purpose: about 3 characters per token, plus room for the
 * system prompt, and the full output cap.
 */
export function reserveCostUsd(
  inputChars: number,
  maxOutputTokens: number,
  model: string,
): number {
  return budgetCostUsd(
    {
      inputTokens: Math.ceil(inputChars / 3) + 1000,
      outputTokens: maxOutputTokens,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    },
    model,
  );
}

/** Returns null for a model with no known price, so a guess is never shown. */
export function costUsd(usage: AiUsage, model: string): number | null {
  const price = priceOf(model);
  return price ? priced(usage, price) : null;
}
