import type { ReactNode } from 'react';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';

import { RequestActions } from '@/components/request-actions';
import { adminFromCookieHeader, listAccountRequests } from '@/lib/admin';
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
  const requests = await listAccountRequests(db);
  const pending = requests.filter((request) => request.status === 'pending');

  return (
    <main className='mx-auto max-w-5xl px-4 py-8'>
      <h1 className='font-serif text-3xl font-bold'>Account requests</h1>
      <p className='mt-2 text-sm text-stone-600'>
        Signed in as {admin.email}. {pending.length} pending. Approving creates
        the account and emails a sign-in link.
      </p>

      {requests.length === 0 ? (
        <p className='mt-6 text-stone-700'>No requests yet.</p>
      ) : (
        <table className='mt-6 w-full border-collapse text-left text-sm'>
          <thead>
            <tr className='border-b border-stone-300'>
              <th className='py-2 pr-4'>Email</th>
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
    </main>
  );
}
