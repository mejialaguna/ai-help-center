'use client';

import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';

/**
 * A yes/no pop-up. A native <dialog> opened with showModal() keeps keyboard
 * focus inside, closes on Escape (as Cancel), and hides the page behind it
 * from screen readers.
 */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  danger = false,
  busy = false,
  error,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  busy?: boolean;
  error?: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}): ReactNode {
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const element = dialog.current;
    if (!element) {
      return;
    }
    if (open && !element.open) {
      element.showModal();
    } else if (!open && element.open) {
      element.close();
    }
  }, [open]);

  return (
    <dialog
      ref={dialog}
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
      aria-labelledby='confirm-title'
      className='m-auto w-full max-w-sm rounded-lg border border-stone-300 p-6 text-left shadow-xl backdrop:bg-stone-900/50'
    >
      <h2 id='confirm-title' className='font-serif text-xl font-bold'>
        {title}
      </h2>
      <div className='mt-3 text-sm text-stone-700'>{children}</div>
      {error && (
        <p
          role='alert'
          className='mt-3 rounded border border-red-400 p-2 text-sm'
        >
          {error}
        </p>
      )}
      <div className='mt-5 flex gap-3'>
        <button
          type='button'
          disabled={busy}
          onClick={onConfirm}
          className={`rounded-md px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 ${
            danger
              ? 'bg-red-700 hover:bg-red-800'
              : 'bg-stone-900 hover:bg-stone-700'
          }`}
        >
          {busy ? 'Working…' : confirmLabel}
        </button>
        <button
          type='button'
          onClick={onCancel}
          className='rounded-md border border-stone-400 px-4 py-2 text-sm font-semibold hover:bg-stone-100'
        >
          Cancel
        </button>
      </div>
    </dialog>
  );
}
