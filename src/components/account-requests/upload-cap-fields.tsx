import type { ReactNode } from 'react';

import { FIELD, LABEL } from '@/components/modal';
import {
  defaultUploadLimits,
  UPLOAD_CEILING_BYTES,
  UPLOAD_CEILING_CHARS,
  UPLOAD_FLOOR_CHARS,
} from '@/lib/sources/limits';
import type { UploadCap } from '@/lib/sources/limits';

const MB = 1024 * 1024;
const MIN_MB = 0.1;
const MAX_MB = UPLOAD_CEILING_BYTES / MB;

/** The switch and the two fields, as typed. */
export interface UploadCapDraft {
  capped: boolean;
  /** Megabytes, with one decimal. */
  size: string;
  chars: string;
}

export type UploadCapField = 'size' | 'chars';

/** The id of each field, so the form can focus the one that is wrong. */
export const UPLOAD_CAP_IDS: Record<UploadCapField, string> = {
  size: 'manage-upload-size',
  chars: 'manage-upload-chars',
};

function inMb(bytes: number): string {
  return String(Math.round((bytes / MB) * 10) / 10);
}

type Role = 'user' | 'admin';

/** The cap as saved, and whose it is: an admin has a higher default. */
type SavedCap = UploadCap & { role: Role };

export function draftOf(saved: SavedCap): UploadCapDraft {
  const { maxBytes, maxChars } = defaultUploadLimits(saved.role);
  return {
    capped: saved.uploadCapped,
    size: inMb(saved.uploadMaxBytes ?? maxBytes),
    chars: String(saved.uploadMaxChars ?? maxChars),
  };
}

function count(value: number): string {
  return value.toLocaleString('en-US');
}

/**
 * The cap to save, or what is wrong with a field. A size equal to the default
 * is saved as null, so it follows the default if that changes. With the cap
 * off, the fields are hidden and the sizes saved before stay as they are.
 */
export function capFrom(
  draft: UploadCapDraft,
  saved: SavedCap,
): { cap: UploadCap } | { problem: string; field: UploadCapField } {
  if (!draft.capped) {
    return {
      cap: {
        uploadCapped: false,
        uploadMaxBytes: saved.uploadMaxBytes,
        uploadMaxChars: saved.uploadMaxChars,
      },
    };
  }
  // Number('') is 0, which both checks refuse.
  const size = Math.round(Number(draft.size) * 10) / 10;
  if (!(size >= MIN_MB && size <= MAX_MB)) {
    return {
      problem: `Enter a file size from ${MIN_MB} to ${MAX_MB} MB.`,
      field: 'size',
    };
  }
  const chars = Number(draft.chars);
  if (
    !Number.isInteger(chars) ||
    chars < UPLOAD_FLOOR_CHARS ||
    chars > UPLOAD_CEILING_CHARS
  ) {
    return {
      problem: `Enter a whole number of characters from ${count(UPLOAD_FLOOR_CHARS)} to ${count(UPLOAD_CEILING_CHARS)}.`,
      field: 'chars',
    };
  }
  const bytes = Math.round(size * MB);
  const standard = defaultUploadLimits(saved.role);
  return {
    cap: {
      uploadCapped: true,
      uploadMaxBytes: bytes === standard.maxBytes ? null : bytes,
      uploadMaxChars: chars === standard.maxChars ? null : chars,
    },
  };
}

export function sameCap(a: UploadCap, b: UploadCap): boolean {
  return (
    a.uploadCapped === b.uploadCapped &&
    a.uploadMaxBytes === b.uploadMaxBytes &&
    a.uploadMaxChars === b.uploadMaxChars
  );
}

/**
 * The file upload cap in the Manage pop-up: a switch, and with it on, the
 * largest file and the most characters. Off means no cap for this user.
 */
export function UploadCapFields({
  role,
  draft,
  onChange,
  invalid,
  errorId,
}: {
  role: Role;
  draft: UploadCapDraft;
  onChange: (draft: UploadCapDraft) => void;
  /** The field the last save refused. */
  invalid: UploadCapField | null;
  /** The id of the error text about it. */
  errorId: string;
}): ReactNode {
  const { capped, size, chars } = draft;
  const describedBy = (field: UploadCapField): string =>
    invalid === field ? `${errorId} manage-upload-help` : 'manage-upload-help';
  const { maxBytes, maxChars } = defaultUploadLimits(role);
  const standard = { size: inMb(maxBytes), chars: String(maxChars) };
  const isDefault = size === standard.size && chars === standard.chars;
  return (
    <div
      role='group'
      aria-labelledby='manage-upload-title'
      className='mt-[18px] border-t border-line pt-[18px]'
    >
      <div className='flex items-center justify-between gap-4 text-[0.9375rem]'>
        <div>
          <strong id='manage-upload-title' className='font-semibold'>
            File upload cap
          </strong>
          <div id='manage-upload-state' className='mt-0.5 text-sm text-dim'>
            {capped ? 'On' : 'Off: no cap for this user'}
          </div>
        </div>
        <button
          type='button'
          role='switch'
          aria-checked={capped}
          aria-labelledby='manage-upload-title'
          aria-describedby='manage-upload-help'
          onClick={() => onChange({ ...draft, capped: !capped })}
          className={`inline-flex h-7 w-12 flex-none cursor-pointer items-center rounded-full border-2 px-0.5 ${
            capped
              ? 'justify-end border-rose bg-rose'
              : 'justify-start border-[#8f8d99] bg-[#8f8d99]'
          }`}
        >
          <span
            aria-hidden='true'
            className='h-[18px] w-[18px] rounded-full bg-white'
          />
        </button>
      </div>
      {capped && (
        <div className='mt-3 flex items-start gap-4 max-[640px]:flex-wrap max-[640px]:gap-x-2.5 max-[640px]:gap-y-0.5'>
          <div className='min-w-0 flex-1 max-[640px]:basis-[145px]'>
            <label htmlFor={UPLOAD_CAP_IDS.size} className={`${LABEL} mt-0!`}>
              Max file size (MB)
            </label>
            <input
              id={UPLOAD_CAP_IDS.size}
              type='number'
              inputMode='decimal'
              min={MIN_MB}
              max={MAX_MB}
              step={0.1}
              value={size}
              onChange={(event) =>
                onChange({ ...draft, size: event.target.value })
              }
              aria-invalid={invalid === 'size'}
              aria-describedby={describedBy('size')}
              className={`${FIELD} min-h-11! px-2.5!`}
            />
          </div>
          <div className='min-w-0 flex-1 max-[640px]:basis-[145px]'>
            <label htmlFor={UPLOAD_CAP_IDS.chars} className={`${LABEL} mt-0!`}>
              Max characters
            </label>
            <input
              id={UPLOAD_CAP_IDS.chars}
              type='number'
              inputMode='numeric'
              min={UPLOAD_FLOOR_CHARS}
              max={UPLOAD_CEILING_CHARS}
              step={1}
              value={chars}
              onChange={(event) =>
                onChange({ ...draft, chars: event.target.value })
              }
              aria-invalid={invalid === 'chars'}
              aria-describedby={describedBy('chars')}
              className={`${FIELD} min-h-11! px-2.5!`}
            />
          </div>
        </div>
      )}
      <p
        id='manage-upload-help'
        className='mt-3 text-sm leading-[1.65] text-[#53515d]'
      >
        {capped
          ? `The default is ${standard.size} MB and ${count(maxChars)} characters. A new cap applies from the next upload.`
          : `Only the site’s safety limits stay: ${MAX_MB} MB and ${count(UPLOAD_CEILING_CHARS)} characters a file.`}{' '}
        The character limit is for pasted text too.{' '}
        {role === 'admin'
          ? 'A longer text costs the site more with each question.'
          : 'A longer text costs more of their daily allowance with each question.'}
      </p>
      {capped && !isDefault && (
        <button
          type='button'
          onClick={() => {
            onChange({ ...draft, ...standard });
            // This button goes away: keep focus in the group.
            document.getElementById(UPLOAD_CAP_IDS.size)?.focus();
          }}
          className='mt-1 cursor-pointer text-sm font-semibold text-rose-ink underline underline-offset-4'
        >
          Fill in the default cap
        </button>
      )}
    </div>
  );
}
