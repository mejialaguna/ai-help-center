'use client';

import { useMemo, useSyncExternalStore } from 'react';

/*
 * The teacher requests whose news ("is ready", "can already help") this
 * browser has shown. Each is shown once: the line goes away after a few
 * seconds or a click, and stays away. Kept in localStorage: nothing goes to
 * the server.
 */

const KEY = 'teacher-requests-seen';
const CHANGE = 'teacher-requests-seen-change';
/** The newest ids kept: a learner has at most a few requests a day. */
const MAX_IDS = 50;

/**
 * Ids localStorage would not take (blocked, or full): those lines stay away
 * until a reload.
 */
let memory: string[] = [];

function subscribe(onChange: () => void): () => void {
  // 'storage' fires for other tabs; CHANGE for this one.
  window.addEventListener('storage', onChange);
  window.addEventListener(CHANGE, onChange);
  return () => {
    window.removeEventListener('storage', onChange);
    window.removeEventListener(CHANGE, onChange);
  };
}

function read(): string {
  let stored = '[]';
  try {
    stored = window.localStorage.getItem(KEY) ?? '[]';
  } catch {
    // Storage can be blocked, e.g. in some private windows.
  }
  // Ids that could not be saved (storage blocked or full) still count.
  return memory.length === 0
    ? stored
    : JSON.stringify([...new Set([...parse(stored), ...memory])]);
}

function parse(raw: string): string[] {
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value)
      ? value.filter((id): id is string => typeof id === 'string')
      : [];
  } catch {
    return [];
  }
}

export interface SeenRequests {
  /** False on the server and in the first render: nothing is known yet. */
  ready: boolean;
  isSeen: (id: string) => boolean;
  markSeen: (id: string) => void;
}

export function useSeenRequests(): SeenRequests {
  // Null on the server and while hydrating, so the first render matches.
  const raw = useSyncExternalStore(subscribe, read, () => null);
  return useMemo(() => {
    const seen = raw === null ? [] : parse(raw);
    return {
      ready: raw !== null,
      isSeen: (id) => seen.includes(id),
      markSeen: (id) => {
        const now = parse(read());
        if (now.includes(id)) {
          return;
        }
        const next = [...now, id].slice(-MAX_IDS);
        try {
          window.localStorage.setItem(KEY, JSON.stringify(next));
        } catch {
          // Not saved: the line goes away now, and shows again after a
          // reload.
          memory = next;
        }
        window.dispatchEvent(new Event(CHANGE));
      },
    };
  }, [raw]);
}
