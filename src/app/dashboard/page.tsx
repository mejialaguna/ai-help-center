import type { ReactNode } from 'react';

import { env } from '@/env';
import { loadStoredStats } from '@/lib/dashboard-data';
import type { StoredStats } from '@/lib/dashboard-data';
import { recentMetrics, summarizeMetrics } from '@/lib/metrics';
import type { MetricEvent } from '@/lib/metrics';

import type { Metadata } from 'next';

// Metrics change with every request, so this page is never prerendered.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'AI dashboard' };

const NONE = '—';

function percent(value: number | null): string {
  return value === null ? NONE : `${Math.round(value * 100)}%`;
}

function milliseconds(value: number | null): string {
  return value === null ? NONE : `${Math.round(value)} ms`;
}

function dollars(value: number | null, digits: number): string {
  return value === null ? NONE : `$${value.toFixed(digits)}`;
}

const STATUS_LABELS: Record<MetricEvent['status'], string> = {
  ok: 'OK',
  refused: 'Declined',
  truncated: 'Cut short',
  error: 'Error',
  rate_limited: 'Rate limited',
};

function served(event: MetricEvent): string {
  if (!event.outcome) {
    return NONE;
  }
  if (event.outcome.cached) {
    return 'Cache';
  }
  if (event.outcome.degraded) {
    return 'Fallback';
  }
  return event.outcome.provider === 'mock' ? 'Demo mode' : event.outcome.model;
}

function Tile({
  label,
  value,
  note,
}: {
  label: string;
  value: string;
  note: string;
}): ReactNode {
  return (
    <div className='rounded-lg border border-stone-300 bg-white p-4'>
      <dt className='text-sm text-stone-600'>{label}</dt>
      <dd className='mt-1 text-3xl font-semibold'>{value}</dd>
      <dd className='mt-1 text-xs text-stone-600'>{note}</dd>
    </div>
  );
}

const EVENT_LABELS: Record<string, string> = {
  'ai.request': 'AI requests',
  'session.create': 'Pages and pastes read',
  'account.request': 'Account requests',
  'auth.signin': 'Sign-ins',
  'auth.signout': 'Sign-outs',
  'auth.password': 'Password changes',
  'admin.decision': 'Admin decisions',
  'admin.reset': 'Password resets',
};

const OK_STATUSES = new Set(['ok', 'budget_demo']);

function StoredStatsSection({
  stats,
}: {
  stats: StoredStats | null;
}): ReactNode {
  if (!stats) {
    return (
      <p className='mt-10 text-sm text-stone-600'>
        The event log is not available: the database did not answer.
      </p>
    );
  }
  const types = [...new Set(stats.counts.map((row) => row.type))];
  return (
    <section aria-labelledby='log-heading' className='mt-10'>
      <h2 id='log-heading' className='text-lg font-bold'>
        Last 24 hours, all servers
      </h2>
      <p className='mt-1 text-sm text-stone-600'>
        From the event log in the database. AI spend today:{' '}
        {dollars(stats.spentTodayUsd, 2)} of the {dollars(stats.budgetUsd, 2)}{' '}
        daily budget. Pending account requests: {stats.pendingRequests}.
      </p>
      {types.length === 0 ? (
        <p className='mt-3 text-sm text-stone-700'>No events yet.</p>
      ) : (
        <table className='mt-3 w-full border-collapse text-left text-sm'>
          <thead>
            <tr className='border-b border-stone-300'>
              <th className='py-2 pr-4'>What</th>
              <th className='py-2 pr-4 text-right'>Worked</th>
              <th className='py-2 pr-4 text-right'>Refused or failed</th>
              <th className='py-2'>Breakdown</th>
            </tr>
          </thead>
          <tbody>
            {types.map((type) => {
              const rows = stats.counts.filter((row) => row.type === type);
              const worked = rows
                .filter((row) => OK_STATUSES.has(row.status))
                .reduce((sum, row) => sum + row.count, 0);
              const other =
                rows.reduce((sum, row) => sum + row.count, 0) - worked;
              return (
                <tr key={type} className='border-b border-stone-200'>
                  <td className='py-2 pr-4'>{EVENT_LABELS[type] ?? type}</td>
                  <td className='py-2 pr-4 text-right'>{worked}</td>
                  <td className='py-2 pr-4 text-right'>{other}</td>
                  <td className='py-2 text-stone-600'>
                    {rows
                      .map((row) => `${row.status} ${row.count}`)
                      .join(' · ')}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}

export default async function DashboardPage(): Promise<ReactNode> {
  const stored = await loadStoredStats();
  const summary = summarizeMetrics();
  const recent = recentMetrics(25);

  return (
    <main className='mx-auto max-w-5xl px-4 py-8'>
      <h1 className='font-serif text-3xl font-bold'>AI dashboard</h1>
      <p className='mt-2 max-w-2xl text-sm text-stone-600'>
        Live numbers for the AI features, from this server process since it
        started. Provider:{' '}
        <strong>
          {env.AI_PROVIDER === 'mock'
            ? 'demo mode (no AI model, no cost)'
            : `${env.AI_MODEL} (demo articles: ${env.AI_DEMO_MODEL})`}
        </strong>
        .
      </p>

      <dl className='mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4'>
        <Tile
          label='Requests'
          value={String(summary.requests)}
          note={`${summary.modelCalls} reached the model`}
        />
        <Tile
          label='Cache hit rate'
          value={percent(summary.cacheHitRate)}
          note='Answers served with no model call'
        />
        <Tile
          label='Median response time'
          value={milliseconds(summary.p50Ms)}
          note={`95th percentile ${milliseconds(summary.p95Ms)} · first text ${milliseconds(summary.p50TtftMs)}`}
        />
        <Tile
          label='Total cost'
          value={
            // No priced call at all: show "unknown", not a false $0.
            summary.unpricedModelCalls === summary.modelCalls &&
            summary.modelCalls > 0
              ? NONE
              : dollars(summary.totalCostUsd, 4)
          }
          note={
            summary.unpricedModelCalls > 0
              ? `Not counted: ${summary.unpricedModelCalls} model calls with no known price`
              : `${dollars(summary.avgCostPerModelCallUsd, 4)} per model call`
          }
        />
        <Tile
          label='Error rate'
          value={percent(summary.errorRate)}
          note='Requests that got no answer'
        />
        <Tile
          label='Fallback answers'
          value={String(summary.degradedCount)}
          note='Model failed; article quote shown'
        />
        <Tile
          label='Rate limited'
          value={String(summary.rateLimitedCount)}
          note={`Limit: ${env.AI_RATE_LIMIT_PER_MINUTE} per minute per visitor`}
        />
      </dl>

      <h2 className='mt-10 text-lg font-bold'>Recent requests</h2>
      {recent.length === 0 ? (
        <p className='mt-2 text-sm text-stone-600'>
          No requests yet. Open a help article and use the AI tools.
        </p>
      ) : (
        <div className='mt-3 overflow-x-auto rounded-lg border border-stone-300 bg-white'>
          <table className='w-full text-left text-sm'>
            <thead className='border-b border-stone-300 text-stone-600'>
              <tr>
                <th scope='col' className='px-3 py-2 font-medium'>
                  Time
                </th>
                <th scope='col' className='px-3 py-2 font-medium'>
                  Task
                </th>
                <th scope='col' className='px-3 py-2 font-medium'>
                  Article
                </th>
                <th scope='col' className='px-3 py-2 font-medium'>
                  Result
                </th>
                <th scope='col' className='px-3 py-2 font-medium'>
                  Served by
                </th>
                <th scope='col' className='px-3 py-2 text-right font-medium'>
                  Time taken
                </th>
                <th scope='col' className='px-3 py-2 text-right font-medium'>
                  Tokens in / out
                </th>
                <th scope='col' className='px-3 py-2 text-right font-medium'>
                  Cost
                </th>
              </tr>
            </thead>
            <tbody className='tabular-nums'>
              {recent.map((event, index) => (
                <tr
                  // Two requests can share a millisecond, and the list is
                  // rebuilt on every render, so the position is the key.
                  // eslint-disable-next-line react/no-array-index-key
                  key={index}
                  className='border-b border-stone-200 last:border-0'
                >
                  <td className='px-3 py-2'>
                    {new Date(event.at).toLocaleTimeString('en-US')}
                  </td>
                  <td className='px-3 py-2'>
                    {event.kind === 'ask' ? 'Question' : 'Summary'}
                  </td>
                  <td className='px-3 py-2'>{event.slug}</td>
                  <td className='px-3 py-2'>{STATUS_LABELS[event.status]}</td>
                  <td className='px-3 py-2'>{served(event)}</td>
                  <td className='px-3 py-2 text-right'>
                    {milliseconds(event.outcome?.ms ?? null)}
                  </td>
                  <td className='px-3 py-2 text-right'>
                    {event.outcome
                      ? `${event.outcome.usage.inputTokens + event.outcome.usage.cacheReadTokens + event.outcome.usage.cacheWriteTokens} / ${event.outcome.usage.outputTokens}`
                      : NONE}
                  </td>
                  <td className='px-3 py-2 text-right'>
                    {dollars(event.outcome?.costUsd ?? null, 4)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <StoredStatsSection stats={stored} />
    </main>
  );
}
