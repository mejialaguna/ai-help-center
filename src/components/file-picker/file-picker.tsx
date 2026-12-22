'use client';

import { useRef } from 'react';
import type { ReactNode } from 'react';

import { Icon } from '@/components/icons';
import { SECONDARY } from '@/components/modal';
import {
  FILE_ACCEPT,
  fileSizeLabel,
  MAX_IMAGE_BYTES,
} from '@/lib/sources/limits';

/** The types and the size a person can choose. An image has its own limit. */
export function fileHint(maxBytes: number): string {
  return maxBytes > MAX_IMAGE_BYTES
    ? `PDF up to ${fileSizeLabel(maxBytes)}, or PNG, JPG or WebP up to ${fileSizeLabel(MAX_IMAGE_BYTES)}.`
    : `PDF, PNG, JPG or WebP, up to ${fileSizeLabel(maxBytes)}.`;
}

/**
 * Picks one PDF or image: a button opens the browser's file dialog, and the
 * chosen file shows as a chip with a Remove button. The button stays on the
 * page (as "Change file"), so focus never falls to the page when the chip
 * comes or goes. Dropping a file is handled by the form around it
 * (`useFileDrop`), so the drop area can be bigger than this control.
 */
export function FilePicker({
  id,
  file,
  onFile,
  onRemove,
  disabled = false,
  label = 'Choose a file',
  describedBy,
}: {
  /** The id of the file input. */
  id: string;
  file: File | null;
  /** A file the reader chose. The caller checks it (`fileProblem`). */
  onFile: (file: File) => void;
  onRemove: () => void;
  disabled?: boolean;
  label?: string;
  /** Ids of the hint and error text for the button. */
  describedBy?: string;
}): ReactNode {
  const input = useRef<HTMLInputElement>(null);
  const choose = useRef<HTMLButtonElement>(null);

  return (
    <div className='flex min-w-0 flex-wrap items-center gap-2.5'>
      <input
        ref={input}
        id={id}
        type='file'
        accept={FILE_ACCEPT}
        tabIndex={-1}
        aria-hidden='true'
        className='sr-only'
        onChange={(event) => {
          const [picked] = event.target.files ?? [];
          // Cleared, so choosing the same file again still fires a change.
          event.target.value = '';
          if (picked) onFile(picked);
        }}
      />
      <button
        ref={choose}
        type='button'
        disabled={disabled}
        aria-describedby={describedBy}
        onClick={() => input.current?.click()}
        className={SECONDARY}
      >
        <Icon name='file' size={18} />
        {file ? 'Change file' : label}
      </button>
      {file && (
        <div className='flex max-w-full min-w-0 flex-1 basis-[240px] items-center gap-2.5 rounded-[10px] border border-[#d6d5db] bg-[#f9f8fb] py-1 pr-1 pl-3 text-sm'>
          <Icon name='file' size={18} className='text-[#9a5a00]' />
          <span className='min-w-0 flex-1 truncate font-semibold text-night'>
            {file.name}
          </span>
          <span className='flex-none text-dim tabular-nums'>
            {fileSizeLabel(file.size)}
          </span>
          <button
            type='button'
            disabled={disabled}
            aria-label={`Remove ${file.name}`}
            onClick={() => {
              onRemove();
              // The chip goes away: keep focus on the picker.
              choose.current?.focus();
            }}
            className='inline-flex min-h-9 flex-none cursor-pointer items-center rounded-[7px] px-2.5 font-semibold text-[#55515f] underline underline-offset-[3px] hover:text-rose-ink disabled:cursor-not-allowed disabled:opacity-60'
          >
            Remove
          </button>
        </div>
      )}
    </div>
  );
}
