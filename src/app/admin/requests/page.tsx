import type { ReactNode } from 'react';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';

import { OwnPasswordChange } from '@/components/own-password-change';
import { RequestActions } from '@/components/request-actions';
import { ResetPasswordButton } from '@/components/reset-password-button';
import { UserSeatControls } from '@/components/user-seat-controls';
import {
  adminFromCookieHeader,
  listAccountRequests,
  listUsers,
} from '@/lib/admin';
import { cleanupIfDue } from '@/lib/cleanup';
import { getDb } from '@/lib/db/client';

import type { Metadata } from 'next';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Account requests',
  robots: { index: false, follow: false },
};

const STATUS_STYLE = {
  pending: 'bg-amber-100 text-amber-900',
  approved: 'bg-green-100 text-green-900',
  denied: 'bg-stone-200 text-stone-700',
} as const;

const KIND_LABEL = { seat: 'New seat', reset: 'Password reset' } as const;

function when(date: Date): string {
  return `${date.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

export default async function AdminRequestsPage(): Promise<ReactNode> {
  const db = await getDb();
  const cookieHeader = (await cookies()).toString();
  const admin = await adminFromCookieHeader(db, cookieHeader);
  if (!admin) {
    redirect('/login');
  }
  await cleanupIfDue(db).catch(() => false);
  const [requests, people] = await Promise.all([
    listAccountRequests(db),
    listUsers(db),
  ]);
  const pending = requests.filter((request) => request.status === 'pending');

  return (
    <main className='mx-auto max-w-5xl px-4 py-8'>
      <h1 className='font-serif text-3xl font-bold'>Account requests</h1>
      <p className='mt-2 text-sm text-stone-600'>
        Signed in as {admin.username}. {pending.length} pending. Approving a new
        seat creates the account with a username and a temporary password.
        Approving a password reset gives the account a new temporary password.
      </p>

      {requests.length === 0 ? (
        <p className='mt-6 text-stone-700'>No requests yet.</p>
      ) : (
        <table className='mt-6 w-full border-collapse text-left text-sm'>
          <thead>
            <tr className='border-b border-stone-300'>
              <th className='py-2 pr-4'>Email</th>
              <th className='py-2 pr-4'>Type</th>
              <th className='py-2 pr-4'>Asked</th>
              <th className='py-2 pr-4'>Status</th>
              <th className='py-2'>Action</th>
            </tr>
          </thead>
          <tbody>
            {requests.map((request) => (
              <tr
                key={request.id}
                className='border-b border-stone-200 align-top'
              >
                {/* Plain text: React escapes it, so an address cannot inject HTML. */}
                <td className='py-2 pr-4 break-all'>{request.email}</td>
                <td className='py-2 pr-4 whitespace-nowrap'>
                  {KIND_LABEL[request.kind]}
                </td>
                <td className='py-2 pr-4 whitespace-nowrap'>
                  {when(request.createdAt)}
                </td>
                <td className='py-2 pr-4'>
                  <span
                    className={`rounded px-2 py-0.5 text-xs font-semibold ${STATUS_STYLE[request.status]}`}
                  >
                    {request.status}
                  </span>
                </td>
                <td className='py-2'>
                  {request.status === 'pending' ? (
                    <RequestActions id={request.id} />
                  ) : (
                    request.decidedAt && when(request.decidedAt)
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h2 className='mt-12 font-serif text-2xl font-bold'>Users</h2>
      <p className='mt-2 text-sm text-stone-600'>
        A user who forgot their password gets a new temporary one here.
      </p>
      {people.length === 0 ? (
        <p className='mt-4 text-stone-700'>No users yet.</p>
      ) : (
        <table className='mt-4 w-full border-collapse text-left text-sm'>
          <thead>
            <tr className='border-b border-stone-300'>
              <th className='py-2 pr-4'>Username</th>
              <th className='py-2 pr-4'>Email</th>
              <th className='py-2 pr-4'>Role</th>
              <th className='py-2 pr-4'>Password</th>
              <th className='py-2 pr-4'>Seat</th>
              <th className='py-2'>Delete</th>
            </tr>
          </thead>
          <tbody>
            {people.map((person) => (
              <tr
                key={person.id}
                className='border-b border-stone-200 align-top'
              >
                <td className='py-2 pr-4 font-mono'>
                  {person.username ?? '—'}
                </td>
                <td className='py-2 pr-4 break-all'>{person.email}</td>
                <td className='py-2 pr-4'>{person.role}</td>
                <td className='py-2 pr-4'>
                  {person.id === admin.id ? (
                    <OwnPasswordChange />
                  ) : person.role === 'admin' ? (
                    // One admin cannot reset another's password.
                    <p className='text-xs text-stone-600'>
                      Reset with <code>npm run admin:create</code>
                    </p>
                  ) : (
                    <div className='space-y-1'>
                      {person.mustChangePassword && (
                        <p className='text-xs text-amber-800'>
                          Still on a temporary password
                        </p>
                      )}
                      <ResetPasswordButton
                        userId={person.id}
                        username={person.username ?? person.email}
                      />
                    </div>
                  )}
                </td>
                {person.role === 'admin' ? (
                  // Admin accounts are protected: no seat change, no delete.
                  <td colSpan={2} className='py-2 text-xs text-stone-600'>
                    Admin seats are always active
                  </td>
                ) : (
                  <UserSeatControls
                    userId={person.id}
                    username={person.username ?? person.email}
                    active={person.deactivatedAt === null}
                  />
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </main>
  );
}
