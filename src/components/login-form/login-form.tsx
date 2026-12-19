'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';

import {
  AUTH_BACK,
  AUTH_LINK,
  AUTH_PRIMARY,
  AuthBox,
  AuthDone,
  AuthError,
  AuthField,
  AuthNote,
} from '@/components/auth-box';
import { sendAccountRequest } from '@/components/cap-dialog';
import type { RequestKind } from '@/components/cap-dialog';
import { Turnstile } from '@/components/turnstile';

type Screen = 'login' | RequestKind | 'sent';

/**
 * Where to go after signing in: a temporary password first chooses its own,
 * then the page the person came from (`next`, already checked by the page),
 * else the admin's requests or the home page.
 */
export function afterSignIn(
  account: { mustChangePassword?: boolean; role?: 'user' | 'admin' },
  next: string | undefined,
): string {
  if (account.mustChangePassword) {
    return '/account/password';
  }
  return next ?? (account.role === 'admin' ? '/admin/requests' : '/');
}

const REQUEST_TEXT: Record<
  RequestKind,
  { title: string; intro: string; button: string; note: string }
> = {
  seat: {
    title: 'Request a seat',
    intro:
      'An admin will review your request. Once approved, you’ll get a username and a temporary password.',
    button: 'Request a seat',
    note: 'If the admin approves, you get your username and a temporary password at this address.',
  },
  reset: {
    title: 'Request a reset',
    intro:
      'Enter the email linked to your account. An admin can approve the request and issue a temporary password.',
    button: 'Request password reset',
    note: 'If the admin approves, you get a new temporary password at this address.',
  },
};

/**
 * The sign-in page: the sign-in form, and in the same box the seat and
 * password reset requests to the admin. `next` is where to go after signing
 * in: a path on this site, checked by the page.
 */
export function LoginForm({
  turnstileSiteKey,
  next,
}: {
  turnstileSiteKey?: string;
  next?: string;
}): ReactNode {
  const [screen, setScreen] = useState<Screen>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The seat and reset requests.
  const [email, setEmail] = useState('');
  const [website, setWebsite] = useState('');
  const [token, setToken] = useState<string | undefined>();
  // A new key renders a new bot check: a Turnstile token works only once.
  const [attempt, setAttempt] = useState(0);
  // Set when the server says the email fits the other kind of request.
  const [switchTo, setSwitchTo] = useState<RequestKind | null>(null);
  const [sentMessage, setSentMessage] = useState('');
  const onToken = useCallback((value: string) => setToken(value), []);

  // A new screen is a new page to a screen reader: move focus to its title.
  const titleRef = useRef<HTMLHeadingElement>(null);
  const firstScreen = useRef(true);
  useEffect(() => {
    if (firstScreen.current) {
      firstScreen.current = false;
      return;
    }
    titleRef.current?.focus();
  }, [screen]);

  function show(target: Screen): void {
    setError(null);
    setSwitchTo(null);
    setScreen(target);
  }

  async function signIn(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
        mustChangePassword?: boolean;
        role?: 'user' | 'admin';
      } | null;
      if (!response.ok) {
        setError(payload?.error ?? 'Something went wrong. Try again.');
        setPassword('');
        setBusy(false);
        return;
      }
      // A full page load, so the header shows the signed-in state.
      window.location.assign(afterSignIn(payload ?? {}, next));
    } catch {
      setError('The request failed. Check your connection and try again.');
      setBusy(false);
    }
  }

  async function request(
    event: FormEvent<HTMLFormElement>,
    kind: RequestKind,
  ): Promise<void> {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setSwitchTo(null);
    const result = await sendAccountRequest({
      email,
      kind,
      website,
      turnstileToken: token,
    });
    if (result.ok) {
      setSentMessage(result.message);
      show('sent');
    } else {
      setError(result.error);
      setSwitchTo(result.switchTo);
      setToken(undefined);
      setAttempt((value) => value + 1);
    }
    setBusy(false);
  }

  const back = (
    <button type='button' onClick={() => show('login')} className={AUTH_BACK}>
      Back to sign in
    </button>
  );

  if (screen === 'sent') {
    return (
      <AuthBox
        title='Request submitted'
        intro={<AuthDone>Awaiting admin approval</AuthDone>}
        compact
        titleRef={titleRef}
      >
        <p className='text-base leading-[1.56]'>{sentMessage}</p>
        {back}
      </AuthBox>
    );
  }

  if (screen === 'seat' || screen === 'reset') {
    const text = REQUEST_TEXT[screen];
    return (
      <AuthBox
        title={text.title}
        intro={text.intro}
        compact
        titleRef={titleRef}
      >
        <form onSubmit={(event) => void request(event, screen)}>
          <AuthField
            id='request-email'
            label='Email address'
            icon='mail'
            type='email'
            autoComplete='email'
            placeholder='name@example.com'
            value={email}
            onChange={(value) => {
              setEmail(value);
              setSwitchTo(null);
            }}
            maxLength={254}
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
          <AuthNote icon='info'>
            {text.note} We keep the address only to answer this request. A
            denied request is deleted after 30 days.
          </AuthNote>
          {error && (
            <AuthError>
              <p>{error}</p>
              {switchTo && (
                <button
                  type='button'
                  onClick={() => show(switchTo)}
                  className={`${AUTH_LINK} mt-1.5`}
                >
                  {switchTo === 'reset'
                    ? 'Request a password reset instead'
                    : 'Request a seat instead'}
                </button>
              )}
            </AuthError>
          )}
          {/* Hidden while the alert offers the other kind of request. */}
          {!switchTo && (
            <button type='submit' disabled={busy} className={AUTH_PRIMARY}>
              {busy ? 'Sending…' : text.button}
            </button>
          )}
        </form>
        {back}
      </AuthBox>
    );
  }

  return (
    <AuthBox
      title='Sign in'
      intro='Use the username and password your admin sent you.'
      titleRef={titleRef}
    >
      <form onSubmit={(event) => void signIn(event)}>
        <AuthField
          id='login-username'
          label='Username'
          icon='person'
          autoComplete='username'
          placeholder='Enter your username'
          value={username}
          onChange={setUsername}
          maxLength={32}
        />
        <AuthField
          id='login-password'
          label='Password'
          icon='lock'
          type='password'
          autoComplete='current-password'
          placeholder='Enter your password'
          value={password}
          onChange={setPassword}
          maxLength={200}
          className='mt-[19px]'
          extra={
            <button
              type='button'
              onClick={() => show('reset')}
              className={AUTH_LINK}
            >
              Forgot password?
            </button>
          }
        />
        <AuthNote icon='key'>
          If your password is temporary, you’ll choose a new one after signing
          in.
        </AuthNote>
        {error && <AuthError>{error}</AuthError>}
        <button type='submit' disabled={busy} className={AUTH_PRIMARY}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
      <div className='mt-6 flex flex-wrap items-center justify-center gap-1.5 border-t border-line pt-[23px] text-[0.9375rem] text-[#5d5b65]'>
        Don’t have an account?
        <button
          type='button'
          onClick={() => show('seat')}
          className='cursor-pointer font-semibold text-night underline decoration-rose decoration-2 underline-offset-4 hover:text-[#b5005b]'
        >
          Request a seat
        </button>
      </div>
    </AuthBox>
  );
}
