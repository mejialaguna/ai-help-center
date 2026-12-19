import type { UsageInfo } from '@/lib/ai/types';

export function dollars(usd: number): string {
  return `$${usd.toFixed(2)}`;
}

/**
 * What is left today, on both caps: "7 of 10 free AI requests and $0.62 of
 * $1.00 left today". An admin has no daily caps, and the line says so.
 */
export function usageLine(usage: UsageInfo): string | null {
  if (usage.kind === 'admin') {
    return 'No daily AI limits for admins: no requests cap, no allowance.';
  }
  if (usage.limit === null || usage.remaining === null) {
    return null;
  }
  const who = usage.kind === 'visitor' ? 'free AI requests' : 'AI requests';
  const requests = `${usage.remaining} of ${usage.limit} ${who}`;
  if (usage.budgetUsd === null || usage.budgetRemainingUsd === null) {
    return `${requests} left today`;
  }
  return `${requests} and ${dollars(usage.budgetRemainingUsd)} of ${dollars(usage.budgetUsd)} left today`;
}

/**
 * The daily caps in one phrase, for the cap dialog: "10 AI requests or
 * $1.00 of AI use per day, whichever runs out first".
 */
export function capsPhrase(
  usage: Pick<UsageInfo, 'limit' | 'budgetUsd'>,
): string {
  const requests = `${usage.limit ?? 'a set number of'} AI requests`;
  return usage.budgetUsd === null
    ? `${requests} per day`
    : `${requests} or ${dollars(usage.budgetUsd)} of AI use per day, whichever runs out first`;
}
