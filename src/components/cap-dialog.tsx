'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';

import { Turnstile } from './turnstile';

type Step = 'limit' | 'form' | 'sent';

/**
 * Shown when a visitor reaches the daily cap. It offers to send an account
 * request to the admin. A native <dialog> opened with showModal() keeps
 * keyboard focus inside, closes on Escape, and hides the page behind it from
 * screen readers.
 */
export function CapDialog({
  open,
  limit,
  kind = 'visitor',
  onClose,
  turnstileSiteKey,
}: {
  open: boolean;
  limit: number | null;
  /** A signed-in user already has an account: no request form for them. */
  kind?: 'visitor' | 'user';
  onClose: () => void;
  turnstileSiteKey?: string;
}): ReactNode {
  const dialog = useRef<HTMLDialogElement>(null);
  const [step, setStep] = useState<Step>('limit');
  const [email, setEmail] = useState('');
  const [website, setWebsite] = useState('');
  const [token, setToken] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentMessage, setSentMessage] = useState('');
  const onToken = useCallback((value: string) => setToken(value), []);

  useEffect(() => {
    const element = dialog.current;
    if (!element) {
      return;
    }
    if (open && !element.open) {
      setStep('limit');
      setError(null);
      element.showModal();
    } else if (!open && element.open) {
      element.close();
    }
  }, [open]);

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const response = await fetch('/api/account-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, website, turnstileToken: token }),
      });
      const payload = (await response.json().catch(() => null)) as {
        message?: string;
        error?: string;
      } | null;
      if (!response.ok) {
        setError(payload?.error ?? 'The request failed. Try again.');
      } else {
        setSentMessage(payload?.message ?? 'Request sent.');
        setStep('sent');
      }
    } catch {
      setError('The request failed. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      aria-labelledby='cap-title'
      className='m-auto w-full max-w-md rounded-lg border border-stone-300 p-6 shadow-xl backdrop:bg-stone-900/50'
    >
      <h2 id='cap-title' className='font-serif text-2xl font-bold'>
        {step === 'sent'
          ? 'Request sent'
          : kind === 'user'
            ? "You reached today's limit"
            : 'You reached your free limit'}
      </h2>

      {step === 'limit' && kind === 'user' && (
        <>
          <p className='mt-3 text-stone-700'>
            Your account gets {limit ?? 'a set number of'} AI requests per day,
            and you have used all of them. The count starts again tomorrow
            (UTC). For more, contact an admin.
          </p>
          <button
            type='button'
            onClick={onClose}
            className='mt-4 rounded-md bg-stone-900 px-4 py-2 text-sm font-semibold text-white hover:bg-stone-700'
          >
            Close
          </button>
        </>
      )}

      {step === 'limit' && kind === 'visitor' && (
        <>
          <p className='mt-3 text-stone-700'>
            Free visitors get {limit ?? 'a few'} AI requests per day. You have
            used all of them. For more, contact an admin.
          </p>
          <p className='mt-4 font-semibold'>
            Would you like to ask the admin for an account?
          </p>
          <div className='mt-4 flex gap-3'>
            <button
              type='button'
              onClick={() => setStep('form')}
              className='rounded-md bg-stone-900 px-4 py-2 text-sm font-semibold text-white hover:bg-stone-700'
            >
              Yes, ask for an account
            </button>
            <button
              type='button'
              onClick={onClose}
              className='rounded-md border border-stone-400 px-4 py-2 text-sm font-semibold hover:bg-stone-100'
            >
              No, thanks
            </button>
          </div>
        </>
      )}

      {step === 'form' && (
        <form onSubmit={(event) => void submit(event)} className='mt-3'>
          <label htmlFor='request-email' className='text-sm font-semibold'>
            Your email address
          </label>
          <input
            id='request-email'
            type='email'
            autoComplete='email'
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
            maxLength={254}
            className='mt-1 w-full rounded border border-stone-400 px-3 py-2'
          />
          {/* The honeypot. People never see it; bots fill it in. */}
          <div
            aria-hidden='true'
            className='absolute -left-[9999px] h-px w-px overflow-hidden'
          >
            <label htmlFor='request-website'>Website</label>
            <input
              id='request-website'
              tabIndex={-1}
              autoComplete='off'
              value={website}
              onChange={(event) => setWebsite(event.target.value)}
            />
          </div>
          <Turnstile siteKey={turnstileSiteKey} onToken={onToken} />
          <p className='mt-2 text-xs text-stone-600'>
            If the admin approves, you get a sign-in link at this address. We
            keep the address only to answer this request. A denied request is
            deleted after 30 days.
          </p>
          {error && (
            <p
              role='alert'
              className='mt-3 rounded border border-red-400 p-2 text-sm'
            >
              {error}
            </p>
          )}
          <div className='mt-4 flex gap-3'>
            <button
              type='submit'
              disabled={busy}
              className='rounded-md bg-stone-900 px-4 py-2 text-sm font-semibold text-white hover:bg-stone-700 disabled:opacity-50'
            >
              {busy ? 'Sending…' : 'Send request'}
            </button>
            <button
              type='button'
              onClick={onClose}
              className='rounded-md border border-stone-400 px-4 py-2 text-sm font-semibold hover:bg-stone-100'
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {step === 'sent' && (
        <>
          <p className='mt-3 text-stone-700'>{sentMessage}</p>
          <button
            type='button'
            onClick={onClose}
            className='mt-4 rounded-md bg-stone-900 px-4 py-2 text-sm font-semibold text-white hover:bg-stone-700'
          >
            Close
          </button>
        </>
      )}
    </dialog>
  );
}
