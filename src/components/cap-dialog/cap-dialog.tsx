'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';

import { Turnstile } from '@/components/turnstile';

type Step = 'limit' | 'form' | 'sent';
type RequestKind = 'seat' | 'reset';

/** The server's code when the email does not fit the request kind. */
const SWITCH_ON: Record<string, RequestKind> = {
  account_exists: 'reset',
  no_account: 'seat',
};

/**
 * Shown when a visitor reaches the daily cap, or from the sign-in page. It
 * sends a seat request or a password reset request to the admin. A native <dialog> opened with showModal() keeps
 * keyboard focus inside, closes on Escape, and hides the page behind it from
 * screen readers.
 */
export function CapDialog({
  open,
  limit,
  kind = 'visitor',
  reason = 'cap',
  onClose,
  turnstileSiteKey,
}: {
  open: boolean;
  limit: number | null;
  /** A signed-in user already has an account: no request form for them. */
  kind?: 'visitor' | 'user';
  /**
   * 'cap': opened at the daily limit. 'seat' and 'reset': opened from the
   * sign-in page, to ask for an account or for a new password.
   */
  reason?: 'cap' | 'seat' | 'reset';
  onClose: () => void;
  turnstileSiteKey?: string;
}): ReactNode {
  const dialog = useRef<HTMLDialogElement>(null);
  const [step, setStep] = useState<Step>('limit');
  const [requestKind, setRequestKind] = useState<RequestKind>('seat');
  // Set when the server says the email fits the other kind of request.
  const [switchTo, setSwitchTo] = useState<RequestKind | null>(null);
  // A new key renders a new bot check: a Turnstile token works only once.
  const [attempt, setAttempt] = useState(0);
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
      setRequestKind(reason === 'reset' ? 'reset' : 'seat');
      setSwitchTo(null);
      setError(null);
      element.showModal();
    } else if (!open && element.open) {
      element.close();
    }
  }, [open, reason]);

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setSwitchTo(null);
    try {
      const response = await fetch('/api/account-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email,
          kind: requestKind,
          website,
          turnstileToken: token,
        }),
      });
      const payload = (await response.json().catch(() => null)) as {
        message?: string;
        error?: string;
        code?: string;
      } | null;
      if (!response.ok) {
        setError(payload?.error ?? 'The request failed. Try again.');
        setSwitchTo(SWITCH_ON[payload?.code ?? ''] ?? null);
        setToken(undefined);
        setAttempt((value) => value + 1);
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
      <button
        type='button'
        onClick={onClose}
        aria-label='Close dialog'
        className='absolute top-3 right-3 rounded p-1 text-xl leading-none text-stone-600 hover:bg-stone-100 hover:text-stone-900'
      >
        <span aria-hidden='true'>×</span>
      </button>
      <h2 id='cap-title' className='pr-8 font-serif text-2xl font-bold'>
        {step === 'sent'
          ? 'Request sent'
          : step === 'form'
            ? requestKind === 'reset'
              ? 'Request a password reset'
              : 'Request a seat'
            : reason === 'reset'
              ? 'Forgot your password?'
              : reason === 'seat'
                ? 'Request a seat'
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
            {reason === 'reset'
              ? 'The admin resets passwords. You get a new temporary password, and you choose your own when you sign in.'
              : reason === 'seat'
                ? 'Accounts are given by the admin. Signed-in users get more AI requests per day than visitors.'
                : `Free visitors get ${limit ?? 'a few'} AI requests per day. You have used all of them. For more, contact an admin.`}
          </p>
          <p className='mt-4 font-semibold'>
            {reason === 'reset'
              ? 'Would you like to request a reset? We send your request to the admin.'
              : reason === 'seat'
                ? 'Would you like to request a seat? We send your request to the admin.'
                : 'Would you like to ask the admin for an account?'}
          </p>
          <div className='mt-4 flex gap-3'>
            <button
              type='button'
              onClick={() => setStep('form')}
              className='rounded-md bg-stone-900 px-4 py-2 text-sm font-semibold text-white hover:bg-stone-700'
            >
              {reason === 'reset'
                ? 'Yes, request a reset'
                : reason === 'seat'
                  ? 'Yes, request a seat'
                  : 'Yes, ask for an account'}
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
            onChange={(event) => {
              setEmail(event.target.value);
              setSwitchTo(null);
            }}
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
          <Turnstile
            key={attempt}
            siteKey={turnstileSiteKey}
            onToken={onToken}
          />
          <p className='mt-2 text-xs text-stone-600'>
            {requestKind === 'reset'
              ? 'If the admin approves, you get a new temporary password at this address.'
              : 'If the admin approves, you get your username and a temporary password at this address.'}{' '}
            We keep the address only to answer this request. A denied request is
            deleted after 30 days.
          </p>
          {error && (
            <div
              role='alert'
              className='mt-3 rounded border border-red-400 p-2 text-sm'
            >
              <p>{error}</p>
              {switchTo && (
                <button
                  type='button'
                  onClick={() => {
                    setRequestKind(switchTo);
                    setSwitchTo(null);
                    setError(null);
                  }}
                  className='mt-2 rounded border border-stone-900 px-3 py-1 font-semibold hover:bg-stone-100'
                >
                  {switchTo === 'reset'
                    ? 'Request a password reset instead'
                    : 'Request a seat instead'}
                </button>
              )}
            </div>
          )}
          {/* Hidden while the alert offers the other kind of request. */}
          {!switchTo && (
            <button
              type='submit'
              disabled={busy}
              className='mt-4 rounded-md bg-stone-900 px-4 py-2 text-sm font-semibold text-white hover:bg-stone-700 disabled:opacity-50'
            >
              {busy ? 'Sending…' : 'Send request'}
            </button>
          )}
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
