import type { ReactNode } from 'react';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';

import { OwnPasswordChange } from '@/components/own-password-change';
import { RequestActions } from '@/components/request-actions';
import { ResetPasswordButton } from '@/components/reset-password-button';
import { UserBudgetControl } from '@/components/user-budget-control';
import { UserSeatControls } from '@/components/user-seat-controls';
import {
  adminFromCookieHeader,
  listAccountRequests,
  listUsers,
} from '@/lib/admin';
import { cleanupIfDue } from '@/lib/cleanup';
import { getDb } from '@/lib/db/client';
import { env } from '@/env';
import { utcDay } from '@/lib/usage';

import type { Metadata } from 'next';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Account requests',
  robots: { index: false, follow: false },
};

const STATUS_STYLE = {
  pending: 'border-2 border-magenta text-magenta-ink',
  approved: 'border-2 border-cyan text-cyan-ink',
  denied: 'border border-muted text-muted',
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
    listUsers(db, utcDay()),
  ]);
  const pending = requests.filter((request) => request.status === 'pending');

  return (
    <main className='pt-10 pb-4'>
      <h1 className='page-title'>Account requests</h1>
      <p className='mt-4 max-w-[44rem] text-[1.1875rem] leading-relaxed'>
        Signed in as {admin.username}. {pending.length} pending. Approving a new
        seat creates the account with a username and a temporary password.
        Approving a password reset gives the account a new temporary password.
      </p>

      {requests.length === 0 ? (
        <p className='mt-6'>No requests yet.</p>
      ) : (
        <div className='mt-6 overflow-x-auto'>
          <table className='data-table'>
            <thead>
              <tr>
                <th scope='col'>Email</th>
                <th scope='col'>Type</th>
                <th scope='col'>Asked</th>
                <th scope='col'>Status</th>
                <th scope='col'>Action</th>
              </tr>
            </thead>
            <tbody>
              {requests.map((request) => (
                <tr key={request.id}>
                  {/* Plain text: React escapes it, so an address cannot inject HTML. */}
                  <td className='break-all'>{request.email}</td>
                  <td className='whitespace-nowrap'>
                    {KIND_LABEL[request.kind]}
                  </td>
                  <td className='whitespace-nowrap'>
                    {when(request.createdAt)}
                  </td>
                  <td>
                    <span
                      className={`inline-block px-2 py-0.5 text-[0.9375rem] font-semibold ${STATUS_STYLE[request.status]}`}
                    >
                      {request.status}
                    </span>
                  </td>
                  <td>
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
        </div>
      )}

      <h2 className='section-title mt-14'>Users</h2>
      <p className='help mt-2'>
        A user who forgot their password gets a new temporary one here. Each
        user has a daily AI allowance: {env.USER_DAILY_LIMIT} requests or a
        dollar amount, whichever runs out first. It refills at midnight UTC.
        Change one user&apos;s dollar amount here; it applies from their next
        request.
      </p>
      {people.length === 0 ? (
        <p className='mt-4'>No users yet.</p>
      ) : (
        <div className='mt-4 overflow-x-auto'>
          <table className='data-table'>
            <thead>
              <tr>
                <th scope='col'>Username</th>
                <th scope='col'>Email</th>
                <th scope='col'>Role</th>
                <th scope='col'>Password</th>
                <th scope='col'>Daily AI allowance</th>
                <th scope='col'>Seat</th>
                <th scope='col'>Delete</th>
              </tr>
            </thead>
            <tbody>
              {people.map((person) => (
                <tr key={person.id}>
                  <td className='font-semibold'>{person.username ?? '—'}</td>
                  <td className='break-all'>{person.email}</td>
                  <td>{person.role}</td>
                  <td>
                    {person.id === admin.id ? (
                      <OwnPasswordChange />
                    ) : person.role === 'admin' ? (
                      // One admin cannot reset another's password.
                      <p className='text-[0.9375rem] text-muted'>
                        Reset with <code>npm run admin:create</code>
                      </p>
                    ) : (
                      <div className='space-y-1'>
                        {person.mustChangePassword && (
                          <p className='text-[0.9375rem] font-semibold text-magenta-ink'>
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
                    <td className='text-[0.9375rem] text-muted'>No cap</td>
                  ) : (
                    <UserBudgetControl
                      userId={person.id}
                      username={person.username ?? person.email}
                      budgetUsd={person.dailyBudgetUsd}
                      spentUsd={person.spentTodayUsd}
                      custom={person.customBudget}
                      defaultUsd={env.USER_DAILY_BUDGET_USD}
                    />
                  )}
                  {person.role === 'admin' ? (
                    // Admin accounts are protected: no seat change, no delete.
                    <td colSpan={2} className='text-[0.9375rem] text-muted'>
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
        </div>
      )}
    </main>
  );
}
