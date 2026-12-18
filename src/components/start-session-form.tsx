'use client';

import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';

import { useRouter } from 'next/navigation';

import {
  MAX_DOCUMENT_CHARS,
  MAX_PASTE_CHARS,
  MIN_DOCUMENT_CHARS,
} from '@/lib/sources/limits';

function count(value: number): string {
  return value.toLocaleString('en-US');
}

type Mode = 'url' | 'text';

const tabClass = (active: boolean): string =>
  `rounded px-3 py-1.5 text-sm font-semibold ${
    active ? 'bg-stone-900 text-white' : 'text-stone-700 hover:bg-stone-100'
  }`;

export function StartSessionForm(): ReactNode {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>('url');
  const [url, setUrl] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const response = await fetch('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          mode === 'url' ? { type: 'url', url } : { type: 'text', text },
        ),
      });
      const payload = (await response.json().catch(() => null)) as {
        slug?: string;
        error?: string;
      } | null;
      if (!response.ok || !payload?.slug) {
        setError(payload?.error ?? 'Something went wrong. Try again.');
        setBusy(false);
        return;
      }
      router.push(`/help/${payload.slug}`);
    } catch {
      setError('The request failed. Check your connection and try again.');
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={(event) => void start(event)}
      className='rounded-lg border border-stone-300 bg-white p-6'
    >
      <div role='group' aria-label='What to read' className='flex gap-1'>
        <button
          type='button'
          aria-pressed={mode === 'url'}
          onClick={() => setMode('url')}
          className={tabClass(mode === 'url')}
        >
          URL
        </button>
        <button
          type='button'
          aria-pressed={mode === 'text'}
          onClick={() => setMode('text')}
          className={tabClass(mode === 'text')}
        >
          Text
        </button>
      </div>

      {mode === 'url' ? (
        <div className='mt-4'>
          <label htmlFor='source-url' className='text-sm font-semibold'>
            Web page address
          </label>
          <input
            id='source-url'
            type='url'
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            required
            maxLength={2048}
            placeholder='https://example.com/help/refunds'
            className='mt-1 w-full rounded border border-stone-400 px-3 py-2'
          />
          <p className='mt-1 text-xs text-stone-600'>
            The server reads the page once and keeps the main text. Pages that
            need a login or JavaScript will not work: use Text for those.
          </p>
        </div>
      ) : (
        <div className='mt-4'>
          <label htmlFor='source-text' className='text-sm font-semibold'>
            Text to read
          </label>
          <textarea
            id='source-text'
            value={text}
            onChange={(event) => setText(event.target.value)}
            required
            minLength={MIN_DOCUMENT_CHARS}
            // Above the AI limit on purpose: the server cuts the extra and the
            // page warns. A browser cut at the AI limit would be silent.
            maxLength={MAX_PASTE_CHARS}
            aria-describedby='source-text-count'
            rows={8}
            placeholder='Paste a help article, a policy, a README…'
            className='mt-1 w-full rounded border border-stone-400 px-3 py-2'
          />
          <p id='source-text-count' className='mt-1 text-xs text-stone-600'>
            {count(text.length)} / {count(MAX_DOCUMENT_CHARS)} characters. A
            blank line starts a new paragraph.
          </p>
          {text.length > MAX_DOCUMENT_CHARS && (
            <p
              role='status'
              className='mt-2 rounded border border-amber-400 bg-amber-50 p-2 text-sm'
            >
              This text is longer than the {count(MAX_DOCUMENT_CHARS)}-character
              limit. The AI reads only about the first{' '}
              {count(MAX_DOCUMENT_CHARS)} characters. To use a later part, paste
              only that part.
            </p>
          )}
        </div>
      )}

      <button
        type='submit'
        disabled={busy}
        className='mt-4 rounded-md bg-stone-900 px-5 py-2 text-sm font-semibold text-white hover:bg-stone-700 disabled:opacity-50'
      >
        {busy ? 'Reading…' : 'Go'}
      </button>

      {error && (
        <p
          role='alert'
          className='mt-3 rounded border border-red-400 p-2 text-sm'
        >
          {error}
        </p>
      )}
      <p className='mt-4 text-xs text-stone-600'>
        Do not paste private or personal information. Your sessions are saved in
        My sessions, where only you can open them: 24 hours in this browser, or
        30 days when you are signed in.
      </p>
    </form>
  );
}
