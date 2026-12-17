'use client';

import { useCallback, useEffect, useState } from 'react';

import type { UsageInfo } from '@/lib/ai/types';

export interface Account {
  email: string;
  role: 'user' | 'admin';
}

interface UsageState {
  usage: UsageInfo | null;
  user: Account | null;
  setUsage: (usage: UsageInfo) => void;
  refresh: () => Promise<void>;
}

interface UsagePayload {
  usage: UsageInfo;
  user: Account | null;
}

async function fetchUsage(): Promise<UsagePayload | null> {
  try {
    const response = await fetch('/api/usage', { cache: 'no-store' });
    return response.ok ? ((await response.json()) as UsagePayload) : null;
  } catch {
    // The counter is a hint. The server enforces the cap either way.
    return null;
  }
}

/** What the visitor has left today, from GET /api/usage. */
export function useUsage(): UsageState {
  const [usage, setUsage] = useState<UsageInfo | null>(null);
  const [user, setUser] = useState<Account | null>(null);

  const refresh = useCallback(async (): Promise<void> => {
    const payload = await fetchUsage();
    if (payload) {
      setUsage(payload.usage);
      setUser(payload.user);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void fetchUsage().then((payload) => {
      if (active && payload) {
        setUsage(payload.usage);
        setUser(payload.user);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  return { usage, user, setUsage, refresh };
}
