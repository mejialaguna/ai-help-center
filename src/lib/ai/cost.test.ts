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
    expect(budgetCostUsd(usage, 'some-future-model')).toBe(5);
  });

  it('uses the real price for a known model', () => {
    expect(budgetCostUsd(usage, 'claude-opus-5-5')).toBe(4);
  });

  it('reserves the input and the full output cap', () => {
    // 3,000 characters is about 1,000 tokens, plus 1,000 for the prompt.
    expect(reserveCostUsd(3000, 4096, 'claude-opus-5-5')).toBeCloseTo(
      (2000 * 4 + 4096 * 20) / 1_000_000,
    );
  });
});
