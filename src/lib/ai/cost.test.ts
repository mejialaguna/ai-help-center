import { budgetCostUsd, costUsd, reserveCostUsd } from './cost';

const usage = {
  inputTokens: 1_000_000,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
};

describe('budget costs', () => {
  it('charges an unknown model the highest known price, never zero', () => {
    expect(costUsd(usage, 'some-future-model')).toBeNull();
    // Fable, which builds new teachers, has the highest input price.
    expect(budgetCostUsd(usage, 'some-future-model')).toBe(8);
  });

  it('uses the real price for a known model', () => {
    expect(budgetCostUsd(usage, 'claude-opus-5-5')).toBe(4);
    expect(budgetCostUsd(usage, 'claude-fable-5-2')).toBe(8);
    expect(
      budgetCostUsd(
        { ...usage, inputTokens: 0, outputTokens: 1_000_000 },
        'claude-fable-5-2',
      ),
    ).toBe(40);
    expect(
      budgetCostUsd(
        { ...usage, inputTokens: 0, cacheReadTokens: 1_000_000 },
        'claude-fable-5-2',
      ),
    ).toBeCloseTo(0.2);
    // Jev bills input only, at one price for every version and alias.
    expect(budgetCostUsd(usage, 'jev-1.16.0')).toBeCloseTo(0.042);
    expect(budgetCostUsd(usage, 'jev-latest')).toBeCloseTo(0.042);
    expect(costUsd(usage, 'jev-1.14.0')).toBeCloseTo(0.042);
    expect(
      budgetCostUsd(
        { ...usage, inputTokens: 0, outputTokens: 1_000_000 },
        'jev-1.16.0',
      ),
    ).toBe(0);
  });

  it('charges Haiku its higher rate for a prompt over 100K tokens', () => {
    const at = { ...usage, inputTokens: 100_000, outputTokens: 1000 };
    expect(budgetCostUsd(at, 'claude-haiku-5-5')).toBeCloseTo(0.0105, 6);
    // Cached tokens are part of the prompt.
    expect(
      budgetCostUsd({ ...at, cacheReadTokens: 100_000 }, 'claude-haiku-5-5'),
    ).toBeCloseTo(0.0575, 6);
    // 500,000 characters, the most a file can keep, is held at that rate.
    expect(reserveCostUsd(500_000, 0, 'claude-haiku-5-5')).toBeCloseTo(
      (167_667 * 0.5) / 1_000_000,
      6,
    );
  });

  it('reserves the input and the full output cap', () => {
    // 3,000 characters is about 1,000 tokens, plus 1,000 for the prompt.
    expect(reserveCostUsd(3000, 4096, 'claude-opus-5-5')).toBeCloseTo(
      (2000 * 4 + 4096 * 20) / 1_000_000,
    );
  });
});
