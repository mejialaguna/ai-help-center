'use client';

import { useState } from 'react';
import type { ReactNode } from 'react';

import { Icon } from '@/components/icons';
import { H3, Modal, PRIMARY } from '@/components/modal';

import {
  dollars,
  milliseconds,
  NONE,
  percent,
  utcTime,
} from './dashboard-rows';
import {
  BOX,
  CAPTION,
  CardGrid,
  MetricCard,
  SectionTitle,
  TABLE,
  TBODY,
  TD,
  TD_FIRST,
  TH,
  THEAD,
  TR,
  TEXT_BUTTON,
} from './parts';

import type { ThisServerData } from './dashboard-rows';

function Health({
  value,
  title,
  note,
}: {
  value: string;
  title: string;
  note: string;
}): ReactNode {
  return (
    <div className='flex flex-1 items-center gap-3.5 px-5 max-[1040px]:gap-2.5 max-[1040px]:px-3.5 max-[920px]:flex-col max-[920px]:items-start max-[920px]:gap-[5px] max-[640px]:flex-row max-[640px]:items-center max-[640px]:gap-[18px] max-[640px]:px-4 max-[640px]:py-[13px] not-first:border-l not-first:border-line max-[640px]:not-first:border-t max-[640px]:not-first:border-l-0'>
      <b className='min-w-[50px] text-2xl font-semibold tracking-[-0.035em]'>
        {value}
      </b>
      <span>
        <strong className='text-[0.9375rem] font-semibold'>{title}</strong>
        <small className='mt-0.5 block text-[0.8125rem] text-dim'>{note}</small>
      </span>
    </div>
  );
}

/**
 * The This server tab: numbers kept in this server process's memory since
 * it started, and its most recent AI requests.
 */
export function ThisServer({ data }: { data: ThisServerData }): ReactNode {
  const [explaining, setExplaining] = useState(false);
  const { summary, recent } = data;
  // No priced call at all: show a dash, not a false $0.
  const costUnknown =
    summary.modelCalls > 0 && summary.unpricedModelCalls === summary.modelCalls;

  return (
    <>
      <CardGrid>
        <MetricCard
          label='Requests'
          icon='pulse'
          tone='purple'
          value={String(summary.requests)}
        >
          {summary.modelCalls} reached the AI
        </MetricCard>
        <MetricCard
          label='Cache hit rate'
          icon='cache'
          tone='blue'
          value={percent(summary.cacheHitRate)}
        >
          Answers served with no AI call
        </MetricCard>
        <MetricCard
          label='Median response'
          icon='clock'
          tone='orange'
          value={milliseconds(summary.p50Ms)}
        >
          P95 {milliseconds(summary.p95Ms)} · First text{' '}
          {milliseconds(summary.p50TtftMs)}
        </MetricCard>
        <MetricCard
          label='Total cost'
          icon='coin'
          tone='green'
          value={costUnknown ? NONE : dollars(summary.totalCostUsd, 4)}
        >
          {summary.unpricedModelCalls > 0
            ? `Not counted: ${summary.unpricedModelCalls} AI calls with no known price`
            : `${dollars(summary.avgCostPerModelCallUsd, 4)} per AI call`}
        </MetricCard>
      </CardGrid>

      <div className='mt-[18px] flex rounded-[14px] border border-line bg-[#fafafc] py-[18px] max-[640px]:mt-3 max-[640px]:block max-[640px]:p-0'>
        <Health
          value={percent(summary.errorRate)}
          title='Error rate'
          note='Requests that got no answer'
        />
        <Health
          value={String(summary.degradedCount)}
          title='Fallback answers'
          note='AI failed; article quote shown'
        />
        <Health
          value={String(summary.rateLimitedCount)}
          title='Rate limited'
          note={`Limit: ${data.rateLimitPerMinute} per minute per visitor`}
        />
      </div>

      <SectionTitle
        id='recent-requests-title'
        title='Recent requests'
        sub={`Since this server started · ${data.demoMode ? 'Demo mode, no AI and no cost' : 'AI provider'} · UTC`}
      />
      <section aria-labelledby='recent-requests-title' className={BOX}>
        {recent.length === 0 ? (
          <div className='flex flex-col items-center px-[15px] py-[35px] text-center max-[640px]:px-[17px] max-[640px]:py-7'>
            <i className='mb-[13px] grid h-[45px] w-[45px] place-items-center rounded-full bg-[#e9e6ff] text-[#6640c8]'>
              <Icon name='pulse' size={23} />
            </i>
            <h3 className='mb-[5px] font-display text-[1.35rem] font-bold tracking-[-0.025em]'>
              No requests yet
            </h3>
            <p className='mx-auto max-w-[440px] text-sm text-[#656471]'>
              Open a help article and use the AI tools, or start a lesson in
              Learn. Its requests show up here.
            </p>
          </div>
        ) : (
          <table aria-label='Recent requests' className={TABLE}>
            <thead className={THEAD}>
              <tr>
                <th scope='col' className={`${TH} w-[24%]`}>
                  Feature
                </th>
                <th scope='col' className={TH}>
                  Time (UTC)
                </th>
                <th scope='col' className={TH}>
                  Result
                </th>
                <th scope='col' className={TH}>
                  Response
                </th>
                <th scope='col' className={TH}>
                  First text
                </th>
                <th scope='col' className={TH}>
                  Tokens in / out
                </th>
                <th scope='col' className={TH}>
                  Cost
                </th>
              </tr>
            </thead>
            <tbody className={`${TBODY} tabular-nums`}>
              {recent.map((row, index) => (
                <tr
                  // Two requests can share a millisecond, and the list is
                  // rebuilt on every render, so the position is the key.
                  // eslint-disable-next-line react/no-array-index-key
                  key={index}
                  className={`${TR} max-[640px]:first:border-t-0`}
                >
                  <td className={`${TD} ${TD_FIRST}`}>
                    {row.feature}
                    <span className='block truncate text-sm font-normal text-dim'>
                      {row.slug}
                    </span>
                  </td>
                  <td data-label='Time (UTC)' className={TD}>
                    {utcTime(row.at)}
                  </td>
                  <td data-label='Result' className={TD}>
                    <span
                      className={`text-sm font-semibold ${row.ok ? 'text-[#116451]' : 'text-[#9b391f]'}`}
                    >
                      {row.result}
                    </span>
                  </td>
                  <td data-label='Response' className={TD}>
                    {milliseconds(row.ms)}
                  </td>
                  <td data-label='First text' className={TD}>
                    {milliseconds(row.ttftMs)}
                  </td>
                  <td data-label='Tokens in / out' className={TD}>
                    {row.tokensIn === null
                      ? NONE
                      : `${row.tokensIn} / ${row.tokensOut ?? 0}`}
                  </td>
                  <td data-label='Cost' className={TD}>
                    {dollars(row.costUsd, 4)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <p className={CAPTION}>
        This view shows the 25 most recent requests at most. A server restart
        clears these numbers.{' '}
        <button
          type='button'
          onClick={() => setExplaining(true)}
          className={TEXT_BUTTON}
        >
          How metrics are calculated
        </button>
      </p>

      {explaining && (
        <Modal
          title='Reading server metrics'
          onClose={() => setExplaining(false)}
        >
          <p className='leading-[1.65] text-[#53515d]'>
            A cache hit is an answer served with no AI call. The cache hit rate
            counts answered requests only. The error rate counts requests that
            were not rate limited.
          </p>
          <h3 className={H3}>Response times</h3>
          <p className='leading-[1.65] text-[#53515d]'>
            The median and the 95th percentile (P95) use AI calls only, so a
            fast cache hit does not hide a slow AI. First text is the median
            time until the first words of an answer appear.
          </p>
          <h3 className={H3}>Costs and errors</h3>
          <p className='leading-[1.65] text-[#53515d]'>
            Cache hits and fallback answers cost nothing. Cost per AI call uses
            priced calls only. An error is a request that got no answer.
            Fallback answers and rate limits have their own counts. A dash means
            there is nothing to measure yet.
          </p>
          <div className='mt-6 flex justify-end'>
            <button
              type='button'
              onClick={() => setExplaining(false)}
              className={PRIMARY}
            >
              Done
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
