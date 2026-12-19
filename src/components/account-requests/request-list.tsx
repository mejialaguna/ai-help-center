'use client';

import { useState } from 'react';
import type { ReactNode } from 'react';

import { useRouter } from 'next/navigation';

import { CredentialsBox } from '@/components/credentials-box';
import type { IssuedCredentials } from '@/components/credentials-box';
import { Icon } from '@/components/icons';
import {
  DANGER,
  ErrorLine,
  H3,
  Modal,
  PRIMARY,
  SECONDARY,
  send,
} from '@/components/modal';

import {
  Avatar,
  dayOf,
  dollars,
  fullDate,
  HEADER_ROW,
  KIND_ICON,
  KIND_LABEL,
  Note,
  PersonCard,
  Stat,
  StatusTag,
  timeOf,
} from './admin-items';

import type { RequestItem } from './admin-items';

const FILTERS = [
  { value: 'all', label: 'All requests' },
  { value: 'pending', label: 'Pending' },
  { value: 'approved', label: 'Approved' },
  { value: 'denied', label: 'Declined' },
] as const;

type Filter = (typeof FILTERS)[number]['value'];

const GRID =
  'grid grid-cols-[minmax(0,1.8fr)_minmax(0,1.12fr)_minmax(0,1.05fr)_minmax(0,0.94fr)_102px] items-center gap-3 px-6 text-[0.9375rem] text-[#34333c] max-[1020px]:grid-cols-[minmax(0,1.66fr)_1.07fr_1fr_0.86fr_88px] max-[1020px]:gap-2 max-[1020px]:px-3.5 max-[1020px]:text-sm max-[875px]:grid-cols-[minmax(0,1.62fr)_1fr_1fr_0.9fr_76px]';

/**
 * The account requests: a filter by status, one row per request, and a
 * pop-up to approve or decline a pending one. An approval shows the new
 * username and temporary password once.
 */
export function RequestList({
  requests,
  defaultUsd,
  openId,
  onOpen,
}: {
  requests: RequestItem[];
  defaultUsd: number;
  /** The request whose pop-up is open, so a user's Manage can open one. */
  openId: string | null;
  onOpen: (id: string | null) => void;
}): ReactNode {
  const [filter, setFilter] = useState<Filter>('all');
  const [explaining, setExplaining] = useState(false);

  const pending = requests.filter((request) => request.status === 'pending');
  const shown =
    filter === 'all'
      ? requests
      : requests.filter((request) => request.status === filter);
  const open = requests.find((request) => request.id === openId);

  return (
    <section aria-label='Requests'>
      <div className='mb-[18px] flex items-center justify-between gap-4 max-[820px]:gap-2 max-[760px]:mb-3.5 max-[760px]:flex-wrap max-[760px]:gap-3'>
        <div
          role='group'
          aria-label='Filter by request status'
          className='flex gap-1 max-[760px]:w-full max-[760px]:justify-between max-[760px]:gap-0 max-[380px]:grid max-[380px]:grid-cols-2 max-[380px]:gap-1'
        >
          {FILTERS.map(({ value, label }) => (
            <button
              key={value}
              type='button'
              aria-pressed={filter === value}
              onClick={() => setFilter(value)}
              className='inline-flex min-h-[42px] cursor-pointer items-center justify-center gap-[9px] rounded-[9px] px-4 py-2.5 text-[0.9375rem] font-medium whitespace-nowrap text-[#51505b] hover:bg-[#f7f6f9] aria-pressed:bg-night aria-pressed:font-semibold aria-pressed:text-white max-[1020px]:px-3 max-[875px]:px-2.5 max-[760px]:flex-1 max-[760px]:gap-[5px] max-[760px]:p-2 max-[760px]:text-sm max-[640px]:min-h-[39px] max-[640px]:px-1.5 max-[640px]:text-[0.8125rem]'
            >
              {label}
              {value === 'pending' && (
                <span className='inline-grid h-[22px] min-w-[22px] place-items-center rounded-[14px] bg-[#ffe2ef] px-[7px] text-[0.8125rem] leading-none font-semibold text-[#ac0752] max-[640px]:h-[19px] max-[640px]:min-w-[19px] max-[640px]:px-1 max-[640px]:text-xs'>
                  {pending.length}
                </span>
              )}
            </button>
          ))}
        </div>
        <button
          type='button'
          onClick={() => setExplaining(true)}
          className='inline-flex cursor-pointer items-center gap-[7px] text-sm font-medium text-[#575763] hover:text-rose-ink max-[820px]:text-[0.8125rem]'
        >
          <Icon name='info' size={17} />
          How approvals work
        </button>
      </div>

      <div className='overflow-hidden rounded-[14px] border border-line'>
        {shown.length > 0 ? (
          <>
            <div aria-hidden='true' className={`${GRID} ${HEADER_ROW}`}>
              <span>Email</span>
              <span>Request type</span>
              <span>Requested</span>
              <span>Status</span>
              <span className='text-center'>Action</span>
            </div>
            {shown.map((request) => (
              <RequestRow
                key={request.id}
                request={request}
                onOpen={() => onOpen(request.id)}
              />
            ))}
          </>
        ) : (
          <div className='px-[18px] py-[62px] text-center'>
            <h2 className='mb-3.5 font-display text-2xl font-bold'>
              {requests.length === 0
                ? 'No requests yet'
                : `No ${FILTERS.find((entry) => entry.value === filter)?.label.toLowerCase() ?? ''} requests`}
            </h2>
            {requests.length > 0 && (
              <button
                type='button'
                onClick={() => setFilter('all')}
                className={SECONDARY}
              >
                Show all requests
              </button>
            )}
          </div>
        )}
      </div>
      <p role='status' className='sr-only'>
        {pending.length} pending {pending.length === 1 ? 'request' : 'requests'}
      </p>

      {open && (
        <ReviewDialog
          key={open.id}
          request={open}
          defaultUsd={defaultUsd}
          onClose={() => onOpen(null)}
        />
      )}
      {explaining && <ExplainDialog onClose={() => setExplaining(false)} />}
    </section>
  );
}

function RequestRow({
  request,
  onOpen,
}: {
  request: RequestItem;
  onOpen: () => void;
}): ReactNode {
  const waiting = request.status === 'pending';
  return (
    <article
      className={`${GRID} relative min-h-[81px] border-t border-line max-[760px]:grid-cols-[minmax(0,1fr)_auto] max-[760px]:gap-x-2 max-[760px]:gap-y-[13px] max-[760px]:p-[17px] max-[640px]:p-3.5 first-of-type:max-[760px]:border-t-0`}
    >
      <div className='flex min-w-0 items-center gap-3 max-[1020px]:gap-2 max-[760px]:col-span-full max-[760px]:row-start-1 max-[760px]:gap-2.5 max-[760px]:pr-[108px] max-[640px]:pr-0'>
        <span className='contents max-[875px]:hidden max-[760px]:contents'>
          <Avatar email={request.email} />
        </span>
        {/* Plain text: React escapes it, so an address cannot inject HTML. */}
        <span
          title={request.email}
          className='block min-w-0 overflow-hidden font-semibold text-ellipsis whitespace-nowrap text-night max-[760px]:whitespace-normal max-[760px]:[overflow-wrap:anywhere]'
        >
          {request.email}
        </span>
      </div>
      <div className='flex items-center gap-[9px] max-[1020px]:gap-1.5 max-[760px]:col-span-full max-[760px]:row-start-2 max-[640px]:col-span-1'>
        <Icon
          name={KIND_ICON[request.kind]}
          size={18}
          className='text-[#696774] max-[875px]:hidden max-[760px]:block'
        />
        {KIND_LABEL[request.kind]}
      </div>
      <div className='max-[760px]:flex max-[760px]:flex-wrap max-[760px]:items-baseline max-[760px]:gap-1.5 max-[760px]:text-[0.8125rem] max-[760px]:text-[#63616e]'>
        <span className='sr-only'>Requested </span>
        {dayOf(request.createdAt)}
        <span className='mt-0.5 block text-sm text-dim max-[875px]:text-[0.8125rem] max-[760px]:mt-0'>
          {timeOf(request.createdAt)}
        </span>
      </div>
      <div className='max-[760px]:absolute max-[760px]:top-[21px] max-[760px]:right-[15px] max-[640px]:static max-[640px]:col-start-2 max-[640px]:row-start-2 max-[640px]:justify-self-end'>
        <StatusTag status={request.status} />
      </div>
      <button
        type='button'
        onClick={onOpen}
        aria-label={`${waiting ? 'Review request for' : 'Request details for'} ${request.email}`}
        className={`${waiting ? PRIMARY : SECONDARY} min-h-[37px]! w-full rounded-lg! px-[9px]! text-sm! max-[760px]:w-auto max-[760px]:min-w-[93px] max-[760px]:min-h-10! max-[760px]:justify-self-end`}
      >
        {waiting ? 'Review' : 'Details'}
      </button>
    </article>
  );
}

interface Decision {
  status?: 'approved' | 'denied';
  emailed?: boolean;
  credentials?: IssuedCredentials;
  error?: string;
}

/**
 * Review a pending request (approve, or decline after a yes), or see the
 * details of a decided one. After a decision it shows the outcome, and the
 * list reloads when the pop-up closes.
 */
function ReviewDialog({
  request,
  defaultUsd,
  onClose,
}: {
  request: RequestItem;
  defaultUsd: number;
  onClose: () => void;
}): ReactNode {
  const router = useRouter();
  const [declining, setDeclining] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [decided, setDecided] = useState<Decision | null>(null);

  const seat = request.kind === 'seat';
  const pending = request.status === 'pending' && !decided;

  function close(): void {
    if (decided) {
      router.refresh();
    }
    onClose();
  }

  async function decide(action: 'approve' | 'deny'): Promise<void> {
    setBusy(true);
    setError(null);
    const result = await send(`/api/admin/requests/${request.id}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action }),
    });
    setBusy(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    setDecided((result.payload ?? {}) as Decision);
  }

  const card = (
    <PersonCard email={request.email} heading={KIND_LABEL[request.kind]} />
  );

  if (decided) {
    return (
      <Modal
        title={decided.status === 'denied' ? 'Request declined' : 'Approved'}
        onClose={close}
        view='decided'
      >
        {card}
        {decided.credentials ? (
          <CredentialsBox
            credentials={decided.credentials}
            emailed={decided.emailed === true}
          />
        ) : (
          <p role='status' className='leading-[1.65] text-[#53515d]'>
            {decided.emailed === true
              ? 'Declined. We emailed them.'
              : 'Declined. The email did not go out, so they were not told.'}
          </p>
        )}
        <div className='mt-6 flex justify-end'>
          <button type='button' onClick={close} className={PRIMARY}>
            Done
          </button>
        </div>
      </Modal>
    );
  }

  if (declining) {
    return (
      <Modal
        title='Decline request?'
        onClose={close}
        busy={busy}
        view='declining'
      >
        {card}
        <p className='leading-[1.65] text-[#53515d]'>
          The account stays as it is. This request is marked as declined, and we
          email them the answer.
        </p>
        <ErrorLine error={error} />
        <div className='mt-6 flex flex-wrap justify-end gap-2.5'>
          <button
            type='button'
            disabled={busy}
            onClick={() => {
              setDeclining(false);
              setError(null);
            }}
            className={SECONDARY}
          >
            Cancel
          </button>
          <button
            type='button'
            disabled={busy}
            onClick={() => void decide('deny')}
            className={DANGER}
          >
            {busy ? 'Working…' : 'Decline request'}
          </button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      title={pending ? 'Review request' : 'Request details'}
      onClose={close}
      busy={busy}
      view='review'
    >
      {card}
      <Stat label='Requested'>{fullDate(request.createdAt)}</Stat>
      <Stat label='Status'>
        <StatusTag status={request.status} />
      </Stat>
      {pending ? (
        <>
          <Note>
            {seat
              ? `Approving creates an account with a username, an active seat, a temporary password, and a ${dollars(defaultUsd)} daily AI allowance.`
              : 'Approving gives the account a new temporary password.'}{' '}
            The password is shown here once, and emailed when email is set up.
          </Note>
          <ErrorLine error={error} />
          <div className='mt-6 flex flex-wrap items-center justify-end gap-2.5'>
            <button
              type='button'
              disabled={busy}
              onClick={() => setDeclining(true)}
              className='mr-auto inline-flex cursor-pointer items-center gap-1.5 text-sm font-semibold text-danger hover:underline max-[640px]:order-3 max-[640px]:min-h-8 max-[640px]:w-full'
            >
              Decline
            </button>
            <button
              type='button'
              disabled={busy}
              onClick={close}
              className={SECONDARY}
            >
              Cancel
            </button>
            <button
              type='button'
              disabled={busy}
              onClick={() => void decide('approve')}
              className={PRIMARY}
            >
              {busy ? 'Working…' : seat ? 'Approve seat' : 'Approve reset'}
            </button>
          </div>
        </>
      ) : (
        <>
          {request.decidedAt !== null && (
            <Stat
              label={request.status === 'approved' ? 'Approved' : 'Declined'}
            >
              {fullDate(request.decidedAt)}
            </Stat>
          )}
          <div className='mt-6 flex justify-end'>
            <button type='button' onClick={close} className={PRIMARY}>
              Done
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}

function ExplainDialog({ onClose }: { onClose: () => void }): ReactNode {
  const text = 'leading-[1.65] text-[#53515d]';
  return (
    <Modal title='How approvals work' onClose={onClose}>
      <h3 className={`${H3} mt-0!`}>New seat</h3>
      <p className={text}>
        Approving creates the account with a username and a temporary password.
      </p>
      <h3 className={H3}>Password reset</h3>
      <p className={text}>
        Approving gives the account a new temporary password. At the first
        sign-in the person chooses their own.
      </p>
      <h3 className={H3}>Declining a request</h3>
      <p className={text}>
        The account stays as it is, and we email the person the answer. The
        decision and its time are under Declined.
      </p>
      <Note>
        A temporary password is shown once, here. It is emailed too when email
        is set up; if not, send it to the person yourself.
      </Note>
      <div className='mt-6 flex justify-end'>
        <button type='button' onClick={onClose} className={PRIMARY}>
          Done
        </button>
      </div>
    </Modal>
  );
}
