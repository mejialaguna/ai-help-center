'use client';

import { useEffect, useId, useRef, useState } from 'react';
import type { MouseEvent, ReactNode, RefObject } from 'react';

import { Icon } from '@/components/icons';

/*
 * The pop-ups, buttons and fields of the softer look (the site header, My
 * sessions, Account requests).
 */

export const BUTTON =
  'inline-flex min-h-[43px] cursor-pointer items-center justify-center gap-2.5 rounded-[9px] border px-4 text-[0.9375rem] font-semibold disabled:cursor-not-allowed disabled:opacity-60';
export const PRIMARY = `${BUTTON} border-night bg-night px-[19px] text-white hover:bg-[#36343f] hover:text-white`;
export const SECONDARY = `${BUTTON} border-[#d6d5db] bg-white hover:border-[#98969e]`;
export const DANGER = `${BUTTON} border-danger bg-danger px-[19px] text-white hover:bg-[#962029]`;
// The resting border is #8f8d99, at least 3:1 against white, so the field
// can be seen. focus:outline-2 needs no outline-none before it: in
// Tailwind 4 outline-none sets the outline style to none, and the focus
// ring would never show.
export const FIELD =
  'w-full min-h-12 rounded-[9px] border border-[#8f8d99] bg-white px-4 text-base outline-hidden placeholder:text-[#757481] focus:outline-2 focus:outline-offset-1 focus:outline-solid focus:outline-rose';
export const LABEL = 'mt-4 mb-1.5 block text-[0.9375rem] font-semibold';
export const H3 = 'mt-[22px] mb-2 font-display text-xl font-bold';

/** A longer title, such as a lesson's whole subject, is smaller and cut. */
const LONG_TITLE_CHARS = 120;

/**
 * A pop-up with a title and a close button. A native <dialog> opened with
 * showModal() keeps focus inside, closes on Escape, and hides the page
 * behind it from screen readers. A click on the dimmed page closes it too.
 *
 * - `busy`: a request is running. Escape, the × and the dimmed page do not
 *   close it, so its answer (such as a one-time password) is not lost.
 * - `initialFocus`: the element to focus when it opens, in place of the
 *   first button (the ×).
 * - `view`: when it changes, the pop-up shows another step: focus moves to
 *   the title, since the button that was focused may be gone.
 *
 * On close, focus goes back to the element that had it when the pop-up
 * opened, if that element is still on the page.
 */
export function Modal({
  title,
  onClose,
  busy = false,
  initialFocus,
  view,
  children,
}: {
  title: string;
  onClose: () => void;
  busy?: boolean;
  initialFocus?: RefObject<HTMLElement | null>;
  view?: string;
  children: ReactNode;
}): ReactNode {
  const ref = useRef<HTMLDialogElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    const opener =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    if (dialog && !dialog.open) {
      dialog.showModal();
      initialFocus?.current?.focus();
    }
    return () => {
      dialog?.close();
      // React removes the <dialog> before this runs, so the browser does
      // not give focus back by itself.
      if (opener?.isConnected) {
        opener.focus();
      }
    };
    // Runs once, when the pop-up opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const firstView = useRef(true);
  useEffect(() => {
    if (firstView.current) {
      firstView.current = false;
      return;
    }
    titleRef.current?.focus();
  }, [view]);

  function close(): void {
    if (!busy) {
      onClose();
    }
  }

  function onClick(event: MouseEvent<HTMLDialogElement>): void {
    // A click on the backdrop lands on the dialog itself, outside its box.
    if (event.target !== event.currentTarget) {
      return;
    }
    const box = event.currentTarget.getBoundingClientRect();
    const outside =
      event.clientX < box.left ||
      event.clientX > box.right ||
      event.clientY < box.top ||
      event.clientY > box.bottom;
    if (outside) {
      close();
    }
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-busy={busy || undefined}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onClick={onClick}
      className='m-auto max-h-[88dvh] w-[min(540px,94%)] rounded-[18px] border-0 bg-white p-[30px] font-ui text-base text-night shadow-[0_8px_24px_#16141d15,0_2px_5px_#16141d09] backdrop:bg-[rgba(19,17,25,0.34)] max-[640px]:p-[22px]'
    >
      <div className='mb-5 flex items-start justify-between gap-[15px]'>
        <h2
          id={titleId}
          ref={titleRef}
          tabIndex={-1}
          className={`font-display font-bold [overflow-wrap:anywhere] outline-none ${
            title.length > LONG_TITLE_CHARS
              ? 'line-clamp-4 text-lg leading-[1.4] tracking-[-0.02em]'
              : 'text-[1.875rem] leading-[1.18] tracking-[-0.035em]'
          }`}
        >
          {title}
        </h2>
        <button
          type='button'
          aria-label='Close'
          onClick={close}
          disabled={busy}
          className='grid h-9 w-9 flex-none cursor-pointer place-items-center rounded-lg hover:bg-[#ecebf0] disabled:cursor-not-allowed disabled:opacity-50'
        >
          <Icon name='close' size={22} />
        </button>
      </div>
      {children}
    </dialog>
  );
}

export function ErrorLine({
  error,
  id,
}: {
  error: string | null;
  /** For the `aria-describedby` of the field the error is about. */
  id?: string;
}): ReactNode {
  return error ? (
    <p
      id={id}
      role='alert'
      className='mt-4 text-[0.9375rem] font-semibold text-danger'
    >
      {error}
    </p>
  ) : null;
}

/** Sends a change and answers with the server's error, or null. */
export async function send(
  url: string,
  init: RequestInit,
): Promise<{ error: string | null; payload: Record<string, unknown> | null }> {
  try {
    const response = await fetch(url, init);
    const payload = (await response.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    if (response.ok) {
      return { error: null, payload };
    }
    return {
      error:
        typeof payload?.error === 'string'
          ? payload.error
          : 'It failed. Try again.',
      payload,
    };
  } catch {
    return {
      error: 'The request failed. Check your connection and try again.',
      payload: null,
    };
  }
}

export function Actions({
  busy,
  label,
  busyLabel = 'Working…',
  danger = false,
  onCancel,
}: {
  busy: boolean;
  label: string;
  busyLabel?: string;
  danger?: boolean;
  onCancel: () => void;
}): ReactNode {
  return (
    <div className='mt-6 flex flex-wrap justify-end gap-2.5'>
      <button
        type='button'
        disabled={busy}
        onClick={onCancel}
        className={SECONDARY}
      >
        Cancel
      </button>
      <button
        type='submit'
        disabled={busy}
        className={danger ? DANGER : PRIMARY}
      >
        {busy ? busyLabel : label}
      </button>
    </div>
  );
}

/**
 * A short message at the bottom of the screen that goes away by itself.
 * Each call shows it again and is announced again, even with the same text.
 */
export function useToast(): [ReactNode, (message: string) => void] {
  const [toast, setToast] = useState<{ text: string; id: number }>({
    text: '',
    id: 0,
  });
  useEffect(() => {
    if (toast.text === '') {
      return undefined;
    }
    const timer = setTimeout(
      () => setToast((current) => ({ ...current, text: '' })),
      2800,
    );
    return () => clearTimeout(timer);
  }, [toast]);
  const view = (
    // The live region stays on the page; a new span inside it is a change
    // that screen readers announce.
    <div
      role='status'
      className='fixed bottom-6 left-1/2 z-50 w-max max-w-[95%] -translate-x-1/2 rounded-[10px] bg-night px-5 py-3 font-ui text-[0.9375rem] text-white empty:hidden'
    >
      {toast.text !== '' && <span key={toast.id}>{toast.text}</span>}
    </div>
  );
  const show = (text: string): void =>
    setToast((current) => ({ text, id: current.id + 1 }));
  return [view, show];
}
