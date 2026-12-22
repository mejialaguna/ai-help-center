'use client';

import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';

import { useRouter } from 'next/navigation';

import { CredentialsBox } from '@/components/credentials-box';
import type { IssuedCredentials } from '@/components/credentials-box';
import { Icon } from '@/components/icons';
import {
  DANGER,
  ErrorLine,
  FIELD,
  LABEL,
  Modal,
  PRIMARY,
  SECONDARY,
  send,
} from '@/components/modal';
import { announceAccountChange } from '@/components/use-usage';

import {
  Avatar,
  dollars,
  HEADER_ROW,
  Note,
  PersonCard,
  SeatTag,
  Stat,
} from './admin-items';
import {
  capFrom,
  draftOf,
  sameCap,
  UPLOAD_CAP_IDS,
  UploadCapFields,
} from './upload-cap-fields';
import {
  sameTextCap,
  textCapFrom,
  TextCapFields,
  textDraftOf,
} from './text-cap-fields';

import type { UserItem } from './admin-items';
import type { TextCapField } from './text-cap-fields';
import type { UploadCapField } from './upload-cap-fields';

/** The highest allowance the server accepts (MAX_DAILY_BUDGET_USD). */
const MAX_USD = 1000;
const MIN_PASSWORD = 12;
const SETTINGS_ERROR_ID = 'manage-error';

const GRID =
  'grid grid-cols-[minmax(0,1.95fr)_0.64fr_1fr_1.23fr_0.88fr_102px] items-center gap-3 px-6 text-[0.9375rem] text-[#34333c] max-[1020px]:grid-cols-[minmax(0,1.75fr)_0.55fr_0.89fr_1.14fr_0.84fr_88px] max-[1020px]:gap-2 max-[1020px]:px-3.5 max-[1020px]:text-sm max-[875px]:grid-cols-[minmax(0,1.56fr)_0.54fr_0.87fr_1.14fr_0.82fr_76px]';

const SMALL_LABEL =
  // Hidden on wide screens but still read out: the header row there is
  // aria-hidden, so each value keeps its name for screen readers.
  'sr-only text-[0.8125rem] text-dim max-[760px]:not-sr-only max-[760px]:mb-[3px] max-[760px]:block';

function nameOf(user: UserItem): string {
  return user.username ?? user.email;
}

/**
 * The users: a search, one row per user with their allowance used today,
 * and a Manage pop-up for the seat, the daily allowance, the file upload cap,
 * the text limits, the password and Delete. Admin accounts keep an always-active seat and no
 * allowance; their upload cap and text limits can be set.
 */
export function UserList({
  users,
  defaultUsd,
  dailyLimit,
  onReviewRequest,
  onToast,
}: {
  users: UserItem[];
  defaultUsd: number;
  /** Requests per user per day (USER_DAILY_LIMIT). */
  dailyLimit: number;
  onReviewRequest: (id: string) => void;
  onToast: (message: string) => void;
}): ReactNode {
  const [query, setQuery] = useState('');
  const [managing, setManaging] = useState<string | null>(null);

  const text = query.trim().toLowerCase();
  const shown = users.filter((user) =>
    `${user.username ?? ''} ${user.email}`.toLowerCase().includes(text),
  );
  const open = users.find((user) => user.id === managing);

  return (
    <section
      aria-labelledby='users-title'
      className='mt-[46px] max-[760px]:mt-8'
    >
      <div className='mb-[18px] flex items-center justify-between gap-4 max-[640px]:gap-2.5'>
        <h2
          id='users-title'
          className='flex items-center gap-3 font-display text-[2.375rem] leading-[1.18] font-bold tracking-[-0.045em] max-[760px]:gap-2 max-[760px]:text-[2rem]'
        >
          Users
          <span className='mt-1.5 inline-grid h-6 min-w-6 place-items-center rounded-[14px] bg-[#f1f0f4] px-[7px] font-ui text-sm leading-none font-semibold tracking-normal text-[#4b4955]'>
            {users.length}
          </span>
        </h2>
        <label className='flex min-h-[43px] max-w-[260px] min-w-0 flex-1 cursor-text items-center gap-2.5 rounded-[9px] border border-[#d6d5db] bg-white px-[13px] text-dim focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-rose hover:border-[#98969e] max-[760px]:max-w-[48%] max-[640px]:gap-1.5 max-[640px]:px-[9px]'>
          <Icon name='search' />
          <input
            type='search'
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-label='Search users by name or email'
            placeholder='Search users'
            className='w-full min-w-0 border-0 bg-transparent p-0 text-[0.9375rem] text-night outline-none placeholder:text-[#757481] max-[640px]:text-base'
          />
        </label>
      </div>

      <div className='overflow-hidden rounded-[14px] border border-line'>
        {shown.length > 0 ? (
          <>
            <div aria-hidden='true' className={`${GRID} ${HEADER_ROW}`}>
              <span>User</span>
              <span>Role</span>
              <span>Password</span>
              <span>Daily AI allowance</span>
              <span>Seat</span>
              <span className='text-center'>Action</span>
            </div>
            {shown.map((user) => (
              <UserRow
                key={user.id}
                user={user}
                onManage={() => setManaging(user.id)}
              />
            ))}
          </>
        ) : (
          <div className='px-[18px] py-[62px] text-center'>
            <h3 className='mb-3.5 font-display text-2xl font-bold'>
              {users.length === 0 ? 'No users yet' : 'No users found'}
            </h3>
            {users.length > 0 && (
              <button
                type='button'
                onClick={() => setQuery('')}
                className={SECONDARY}
              >
                Clear search
              </button>
            )}
          </div>
        )}
      </div>
      <p className='my-4 flex items-start gap-[9px] text-sm text-dim'>
        <Icon name='info' size={17} className='mt-0.5' />
        <span>
          Daily limits reset at midnight UTC. Each user can make up to{' '}
          {dailyLimit} requests or reach their dollar limit, whichever comes
          first.
        </span>
      </p>

      {open && (
        <ManageDialog
          key={open.id}
          user={open}
          defaultUsd={defaultUsd}
          dailyLimit={dailyLimit}
          onClose={() => setManaging(null)}
          onReviewRequest={(id) => {
            setManaging(null);
            onReviewRequest(id);
          }}
          onToast={onToast}
        />
      )}
    </section>
  );
}

function UserRow({
  user,
  onManage,
}: {
  user: UserItem;
  onManage: () => void;
}): ReactNode {
  const admin = user.role === 'admin';
  const share =
    user.dailyBudgetUsd === 0
      ? 100
      : Math.min(100, (100 * user.spentTodayUsd) / user.dailyBudgetUsd);
  return (
    <article
      className={`${GRID} relative min-h-[90px] border-t border-line max-[760px]:grid-cols-2 max-[760px]:gap-x-2 max-[760px]:gap-y-[13px] max-[760px]:p-[17px] max-[640px]:p-3.5 first-of-type:max-[760px]:border-t-0`}
    >
      <div className='flex min-w-0 items-center gap-3 max-[1020px]:gap-2 max-[760px]:col-span-full max-[760px]:gap-2.5 max-[760px]:pr-[103px] max-[640px]:pr-0'>
        <span className='contents max-[875px]:hidden max-[760px]:contents'>
          <Avatar email={user.email} name={user.username} />
        </span>
        <div className='min-w-0'>
          <strong className='block overflow-hidden font-semibold text-ellipsis whitespace-nowrap text-night max-[760px]:whitespace-normal max-[760px]:[overflow-wrap:anywhere]'>
            {user.username ?? '—'}
          </strong>
          <span
            title={user.email}
            className='mt-0.5 block overflow-hidden text-sm text-ellipsis whitespace-nowrap text-dim max-[875px]:text-[0.8125rem] max-[760px]:whitespace-normal max-[760px]:[overflow-wrap:anywhere]'
          >
            {user.email}
          </span>
        </div>
      </div>
      <div className='max-[640px]:col-start-1 max-[640px]:row-start-2'>
        <span className={SMALL_LABEL}>Role</span>
        {admin ? 'Admin' : 'User'}
      </div>
      <div className='max-[640px]:col-start-1 max-[640px]:row-start-3'>
        <span className={SMALL_LABEL}>Password</span>
        <span className={user.mustChangePassword ? 'text-[#a90c53]' : ''}>
          {user.mustChangePassword ? 'Temporary' : 'Personal'}
        </span>
      </div>
      <div className='max-[640px]:col-start-2 max-[640px]:row-start-3 max-[640px]:text-right'>
        <span className={SMALL_LABEL}>Daily AI allowance</span>
        {admin ? (
          'No cap'
        ) : (
          <>
            <div className='text-sm tabular-nums'>
              {dollars(user.spentTodayUsd)} of {dollars(user.dailyBudgetUsd)}
              {!user.customBudget && (
                <span className='text-dim'> (default)</span>
              )}
            </div>
            <div
              aria-hidden='true'
              className='mt-[7px] h-[5px] w-[95%] max-w-[126px] overflow-hidden rounded-[5px] bg-[#eeedf2] max-[640px]:ml-auto'
            >
              <b
                className='block h-full rounded-[5px] bg-[#d8006a]'
                style={{ width: `${share}%` }}
              />
            </div>
          </>
        )}
      </div>
      <div className='max-[760px]:absolute max-[760px]:top-[23px] max-[760px]:right-[15px] max-[640px]:static max-[640px]:col-start-2 max-[640px]:row-start-2 max-[640px]:justify-self-end'>
        <span className='sr-only'>Seat </span>
        <SeatTag active={admin || user.active} />
      </div>
      <button
        type='button'
        onClick={onManage}
        aria-label={`Manage ${nameOf(user)}`}
        className={`${SECONDARY} min-h-[37px]! w-full gap-[7px]! rounded-lg! px-[9px]! text-sm! max-[1020px]:gap-[5px]! max-[760px]:w-auto max-[760px]:min-w-[93px] max-[760px]:min-h-10! max-[760px]:justify-self-end max-[640px]:col-span-full max-[640px]:w-full`}
      >
        <Icon
          name='filter'
          size={16}
          className='max-[875px]:hidden max-[760px]:block'
        />
        Manage
      </button>
    </article>
  );
}

type View =
  | { kind: 'settings' }
  | { kind: 'reset' }
  | { kind: 'password' }
  | { kind: 'delete' }
  | { kind: 'issued'; credentials: IssuedCredentials; emailed: boolean };

/**
 * Manage one user. A user: seat, daily allowance (or back to the default),
 * file upload cap, text limits, a new temporary password, Delete. An admin: always active,
 * no allowance, and the file upload cap and text limits; the signed-in admin changes their
 * own password here, and another admin's is reset only with
 * `npm run admin:create`.
 */
function ManageDialog({
  user,
  defaultUsd,
  dailyLimit,
  onClose,
  onReviewRequest,
  onToast,
}: {
  user: UserItem;
  defaultUsd: number;
  dailyLimit: number;
  onClose: () => void;
  onReviewRequest: (id: string) => void;
  onToast: (message: string) => void;
}): ReactNode {
  const router = useRouter();
  const admin = user.role === 'admin';
  const name = nameOf(user);
  const [view, setView] = useState<View>({ kind: 'settings' });
  const [active, setActive] = useState(user.active);
  const [limit, setLimit] = useState(user.dailyBudgetUsd.toFixed(2));
  const [uploads, setUploads] = useState(() => draftOf(user));
  // The upload field that `error` is about, if it is about one.
  const [badUpload, setBadUpload] = useState<UploadCapField | null>(null);
  const [texts, setTexts] = useState(() => textDraftOf(user));
  // The same, for the text limits.
  const [badText, setBadText] = useState<TextCapField | null>(null);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const url = `/api/admin/users/${user.id}`;

  function finish(message: string): void {
    onClose();
    onToast(message);
    router.refresh();
  }

  function show(next: View): void {
    setError(null);
    setBadUpload(null);
    setBadText(null);
    setView(next);
  }

  async function patch(body: object): Promise<string | null> {
    const result = await send(url, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return result.error;
  }

  async function save(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setBadUpload(null);
    setBadText(null);
    // Number('') is 0: an empty field must not save a $0 allowance.
    const usd = limit.trim() === '' ? NaN : Number(limit);
    // An admin has no seat or allowance to change, only the last two.
    if (!admin && (!Number.isFinite(usd) || usd < 0 || usd > MAX_USD)) {
      setError(`Enter an amount from $0 to ${dollars(MAX_USD)}.`);
      return;
    }
    const upload = capFrom(uploads, user);
    if ('problem' in upload) {
      setError(upload.problem);
      setBadUpload(upload.field);
      // The error text can be the same as before, which a screen reader does
      // not say again. Focus on the field makes it read the field and error.
      document.getElementById(UPLOAD_CAP_IDS[upload.field])?.focus();
      return;
    }
    const text = textCapFrom(texts);
    if ('problem' in text) {
      setError(text.problem);
      setBadText(text.field);
      document.getElementById(text.id)?.focus();
      return;
    }
    const rounded = Math.round(usd * 100) / 100;
    setBusy(true);
    setError(null);
    // The server takes one change per request.
    let failure: string | null = null;
    if (!admin && active !== user.active) {
      failure = await patch({ active });
    }
    if (!failure && !admin && rounded !== user.dailyBudgetUsd) {
      failure = await patch({ dailyBudgetUsd: rounded });
    }
    if (!failure && !sameCap(upload.cap, user)) {
      failure = await patch({ uploadCap: upload.cap });
    }
    if (!failure && !sameTextCap(text.cap, user)) {
      failure = await patch({ textCap: text.cap });
    }
    setBusy(false);
    if (failure) {
      setError(failure);
      // A change that went through before this one is kept; show it.
      router.refresh();
      return;
    }
    finish('User settings saved');
  }

  async function resetToDefault(): Promise<void> {
    setBusy(true);
    setError(null);
    const failure = await patch({ dailyBudgetUsd: null });
    setBusy(false);
    if (failure) {
      setError(failure);
      return;
    }
    finish(`Allowance set back to the default (${dollars(defaultUsd)})`);
  }

  async function resetPassword(): Promise<void> {
    setBusy(true);
    setError(null);
    const result = await send(`${url}/reset`, { method: 'POST' });
    setBusy(false);
    const credentials = result.payload?.credentials as
      IssuedCredentials | undefined;
    if (result.error || !credentials) {
      setError(result.error ?? 'It failed. Try again.');
      return;
    }
    show({
      kind: 'issued',
      credentials,
      emailed: result.payload?.emailed === true,
    });
  }

  async function remove(): Promise<void> {
    setBusy(true);
    setError(null);
    const result = await send(url, { method: 'DELETE' });
    setBusy(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    finish(`${name} deleted`);
  }

  async function changeOwnPassword(
    event: FormEvent<HTMLFormElement>,
  ): Promise<void> {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const result = await send('/api/auth/password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPassword: current, newPassword: next }),
    });
    setBusy(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    announceAccountChange();
    finish('Password changed');
  }

  const card = (
    <PersonCard
      email={user.email}
      name={user.username}
      heading={`${name} · ${admin ? 'Admin' : 'User'}`}
    />
  );
  const cancel = (onClick: () => void = onClose): ReactNode => (
    <button
      type='button'
      disabled={busy}
      onClick={onClick}
      className={SECONDARY}
    >
      Cancel
    </button>
  );

  if (view.kind === 'issued') {
    return (
      <Modal
        title='Password reset'
        onClose={() => finish('Password reset')}
        busy={busy}
        view={view.kind}
      >
        {card}
        <CredentialsBox credentials={view.credentials} emailed={view.emailed} />
        <div className='mt-6 flex justify-end'>
          <button
            type='button'
            onClick={() => finish('Password reset')}
            className={PRIMARY}
          >
            Done
          </button>
        </div>
      </Modal>
    );
  }

  if (view.kind === 'reset') {
    return (
      <Modal
        title='Reset password?'
        onClose={onClose}
        busy={busy}
        view={view.kind}
      >
        {card}
        <p className='leading-[1.65] text-[#53515d]'>
          {name} gets a new temporary password and is signed out. The password
          is shown here once, and emailed when email is set up.
        </p>
        <ErrorLine error={error} />
        <div className='mt-6 flex flex-wrap justify-end gap-2.5'>
          {cancel(() => show({ kind: 'settings' }))}
          <button
            type='button'
            disabled={busy}
            onClick={() => void resetPassword()}
            className={PRIMARY}
          >
            {busy ? 'Working…' : 'Reset password'}
          </button>
        </div>
      </Modal>
    );
  }

  if (view.kind === 'delete') {
    return (
      <Modal
        title={`Delete ${name}?`}
        onClose={onClose}
        busy={busy}
        view={view.kind}
      >
        {card}
        <p className='leading-[1.65] text-[#53515d]'>
          This removes the account, its sign-ins and its seat requests for good.
          It cannot be undone.
        </p>
        <ErrorLine error={error} />
        <div className='mt-6 flex flex-wrap justify-end gap-2.5'>
          {cancel(() => show({ kind: 'settings' }))}
          <button
            type='button'
            disabled={busy}
            onClick={() => void remove()}
            className={DANGER}
          >
            {busy ? 'Working…' : 'Delete user'}
          </button>
        </div>
      </Modal>
    );
  }

  if (view.kind === 'password') {
    return (
      <Modal
        title='Change password'
        onClose={onClose}
        busy={busy}
        view={view.kind}
      >
        {card}
        <form onSubmit={(event) => void changeOwnPassword(event)}>
          <label htmlFor='own-current' className={`${LABEL} mt-0!`}>
            Current password
          </label>
          <input
            id='own-current'
            type='password'
            autoComplete='current-password'
            value={current}
            onChange={(event) => setCurrent(event.target.value)}
            required
            maxLength={200}
            className={FIELD}
          />
          <label htmlFor='own-next' className={LABEL}>
            New password
          </label>
          <input
            id='own-next'
            type='password'
            autoComplete='new-password'
            value={next}
            onChange={(event) => setNext(event.target.value)}
            required
            minLength={MIN_PASSWORD}
            maxLength={200}
            aria-describedby='own-next-help'
            className={FIELD}
          />
          <p id='own-next-help' className='mt-1.5 text-sm text-dim'>
            At least {MIN_PASSWORD} characters.
          </p>
          <ErrorLine error={error} />
          <div className='mt-6 flex flex-wrap justify-end gap-2.5'>
            {cancel(() => show({ kind: 'settings' }))}
            <button type='submit' disabled={busy} className={PRIMARY}>
              {busy ? 'Saving…' : 'Change password'}
            </button>
          </div>
        </form>
      </Modal>
    );
  }

  const passwordLine = (
    <div className='mt-[18px] flex items-center justify-between gap-4 border-t border-line pt-[18px] text-[0.9375rem] max-[640px]:flex-wrap max-[640px]:gap-2.5'>
      <div>
        <strong className='font-semibold'>Password</strong>
        <div
          className={`mt-0.5 text-sm ${user.mustChangePassword ? 'text-[#a90c53]' : 'text-dim'}`}
        >
          {user.mustChangePassword
            ? 'Temporary: they have not chosen their own yet'
            : 'Personal'}
        </div>
      </div>
      {admin && !user.self ? (
        // One admin cannot reset another's password.
        <p className='text-sm text-dim'>
          Reset with <code>npm run admin:create</code>
        </p>
      ) : (
        <button
          type='button'
          onClick={() => {
            if (user.self) {
              show({ kind: 'password' });
            } else if (user.pendingResetId) {
              onReviewRequest(user.pendingResetId);
            } else {
              show({ kind: 'reset' });
            }
          }}
          className={`${SECONDARY} min-h-[38px]! flex-none px-3! text-sm!`}
        >
          {user.self ? 'Change password' : 'Reset password'}
        </button>
      )}
    </div>
  );

  const capFields = (
    <>
      <UploadCapFields
        role={user.role}
        draft={uploads}
        onChange={(next) => {
          setUploads(next);
          // An edit answers the error about these fields.
          if (badUpload) {
            setBadUpload(null);
            setError(null);
          }
        }}
        invalid={badUpload}
        errorId={SETTINGS_ERROR_ID}
      />
      <TextCapFields
        draft={texts}
        onChange={(next) => {
          setTexts(next);
          if (badText) {
            setBadText(null);
            setError(null);
          }
        }}
        invalid={badText}
        errorId={SETTINGS_ERROR_ID}
      />
    </>
  );
  const saveButton = (
    <button type='submit' disabled={busy} className={PRIMARY}>
      {busy ? 'Saving…' : 'Save changes'}
    </button>
  );

  if (admin) {
    return (
      <Modal title='Manage user' onClose={onClose} busy={busy} view={view.kind}>
        {card}
        <Stat label='Seat'>Always active</Stat>
        <Stat label='Daily AI allowance'>No cap</Stat>
        <form onSubmit={(event) => void save(event)} noValidate>
          {capFields}
          {passwordLine}
          <ErrorLine error={error} id={SETTINGS_ERROR_ID} />
          <div className='mt-6 flex flex-wrap justify-end gap-2.5'>
            {cancel()}
            {saveButton}
          </div>
        </form>
      </Modal>
    );
  }

  return (
    <Modal title='Manage user' onClose={onClose} busy={busy} view={view.kind}>
      {card}
      <form onSubmit={(event) => void save(event)} noValidate>
        <div className='flex items-start gap-4 max-[640px]:flex-wrap max-[640px]:gap-x-2.5 max-[640px]:gap-y-0.5'>
          <div className='min-w-0 flex-1 max-[640px]:basis-[145px]'>
            <label htmlFor='manage-seat' className={`${LABEL} mt-0!`}>
              Seat
            </label>
            <select
              id='manage-seat'
              value={active ? 'active' : 'inactive'}
              onChange={(event) => setActive(event.target.value === 'active')}
              className={`${FIELD} min-h-11! cursor-pointer px-2.5!`}
            >
              <option value='active'>Active</option>
              <option value='inactive'>Inactive</option>
            </select>
          </div>
          <div className='min-w-0 flex-1 max-[640px]:basis-[145px]'>
            <label htmlFor='manage-limit' className={`${LABEL} mt-0!`}>
              Daily limit ($)
            </label>
            <input
              id='manage-limit'
              type='number'
              inputMode='decimal'
              min={0}
              max={MAX_USD}
              step={0.01}
              value={limit}
              onChange={(event) => setLimit(event.target.value)}
              className={`${FIELD} min-h-11! px-2.5!`}
            />
          </div>
        </div>
        {active !== user.active && (
          <Note>
            {active
              ? 'They can sign in again with their current password.'
              : 'They are signed out on every device and cannot sign in until you activate the seat again.'}
          </Note>
        )}
        <p className='mt-3 text-sm leading-[1.65] text-[#53515d]'>
          {dollars(user.spentTodayUsd)} used today. A new limit applies from
          their next request. The default is {dollars(defaultUsd)} per day.
        </p>
        {user.customBudget && (
          <button
            type='button'
            disabled={busy}
            onClick={() => void resetToDefault()}
            className='mt-1 cursor-pointer text-sm font-semibold text-rose-ink underline underline-offset-4 disabled:opacity-60'
          >
            Use the default ({dollars(defaultUsd)})
          </button>
        )}
        <p className='mt-3 text-sm leading-[1.65] text-[#53515d]'>
          Usage resets at midnight UTC. Access stops after {dailyLimit} requests
          or when the dollar limit is reached.
        </p>
        {capFields}
        {passwordLine}
        <ErrorLine error={error} id={SETTINGS_ERROR_ID} />
        <div className='mt-6 flex flex-wrap items-center justify-end gap-2.5'>
          <button
            type='button'
            onClick={() => show({ kind: 'delete' })}
            className='mr-auto inline-flex cursor-pointer items-center gap-1.5 text-sm font-semibold text-danger hover:underline max-[640px]:order-3 max-[640px]:min-h-8 max-[640px]:w-full'
          >
            <Icon name='delete' size={16} />
            Delete user
          </button>
          {cancel()}
          {saveButton}
        </div>
      </form>
    </Modal>
  );
}
