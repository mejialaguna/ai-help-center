import type { ReactNode } from 'react';

import { Icon } from '@/components/icons';
import { fileSizeLabel } from '@/lib/sources/limits';
import type { FileType } from '@/lib/sources/limits';

const TYPE_LABELS: Record<FileType, string> = {
  'application/pdf': 'PDF',
  'image/png': 'PNG image',
  'image/jpeg': 'JPG image',
  'image/webp': 'WebP image',
};

/**
 * The file a session or lesson was made from: its name, type and size, and
 * a link that opens it in a new tab (`/api/sessions/<slug>/file`).
 */
export function AttachedFile({
  slug,
  file,
}: {
  slug: string;
  file: { name: string; type: FileType; bytes: number };
}): ReactNode {
  return (
    <div className='mt-3 flex max-w-full min-w-0 items-center gap-3 rounded-[11px] border border-[#e6e3ea] bg-white px-3.5 py-2.5 text-[0.9375rem]'>
      <span className='grid h-9 w-9 flex-none place-items-center rounded-[9px] bg-[#fff1dc] text-[#9a5a00]'>
        <Icon name='file' size={19} />
      </span>
      <span className='min-w-0 flex-1'>
        <span className='block text-xs font-semibold tracking-[0.04em] text-dim uppercase'>
          Attached file
        </span>
        <span className='block truncate font-semibold text-night'>
          {file.name}
        </span>
      </span>
      <span className='flex-none text-sm text-dim max-[480px]:hidden'>
        {TYPE_LABELS[file.type]} · {fileSizeLabel(file.bytes)}
      </span>
      <a
        href={`/api/sessions/${slug}/file`}
        target='_blank'
        rel='noopener noreferrer'
        className='inline-flex min-h-9 flex-none items-center gap-1 rounded-[8px] px-2.5 text-sm font-semibold text-[#a90056] underline underline-offset-[3px] hover:text-rose-ink'
      >
        Open
        <Icon name='link' size={15} />
        <span className='sr-only'> {file.name} (opens in a new tab)</span>
      </a>
    </div>
  );
}
