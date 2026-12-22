import { render, screen } from '@testing-library/react';

import DashboardPreview from './page';

// A public page must not even import these modules.
jest.mock('@/lib/dashboard-data', () => {
  throw new Error('Unexpected stored stats');
});
jest.mock('@/lib/metrics', () => {
  throw new Error('Unexpected live metrics');
});
jest.mock('@/lib/current-user', () => {
  throw new Error('Unexpected account lookup');
});
jest.mock('@/lib/db/client', () => {
  throw new Error('Unexpected database access');
});

it('renders read-only synthetic metrics without server data or export controls', () => {
  const { container } = render(<DashboardPreview />);
  expect(screen.getByText(/Synthetic data only/)).toBeVisible();
  for (const label of [
    'Median latency',
    'Tokens',
    'Cost per request',
    'Cache hit rate',
    'Eval results',
    'Errors',
    'Model usage',
  ]) {
    expect(screen.getByText(label)).toBeVisible();
  }
  expect(screen.getByText('$0.0024')).toBeVisible();
  expect(
    container.querySelector(
      'button,form,a[download],a[href^="/api"],a[href^="/dashboard"]',
    ),
  ).toBeNull();
});
