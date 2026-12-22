import type { ReactNode } from 'react';

import { Icon } from '@/components/icons';
import type { IconName } from '@/components/icons';
import type { TextCap, UploadCap } from '@/lib/sources/limits';

/** One account request, as the server page hands it to the browser. */
export interface RequestItem {
  id: string;
  email: string;
  kind: 'seat' | 'reset';
  status: 'pending' | 'approved' | 'denied';
  /** Milliseconds since 1970, UTC. */
  createdAt: number;
  decidedAt: number | null;
}

/** One user, as the server page hands it to the browser. */
export interface UserItem extends UploadCap, TextCap {
  id: string;
  username: string | null;
  email: string;
  role: 'user' | 'admin';
  mustChangePassword: boolean;
  active: boolean;
  dailyBudgetUsd: number;
  /** True when an admin set the allowance; false for the default. */
  customBudget: boolean;
  spentTodayUsd: number;
  /** The signed-in admin's own row. */
  self: boolean;
  /** A pending password-reset request from this user, if any. */
  pendingResetId: string | null;
}

export const KIND_LABEL = { seat: 'New seat', reset: 'Password reset' };
export const KIND_ICON: Record<RequestItem['kind'], IconName> = {
  seat: 'addUser',
  reset: 'key',
};

export function dollars(usd: number): string {
  return `$${usd.toFixed(2)}`;
}

function utc(ms: number, options: Intl.DateTimeFormatOptions): string {
  return new Date(ms).toLocaleString('en-US', { timeZone: 'UTC', ...options });
}

/** "Dec 18, 2026" */
export function dayOf(ms: number): string {
  return utc(ms, { month: 'short', day: 'numeric', year: 'numeric' });
}

/** "3:26 PM UTC" */
export function timeOf(ms: number): string {
  return `${utc(ms, { hour: 'numeric', minute: '2-digit' })} UTC`;
}

/** "Dec 18, 2026 at 3:26 PM UTC" */
export function fullDate(ms: number): string {
  return `${dayOf(ms)} at ${timeOf(ms)}`;
}

const AVATAR_COLORS = [
  'bg-[#eee8ff] text-[#6945ae]',
  'bg-[#e0f4ef] text-[#156b5c]',
  'bg-[#ffe5ef] text-[#a41253]',
  'bg-[#e4edff] text-[#3057aa]',
];

/** Two letters from a name or the start of an email address. */
export function initialsOf(name: string): string {
  const local = name.split('@')[0] ?? name;
  const parts = local.split(/[._\-\s]+/).filter((part) => part !== '');
  const letters =
    parts.length > 1
      ? `${parts[0]?.[0] ?? ''}${parts[1]?.[0] ?? ''}`
      : local.replace(/[^a-z0-9]/gi, '').slice(0, 2);
  return (letters || '?').toUpperCase();
}

/** A round badge with initials; the same email always gets the same color. */
export function Avatar({
  email,
  name,
  size = 40,
}: {
  email: string;
  name?: string | null;
  size?: number;
}): ReactNode {
  let hash = 0;
  for (const char of email) {
    hash = (hash * 31 + char.charCodeAt(0)) % 9973;
  }
  return (
    <span
      aria-hidden='true'
      style={{ width: size, height: size }}
      className={`grid flex-none place-items-center rounded-full text-[0.8125rem] font-bold tracking-[0.01em] ${AVATAR_COLORS[hash % AVATAR_COLORS.length] ?? ''}`}
    >
      {initialsOf(name ?? email)}
    </span>
  );
}

const TAG = {
  pending: {
    label: 'Pending',
    icon: 'clock',
    style: 'bg-[#fff2d9] text-[#8e5100]',
  },
  approved: {
    label: 'Approved',
    icon: 'check',
    style: 'bg-[#e0f6ed] text-[#106650]',
  },
  denied: {
    label: 'Declined',
    icon: 'close',
    style: 'bg-[#f2f1f5] text-[#5a5864]',
  },
} as const;

export function StatusTag({
  status,
}: {
  status: RequestItem['status'];
}): ReactNode {
  const tag = TAG[status];
  return (
    <span
      className={`inline-flex w-max items-center gap-1.5 rounded-[18px] px-2.5 py-[5px] text-sm leading-[1.3] font-[550] ${tag.style}`}
    >
      <Icon name={tag.icon} size={15} />
      {tag.label}
    </span>
  );
}

export function SeatTag({ active }: { active: boolean }): ReactNode {
  return (
    <span
      className={`inline-flex w-max items-center gap-1.5 rounded-[18px] px-2.5 py-[5px] text-sm leading-[1.3] font-[550] ${
        active ? 'bg-[#e0f6ed] text-[#106650]' : 'bg-[#f2f1f5] text-[#5a5864]'
      }`}
    >
      <span
        aria-hidden='true'
        className={`h-[7px] w-[7px] rounded-full ${active ? 'bg-[#15916d]' : 'bg-[#807d89]'}`}
      />
      {active ? 'Active' : 'Inactive'}
    </span>
  );
}

/** A grey card with the person's avatar, a heading and their email. */
export function PersonCard({
  email,
  name,
  heading,
}: {
  email: string;
  name?: string | null;
  heading: string;
}): ReactNode {
  return (
    <div className='mb-[18px] flex items-center gap-3 rounded-xl bg-[#f7f7fa] p-3.5 [overflow-wrap:anywhere]'>
      <Avatar email={email} name={name} />
      <div className='min-w-0'>
        <strong className='block font-semibold'>{heading}</strong>
        <p className='text-[#53515d]'>{email}</p>
      </div>
    </div>
  );
}

/** A label and its value on one line, with a rule above. */
export function Stat({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}): ReactNode {
  return (
    <div className='flex items-center justify-between gap-[15px] border-t border-line py-3.5 text-[0.9375rem] max-[380px]:block'>
      <strong className='font-semibold'>{label}</strong>
      <span className='text-right text-[#53515d] max-[380px]:block max-[380px]:text-left'>
        {children}
      </span>
    </div>
  );
}

/** An editor's note: a magenta bar on the left. */
export function Note({ children }: { children: ReactNode }): ReactNode {
  return (
    <div className='my-5 border-l-[3px] border-rose pl-3 text-[0.9375rem] leading-[1.65] text-[#53515d]'>
      {children}
    </div>
  );
}

export const HEADER_ROW =
  'min-h-[46px] bg-[#f8f8fa] text-xs! font-[650] tracking-[0.085em] text-[#60606c] uppercase max-[1020px]:tracking-[0.035em] max-[1020px]:text-xs! max-[760px]:hidden';
