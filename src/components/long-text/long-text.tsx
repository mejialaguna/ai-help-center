'use client';

import { useState } from 'react';
import type { ReactNode } from 'react';

import { shortText } from '@/lib/short-text';

/** A text up to this long is shown whole. */
const WHOLE_CHARS = 2000;
/** What is shown of a longer one, until the reader asks for the rest. */
const START_CHARS = 600;

/**
 * A question or a subject a person typed. A very long one, such as a pasted
 * document, shows its start and a button for the rest, so the answer under it
 * is not many screens away.
 */
export function LongText({
  text,
  what,
}: {
  text: string;
  /**
   * Names the text for a screen reader, such as "question 2": a page can have
   * several of these buttons.
   */
  what: string;
}): ReactNode {
  const [open, setOpen] = useState(false);
  if (text.length <= WHOLE_CHARS) {
    return text;
  }
  return (
    // Off: inside a live region, opening it would read the whole text aloud.
    <span aria-live='off'>
      {open ? text : shortText(text, START_CHARS)}{' '}
      <button
        type='button'
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className='min-h-6 cursor-pointer text-sm font-semibold tracking-normal text-[#ab0056] underline underline-offset-[3px]'
      >
        {open
          ? 'Show less'
          : `Show all ${text.length.toLocaleString('en-US')} characters`}
        <span className='sr-only'> of {what}</span>
      </button>
    </span>
  );
}
