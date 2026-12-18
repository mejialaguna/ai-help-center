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

const KIND_LABELS: Record<MetricEvent['kind'], string> = {
  summary: 'Summary',
  ask: 'Question',
  lesson: 'Lesson',
  followup: 'Follow-up',
};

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
  // The site never names the AI vendor or model, here included.
  return event.outcome.provider === 'mock' ? 'Demo mode' : 'AI';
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
    <div className='border-t-2 border-ink pt-3'>
      <dt className='font-label text-[1.0625rem] font-semibold'>{label}</dt>
      <dd className='mt-1 text-4xl font-semibold tabular-nums'>{value}</dd>
      <dd className='mt-1 font-label text-[0.9375rem] text-muted'>{note}</dd>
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
      <p className='help mt-12'>
        The event log is not available: the database did not answer.
      </p>
    );
  }
  const types = [...new Set(stats.counts.map((row) => row.type))];
  return (
    <section aria-labelledby='log-heading' className='mt-12'>
      <h2 id='log-heading' className='section-title'>
        Last 24 hours, all servers
      </h2>
      <p className='help mt-2 max-w-[44rem]'>
        From the event log in the database. AI spend today:{' '}
        {dollars(stats.spentTodayUsd, 2)} of the {dollars(stats.budgetUsd, 2)}{' '}
        daily budget. Pending account requests: {stats.pendingRequests}.
      </p>
      {types.length === 0 ? (
        <p className='mt-4'>No events yet.</p>
      ) : (
        <div className='mt-4 overflow-x-auto'>
          <table className='data-table'>
            <thead>
              <tr>
                <th scope='col'>What</th>
                <th scope='col' className='text-right!'>
                  Worked
                </th>
                <th scope='col' className='text-right!'>
                  Refused or failed
                </th>
                <th scope='col'>Breakdown</th>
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
                  <tr key={type}>
                    <td>{EVENT_LABELS[type] ?? type}</td>
                    <td className='text-right tabular-nums'>{worked}</td>
                    <td className='text-right tabular-nums'>{other}</td>
                    <td className='text-muted'>
                      {rows
                        .map((row) => `${row.status} ${row.count}`)
                        .join(', ')}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export default async function DashboardPage(): Promise<ReactNode> {
  const stored = await loadStoredStats();
  const summary = summarizeMetrics();
  const recent = recentMetrics(25);

  return (
    <main className='pt-10 pb-4'>
      <h1 className='page-title'>AI dashboard</h1>
      <p className='mt-4 max-w-[44rem] text-[1.1875rem] leading-relaxed'>
        Live numbers for the AI features, from this server process since it
        started. Provider:{' '}
        <strong>
          {env.AI_PROVIDER === 'mock' ? 'demo mode (no AI, no cost)' : 'AI'}
        </strong>
        .
      </p>

      <dl className='mt-10 grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-4'>
        <Tile
          label='Requests'
          value={String(summary.requests)}
          note={`${summary.modelCalls} reached the AI`}
        />
        <Tile
          label='Cache hit rate'
          value={percent(summary.cacheHitRate)}
          note='Answers served with no AI call'
        />
        <Tile
          label='Median response time'
          value={milliseconds(summary.p50Ms)}
          note={`95th percentile ${milliseconds(summary.p95Ms)}, first text ${milliseconds(summary.p50TtftMs)}`}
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
              ? `Not counted: ${summary.unpricedModelCalls} AI calls with no known price`
              : `${dollars(summary.avgCostPerModelCallUsd, 4)} per AI call`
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
          note='AI failed; article quote shown'
        />
        <Tile
          label='Rate limited'
          value={String(summary.rateLimitedCount)}
          note={`Limit: ${env.AI_RATE_LIMIT_PER_MINUTE} per minute per visitor`}
        />
      </dl>

      <h2 className='section-title mt-12'>Recent requests</h2>
      {recent.length === 0 ? (
        <p className='help mt-3'>
          No requests yet. Open a help article and use the AI tools.
        </p>
      ) : (
        <div className='mt-4 overflow-x-auto'>
          <table className='data-table'>
            <thead>
              <tr>
                <th scope='col'>Time</th>
                <th scope='col'>Task</th>
                <th scope='col'>Article</th>
                <th scope='col'>Result</th>
                <th scope='col'>Served by</th>
                <th scope='col' className='text-right!'>
                  Time taken
                </th>
                <th scope='col' className='text-right!'>
                  Tokens in / out
                </th>
                <th scope='col' className='text-right!'>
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
                >
                  <td>{new Date(event.at).toLocaleTimeString('en-US')}</td>
                  <td>{KIND_LABELS[event.kind]}</td>
                  <td>{event.slug}</td>
                  <td>{STATUS_LABELS[event.status]}</td>
                  <td>{served(event)}</td>
                  <td className='text-right'>
                    {milliseconds(event.outcome?.ms ?? null)}
                  </td>
                  <td className='text-right'>
                    {event.outcome
                      ? `${event.outcome.usage.inputTokens + event.outcome.usage.cacheReadTokens + event.outcome.usage.cacheWriteTokens} / ${event.outcome.usage.outputTokens}`
                      : NONE}
                  </td>
                  <td className='text-right'>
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
