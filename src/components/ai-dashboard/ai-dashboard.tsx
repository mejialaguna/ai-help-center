'use client';

import { useState } from 'react';
import type { ReactNode } from 'react';

import { Icon } from '@/components/icons';
import type { IconName } from '@/components/icons';
import { H3, Modal, PRIMARY, SECONDARY } from '@/components/modal';

import { AllServers } from './all-servers';
import { allServersCsv, thisServerCsv } from './dashboard-rows';
import { ThisServer } from './this-server';

import type { AllServersData, ThisServerData } from './dashboard-rows';

type Scope = 'all' | 'server';

const SCOPES: { value: Scope; label: string; icon: IconName }[] = [
  { value: 'all', label: 'All servers', icon: 'layers' },
  { value: 'server', label: 'This server', icon: 'server' },
];

/** Starts a download of the text as a CSV file. */
function download(name: string, text: string): void {
  const url = URL.createObjectURL(
    new Blob([text], { type: 'text/csv;charset=utf-8' }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}

/**
 * The AI dashboard below its title: a switch between the shared event log
 * (All servers) and this server's live numbers (This server), an About pop-up
 * and a CSV export of the tab on show.
 */
export function AiDashboard({
  allServers,
  thisServer,
  isAdmin,
}: {
  allServers: AllServersData | null;
  thisServer: ThisServerData;
  isAdmin: boolean;
}): ReactNode {
  const [scope, setScope] = useState<Scope>('all');
  const [about, setAbout] = useState(false);
  const canExport = scope === 'server' || allServers !== null;

  function exportCsv(): void {
    if (scope === 'server') {
      download('ai-dashboard-this-server.csv', thisServerCsv(thisServer));
    } else if (allServers) {
      download('ai-dashboard-all-servers.csv', allServersCsv(allServers));
    }
  }

  return (
    <>
      <div className='mb-6 flex items-center justify-between gap-3.5 border-b border-line max-[640px]:relative max-[640px]:mb-4 max-[640px]:flex-col-reverse max-[640px]:flex-wrap max-[640px]:items-stretch max-[640px]:gap-[7px]'>
        <div
          role='group'
          aria-label='Dashboard view'
          className='flex items-center gap-[26px] max-[920px]:gap-4 max-[760px]:gap-[13px] max-[640px]:gap-6'
        >
          {SCOPES.map(({ value, label, icon }) => (
            <button
              key={value}
              type='button'
              aria-pressed={scope === value}
              onClick={() => setScope(value)}
              className='group relative inline-flex min-h-[57px] cursor-pointer items-center gap-2 px-0.5 text-[0.9375rem] font-[550] whitespace-nowrap text-[#5b5965] hover:text-rose-ink aria-pressed:font-[650] aria-pressed:text-night aria-pressed:after:absolute aria-pressed:after:right-0 aria-pressed:after:-bottom-px aria-pressed:after:left-0 aria-pressed:after:h-[3px] aria-pressed:after:bg-rose aria-pressed:after:content-[""] max-[760px]:gap-[5px] max-[760px]:text-sm max-[640px]:min-h-[45px]'
            >
              <Icon
                name={icon}
                size={19}
                className='group-aria-pressed:text-rose max-[420px]:hidden'
              />
              {label}
            </button>
          ))}
        </div>
        <div className='flex items-center gap-[19px] pb-1.5 max-[920px]:gap-3 max-[640px]:justify-between max-[640px]:pb-0'>
          <button
            type='button'
            onClick={() => setAbout(true)}
            className='inline-flex cursor-pointer items-center gap-[7px] text-sm font-medium text-dim hover:text-rose-ink'
          >
            <Icon name='info' size={17} />
            About this data
          </button>
          <button
            type='button'
            onClick={exportCsv}
            disabled={!canExport}
            className={`${SECONDARY} min-h-[38px]! px-[13px]! text-sm!`}
          >
            <Icon name='download' size={17} />
            Export CSV
          </button>
        </div>
      </div>

      <div className='tabular-nums'>
        {scope === 'all' ? (
          <AllServers data={allServers} isAdmin={isAdmin} />
        ) : (
          <ThisServer data={thisServer} />
        )}
      </div>

      {about && (
        <Modal title='About this dashboard' onClose={() => setAbout(false)}>
          <h3 className='mb-2 font-display text-xl font-bold'>All servers</h3>
          <p className='leading-[1.65] text-[#53515d]'>
            Counts from the event log in the database, which every server
            shares, for the last 24 hours. The daily spend and the pending
            account requests come from the database too.
          </p>
          <h3 className={H3}>This server</h3>
          <p className='leading-[1.65] text-[#53515d]'>
            Live numbers kept in this server&apos;s memory since it started.
            Each server has its own, and a restart clears them, so this tab can
            show zero while other servers handle traffic.
          </p>
          <h3 className={H3}>Export CSV</h3>
          <p className='leading-[1.65] text-[#53515d]'>
            Downloads the numbers of the tab on show as a spreadsheet file.
          </p>
          <div className='mt-6 flex justify-end'>
            <button
              type='button'
              onClick={() => setAbout(false)}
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
