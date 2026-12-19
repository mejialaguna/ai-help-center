import type { UsageInfo } from '@/lib/ai/types';

import { capsPhrase, usageLine } from './usage-line';

const visitor: UsageInfo = {
  kind: 'visitor',
  limit: 10,
  used: 3,
  remaining: 7,
  budgetUsd: 1,
  spentUsd: 0.38,
  budgetRemainingUsd: 0.62,
};

describe('usageLine', () => {
  it('shows both caps', () => {
    expect(usageLine(visitor)).toBe(
      '7 of 10 free AI requests and $0.62 of $1.00 left today',
    );
    expect(
      usageLine({ ...visitor, kind: 'user', limit: 100, remaining: 99 }),
    ).toBe('99 of 100 AI requests and $0.62 of $1.00 left today');
  });

  it('tells an admin there are no daily caps', () => {
    expect(
      usageLine({
        ...visitor,
        kind: 'admin',
        limit: null,
        remaining: null,
        budgetUsd: null,
        budgetRemainingUsd: null,
      }),
    ).toBe('No daily AI limits for admins: no requests cap, no allowance.');
  });
});

describe('capsPhrase', () => {
  it('names both caps, or only the count when there is no allowance', () => {
    expect(capsPhrase(visitor)).toBe(
      '10 AI requests or $1.00 of AI use per day, whichever runs out first',
    );
    expect(capsPhrase({ limit: 10, budgetUsd: null })).toBe(
      '10 AI requests per day',
    );
  });
});
