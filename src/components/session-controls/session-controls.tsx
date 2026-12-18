'use client';

import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';

import { useRouter } from 'next/navigation';

import { ConfirmDialog } from '@/components/confirm-dialog';

const MAX_NAME_CHARS = 80;

async function send(slug: string, init: RequestInit): Promise<string | null> {
  try {
    const response = await fetch(`/api/sessions/${slug}`, init);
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

/** Rename and Delete for one row of My sessions. Delete asks first. */
export function SessionControls({
  slug,
  name,
}: {
  slug: string;
  name: string;
}): ReactNode {
  const router = useRouter();
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState(name);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function rename(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const failed = await send(slug, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: draft }),
    });
    setBusy(false);
    if (failed) {
      setError(failed);
      return;
    }
    setRenaming(false);
    router.refresh();
  }

  async function remove(): Promise<void> {
    setBusy(true);
    setError(null);
    const failed = await send(slug, { method: 'DELETE' });
    setBusy(false);
    if (failed) {
      setError(failed);
      return;
    }
    setConfirming(false);
    router.refresh();
  }

  return (
    <div className='mt-2 text-sm'>
      {renaming ? (
        <form
          onSubmit={(event) => void rename(event)}
          className='flex flex-wrap items-center gap-2'
        >
          <label htmlFor={`name-${slug}`} className='sr-only'>
            New name
          </label>
          <input
            id={`name-${slug}`}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            maxLength={MAX_NAME_CHARS}
            className='min-w-0 flex-1 rounded border border-stone-400 px-2 py-1'
          />
          <button
            type='submit'
            disabled={busy}
            className='rounded bg-stone-900 px-3 py-1 font-semibold text-white hover:bg-stone-700 disabled:opacity-50'
          >
            Save
          </button>
          <button
            type='button'
            onClick={() => {
              setRenaming(false);
              setDraft(name);
              setError(null);
            }}
            className='rounded border border-stone-400 px-3 py-1 hover:bg-stone-100'
          >
            Cancel
          </button>
        </form>
      ) : (
        <div className='flex gap-3'>
          <button
            type='button'
            onClick={() => {
              // Start from the name shown now; after a blank save that is
              // the title again.
              setDraft(name);
              setRenaming(true);
            }}
            className='underline hover:text-stone-600'
          >
            Rename
          </button>
          <button
            type='button'
            onClick={() => setConfirming(true)}
            className='text-red-800 underline hover:text-red-600'
          >
            Delete
          </button>
        </div>
      )}
      {error && !confirming && (
        <p role='alert' className='mt-1 text-red-700'>
          {error}
        </p>
      )}
      <ConfirmDialog
        open={confirming}
        title='Delete this session?'
        confirmLabel='Delete'
        danger
        busy={busy}
        error={confirming ? error : null}
        onConfirm={() => void remove()}
        onCancel={() => {
          setConfirming(false);
          setError(null);
        }}
      >
        <p>
          “{name}” and all of its questions and answers are deleted for good.
        </p>
      </ConfirmDialog>
    </div>
  );
}
