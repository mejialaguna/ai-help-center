import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { summarizeMetrics } from '@/lib/metrics';
import type { MetricEvent } from '@/lib/metrics';

import { AiDashboard } from './ai-dashboard';
import {
  activityRows,
  allServersCsv,
  requestRow,
  thisServerCsv,
} from './dashboard-rows';

import type { AllServersData, ThisServerData } from './dashboard-rows';

const event: MetricEvent = {
  at: Date.UTC(2026, 11, 18, 20, 28, 11),
  kind: 'lesson',
  slug: 'photosynthesis',
  status: 'ok',
  outcome: {
    provider: 'anthropic',
    model: 'claude-sonnet-5-5',
    cached: false,
    degraded: false,
    costUsd: 0.0065,
    ms: 1340,
    ttftMs: 240,
    usage: {
      inputTokens: 800,
      outputTokens: 300,
      cacheReadTokens: 100,
      cacheWriteTokens: 0,
    },
  },
};

const allServers: AllServersData = {
  counts: [
    { type: 'auth.signin', status: 'ok', count: 1 },
    { type: 'auth.signin', status: 'deactivated', count: 1 },
    { type: 'auth.signin', status: 'failed', count: 1 },
    { type: 'ai.request', status: 'ok', count: 7 },
    { type: 'ai.request', status: 'budget_demo', count: 2 },
  ],
  spentTodayUsd: 0.04,
  budgetUsd: 2,
  pendingRequests: 0,
};

const thisServer: ThisServerData = {
  summary: summarizeMetrics([event]),
  recent: [requestRow(event)],
  demoMode: false,
  rateLimitPerMinute: 10,
};

describe('requestRow', () => {
  it('keeps the numbers and drops the provider and the model', () => {
    const row = requestRow(event);
    expect(JSON.stringify(row)).not.toMatch(/anthropic|claude|sonnet/i);
    expect(row).toMatchObject({
      feature: 'Lesson',
      result: 'AI answer',
      ok: true,
      tokensIn: 900,
      tokensOut: 300,
    });
  });

  it('names each kind of result', () => {
    const outcome = event.outcome;
    if (!outcome) {
      throw new Error('fixture has an outcome');
    }
    expect(
      requestRow({ ...event, outcome: { ...outcome, cached: true } }).result,
    ).toBe('Cache hit');
    expect(
      requestRow({ ...event, outcome: { ...outcome, degraded: true } }),
    ).toMatchObject({ result: 'Fallback', ok: false });
    expect(
      requestRow({ ...event, outcome: { ...outcome, provider: 'mock' } })
        .result,
    ).toBe('Demo answer');
    expect(
      requestRow({ ...event, status: 'rate_limited', outcome: undefined }),
    ).toMatchObject({ result: 'Rate limited', ok: false, tokensIn: null });
  });
});

describe('activityRows', () => {
  it('counts a budget demo answer as worked, and lists it', () => {
    const [ai, signIn] = activityRows(allServers.counts);
    expect(ai).toMatchObject({
      label: 'AI requests',
      worked: 9,
      issues: 0,
      breakdown: '2 demo answer (budget used up)',
    });
    expect(signIn).toMatchObject({
      label: 'Sign-ins',
      worked: 1,
      issues: 2,
      breakdown: '1 deactivated, 1 failed',
    });
  });
});

describe('CSV export', () => {
  it('quotes every cell and defuses spreadsheet formulas', () => {
    const csv = allServersCsv({
      ...allServers,
      counts: [{ type: '=HYPERLINK("x")', status: 'ok', count: 1 }],
    });
    expect(csv).toContain('"\'=HYPERLINK(""x"")","1","0","All successful"');
    expect(csv).toContain('"AI spend today (USD)","0.0400"');
  });

  it('has the summary and one line per recent request', () => {
    const lines = thisServerCsv(thisServer).split('\r\n');
    expect(lines[2]).toMatch(/^"1","1","0%","1340"/);
    expect(lines.at(-1)).toBe(
      '"2026-12-18T20:28:11.000Z","Lesson","photosynthesis","AI answer","1340","240","900","300","0.0065"',
    );
  });
});

function blobText(blob: Blob | undefined): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!blob) {
      reject(new Error('no blob'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('read failed'));
    reader.readAsText(blob);
  });
}

describe('AiDashboard', () => {
  beforeEach(() => {
    // jsdom has no layout, so it has no scrollIntoView.
    Element.prototype.scrollIntoView = jest.fn();
  });

  it('switches tabs and filters the event log to issues', async () => {
    render(
      <AiDashboard
        allServers={allServers}
        thisServer={thisServer}
        isAdmin={false}
      />,
    );
    expect(
      screen.getByRole('row', { name: /AI requests/ }),
    ).toBeInTheDocument();

    await userEvent.click(
      screen.getByRole('button', { name: 'View breakdown' }),
    );
    expect(
      screen.queryByRole('row', { name: /AI requests/ }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('row', { name: /Sign-ins/ })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'This server' }));
    expect(screen.getByText('20:28:11')).toBeInTheDocument();
    expect(screen.getAllByText('1.34 s')).toHaveLength(2);
  });

  it('says so when the database did not answer', () => {
    render(
      <AiDashboard allServers={null} thisServer={thisServer} isAdmin={false} />,
    );
    expect(screen.getByText(/database did not answer/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export CSV' })).toBeDisabled();
  });

  it('downloads the tab on show as CSV', async () => {
    const created: Blob[] = [];
    URL.createObjectURL = jest.fn((blob: Blob) => {
      created.push(blob);
      return 'blob:test';
    });
    URL.revokeObjectURL = jest.fn();
    const click = jest
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);

    render(
      <AiDashboard
        allServers={allServers}
        thisServer={thisServer}
        isAdmin={false}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'This server' }));
    await userEvent.click(screen.getByRole('button', { name: 'Export CSV' }));

    expect(click).toHaveBeenCalledTimes(1);
    expect(await blobText(created[0])).toBe(thisServerCsv(thisServer));
    click.mockRestore();
  });
});
