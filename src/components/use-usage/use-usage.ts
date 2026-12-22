'use client';

import { useCallback, useEffect, useState } from 'react';

import type { UsageInfo } from '@/lib/ai/types';
import type { TextLimits } from '@/lib/sources/limits';

export interface Account {
  username: string | null;
  role: 'user' | 'admin';
  mustChangePassword: boolean;
}

/** The window event that makes every useUsage() load the account again. */
export const ACCOUNT_CHANGED_EVENT = 'account-changed';

/**
 * Tells the header and other useUsage() callers that the account changed
 * (for example, a temporary password was replaced), so they stop showing
 * the old state without a page reload.
 */
export function announceAccountChange(): void {
  window.dispatchEvent(new Event(ACCOUNT_CHANGED_EVENT));
}

interface UsageState {
  usage: UsageInfo | null;
  user: Account | null;
  /** The largest file this person can upload. Null: not known yet. */
  maxFileBytes: number | null;
  /** The most characters kept of a text this person brings. Null: not known. */
  maxTextChars: number | null;
  /** The longest text they can type in each place. Null: not known yet. */
  textLimits: TextLimits | null;
  setUsage: (usage: UsageInfo) => void;
  refresh: () => Promise<void>;
}

interface UsagePayload {
  usage: UsageInfo;
  user: Account | null;
  maxFileBytes?: number;
  maxTextChars?: number;
  textLimits?: TextLimits;
}

async function loadUsage(): Promise<UsagePayload | null> {
  try {
    const response = await fetch('/api/usage', { cache: 'no-store' });
    return response.ok ? ((await response.json()) as UsagePayload) : null;
  } catch {
    // The counter is a hint. The server enforces the cap either way.
    return null;
  }
}

// The header alone has two useUsage() callers, and a reader page a third.
// Calls made while one request is out share it, so a page load sends one.
let inFlight: Promise<UsagePayload | null> | null = null;

function fetchUsage(): Promise<UsagePayload | null> {
  inFlight ??= loadUsage().finally(() => {
    inFlight = null;
  });
  return inFlight;
}

/** What the visitor has left today, from GET /api/usage. */
export function useUsage(): UsageState {
  const [usage, setUsage] = useState<UsageInfo | null>(null);
  const [user, setUser] = useState<Account | null>(null);
  const [maxFileBytes, setMaxFileBytes] = useState<number | null>(null);
  const [maxTextChars, setMaxTextChars] = useState<number | null>(null);
  const [textLimits, setTextLimits] = useState<TextLimits | null>(null);

  const take = useCallback((payload: UsagePayload): void => {
    setUsage(payload.usage);
    setUser(payload.user);
    setMaxFileBytes(payload.maxFileBytes ?? null);
    setMaxTextChars(payload.maxTextChars ?? null);
    setTextLimits(payload.textLimits ?? null);
  }, []);

  const refresh = useCallback(async (): Promise<void> => {
    const payload = await fetchUsage();
    if (payload) {
      take(payload);
    }
  }, [take]);

  useEffect(() => {
    let active = true;
    void fetchUsage().then((payload) => {
      if (active && payload) {
        take(payload);
      }
    });
    return () => {
      active = false;
    };
  }, [take]);

  useEffect(() => {
    const onChange = (): void => void refresh();
    window.addEventListener(ACCOUNT_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(ACCOUNT_CHANGED_EVENT, onChange);
  }, [refresh]);

  return {
    usage,
    user,
    maxFileBytes,
    maxTextChars,
    textLimits,
    setUsage,
    refresh,
  };
}
