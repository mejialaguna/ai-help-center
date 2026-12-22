import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { loadStoredStats } from '@/lib/dashboard-data';
import { recordMetric } from '@/lib/metrics';
import type { MetricEvent } from '@/lib/metrics';

import DashboardPage from './page';

// The database part has its own tests. Here it answers with fixed numbers.
jest.mock('@/lib/dashboard-data', () => ({
  loadStoredStats: jest.fn(() =>
    Promise.resolve({
      counts: [
        { type: 'ai.request', status: 'ok', count: 7 },
        { type: 'ai.request', status: 'cap_reached', count: 2 },
      ],
      spentTodayUsd: 0.5,
      budgetUsd: 2,
      pendingRequests: 1,
    }),
  ),
}));

// requireUser sends a visitor to sign in; that has its own tests. Here it
// answers with a signed-in account.
const mockUser = jest.fn<Promise<{ role: 'user' | 'admin' }>, []>();
jest.mock('@/lib/current-user', () => ({
  requireUser: () => mockUser(),
}));
jest.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('not found');
  },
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

function card(label: string): HTMLElement {
  const parent = screen.getAllByText(label)[0]?.parentElement;
  if (!parent) {
    throw new Error(`No card for ${label}`);
  }
  return parent;
}

async function showThisServer(): Promise<void> {
  await userEvent.click(screen.getByRole('button', { name: 'This server' }));
}

beforeEach(() => {
  // The metrics live on globalThis, so each test starts from none.
  delete (globalThis as { __aiMetrics?: unknown }).__aiMetrics;
  mockUser.mockResolvedValue({ role: 'admin' });
});

describe('DashboardPage', () => {
  it('opens on the event log from the database', async () => {
    render(await DashboardPage());

    expect(screen.getByRole('button', { name: 'All servers' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(within(card('Daily spend')).getByText('$0.50')).toBeInTheDocument();
    expect(card('Daily spend')).toHaveTextContent('of $2.00 today');
    expect(card('Daily spend')).toHaveTextContent('25%');
    expect(within(card('AI requests')).getByText('9')).toBeInTheDocument();
    expect(within(card('Pending requests')).getByText('1')).toBeInTheDocument();
    const row = screen.getByRole('row', { name: /AI requests/ });
    expect(row).toHaveTextContent('2 cap reached');
  });

  it('opens for an admin only, with a link to the account requests', async () => {
    jest.mocked(loadStoredStats).mockClear();
    mockUser.mockRejectedValueOnce(new Error('redirect to sign in'));
    await expect(DashboardPage()).rejects.toThrow('redirect to sign in');
    mockUser.mockResolvedValue({ role: 'user' });
    await expect(DashboardPage()).rejects.toThrow('not found');
    expect(loadStoredStats).not.toHaveBeenCalled();

    mockUser.mockResolvedValue({ role: 'admin' });
    render(await DashboardPage());
    expect(
      screen.getByRole('link', { name: 'Review accounts' }),
    ).toHaveAttribute('href', '/admin/requests');
  });

  it('says so when this server has no requests yet', async () => {
    render(await DashboardPage());
    await showThisServer();

    expect(screen.getByText('No requests yet')).toBeInTheDocument();
    expect(within(card('Requests')).getByText('0')).toBeInTheDocument();
    expect(within(card('Cache hit rate')).getByText('—')).toBeInTheDocument();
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
    await showThisServer();

    expect(within(card('Requests')).getByText('4')).toBeInTheDocument();
    expect(within(card('Cache hit rate')).getByText('33%')).toBeInTheDocument();
    expect(
      within(card('Median response')).getByText('1.00 s'),
    ).toBeInTheDocument();
    expect(within(card('Total cost')).getByText('$0.0200')).toBeInTheDocument();
    expect(
      screen.getByText('Rate limited', { selector: 'strong' }),
    ).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Recent requests' });
    // A header and 4 rows.
    expect(within(table).getAllByRole('row')).toHaveLength(5);
    expect(within(table).getByText('Cache hit')).toBeInTheDocument();
    expect(within(table).getAllByText('900 / 40')).toHaveLength(3);
  });

  it('does not show a false $0 when the model has no known price', async () => {
    recordMetric(modelCall({ model: 'some-future-model', costUsd: null }));

    render(await DashboardPage());
    await showThisServer();

    expect(within(card('Total cost')).getByText('—')).toBeInTheDocument();
    expect(
      within(card('Total cost')).getByText(
        'Not counted: 1 AI calls with no known price',
      ),
    ).toBeInTheDocument();
  });

  it('never names the AI vendor or model', async () => {
    recordMetric(modelCall({ model: 'claude-haiku-5-5' }));
    recordMetric(modelCall({ model: 'claude-sonnet-5-5' }));

    const { container } = render(await DashboardPage());
    await showThisServer();

    expect(container.textContent).not.toMatch(/claude|haiku|sonnet|opus/i);
    const table = screen.getByRole('table', { name: 'Recent requests' });
    expect(within(table).getAllByText('AI answer')).toHaveLength(2);
  });
});
