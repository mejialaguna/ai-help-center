'use client';

import { useState } from 'react';
import type { ReactNode } from 'react';

import { Icon } from '@/components/icons';
import { Modal, PRIMARY, SECONDARY } from '@/components/modal';

/**
 * Sends the signed-in user's password reset request to the admin, after a
 * confirm step. The page then says the request awaits approval.
 */
export function RequestResetButton(): ReactNode {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function send(): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch('/api/account/reset-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      const payload = (await response.json().catch(() => null)) as {
        message?: string;
        error?: string;
      } | null;
      if (response.ok) {
        setMessage(payload?.message ?? 'Request sent.');
      } else {
        setError(payload?.error ?? 'The request failed. Try again.');
      }
    } catch {
      setError('The request failed. Check your connection and try again.');
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  }

  if (message) {
    return (
      <div role='status' className='flex flex-col gap-[15px]'>
        <span className='flex w-max items-center gap-[7px] rounded-[22px] bg-[#fff0ce] px-[11px] py-[5px] text-sm font-semibold text-[#88500d]'>
          <Icon name='clock' size={16} />
          Awaiting approval
        </span>
        <p className='text-[0.96875rem] leading-[1.57] text-[#56515f]'>
          {message}
        </p>
      </div>
    );
  }
  return (
    <>
      <button
        type='button'
        onClick={() => setConfirming(true)}
        className={`${SECONDARY} mt-[5px] min-h-[46px]! w-full border-[#d3c9d1]! hover:border-[#a98195]! hover:text-[#99004d]`}
      >
        Request a password reset
      </button>
      {error && (
        <p
          role='alert'
          className='border-l-[3px] border-[#b12935] bg-[#fff5f5] px-2.5 py-[7px] text-sm leading-[1.45] text-[#b02630]'
        >
          {error}
        </p>
      )}
      {confirming && (
        <Modal
          title='Request a password reset?'
          onClose={() => setConfirming(false)}
        >
          <p className='leading-[1.65] text-[#53515d]'>
            Your current password keeps working until the admin approves the
            request. Approval signs you out everywhere, and you choose a new
            password at your next sign-in.
          </p>
          <div className='mt-6 flex flex-wrap justify-end gap-2.5'>
            <button
              type='button'
              onClick={() => setConfirming(false)}
              className={SECONDARY}
            >
              Cancel
            </button>
            <button
              type='button'
              disabled={busy}
              onClick={() => void send()}
              className={PRIMARY}
            >
              {busy ? 'Sending…' : 'Request reset'}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
