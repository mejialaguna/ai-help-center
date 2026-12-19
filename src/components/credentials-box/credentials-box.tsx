import type { ReactNode } from 'react';

export interface IssuedCredentials {
  username: string;
  temporaryPassword: string;
}

/**
 * Shows a new username and temporary password once. The database keeps only
 * a hash, so after this page is left, nobody can see the password again.
 */
export function CredentialsBox({
  credentials,
  emailed,
}: {
  credentials: IssuedCredentials;
  emailed: boolean;
}): ReactNode {
  return (
    <div
      role='status'
      className='rounded-xl border border-[#bfe8d6] bg-[#f0faf5] p-4 font-ui text-[0.9375rem] text-night'
    >
      <p className='font-semibold'>
        {emailed
          ? 'Done. These were emailed to the person.'
          : 'Done. Email is not set up: send these to the person yourself.'}
      </p>
      <dl className='mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5'>
        <dt className='text-dim'>Username</dt>
        <dd className='font-mono break-all'>{credentials.username}</dd>
        <dt className='text-dim'>Temporary password</dt>
        <dd className='font-mono break-all select-all'>
          {credentials.temporaryPassword}
        </dd>
      </dl>
      <p className='mt-3 text-sm text-dim'>
        Shown once. It works for 7 days; at the first sign-in the person chooses
        their own password.
      </p>
    </div>
  );
}
