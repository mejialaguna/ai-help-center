/** @jest-environment node */
import { env } from '@/env';
import { createMockProvider } from '@/lib/ai/mock-provider';
import type { AiProvider, AiStreamEvent } from '@/lib/ai/types';
import { ADMIN_BUDGET_MULTIPLE } from '@/lib/caps';
import { getDb } from '@/lib/db/client';
import { addSpend, utcDay } from '@/lib/usage';
import { makeUser } from '@/test/server';

import { POST } from './route';

// The site's daily budget switches the site to demo mode only when a paid
// provider is on, so these tests turn one on. The "paid" provider is the
// mock in disguise: no network, no key, no cost. The route sees a provider
// that is not its own mock, as it would see the real one.
const mockRun = jest.fn();
jest.mock('@/env', () => {
  const actual = jest.requireActual<{ env: Record<string, unknown> }>('@/env');
  return { env: { ...actual.env, AI_PROVIDER: 'anthropic' } };
});
jest.mock('@/lib/ai/anthropic-provider', () => {
  const actual = jest.requireActual<Record<string, unknown>>(
    '@/lib/ai/anthropic-provider',
  );
  const provider: AiProvider = {
    name: 'anthropic',
    run: (task, options) =>
      mockRun(task, options) as ReturnType<AiProvider['run']>,
  };
  return { ...actual, anthropicProvider: provider };
});

const stand = createMockProvider({ chunkDelayMs: 0 });

beforeEach(() => {
  mockRun.mockReset();
  mockRun.mockImplementation((...args: Parameters<AiProvider['run']>) =>
    stand.run(...args),
  );
});

async function ask(
  cookie: string,
  ip: string,
  question: string,
): Promise<AiStreamEvent | undefined> {
  const response = await POST(
    new Request('http://localhost/api/ai', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        origin: 'http://localhost',
        'x-forwarded-for': ip,
        cookie,
      },
      body: JSON.stringify({
        kind: 'ask',
        slug: 'payment-reminders',
        question,
      }),
    }),
  );
  expect(response.status).toBe(200);
  const text = await response.text();
  return text
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as AiStreamEvent)
    .at(-1);
}

describe('POST /api/ai past the daily budget', () => {
  it('keeps an admin on the AI model, and switches a user to demo mode', async () => {
    const db = await getDb();
    await addSpend(db, utcDay(), env.DAILY_BUDGET_USD + 1);
    const admin = await makeUser(db, 'budget-admin@example.com', 'admin');
    const reader = await makeUser(db, 'budget-user@example.com', 'user');

    const forAdmin = await ask(
      admin.cookie,
      '10.7.0.1',
      'When do reminders stop?',
    );
    expect(forAdmin).toMatchObject({ type: 'done' });
    expect(forAdmin).not.toHaveProperty('budgetReached');
    expect(mockRun).toHaveBeenCalledTimes(1);

    const forUser = await ask(
      reader.cookie,
      '10.7.0.2',
      'Can I turn reminders off?',
    );
    expect(forUser).toMatchObject({ type: 'done', budgetReached: true });
    // The user's answer came from demo mode, not from the "paid" provider.
    expect(mockRun).toHaveBeenCalledTimes(1);
  });

  it(`switches an admin to demo mode at ${ADMIN_BUDGET_MULTIPLE} times the budget`, async () => {
    const db = await getDb();
    await addSpend(db, utcDay(), env.DAILY_BUDGET_USD * ADMIN_BUDGET_MULTIPLE);
    const admin = await makeUser(db, 'ceiling-admin@example.com', 'admin');

    const forAdmin = await ask(
      admin.cookie,
      '10.7.0.3',
      'Which plans include automatic reminders?',
    );
    expect(forAdmin).toMatchObject({ type: 'done', budgetReached: true });
    expect(mockRun).not.toHaveBeenCalled();
  });
});
