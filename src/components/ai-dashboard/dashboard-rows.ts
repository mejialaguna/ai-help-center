import type { IconName } from '@/components/icons';
import type { MetricEvent, MetricsSummary } from '@/lib/metrics';

/*
 * The numbers the AI dashboard shows, in plain values a client component can
 * take. Nothing here names the AI vendor or a model: the props of a client
 * component reach the browser.
 */

export interface EventCountRow {
  type: string;
  status: string;
  count: number;
}

/** From the event log in the database: shared by every server, kept 24 h. */
export interface AllServersData {
  counts: EventCountRow[];
  spentTodayUsd: number;
  budgetUsd: number;
  pendingRequests: number;
}

export interface RequestRow {
  at: number;
  feature: string;
  slug: string;
  result: string;
  /** False for anything but an answer from the AI or the cache. */
  ok: boolean;
  ms: number | null;
  ttftMs: number | null;
  tokensIn: number | null;
  tokensOut: number | null;
  costUsd: number | null;
}

/** From this server process's memory, since it started. */
export interface ThisServerData {
  summary: MetricsSummary;
  recent: RequestRow[];
  demoMode: boolean;
  rateLimitPerMinute: number;
}

export const NONE = '—';

export function percent(value: number | null): string {
  return value === null ? NONE : `${Math.round(value * 100)}%`;
}

export function milliseconds(value: number | null): string {
  if (value === null) {
    return NONE;
  }
  return value >= 1000
    ? `${(value / 1000).toFixed(2)} s`
    : `${Math.round(value)} ms`;
}

export function dollars(value: number | null, digits: number): string {
  return value === null ? NONE : `$${value.toFixed(digits)}`;
}

/** The time of day in UTC, so the server and the browser print the same. */
export function utcTime(ms: number): string {
  return new Date(ms).toISOString().slice(11, 19);
}

const FEATURES: Record<MetricEvent['kind'], string> = {
  summary: 'Summary',
  ask: 'Question',
  lesson: 'Lesson',
  followup: 'Lesson follow-up',
  teacher_route: 'Teacher request first look',
  teacher_review: 'Teacher request review',
  teacher_build: 'New teacher',
  read_image: 'Uploaded image read',
};

const FAILURES: Record<Exclude<MetricEvent['status'], 'ok'>, string> = {
  refused: 'Declined',
  truncated: 'Cut short',
  error: 'Error',
  rate_limited: 'Rate limited',
};

/** One row of Recent requests, without the provider or the model. */
export function requestRow(event: MetricEvent): RequestRow {
  const outcome = event.outcome;
  let result: string;
  let ok = false;
  if (event.status !== 'ok') {
    result = FAILURES[event.status];
  } else if (outcome?.cached) {
    result = 'Cache hit';
    ok = true;
  } else if (outcome?.degraded) {
    result = 'Fallback';
  } else {
    result = outcome?.provider === 'mock' ? 'Demo answer' : 'AI answer';
    ok = true;
  }
  return {
    at: event.at,
    feature: FEATURES[event.kind],
    slug: event.slug,
    result,
    ok,
    ms: outcome?.ms ?? null,
    ttftMs: outcome?.ttftMs ?? null,
    tokensIn: outcome
      ? outcome.usage.inputTokens +
        outcome.usage.cacheReadTokens +
        outcome.usage.cacheWriteTokens
      : null,
    tokensOut: outcome ? outcome.usage.outputTokens : null,
    costUsd: outcome?.costUsd ?? null,
  };
}

/** Event types in the order the table lists them. */
const EVENTS: { type: string; label: string; icon: IconName }[] = [
  { type: 'ai.request', label: 'AI requests', icon: 'pulse' },
  { type: 'session.create', label: 'Pages and pastes read', icon: 'text' },
  { type: 'session.rename', label: 'Sessions renamed', icon: 'edit' },
  { type: 'session.favorite', label: 'Favorites changed', icon: 'bookmark' },
  { type: 'session.teacher', label: 'Teachers switched', icon: 'lock' },
  { type: 'session.delete', label: 'Sessions deleted', icon: 'delete' },
  { type: 'account.request', label: 'Account requests', icon: 'addUser' },
  { type: 'admin.decision', label: 'Admin decisions', icon: 'check' },
  { type: 'admin.reset', label: 'Password resets', icon: 'key' },
  { type: 'admin.user', label: 'Admin user changes', icon: 'person' },
  { type: 'auth.signin', label: 'Sign-ins', icon: 'signIn' },
  { type: 'auth.signout', label: 'Sign-outs', icon: 'signOut' },
  { type: 'auth.password', label: 'Password changes', icon: 'key' },
];

/** A demo answer given because the daily budget ran out still worked. */
const WORKED = new Set(['ok', 'budget_demo']);

export interface ActivityRow {
  type: string;
  label: string;
  icon: IconName;
  worked: number;
  issues: number;
  /** Every status but a plain 'ok', e.g. '2 cap reached, 1 failed'. */
  breakdown: string;
}

function statusWords(status: string): string {
  return status === 'budget_demo'
    ? 'demo answer (budget used up)'
    : status.replaceAll('_', ' ');
}

/** The event log counts, one row per event type. */
export function activityRows(counts: EventCountRow[]): ActivityRow[] {
  const types = [...new Set(counts.map((row) => row.type))];
  const known = EVENTS.filter((entry) => types.includes(entry.type));
  const unknown = types
    .filter((type) => !EVENTS.some((entry) => entry.type === type))
    .map((type) => ({ type, label: type, icon: 'pulse' as IconName }));
  return [...known, ...unknown].map(({ type, label, icon }) => {
    const rows = counts.filter((row) => row.type === type);
    const worked = rows
      .filter((row) => WORKED.has(row.status))
      .reduce((sum, row) => sum + row.count, 0);
    const total = rows.reduce((sum, row) => sum + row.count, 0);
    const other = rows
      .filter((row) => row.status !== 'ok')
      .map((row) => `${row.count} ${statusWords(row.status)}`);
    return {
      type,
      label,
      icon,
      worked,
      issues: total - worked,
      breakdown: other.length > 0 ? other.join(', ') : 'All successful',
    };
  });
}

function cell(value: string | number | null): string {
  let text = value === null ? '' : String(value);
  // A spreadsheet runs a cell that starts with one of these as a formula.
  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  return `"${text.replaceAll('"', '""')}"`;
}

function csv(lines: (string | number | null)[][]): string {
  return lines.map((line) => line.map(cell).join(',')).join('\r\n');
}

export function allServersCsv(data: AllServersData): string {
  return csv([
    ['All servers', 'Last 24 hours'],
    ['Event', 'Successful', 'Refused or failed', 'Breakdown'],
    ...activityRows(data.counts).map((row) => [
      row.label,
      row.worked,
      row.issues,
      row.breakdown,
    ]),
    [],
    ['AI spend today (USD)', data.spentTodayUsd.toFixed(4)],
    ['Daily budget (USD)', data.budgetUsd.toFixed(2)],
    ['Pending account requests', data.pendingRequests],
  ]);
}

export function thisServerCsv(data: ThisServerData): string {
  const s = data.summary;
  return csv([
    ['This server', 'Since it started'],
    [
      'Requests',
      'AI calls',
      'Cache hit rate',
      'Median response (ms)',
      'P95 (ms)',
      'First text (ms)',
      'Total cost (USD)',
      'Cost per AI call (USD)',
      'Error rate',
      'Fallback answers',
      'Rate limited',
    ],
    [
      s.requests,
      s.modelCalls,
      percent(s.cacheHitRate),
      s.p50Ms === null ? null : Math.round(s.p50Ms),
      s.p95Ms === null ? null : Math.round(s.p95Ms),
      s.p50TtftMs === null ? null : Math.round(s.p50TtftMs),
      s.totalCostUsd.toFixed(4),
      s.avgCostPerModelCallUsd === null
        ? null
        : s.avgCostPerModelCallUsd.toFixed(4),
      percent(s.errorRate),
      s.degradedCount,
      s.rateLimitedCount,
    ],
    [],
    [
      'Time (UTC)',
      'Feature',
      'Item',
      'Result',
      'Response (ms)',
      'First text (ms)',
      'Tokens in',
      'Tokens out',
      'Cost (USD)',
    ],
    ...data.recent.map((row) => [
      new Date(row.at).toISOString(),
      row.feature,
      row.slug,
      row.result,
      row.ms === null ? null : Math.round(row.ms),
      row.ttftMs === null ? null : Math.round(row.ttftMs),
      row.tokensIn,
      row.tokensOut,
      row.costUsd === null ? null : row.costUsd.toFixed(4),
    ]),
  ]);
}
