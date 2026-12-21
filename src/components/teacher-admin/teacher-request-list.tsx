'use client';

import { useState } from 'react';
import type { ReactNode } from 'react';

import { useRouter } from 'next/navigation';

import { dayOf, fullDate, timeOf } from '@/components/account-requests';
import {
  DANGER,
  ErrorLine,
  H3,
  Modal,
  PRIMARY,
  SECONDARY,
  send,
} from '@/components/modal';

/** One teacher request, as the server page hands it to the browser. */
export interface TeacherRequestItem {
  id: string;
  type: string;
  details: string;
  status:
    | 'reviewing'
    | 'redirected'
    | 'declined'
    | 'needs_approval'
    | 'denied'
    | 'building'
    | 'live'
    | 'failed';
  /** The review's decision and plan, or null before the review. */
  review: {
    decision: string;
    existing?: string;
    needsApproval: boolean;
    reason?: string;
    spec?: { name: string; focus: string; notes: string };
  } | null;
  teacherSlug: string | null;
  /** The teacher's name, when it exists. */
  teacherName: string | null;
  error: string | null;
  requester: { username: string | null; email: string } | null;
  decidedByKind: 'ai' | 'admin' | null;
  decidedByName: string | null;
  /** Milliseconds since 1970, UTC. */
  decidedAt: number | null;
  costUsd: number;
  createdAt: number;
  /** Reviewing or building, with no news for a long time (a restart). */
  stuck: boolean;
}

const STATUS: Record<
  TeacherRequestItem['status'],
  { label: string; style: string }
> = {
  reviewing: { label: 'Reviewing', style: 'bg-[#f2f1f5] text-[#5a5864]' },
  redirected: {
    label: 'Sent to a teacher',
    style: 'bg-[#e8f1fd] text-[#1d5fa8]',
  },
  declined: { label: 'Declined by AI', style: 'bg-[#f2f1f5] text-[#5a5864]' },
  needs_approval: {
    label: 'Needs approval',
    style: 'bg-[#fff1d6] text-[#8a5300]',
  },
  denied: { label: 'Denied', style: 'bg-[#fde6e8] text-[#a3242f]' },
  building: { label: 'Building', style: 'bg-[#eee8ff] text-[#5b3bb5]' },
  live: { label: 'Live', style: 'bg-[#e0f6ed] text-[#106650]' },
  failed: { label: 'Failed', style: 'bg-[#fde6e8] text-[#a3242f]' },
};

function Status({
  status,
}: {
  status: TeacherRequestItem['status'];
}): ReactNode {
  const { label, style } = STATUS[status];
  return (
    <span
      className={`inline-flex w-max items-center rounded-[18px] px-2.5 py-[5px] text-sm leading-[1.3] font-[550] ${style}`}
    >
      {label}
    </span>
  );
}

function decidedBy(request: TeacherRequestItem): string {
  if (request.decidedByKind === 'admin') {
    return request.decidedByName ?? 'An admin';
  }
  if (request.decidedByKind === 'ai') {
    return 'AI';
  }
  return '—';
}

function requesterName(request: TeacherRequestItem): string {
  if (!request.requester) {
    return 'Deleted account';
  }
  return request.requester.username ?? request.requester.email;
}

const FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'needs_approval', label: 'Needs approval' },
  { value: 'live', label: 'Live' },
  { value: 'failed', label: 'Failed' },
] as const;

type Filter = (typeof FILTERS)[number]['value'];

/**
 * The Teacher requests tab: every request, who sent it and when, what the
 * AI review decided, and who approved it. A request that waits, failed or
 * was denied can be approved: the teacher is then built as the AI would.
 */
export function TeacherRequestList({
  requests,
}: {
  requests: TeacherRequestItem[];
}): ReactNode {
  const [filter, setFilter] = useState<Filter>('all');
  const [openId, setOpenId] = useState<string | null>(null);
  const shown =
    filter === 'all'
      ? requests
      : requests.filter((request) => request.status === filter);
  const open = requests.find((request) => request.id === openId);
  const waiting = requests.filter(
    (request) => request.status === 'needs_approval',
  ).length;

  return (
    <section aria-label='Teacher requests'>
      <div
        role='group'
        aria-label='Filter by request status'
        className='mb-[18px] flex flex-wrap gap-1'
      >
        {FILTERS.map(({ value, label }) => (
          <button
            key={value}
            type='button'
            aria-pressed={filter === value}
            onClick={() => setFilter(value)}
            className='inline-flex min-h-[42px] cursor-pointer items-center gap-[9px] rounded-[9px] px-4 py-2.5 text-[0.9375rem] font-medium text-[#51505b] hover:bg-[#f7f6f9] aria-pressed:bg-night aria-pressed:font-semibold aria-pressed:text-white max-[640px]:px-2.5 max-[640px]:text-sm'
          >
            {label}
            {value === 'needs_approval' && (
              <span className='inline-grid h-[22px] min-w-[22px] place-items-center rounded-[14px] bg-[#ffe2ef] px-[7px] text-[0.8125rem] leading-none font-semibold text-[#ac0752]'>
                {waiting}
              </span>
            )}
          </button>
        ))}
      </div>

      <div className='overflow-hidden rounded-[14px] border border-line'>
        {shown.length > 0 ? (
          <ul>
            {shown.map((request) => (
              <li
                key={request.id}
                className='grid grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-3 px-6 py-4 text-[0.9375rem] text-[#34333c] not-first:border-t not-first:border-line max-[820px]:grid-cols-[minmax(0,1fr)_auto] max-[820px]:px-4'
              >
                <div className='min-w-0'>
                  <p className='font-semibold text-night [overflow-wrap:anywhere]'>
                    {request.type}
                  </p>
                  <p className='text-sm text-dim'>
                    {requesterName(request)} · {dayOf(request.createdAt)},{' '}
                    {timeOf(request.createdAt)}
                  </p>
                </div>
                <div className='max-[820px]:hidden'>
                  <Status status={request.status} />
                </div>
                <p className='text-sm text-dim max-[820px]:hidden'>
                  Decided by {decidedBy(request)}
                </p>
                <div className='flex items-center gap-2'>
                  <span className='hidden max-[820px]:inline'>
                    <Status status={request.status} />
                  </span>
                  <button
                    type='button'
                    aria-label={`Review ${request.type}`}
                    onClick={() => setOpenId(request.id)}
                    className={`${SECONDARY} min-h-10!`}
                  >
                    Review
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className='px-[18px] py-[62px] text-center font-display text-2xl font-bold'>
            {requests.length === 0
              ? 'No teacher requests yet'
              : 'No requests with this status'}
          </p>
        )}
      </div>

      {open && (
        <RequestDialog
          key={open.id}
          request={open}
          onClose={() => setOpenId(null)}
        />
      )}
    </section>
  );
}

function Line({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}): ReactNode {
  return (
    <div className='grid grid-cols-[150px_minmax(0,1fr)] gap-3 py-1.5 text-[0.9375rem] max-[640px]:grid-cols-1 max-[640px]:gap-0.5'>
      <dt className='font-semibold text-[#46454f]'>{label}</dt>
      <dd className='[overflow-wrap:anywhere] text-[#34333c]'>{children}</dd>
    </div>
  );
}

function RequestDialog({
  request,
  onClose,
}: {
  request: TeacherRequestItem;
  onClose: () => void;
}): ReactNode {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const canApprove =
    request.status === 'needs_approval' ||
    request.status === 'failed' ||
    request.status === 'denied' ||
    request.stuck;
  const canDeny = request.status === 'needs_approval';
  const spec = request.review?.spec;

  async function decide(action: 'approve' | 'deny'): Promise<void> {
    setBusy(true);
    setError(null);
    const result = await send(`/api/admin/teacher-requests/${request.id}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action }),
    });
    setBusy(false);
    if (result.error !== null) {
      setError(result.error);
      return;
    }
    setDone(
      action === 'approve'
        ? 'Approved. The teacher is being built. Reload in a few minutes to see it in the Agents tab.'
        : 'Denied.',
    );
    router.refresh();
  }

  return (
    <Modal
      title={request.type}
      onClose={onClose}
      busy={busy}
      // After a decision the buttons are gone: focus moves to the title.
      view={done ? 'done' : 'review'}
    >
      <dl>
        <Line label='Status'>
          <Status status={request.status} />
        </Line>
        <Line label='Asked by'>
          {requesterName(request)}
          {request.requester?.username && (
            <span className='text-dim'> ({request.requester.email})</span>
          )}
        </Line>
        <Line label='Asked on'>{fullDate(request.createdAt)}</Line>
        <Line label='What they want'>{request.details || '—'}</Line>
        <Line label='Decided by'>
          {decidedBy(request)}
          {request.decidedAt !== null && (
            <span className='text-dim'> · {fullDate(request.decidedAt)}</span>
          )}
        </Line>
        {request.teacherSlug && (
          <Line label='Teacher'>
            {request.teacherName ?? request.teacherSlug}
          </Line>
        )}
        <Line label='AI cost'>${request.costUsd.toFixed(4)}</Line>
      </dl>

      {request.review && (
        <>
          <h3 className={H3}>The AI review</h3>
          <dl>
            <Line label='Decision'>{request.review.decision}</Line>
            {request.review.reason && (
              <Line label='Why it needs you'>{request.review.reason}</Line>
            )}
            {spec && (
              <>
                <Line label='Teacher name'>{spec.name}</Line>
                <Line label='Focus'>{spec.focus || '—'}</Line>
                <Line label='Extra rules'>{spec.notes || '—'}</Line>
              </>
            )}
          </dl>
        </>
      )}
      {request.error && (
        <p className='mt-4 rounded-xl bg-[#fde6e8] px-4 py-3 text-sm text-[#7f1d26]'>
          {request.error}
        </p>
      )}
      {request.stuck && (
        <p className='mt-4 rounded-xl bg-[#fff1d6] px-4 py-3 text-sm text-[#6b4000]'>
          This request has not moved for a long time. A restart may have stopped
          it. Build it again to start over.
        </p>
      )}

      <ErrorLine error={error} />
      {done ? (
        <p role='status' className='mt-4 font-semibold text-[#106650]'>
          {done}
        </p>
      ) : (
        (canApprove || canDeny) && (
          <div className='mt-6 flex flex-wrap justify-end gap-2.5'>
            {canDeny && (
              <button
                type='button'
                disabled={busy}
                onClick={() => void decide('deny')}
                className={DANGER}
              >
                Deny
              </button>
            )}
            {canApprove && (
              <button
                type='button'
                disabled={busy}
                onClick={() => void decide('approve')}
                className={PRIMARY}
              >
                {busy
                  ? 'Working…'
                  : request.status === 'needs_approval'
                    ? 'Approve and build'
                    : 'Build it again'}
              </button>
            )}
          </div>
        )
      )}
    </Modal>
  );
}
