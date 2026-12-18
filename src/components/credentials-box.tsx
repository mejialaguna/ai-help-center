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
      className='rounded border border-green-400 bg-green-50 p-3 text-sm'
    >
      <p className='font-semibold'>
        {emailed
          ? 'Done. These were emailed to the person.'
          : 'Done. Email is not set up: send these to the person yourself.'}
      </p>
      <dl className='mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1'>
        <dt>Username</dt>
        <dd className='font-mono'>{credentials.username}</dd>
        <dt>Temporary password</dt>
        <dd className='font-mono select-all'>
          {credentials.temporaryPassword}
        </dd>
      </dl>
      <p className='mt-2 text-xs text-stone-700'>
        Shown once. It works for 7 days; at the first sign-in the person chooses
        their own password.
      </p>
    </div>
  );
}
