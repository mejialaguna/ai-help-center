import { render, screen, within } from '@testing-library/react';

import { recordMetric } from '@/lib/metrics';
import type { MetricEvent } from '@/lib/metrics';

import DashboardPage from './page';

// The database part has its own tests. Here it answers with fixed numbers.
jest.mock('@/lib/dashboard-data', () => ({
  loadStoredStats: () =>
    Promise.resolve({
      counts: [
        { type: 'ai.request', status: 'ok', count: 7 },
        { type: 'ai.request', status: 'cap_reached', count: 2 },
      ],
      spentTodayUsd: 0.5,
      budgetUsd: 2,
      pendingRequests: 1,
    }),
}));

const usage = {
  inputTokens: 900,
  outputTokens: 40,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
};

function modelCall(
  overrides: Partial<NonNullable<MetricEvent['outcome']>>,
): MetricEvent {
  return {
    at: Date.now(),
    kind: 'ask',
    slug: 'payment-reminders',
    status: 'ok',
    outcome: {
      provider: 'anthropic',
      model: 'claude-opus-5-5',
      cached: false,
      degraded: false,
      costUsd: 0.01,
      ms: 1200,
      ttftMs: 400,
      usage,
      ...overrides,
    },
  };
}

function tile(label: string): HTMLElement {
  // The tiles come before the table, and a table cell can repeat a label.
  const parent = screen.getAllByText(label)[0]?.parentElement;
  if (!parent) {
    throw new Error(`No tile for ${label}`);
  }
  return parent;
}

beforeEach(() => {
  // The metrics live on globalThis, so each test starts from none.
  delete (globalThis as { __aiMetrics?: unknown }).__aiMetrics;
});

describe('DashboardPage', () => {
  it('says so when there are no requests yet', async () => {
    render(await DashboardPage());

    expect(screen.getByText(/No requests yet/)).toBeInTheDocument();
    expect(within(tile('Requests')).getByText('0')).toBeInTheDocument();
    expect(within(tile('Cache hit rate')).getByText('—')).toBeInTheDocument();
  });

  it('shows cost, speed, cache, and limit numbers for real traffic', async () => {
    recordMetric(modelCall({ ms: 1000 }));
    recordMetric(modelCall({ ms: 3000 }));
    recordMetric(modelCall({ cached: true, costUsd: 0, ms: 2 }));
    recordMetric({
      at: Date.now(),
      kind: 'summary',
      slug: 'export-data',
      status: 'rate_limited',
    });

    render(await DashboardPage());

    expect(within(tile('Requests')).getByText('4')).toBeInTheDocument();
    expect(within(tile('Cache hit rate')).getByText('33%')).toBeInTheDocument();
    expect(
      within(tile('Median response time')).getByText('1000 ms'),
    ).toBeInTheDocument();
    expect(within(tile('Total cost')).getByText('$0.0200')).toBeInTheDocument();
    expect(within(tile('Rate limited')).getByText('1')).toBeInTheDocument();
    // The first table is the in-memory request list: a header and 4 rows.
    const [recent] = screen.getAllByRole('table');
    expect(within(recent as HTMLElement).getAllByRole('row')).toHaveLength(5);
  });

  it('does not show a false $0 when the model has no known price', async () => {
    recordMetric(modelCall({ model: 'some-future-model', costUsd: null }));

    render(await DashboardPage());

    expect(within(tile('Total cost')).getByText('—')).toBeInTheDocument();
    expect(
      within(tile('Total cost')).getByText(
        'Not counted: 1 AI calls with no known price',
      ),
    ).toBeInTheDocument();
  });

  it('never names the AI vendor or model', async () => {
    recordMetric(modelCall({ model: 'claude-haiku-5-5' }));
    recordMetric(modelCall({ model: 'claude-sonnet-5-5' }));

    const { container } = render(await DashboardPage());

    expect(container.textContent).not.toMatch(/claude|haiku|sonnet|opus/i);
    const [recent] = screen.getAllByRole('table');
    expect(
      within(recent as HTMLElement).getAllByRole('cell', { name: 'AI' }),
    ).toHaveLength(2);
  });

  it('shows the event log, spend, and pending requests from the database', async () => {
    render(await DashboardPage());
    const section = screen.getByRole('region', {
      name: 'Last 24 hours, all servers',
    });
    expect(section).toHaveTextContent('$0.50 of the $2.00 daily budget');
    expect(section).toHaveTextContent('Pending account requests: 1');
    const row = within(section).getByRole('row', { name: /AI requests/ });
    expect(row).toHaveTextContent('ok 7, cap_reached 2');
  });
});
