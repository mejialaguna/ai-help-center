import type { ReactNode } from 'react';

import { FIELD } from '@/components/modal';
import {
  MAX_FOLLOWUP_CHARS,
  MAX_QUESTION_CHARS,
  MAX_SUBJECT_CHARS,
  TEXT_CEILING_CHARS,
  TEXT_FLOOR_CHARS,
} from '@/lib/sources/limits';
import type { TextCap } from '@/lib/sources/limits';

export type TextCapField = keyof TextCap;

/** The three fields, as typed. */
export type TextCapDraft = Record<TextCapField, string>;

const FIELDS: {
  field: TextCapField;
  /** Also the input's id, so the form can focus the one that is wrong. */
  id: string;
  label: string;
  standard: number;
}[] = [
  {
    field: 'questionMaxChars',
    id: 'manage-question-chars',
    label: 'Question about a page (/help)',
    standard: MAX_QUESTION_CHARS,
  },
  {
    field: 'subjectMaxChars',
    id: 'manage-subject-chars',
    label: 'Lesson subject (/learn)',
    standard: MAX_SUBJECT_CHARS,
  },
  {
    field: 'followupMaxChars',
    id: 'manage-followup-chars',
    label: 'Question in a lesson (/learn)',
    standard: MAX_FOLLOWUP_CHARS,
  },
];

function count(value: number): string {
  return value.toLocaleString('en-US');
}

export function textDraftOf(saved: TextCap): TextCapDraft {
  return {
    questionMaxChars: String(saved.questionMaxChars ?? MAX_QUESTION_CHARS),
    subjectMaxChars: String(saved.subjectMaxChars ?? MAX_SUBJECT_CHARS),
    followupMaxChars: String(saved.followupMaxChars ?? MAX_FOLLOWUP_CHARS),
  };
}

/**
 * The limits to save, or what is wrong with a field. An empty field, or a
 * number equal to the default, is saved as null, so it follows the default
 * if that changes.
 */
export function textCapFrom(
  draft: TextCapDraft,
): { cap: TextCap } | { problem: string; field: TextCapField; id: string } {
  const cap: TextCap = {
    questionMaxChars: null,
    subjectMaxChars: null,
    followupMaxChars: null,
  };
  for (const { field, id, standard } of FIELDS) {
    const typed = draft[field].trim();
    const chars = typed === '' ? standard : Number(typed);
    if (
      !Number.isInteger(chars) ||
      chars < TEXT_FLOOR_CHARS ||
      chars > TEXT_CEILING_CHARS
    ) {
      return {
        problem: `Enter a whole number of characters from ${count(TEXT_FLOOR_CHARS)} to ${count(TEXT_CEILING_CHARS)}.`,
        field,
        id,
      };
    }
    cap[field] = chars === standard ? null : chars;
  }
  return { cap };
}

export function sameTextCap(a: TextCap, b: TextCap): boolean {
  return FIELDS.every(({ field }) => a[field] === b[field]);
}

/**
 * The text limits in the Manage pop-up: the longest text the user can type in
 * each place, each with its own number.
 */
export function TextCapFields({
  draft,
  onChange,
  invalid,
  errorId,
}: {
  draft: TextCapDraft;
  onChange: (draft: TextCapDraft) => void;
  /** The field the last save refused. */
  invalid: TextCapField | null;
  /** The id of the error text about it. */
  errorId: string;
}): ReactNode {
  return (
    <div
      role='group'
      aria-labelledby='manage-text-title'
      className='mt-[18px] border-t border-line pt-[18px] text-[0.9375rem]'
    >
      <strong id='manage-text-title' className='font-semibold'>
        Longest question or subject (characters)
      </strong>
      {FIELDS.map(({ field, id, label, standard }) => (
        <div
          key={field}
          className='mt-3 flex items-center justify-between gap-4'
        >
          <label htmlFor={id} className='min-w-0'>
            {label}
          </label>
          <div className='w-[130px] flex-none max-[640px]:w-[110px]'>
            <input
              id={id}
              type='number'
              inputMode='numeric'
              min={TEXT_FLOOR_CHARS}
              max={TEXT_CEILING_CHARS}
              step={1}
              value={draft[field]}
              placeholder={String(standard)}
              onChange={(event) =>
                onChange({ ...draft, [field]: event.target.value })
              }
              aria-invalid={invalid === field}
              aria-describedby={
                invalid === field
                  ? `${errorId} manage-text-help`
                  : 'manage-text-help'
              }
              className={`${FIELD} min-h-11! px-2.5!`}
            />
          </div>
        </div>
      ))}
      <p
        id='manage-text-help'
        className='mt-3 text-sm leading-[1.65] text-[#53515d]'
      >
        The defaults are{' '}
        {FIELDS.map(({ standard }) => count(standard)).join(', ')}. An empty
        field is the default. The most is {count(TEXT_CEILING_CHARS)}.
      </p>
    </div>
  );
}
