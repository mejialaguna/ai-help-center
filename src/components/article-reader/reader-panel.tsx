'use client';

import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { ReactNode, RefObject } from 'react';

import { Icon } from '@/components/icons';
import { PRIMARY } from '@/components/modal';

const small = '(width < 820px)';
function subscribe(update: () => void): () => void {
  const media = window.matchMedia?.(small);
  media?.addEventListener?.('change', update);
  return () => media?.removeEventListener?.('change', update);
}

export function ReaderPanel({
  sheet,
  children,
  busy,
  starter,
  onStarter,
  onOpen,
}: {
  sheet: RefObject<HTMLDialogElement | null>;
  children: ReactNode;
  busy: boolean;
  starter?: string;
  onStarter: (value: string) => void;
  onOpen: () => void;
}): ReactNode {
  const mobile = useSyncExternalStore(
    subscribe,
    () => window.matchMedia?.(small).matches ?? false,
    () => false,
  );
  const trigger = useRef<HTMLButtonElement>(null);
  const started = useRef(false);

  useEffect(() => {
    const dialog = sheet.current;
    const viewport = window.visualViewport;
    if (!dialog || !viewport) return;
    // Some mobile keyboards shrink only the visual viewport.
    function resize(): void {
      if (!dialog || !viewport) return;
      const inset = Math.max(
        0,
        window.innerHeight - viewport.height - viewport.offsetTop,
      );
      dialog.style.setProperty('bottom', `${inset}px`);
      dialog.style.setProperty('max-height', `${viewport.height}px`);
    }
    resize();
    viewport.addEventListener('resize', resize);
    viewport.addEventListener('scroll', resize);
    return () => {
      viewport.removeEventListener('resize', resize);
      viewport.removeEventListener('scroll', resize);
    };
  }, [mobile, sheet]);

  useEffect(() => {
    if (
      !starter ||
      location.hash !== '#ask-first' ||
      started.current ||
      mobile !== Boolean(window.matchMedia?.(small).matches)
    )
      return;
    started.current = true;
    trigger.current?.focus();
    sheet.current?.showModal();
    onStarter(starter);
  }, [mobile, starter, sheet, onStarter]);

  if (!mobile) {
    return (
      <aside
        aria-labelledby='ask-heading'
        className='sticky top-24 flex max-h-[max(24rem,calc(100dvh-212px))] flex-col rounded-2xl border border-line bg-white p-5 shadow-sm max-[820px]:hidden'
      >
        {children}
      </aside>
    );
  }
  return (
    <>
      <button
        type='button'
        ref={trigger}
        aria-haspopup='dialog'
        onClick={() => {
          sheet.current?.showModal();
          onOpen();
        }}
        className={`${PRIMARY} fixed right-5 bottom-[calc(12px+env(safe-area-inset-bottom))] z-40 min-h-12! rounded-full! shadow-lg`}
      >
        <Icon name='sparkle' size={18} />
        {busy ? 'Answering…' : 'Ask AI'}
      </button>
      <dialog
        ref={sheet}
        aria-labelledby='ask-heading'
        className='reader-sheet fixed inset-x-0 top-auto bottom-0 m-0 h-[85dvh] w-full max-w-none flex-col rounded-t-3xl bg-white px-5 pt-4 pb-[max(16px,env(safe-area-inset-bottom))] text-night open:flex backdrop:bg-black/40'
        onClick={(event) => {
          if (
            event.target === event.currentTarget &&
            event.clientY < event.currentTarget.getBoundingClientRect().top
          )
            event.currentTarget.close();
        }}
      >
        {children}
      </dialog>
    </>
  );
}
