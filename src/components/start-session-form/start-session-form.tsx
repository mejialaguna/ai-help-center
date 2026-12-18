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
    <form onSubmit={(event) => void start(event)}>
      <div role='group' aria-label='What to read' className='flex gap-7'>
        <button
          type='button'
          aria-pressed={mode === 'url'}
          onClick={() => setMode('url')}
          className='choice'
        >
          A web page
        </button>
        <button
          type='button'
          aria-pressed={mode === 'text'}
          onClick={() => setMode('text')}
          className='choice'
        >
          Text you paste
        </button>
      </div>

      {mode === 'url' ? (
        <div className='mt-5'>
          <label htmlFor='source-url' className='label'>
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
            className='field mt-1'
          />
          <p className='help mt-2.5'>
            The page is read once and its main text kept. Pages behind a login,
            or built with JavaScript, will not work. Paste their text instead.
          </p>
        </div>
      ) : (
        <div className='mt-5'>
          <label htmlFor='source-text' className='label'>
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
            placeholder='Paste a help article, a policy or a README.'
            className='field-box mt-1.5 resize-y'
          />
          <p id='source-text-count' className='help mt-2'>
            {count(text.length)} / {count(MAX_DOCUMENT_CHARS)} characters. A
            blank line starts a new paragraph.
          </p>
          {text.length > MAX_DOCUMENT_CHARS && (
            <p role='status' className='note mt-3 font-label text-[1.0625rem]'>
              This text is longer than the {count(MAX_DOCUMENT_CHARS)}-character
              limit. The AI reads only about the first{' '}
              {count(MAX_DOCUMENT_CHARS)} characters. To use a later part, paste
              only that part.
            </p>
          )}
        </div>
      )}

      <button type='submit' disabled={busy} className='btn mt-5'>
        {busy ? 'Reading…' : 'Start a session'}
      </button>

      {error && (
        <p role='alert' className='alert mt-4'>
          {error}
        </p>
      )}
      <p className='help mt-5 text-[0.9375rem]'>
        Do not paste private or personal information. Your sessions are saved in
        My sessions, where only you can open them: 24 hours in this browser, or
        30 days when you are signed in.
      </p>
    </form>
  );
}
