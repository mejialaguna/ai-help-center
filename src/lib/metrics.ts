import type { AiOutcome, AiTask } from '@/lib/ai/types';

export type MetricStatus = AiOutcome['status'] | 'error' | 'rate_limited';

export interface MetricEvent {
  at: number;
  kind: AiTask['kind'];
  slug: string;
  status: MetricStatus;
  /** Absent when the request failed before an outcome existed. */
  outcome?: Pick<
    AiOutcome,
    | 'provider'
    | 'model'
    | 'cached'
    | 'degraded'
    | 'costUsd'
    | 'ms'
    | 'ttftMs'
    | 'usage'
  >;
}

export interface MetricsSummary {
  requests: number;
  modelCalls: number;
  cacheHitRate: number | null;
  errorRate: number | null;
  degradedCount: number;
  rateLimitedCount: number;
  /** Cost of the calls that have a known price. */
  totalCostUsd: number;
  /** Average over model calls with a known price. */
  avgCostPerModelCallUsd: number | null;
  /** Model calls left out of both cost numbers: their model has no price. */
  unpricedModelCalls: number;
  /** Latency of real model calls only. Cache hits would hide slow calls. */
  p50Ms: number | null;
  p95Ms: number | null;
  p50TtftMs: number | null;
}

const MAX_EVENTS = 500;

// Stored on globalThis so the API route and the dashboard page share one
// list, and so a dev-server reload does not clear it.
const store = globalThis as typeof globalThis & {
  __aiMetrics?: MetricEvent[];
};

function events(): MetricEvent[] {
  store.__aiMetrics ??= [];
  return store.__aiMetrics;
}

export function recordMetric(event: MetricEvent): void {
  const list = events();
  list.push(event);
  if (list.length > MAX_EVENTS) {
    list.splice(0, list.length - MAX_EVENTS);
  }
}

export function recentMetrics(limit: number): MetricEvent[] {
  return events().slice(-limit).reverse();
}

function percentile(sorted: number[], p: number): number | null {
  if (sorted.length === 0) {
    return null;
  }
  const index = Math.min(
    sorted.length - 1,
    Math.ceil((p / 100) * sorted.length) - 1,
  );
  return sorted[Math.max(0, index)] ?? null;
}

function sortedNumbers(values: (number | null)[]): number[] {
  return values
    .filter((value): value is number => value !== null)
    .sort((a, b) => a - b);
}

export function summarizeMetrics(
  list: MetricEvent[] = events(),
): MetricsSummary {
  const served = list.filter((event) => event.outcome !== undefined);
  const cached = served.filter((event) => event.outcome?.cached);
  const modelCalls = served.filter(
    (event) => !event.outcome?.cached && !event.outcome?.degraded,
  );
  const errors = list.filter((event) => event.status === 'error');
  const rateLimited = list.filter((event) => event.status === 'rate_limited');
  const attempted = list.length - rateLimited.length;

  const pricedCalls = modelCalls.filter(
    (event) => event.outcome?.costUsd !== null,
  );
  // Cache hits and fallback answers cost nothing, so only priced model calls
  // add to the total.
  const totalCostUsd = pricedCalls.reduce(
    (sum, event) => sum + (event.outcome?.costUsd ?? 0),
    0,
  );
  const latencies = sortedNumbers(
    modelCalls.map((event) => event.outcome?.ms ?? null),
  );
  const ttfts = sortedNumbers(
    modelCalls.map((event) => event.outcome?.ttftMs ?? null),
  );

  return {
    requests: list.length,
    modelCalls: modelCalls.length,
    cacheHitRate: served.length > 0 ? cached.length / served.length : null,
    errorRate: attempted > 0 ? errors.length / attempted : null,
    degradedCount: served.filter((event) => event.outcome?.degraded).length,
    rateLimitedCount: rateLimited.length,
    totalCostUsd,
    avgCostPerModelCallUsd:
      pricedCalls.length > 0 ? totalCostUsd / pricedCalls.length : null,
    unpricedModelCalls: modelCalls.length - pricedCalls.length,
    p50Ms: percentile(latencies, 50),
    p95Ms: percentile(latencies, 95),
    p50TtftMs: percentile(ttfts, 50),
  };
}
