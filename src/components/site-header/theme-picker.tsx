'use client';

import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';

import { Icon } from '@/components/icons';

function applyTheme(preference: string): void {
  const dark =
    preference === 'dark' ||
    (preference === 'system' &&
      window.matchMedia?.('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}

export function ThemePicker(): ReactNode {
  const select = useRef<HTMLSelectElement>(null);

  useEffect(() => {
    const control = select.current;
    if (!control) return;
    const media = window.matchMedia?.('(prefers-color-scheme: dark)');
    const restore = (): void => {
      let saved = null;
      try {
        saved = localStorage.getItem('help-theme');
      } catch {
        // Browsers can disable storage.
      }
      control.value = saved === 'dark' || saved === 'light' ? saved : 'system';
      applyTheme(control.value);
    };
    const sync = (event: StorageEvent): void => {
      if (event.key === 'help-theme' || event.key === null) restore();
    };
    const update = (): void => applyTheme(control.value);
    restore();
    media?.addEventListener('change', update);
    window.addEventListener('storage', sync);
    return () => {
      media?.removeEventListener('change', update);
      window.removeEventListener('storage', sync);
    };
  }, []);

  return (
    <label
      title='Color theme'
      className='relative inline-flex h-10 min-w-10 shrink-0 items-center justify-center gap-1.5 rounded-full text-sm font-medium hover:bg-paper hover:text-rose-ink focus-within:outline-2 focus-within:outline-rose min-[1200px]:px-3'
    >
      <svg
        width='20'
        height='20'
        viewBox='0 0 24 24'
        fill='none'
        stroke='currentColor'
        strokeWidth='1.8'
        strokeLinecap='round'
        aria-hidden='true'
      >
        <circle cx='12' cy='12' r='9' />
        <path d='M12 3a9 9 0 0 1 0 18Z' fill='currentColor' />
      </svg>
      <span className='max-[1200px]:sr-only'>Theme</span>
      <Icon name='down' size={14} className='max-[1200px]:hidden' />
      <select
        className='absolute inset-0 h-full w-full cursor-pointer opacity-0'
        ref={select}
        defaultValue='system'
        onChange={(event) => {
          const value = event.currentTarget.value;
          applyTheme(value);
          try {
            localStorage.setItem('help-theme', value);
          } catch {
            // The current page still uses the selected theme.
          }
        }}
      >
        <option value='light'>Light</option>
        <option value='dark'>Dark</option>
        <option value='system'>System</option>
      </select>
    </label>
  );
}
