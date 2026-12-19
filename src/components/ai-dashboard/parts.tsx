import type { ReactNode } from 'react';

import { Icon } from '@/components/icons';
import type { IconName } from '@/components/icons';

/** The pale background and the strong color of an icon tile. */
export const TONES = {
  pink: 'bg-[#ffe0ef] text-[#c0005d]',
  purple: 'bg-[#e9e6ff] text-[#6640c8]',
  blue: 'bg-[#e0eeff] text-[#215ac3]',
  orange: 'bg-[#ffecd8] text-[#b34b10]',
  green: 'bg-[#d9f6ec] text-[#05765d]',
} as const;

/** A card with an icon, a label, one big number and a line below. */
export function MetricCard({
  label,
  icon,
  tone,
  value,
  children,
}: {
  label: string;
  icon: IconName;
  tone: keyof typeof TONES;
  value: string;
  children: ReactNode;
}): ReactNode {
  return (
    <div className='relative min-w-0 rounded-[14px] border border-line bg-white px-5 pt-[19px] pb-[17px] has-[.stretch:hover]:border-[#c99bb3] max-[1040px]:p-[15px] max-[920px]:px-[19px] max-[920px]:py-4 max-[640px]:p-[13px] max-[420px]:px-2.5 max-[420px]:py-3'>
      <div className='flex items-center gap-2.5 text-[0.9375rem] font-semibold tracking-[-0.012em] text-[#373540] max-[1040px]:gap-[7px] max-[1040px]:text-sm max-[640px]:min-h-[34px] max-[420px]:gap-[5px] max-[420px]:leading-[1.13]'>
        <i
          className={`grid h-9 w-9 flex-none place-items-center rounded-[10px] max-[640px]:h-[29px] max-[640px]:w-[29px] max-[640px]:rounded-lg ${TONES[tone]}`}
        >
          <Icon name={icon} size={20} />
        </i>
        {label}
      </div>
      <div className='mt-3.5 mb-1.5 font-display text-[2.5rem] leading-[1.16] font-bold tracking-[-0.048em] [overflow-wrap:anywhere] max-[920px]:mt-[11px] max-[920px]:text-[2.125rem] max-[640px]:mt-[9px] max-[640px]:mb-[5px] max-[640px]:text-[1.875rem] max-[640px]:tracking-[-0.035em] max-[420px]:text-[1.65rem]'>
        {value}
      </div>
      <div className='flex items-center text-sm leading-normal text-[#656471] max-[640px]:text-[0.8125rem]'>
        {children}
      </div>
    </div>
  );
}

/** The link style of a card's last line; `stretch` makes the card the target. */
export const CARD_LINK =
  'stretch cursor-pointer text-left font-[550] text-[#ac0054] after:absolute after:inset-0 after:content-[""] hover:underline hover:underline-offset-[3px]';

export function CardGrid({ children }: { children: ReactNode }): ReactNode {
  return (
    <div className='grid grid-cols-4 gap-4 max-[1040px]:gap-3 max-[920px]:grid-cols-2 max-[640px]:gap-2.5'>
      {children}
    </div>
  );
}

/** A section heading, a line below it, and an optional control on the right. */
export function SectionTitle({
  id,
  title,
  sub,
  children,
}: {
  id: string;
  title: string;
  sub: string;
  children?: ReactNode;
}): ReactNode {
  return (
    <div className='mt-[33px] mb-4 flex items-center justify-between gap-3.5 max-[920px]:mt-[26px] max-[640px]:flex-wrap max-[640px]:gap-[9px]'>
      <div>
        <h2
          id={id}
          className='font-display text-[1.875rem] leading-[1.25] font-bold tracking-[-0.035em] max-[700px]:text-[1.375rem] max-[640px]:text-2xl'
        >
          {title}
        </h2>
        <p className='mt-1 text-sm text-[#656471] max-[640px]:text-[0.8125rem]'>
          {sub}
        </p>
      </div>
      {children}
    </div>
  );
}

/** A thin bar: the good part in teal, then the bad part in red. */
export function Volume({
  good,
  bad = 0,
  max,
  tone = 'bg-[#137d70]',
}: {
  good: number;
  bad?: number;
  max: number;
  tone?: string;
}): ReactNode {
  const width = (n: number): string => `${max > 0 ? (100 * n) / max : 0}%`;
  return (
    <div
      aria-hidden='true'
      className='flex h-2.5 overflow-hidden rounded bg-[#f0f0f4] max-[640px]:h-2'
    >
      <i className={`block ${tone}`} style={{ width: width(good) }} />
      {bad > 0 && (
        <i className='block bg-[#d45036]' style={{ width: width(bad) }} />
      )}
    </div>
  );
}

/** A small caption under a table, with room for a text button. */
export const CAPTION =
  'mx-px mt-3.5 text-sm leading-normal text-[#656471] max-[640px]:text-[0.8125rem]';
export const TEXT_BUTTON =
  'cursor-pointer font-[550] text-night underline underline-offset-[3px] hover:text-rose-ink';

/** The box around a table. */
export const BOX = 'overflow-hidden rounded-[14px] border border-line';

/*
 * A table that turns into one card per row on a phone: the header hides
 * and each cell shows its column name from data-label.
 */
export const TABLE =
  'w-full table-fixed border-collapse text-left text-[0.9375rem] max-[920px]:text-sm max-[640px]:block';
export const THEAD =
  'max-[640px]:absolute max-[640px]:h-px max-[640px]:w-px max-[640px]:overflow-hidden max-[640px]:[clip-path:inset(50%)]';
export const TH =
  'bg-[#f8f8fa] px-3 py-[13px] align-middle text-xs font-[650] tracking-[0.075em] text-[#5e5c68] uppercase first:pl-[22px] last:pr-[22px] max-[1040px]:px-2 max-[1040px]:tracking-[0.025em] max-[760px]:tracking-normal max-[760px]:first:pl-4 max-[760px]:last:pr-4';
export const TBODY = 'max-[640px]:block';
export const TR =
  'hover:bg-[#fcfbfd] max-[640px]:grid max-[640px]:grid-cols-2 max-[640px]:items-center max-[640px]:gap-[9px] max-[640px]:border-t max-[640px]:border-line max-[640px]:px-4 max-[640px]:py-[15px]';
export const TD =
  'border-t border-line px-3 py-[15px] align-middle [overflow-wrap:anywhere] first:pl-[22px] last:pr-[22px] max-[1040px]:px-2 max-[1040px]:py-3.5 max-[760px]:first:pl-4 max-[760px]:last:pr-4 max-[640px]:border-0 max-[640px]:p-0 max-[640px]:first:pl-0 max-[640px]:last:pr-0 max-[640px]:before:block max-[640px]:before:text-[0.8125rem] max-[640px]:before:font-normal max-[640px]:before:text-dim max-[640px]:before:content-[attr(data-label)]';
/** The first cell spans the whole card on a phone. */
export const TD_FIRST =
  'max-[640px]:col-span-full max-[640px]:text-[0.9375rem] max-[640px]:font-semibold';
export const TD_WIDE = 'max-[640px]:col-span-full';
