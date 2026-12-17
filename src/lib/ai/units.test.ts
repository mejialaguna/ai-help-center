/** @jest-environment node */
import { articles } from '@/content/articles';
import { summarizeMetrics } from '@/lib/metrics';
import { RateLimiter } from '@/lib/rate-limit';
import type { MetricEvent } from '@/lib/metrics';

import { ResponseCache } from './cache';
import { locateParagraph } from './citations';
import { costUsd } from './cost';

const article = articles[0];
if (!article) {
  throw new Error('Test needs at least one article');
}

describe('costUsd', () => {
  it('prices cache reads below fresh input', () => {
    const usage = {
      inputTokens: 100,
      outputTokens: 50,
      cacheReadTokens: 1000,
      cacheWriteTokens: 0,
    };
    // 100 x $4 + 50 x $20 + 1000 x $0.20, per million tokens.
    expect(costUsd(usage, 'claude-opus-5-5')).toBeCloseTo(0.0016);
  });

  it('returns null for a model with no known price', () => {
    const usage = {
      inputTokens: 1,
      outputTokens: 1,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    };
    expect(costUsd(usage, 'some-future-model')).toBeNull();
  });

  it('prices a dated snapshot id like the model it names', () => {
    const usage = {
      inputTokens: 1000,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    };
    expect(costUsd(usage, 'claude-opus-5-5-20260101')).toBeCloseTo(0.004);
  });
});

describe('ResponseCache', () => {
  it('drops an entry after its time limit', () => {
    let now = 0;
    const cache = new ResponseCache<string>(10, 1000, () => now);
    cache.set('a', 'value');

    now = 999;
    expect(cache.get('a')).toBe('value');
    now = 1000;
    expect(cache.get('a')).toBeUndefined();
  });

  it('drops the least recently used entry when full', () => {
    const cache = new ResponseCache<string>(2, 1000, () => 0);
    cache.set('a', '1');
    cache.set('b', '2');
    cache.get('a');
    cache.set('c', '3');

    expect(cache.get('a')).toBe('1');
    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('c')).toBe('3');
  });
});

describe('RateLimiter', () => {
  it('blocks past the limit and allows again in the next window', () => {
    let now = 0;
    const limiter = new RateLimiter(2, 60_000, () => now);

    expect(limiter.check('ip').allowed).toBe(true);
    expect(limiter.check('ip').allowed).toBe(true);
    now = 15_000;
    expect(limiter.check('ip')).toEqual({
      allowed: false,
      retryAfterSeconds: 45,
    });
    expect(limiter.check('other-ip').allowed).toBe(true);

    now = 60_000;
    expect(limiter.check('ip').allowed).toBe(true);
  });

  it('forgets the oldest visitor when it is full', () => {
    const limiter = new RateLimiter(1, 60_000, () => 0, 3);
    limiter.check('a');
    limiter.check('b');
    limiter.check('c');
    expect(limiter.check('a').allowed).toBe(false);

    // The map holds 3 live windows. A fourth visitor pushes out 'a'.
    limiter.check('d');

    expect(limiter.check('b').allowed).toBe(false);
    expect(limiter.check('a').allowed).toBe(true);
  });
});

describe('locateParagraph', () => {
  it('finds the paragraph that holds a quote', () => {
    const quote =
      'Reminders stop as soon as an invoice is marked paid or void.';
    expect(locateParagraph(article, quote)).toBe(2);
  });

  it('uses the character offset when the text does not match', () => {
    const first = article.paragraphs[0] ?? '';
    expect(locateParagraph(article, 'not in the article', 0)).toBe(0);
    // +2 skips the blank line between paragraphs.
    expect(
      locateParagraph(article, 'not in the article', first.length + 2),
    ).toBe(1);
  });

  it('returns -1 when there is nothing to go on', () => {
    expect(locateParagraph(article, 'not in the article')).toBe(-1);
  });
});

describe('summarizeMetrics', () => {
  const usage = {
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
  };
  function event(
    status: MetricEvent['status'],
    outcome?: Partial<NonNullable<MetricEvent['outcome']>>,
  ): MetricEvent {
    return {
      at: 0,
      kind: 'ask',
      slug: 's',
      status,
      outcome: outcome && {
        provider: 'anthropic',
        model: 'claude-opus-5-5',
        cached: false,
        degraded: false,
        costUsd: 0.01,
        ms: 1000,
        ttftMs: 300,
        usage,
        ...outcome,
      },
    };
  }

  it('keeps cache hits and failures out of model latency and cost', () => {
    const summary = summarizeMetrics([
      event('ok', { ms: 1000 }),
      event('ok', { ms: 3000 }),
      event('ok', { cached: true, costUsd: 0, ms: 2 }),
      event('ok', { degraded: true, provider: 'mock', costUsd: 0, ms: 5 }),
      event('error'),
      event('rate_limited'),
    ]);

    expect(summary).toMatchObject({
      requests: 6,
      modelCalls: 2,
      cacheHitRate: 0.25,
      // 1 error out of the 5 requests that were not rate limited.
      errorRate: 0.2,
      degradedCount: 1,
      rateLimitedCount: 1,
      p50Ms: 1000,
      p95Ms: 3000,
    });
    expect(summary.totalCostUsd).toBeCloseTo(0.02);
    expect(summary.avgCostPerModelCallUsd).toBeCloseTo(0.01);
  });

  it('leaves calls with no known price out of the cost numbers', () => {
    const summary = summarizeMetrics([
      event('ok', { costUsd: 0.01 }),
      event('ok', { model: 'some-future-model', costUsd: null }),
    ]);

    expect(summary.unpricedModelCalls).toBe(1);
    expect(summary.totalCostUsd).toBeCloseTo(0.01);
    expect(summary.avgCostPerModelCallUsd).toBeCloseTo(0.01);
  });

  it('reports no rate when there is no data', () => {
    expect(summarizeMetrics([])).toMatchObject({
      cacheHitRate: null,
      errorRate: null,
      p50Ms: null,
    });
  });
});
