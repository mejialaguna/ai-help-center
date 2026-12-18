'use client';

import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';

import { useRouter } from 'next/navigation';

import { dollars } from '@/components/use-usage/usage-line';

/** The highest allowance the server accepts (MAX_DAILY_BUDGET_USD). */
const MAX_USD = 1000;

async function save(
  userId: string,
  usd: number | null,
): Promise<string | null> {
  try {
    const response = await fetch(`/api/admin/users/${userId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dailyBudgetUsd: usd }),
    });
    if (response.ok) {
      return null;
    }
    const payload = (await response.json().catch(() => null)) as {
      error?: string;
    } | null;
    return payload?.error ?? 'It failed. Try again.';
  } catch {
    return 'The request failed. Try again.';
  }
}

/**
 * The Daily AI allowance cell of one user row: what they spent today, and a
 * field to change their allowance. It applies from their next request, and
 * refills each day at midnight UTC to this amount.
 */
export function UserBudgetControl({
  userId,
  username,
  budgetUsd,
  spentUsd,
  custom,
  defaultUsd,
}: {
  userId: string;
  username: string;
  budgetUsd: number;
  spentUsd: number;
  /** True when an admin set this allowance; false for the default. */
  custom: boolean;
  defaultUsd: number;
}): ReactNode {
  const router = useRouter();
  const [value, setValue] = useState(budgetUsd.toFixed(2));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  async function apply(usd: number | null): Promise<void> {
    setBusy(true);
    setError(null);
    setSaved(false);
    const failure = await save(userId, usd);
    setBusy(false);
    if (failure) {
      setError(failure);
      return;
    }
    setValue((usd ?? defaultUsd).toFixed(2));
    setSaved(true);
    router.refresh();
  }

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    // Number('') is 0: an empty field must not save a $0 allowance.
    const usd = value.trim() === '' ? NaN : Number(value);
    if (!Number.isFinite(usd) || usd < 0 || usd > MAX_USD) {
      setError(`Enter an amount from $0 to ${dollars(MAX_USD)}.`);
      return;
    }
    void apply(Math.round(usd * 100) / 100);
  }

  const inputId = `budget-${userId}`;
  return (
    <td>
      <p className='text-[0.9375rem]'>
        Used {dollars(spentUsd)} of {dollars(budgetUsd)} today
        {!custom && <span className='text-muted'> (default)</span>}
      </p>
      <form
        onSubmit={submit}
        className='mt-1.5 flex flex-wrap items-center gap-2'
      >
        <label htmlFor={inputId} className='sr-only'>
          Daily AI allowance for {username}, in dollars
        </label>
        <span aria-hidden='true'>$</span>
        <input
          id={inputId}
          type='number'
          inputMode='decimal'
          required
          min={0}
          max={MAX_USD}
          step={0.01}
          value={value}
          onChange={(event) => {
            setValue(event.target.value);
            setSaved(false);
          }}
          className='field min-h-9 w-24 text-base'
        />
        <button
          type='submit'
          disabled={busy}
          className='btn btn-outline btn-small'
        >
          {busy ? 'Saving…' : 'Save'}
        </button>
        {custom && (
          <button
            type='button'
            disabled={busy}
            onClick={() => void apply(null)}
            className='link text-[0.9375rem]'
          >
            Use the default ({dollars(defaultUsd)})
          </button>
        )}
      </form>
      {saved && (
        <p role='status' className='mt-1 text-[0.9375rem] text-cyan-ink'>
          Saved. It applies from their next request.
        </p>
      )}
      {error && (
        <p role='alert' className='mt-1 text-[0.9375rem] text-magenta-ink'>
          {error}
        </p>
      )}
    </td>
  );
}
