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
      className='m-auto w-full max-w-sm border-2 border-ink bg-sheet p-6 text-left text-ink backdrop:bg-ink/50'
    >
      <h2 id='confirm-title' className='text-2xl font-semibold'>
        {title}
      </h2>
      <div className='mt-3 leading-relaxed'>{children}</div>
      {error && (
        <p role='alert' className='alert mt-4'>
          {error}
        </p>
      )}
      <div className='mt-6 flex flex-wrap gap-3'>
        <button
          type='button'
          disabled={busy}
          onClick={onConfirm}
          className={danger ? 'btn btn-danger' : 'btn'}
        >
          {busy ? 'Working…' : confirmLabel}
        </button>
        <button type='button' onClick={onCancel} className='btn btn-outline'>
          Cancel
        </button>
      </div>
    </dialog>
  );
}
