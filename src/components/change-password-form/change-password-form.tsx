'use client';

import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';

import Link from 'next/link';

import {
  AUTH_PRIMARY,
  AuthDone,
  AuthError,
  AuthField,
} from '@/components/auth-box';
import { Icon } from '@/components/icons';
import { announceAccountChange } from '@/components/use-usage';

const MIN_LENGTH = 12;

/** Long enough, counted in characters as the server counts them. */
function longEnough(value: string): boolean {
  return Array.from(value).length >= MIN_LENGTH;
}

/**
 * Changes the signed-in user's password. `required`: the first-password
 * screen, where the current password is the temporary one from the admin;
 * otherwise the Settings page, where the form stays after a change.
 */
export function ChangePasswordForm({
  required,
}: {
  required: boolean;
}): ReactNode {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  function clear(): void {
    setCurrent('');
    setNext('');
    setConfirm('');
    setError(null);
  }

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);
    setDone(false);
    if (next !== confirm) {
      setError('The passwords don’t match. Re-enter the new password.');
      return;
    }
    if (next === current) {
      setError('Choose a password different from your current one.');
      return;
    }
    setBusy(true);
    try {
      const response = await fetch('/api/auth/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword: current, newPassword: next }),
      });
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
      } | null;
      if (!response.ok) {
        setError(payload?.error ?? 'Something went wrong. Try again.');
      } else {
        setDone(true);
        // The header still shows "Choose your password" until it reloads.
        announceAccountChange();
        clear();
      }
    } catch {
      setError('The request failed. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  if (done && required) {
    return (
      <div role='status'>
        <AuthDone>Your password is changed.</AuthDone>
        <p className='text-base leading-[1.56]'>
          Other browsers signed in to your account are signed out.
        </p>
        <Link
          href='/'
          className='mt-3 inline-block font-semibold underline decoration-rose decoration-2 underline-offset-4'
        >
          Go to the home page
        </Link>
      </div>
    );
  }

  const lengthMet = longEnough(next);
  const matches = confirm !== '' && lengthMet && confirm === next;

  return (
    <form
      onSubmit={(event) => void submit(event)}
      onChange={() => setDone(false)}
    >
      <AuthField
        id='current-password'
        label={required ? 'Temporary password' : 'Current password'}
        icon={required ? 'key' : 'lock'}
        type='password'
        autoComplete='current-password'
        placeholder={
          required ? 'The password from the admin' : 'Enter current password'
        }
        value={current}
        onChange={setCurrent}
        maxLength={200}
      />
      <AuthField
        id='new-password'
        label='New password'
        icon='lock'
        type='password'
        autoComplete='new-password'
        placeholder='Enter new password'
        value={next}
        onChange={setNext}
        minLength={MIN_LENGTH}
        maxLength={200}
        className='mt-[21px]'
        hint={
          <span
            className={`flex items-start gap-[7px] ${lengthMet ? 'text-[#096b52]' : ''}`}
          >
            <Icon
              name={lengthMet ? 'check' : 'info'}
              size={16}
              className='mt-0.5'
            />
            {lengthMet
              ? 'Minimum length met. Spaces are allowed.'
              : `At least ${MIN_LENGTH} characters. Spaces are allowed.`}
          </span>
        }
      />
      <AuthField
        id='confirm-password'
        label='Confirm new password'
        icon='lock'
        type='password'
        autoComplete='new-password'
        placeholder='Re-enter new password'
        value={confirm}
        onChange={setConfirm}
        maxLength={200}
        className='mt-[21px]'
        hint={
          matches ? (
            <span className='text-[#096b52]'>Passwords match.</span>
          ) : (
            ''
          )
        }
      />
      {error && <AuthError>{error}</AuthError>}
      {required ? (
        <button type='submit' disabled={busy} className={AUTH_PRIMARY}>
          {busy ? 'Saving…' : 'Save and continue'}
        </button>
      ) : (
        <div className='mt-[26px] flex items-center gap-5 max-[760px]:mt-[22px] max-[760px]:gap-3'>
          <button
            type='submit'
            disabled={busy}
            className='inline-flex min-h-[50px] cursor-pointer items-center justify-center rounded-[9px] border border-night bg-night px-6 text-[0.96875rem] font-semibold text-white hover:bg-[#36343f] disabled:cursor-not-allowed disabled:opacity-60 max-[480px]:flex-1'
          >
            {busy ? 'Saving…' : 'Change password'}
          </button>
          <button
            type='button'
            onClick={() => {
              clear();
              setDone(false);
              document.getElementById('current-password')?.focus();
            }}
            className='min-h-11 cursor-pointer px-[5px] text-[0.9375rem] font-[550] text-[#565360] hover:text-[#a90052] hover:underline hover:underline-offset-[3px]'
          >
            Clear
          </button>
        </div>
      )}
      {done && (
        <div
          role='status'
          className='mt-[17px] flex items-start gap-[9px] rounded-[9px] bg-[#e5f7ef] px-4 py-[13px] text-[0.9375rem] text-[#136449]'
        >
          <Icon name='check' size={18} className='mt-0.5' />
          <span>
            Your password is changed. Other browsers signed in to your account
            are signed out.
          </span>
        </div>
      )}
    </form>
  );
}
