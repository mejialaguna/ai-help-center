'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';

import { Turnstile } from '@/components/turnstile';
import { capsPhrase, dollars } from '@/components/use-usage/usage-line';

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
  budgetUsd = null,
  reached = 'requests',
  kind = 'visitor',
  reason = 'cap',
  onClose,
  turnstileSiteKey,
}: {
  open: boolean;
  limit: number | null;
  /** The daily dollar allowance. Null: none (or not known). */
  budgetUsd?: number | null;
  /** Which cap was reached: the request count or the allowance. */
  reached?: 'requests' | 'budget';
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
      className='m-auto w-full max-w-md border-2 border-ink bg-sheet p-7 text-ink backdrop:bg-ink/50'
    >
      <button
        type='button'
        onClick={onClose}
        aria-label='Close dialog'
        className='absolute top-3 right-3 flex h-11 w-11 cursor-pointer items-center justify-center text-2xl leading-none text-muted hover:text-ink'
      >
        <span aria-hidden='true'>×</span>
      </button>
      <h2 id='cap-title' className='pr-10 text-3xl leading-tight font-semibold'>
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
          <p className='mt-3'>
            Your account gets {capsPhrase({ limit, budgetUsd })}.{' '}
            {reached === 'budget' && budgetUsd !== null
              ? `You have used your ${dollars(budgetUsd)} allowance.`
              : 'You have used all of your requests.'}{' '}
            It refills at midnight UTC. For more, ask the admin.
          </p>
          <button type='button' onClick={onClose} className='btn mt-5'>
            Close
          </button>
        </>
      )}

      {step === 'limit' && kind === 'visitor' && (
        <>
          <p className='mt-3'>
            {reason === 'reset'
              ? 'The admin resets passwords. You get a new temporary password, and you choose your own when you sign in.'
              : reason === 'seat'
                ? 'Accounts are given by the admin. Signed-in users get more AI requests per day than visitors.'
                : `Free visitors get ${capsPhrase({ limit, budgetUsd })}. ${reached === 'budget' && budgetUsd !== null ? `You have used the ${dollars(budgetUsd)} allowance.` : 'You have used all of the requests.'} It refills at midnight UTC. For more, ask the admin for an account.`}
          </p>
          <p className='mt-4 font-label text-[1.0625rem] font-semibold'>
            {reason === 'reset'
              ? 'Would you like to request a reset? We send your request to the admin.'
              : reason === 'seat'
                ? 'Would you like to request a seat? We send your request to the admin.'
                : 'Would you like to ask the admin for an account?'}
          </p>
          <div className='mt-5 flex flex-wrap gap-3'>
            <button
              type='button'
              onClick={() => setStep('form')}
              className='btn'
            >
              {reason === 'reset'
                ? 'Yes, request a reset'
                : reason === 'seat'
                  ? 'Yes, request a seat'
                  : 'Yes, ask for an account'}
            </button>
            <button type='button' onClick={onClose} className='btn btn-outline'>
              No, thanks
            </button>
          </div>
        </>
      )}

      {step === 'form' && (
        <form onSubmit={(event) => void submit(event)} className='mt-3'>
          <label htmlFor='request-email' className='label'>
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
            className='field mt-1'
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
          <p className='help mt-3 text-[0.9375rem]'>
            {requestKind === 'reset'
              ? 'If the admin approves, you get a new temporary password at this address.'
              : 'If the admin approves, you get your username and a temporary password at this address.'}{' '}
            We keep the address only to answer this request. A denied request is
            deleted after 30 days.
          </p>
          {error && (
            <div role='alert' className='alert mt-3'>
              <p>{error}</p>
              {switchTo && (
                <button
                  type='button'
                  onClick={() => {
                    setRequestKind(switchTo);
                    setSwitchTo(null);
                    setError(null);
                  }}
                  className='btn btn-outline btn-small mt-2.5'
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
            <button type='submit' disabled={busy} className='btn mt-5'>
              {busy ? 'Sending…' : 'Send request'}
            </button>
          )}
        </form>
      )}

      {step === 'sent' && (
        <>
          <p className='mt-3'>{sentMessage}</p>
          <button type='button' onClick={onClose} className='btn mt-5'>
            Close
          </button>
        </>
      )}
    </dialog>
  );
}
