'use client';

import { useState } from 'react';
import type { ReactNode } from 'react';

import Link from 'next/link';

import { Icon } from '@/components/icons';

import { activityRows, dollars } from './dashboard-rows';
import {
  BOX,
  CAPTION,
  CARD_LINK,
  CardGrid,
  MetricCard,
  SectionTitle,
  TABLE,
  TBODY,
  TD,
  TD_FIRST,
  TD_WIDE,
  TH,
  THEAD,
  TR,
  Volume,
} from './parts';

import type { AllServersData } from './dashboard-rows';

/**
 * The All servers tab: numbers from the event log in the database, which
 * every server shares, for the last 24 hours.
 */
export function AllServers({
  data,
  isAdmin,
}: {
  data: AllServersData | null;
  isAdmin: boolean;
}): ReactNode {
  const [issuesOnly, setIssuesOnly] = useState(false);

  if (!data) {
    return (
      <p className='rounded-[14px] border border-line bg-[#fafafc] px-6 py-10 text-center text-[#53515d]'>
        The event log is not available: the database did not answer. The This
        server tab still works.
      </p>
    );
  }

  const rows = activityRows(data.counts);
  const shown = issuesOnly ? rows.filter((row) => row.issues > 0) : rows;
  const max = Math.max(1, ...rows.map((row) => row.worked + row.issues));
  const ai = rows.find((row) => row.type === 'ai.request');
  const signIns = rows.find((row) => row.type === 'auth.signin');
  const share =
    data.budgetUsd > 0 ? (100 * data.spentTodayUsd) / data.budgetUsd : 0;

  function showIssues(): void {
    setIssuesOnly(true);
    document
      .getElementById('event-activity')
      ?.scrollIntoView({ block: 'nearest' });
  }

  return (
    <>
      <CardGrid>
        <MetricCard
          label='AI requests'
          icon='pulse'
          tone='purple'
          value={String((ai?.worked ?? 0) + (ai?.issues ?? 0))}
        >
          Last 24 hours
        </MetricCard>
        <MetricCard
          label='Daily spend'
          icon='coin'
          tone='green'
          value={dollars(data.spentTodayUsd, 2)}
        >
          <div className='w-full'>
            <div className='mb-[5px] flex justify-between gap-1'>
              <span>of {dollars(data.budgetUsd, 2)} today</span>
              <span>{Number(share.toFixed(1))}%</span>
            </div>
            <div
              aria-hidden='true'
              className='mt-[7px] h-[5px] overflow-hidden rounded-[3px] bg-[#eeeef3]'
            >
              <span
                className='block h-full rounded-[3px] bg-[#d4006c]'
                style={{ width: `${Math.min(share, 100)}%` }}
              />
            </div>
          </div>
        </MetricCard>
        <MetricCard
          label='Sign-in issues'
          icon='warn'
          tone='orange'
          value={String(signIns?.issues ?? 0)}
        >
          {signIns && signIns.issues > 0 ? (
            <button type='button' onClick={showIssues} className={CARD_LINK}>
              View breakdown
            </button>
          ) : (
            'Last 24 hours'
          )}
        </MetricCard>
        <MetricCard
          label='Pending requests'
          icon='addUser'
          tone='pink'
          value={String(data.pendingRequests)}
        >
          {isAdmin ? (
            <Link href='/admin/requests' className={CARD_LINK}>
              {data.pendingRequests > 0 ? 'Review accounts' : 'View accounts'}
            </Link>
          ) : (
            'Account requests waiting'
          )}
        </MetricCard>
      </CardGrid>

      <SectionTitle
        id='event-activity-title'
        title='Event activity'
        sub='All servers · UTC'
      >
        <div className='flex items-center gap-[7px] text-sm text-[#656471] max-[640px]:text-[0.8125rem]'>
          <Icon name='clock' size={16} />
          Last 24 hours
        </div>
      </SectionTitle>
      <section
        id='event-activity'
        aria-labelledby='event-activity-title'
        className={BOX}
      >
        <div className='flex items-center justify-between gap-3.5 px-[22px] py-4 text-sm text-[#656471] max-[760px]:px-4 max-[760px]:py-3.5 max-[640px]:flex-wrap max-[640px]:text-[0.8125rem] max-[420px]:p-3'>
          <div className='flex flex-wrap items-center gap-[18px] max-[640px]:gap-3'>
            <span className='flex items-center gap-[7px]'>
              <i className='h-2.5 w-2.5 rounded-[3px] bg-[#137d70]' />
              Successful
            </span>
            <span className='flex items-center gap-[7px]'>
              <i className='h-2.5 w-2.5 rounded-[3px] bg-[#d45036]' />
              Refused or failed
            </span>
          </div>
          <label className='relative flex items-center gap-[7px] font-[550] text-night focus-within:outline-2 focus-within:outline-offset-4 focus-within:outline-rose'>
            <Icon name='filter' size={16} />
            {issuesOnly ? 'With issues' : 'All events'}
            <Icon name='down' size={16} />
            <select
              aria-label='Filter event activity'
              value={issuesOnly ? 'issues' : 'all'}
              onChange={(event) =>
                setIssuesOnly(event.target.value === 'issues')
              }
              className='absolute inset-0 w-full cursor-pointer opacity-0'
            >
              <option value='all'>All events</option>
              <option value='issues'>With issues</option>
            </select>
          </label>
        </div>
        {shown.length === 0 ? (
          <p className='border-t border-line px-[22px] py-8 text-center text-[#53515d]'>
            {rows.length === 0 ? 'No events yet.' : 'No events with issues.'}
          </p>
        ) : (
          <table aria-label='Events across all servers' className={TABLE}>
            <thead className={THEAD}>
              <tr>
                <th
                  scope='col'
                  className={`${TH} border-t border-line w-[26%]`}
                >
                  Event
                </th>
                <th
                  scope='col'
                  className={`${TH} border-t border-line w-[29%] max-[920px]:w-[19%]`}
                >
                  Volume
                </th>
                <th
                  scope='col'
                  className={`${TH} border-t border-line w-[14%] text-center`}
                >
                  Successful
                </th>
                <th
                  scope='col'
                  className={`${TH} border-t border-line w-[12%] text-center`}
                >
                  Issues
                </th>
                <th scope='col' className={`${TH} border-t border-line`}>
                  Breakdown
                </th>
              </tr>
            </thead>
            <tbody className={`${TBODY} tabular-nums`}>
              {shown.map((row) => (
                <tr key={row.type} className={TR}>
                  <td className={`${TD} ${TD_FIRST}`}>
                    <span className='flex items-center gap-2.5 font-[550] max-[1040px]:gap-[7px]'>
                      <Icon
                        name={row.icon}
                        size={18}
                        className='text-[#6d6b77] max-[920px]:hidden max-[640px]:block'
                      />
                      {row.label}
                    </span>
                  </td>
                  <td className={`${TD} ${TD_WIDE}`}>
                    <Volume good={row.worked} bad={row.issues} max={max} />
                  </td>
                  <td
                    data-label='Successful'
                    className={`${TD} text-center max-[640px]:text-left`}
                  >
                    {row.worked}
                  </td>
                  <td
                    data-label='Issues'
                    className={`${TD} text-center max-[640px]:text-left`}
                  >
                    {row.issues > 0 ? (
                      <span className='inline-block min-w-[29px] rounded-[7px] bg-[#ffebe4] px-1.5 py-0.5 font-[650] text-[#aa321e]'>
                        {row.issues}
                      </span>
                    ) : (
                      0
                    )}
                  </td>
                  <td
                    data-label='Breakdown'
                    className={`${TD} ${TD_WIDE} text-sm text-dim ${row.breakdown === 'All successful' ? 'max-[640px]:hidden' : ''}`}
                  >
                    {row.breakdown}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <p className={CAPTION}>
        Daily spending resets at midnight UTC. Pending requests are the ones in
        the Account requests queue right now.
      </p>
    </>
  );
}
