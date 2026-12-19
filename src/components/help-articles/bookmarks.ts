'use client';

import { useMemo, useSyncExternalStore } from 'react';

/*
 * Saved help articles: a list of slugs in this browser's localStorage. No
 * account needed, and nothing goes to the server.
 */

const KEY = 'help-bookmarks';
const CHANGE = 'help-bookmarks-change';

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
  try {
    return window.localStorage.getItem(KEY) ?? '[]';
  } catch {
    // Storage can be blocked, e.g. in some private windows.
    return '[]';
  }
}

function parse(raw: string): string[] {
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value)
      ? value.filter((slug): slug is string => typeof slug === 'string')
      : [];
  } catch {
    return [];
  }
}

export interface Bookmarks {
  saved: string[];
  isSaved: (slug: string) => boolean;
  /** Adds or removes the slug. Answers true when it is now saved. */
  toggle: (slug: string) => boolean;
}

export function useBookmarks(): Bookmarks {
  // The server and the first render see none, so hydration matches.
  const raw = useSyncExternalStore(subscribe, read, () => '[]');
  return useMemo(() => {
    const saved = parse(raw);
    return {
      saved,
      isSaved: (slug) => saved.includes(slug),
      toggle: (slug) => {
        const now = parse(read());
        const next = now.includes(slug)
          ? now.filter((entry) => entry !== slug)
          : [...now, slug];
        try {
          window.localStorage.setItem(KEY, JSON.stringify(next));
        } catch {
          // Not saved; the button simply stays as it was.
        }
        window.dispatchEvent(new Event(CHANGE));
        return next.includes(slug);
      },
    };
  }, [raw]);
}
