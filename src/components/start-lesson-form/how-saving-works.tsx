'use client';

import { useState } from 'react';
import type { ReactNode } from 'react';

import { createPortal } from 'react-dom';

import { Modal, PRIMARY } from '@/components/modal';

/**
 * A text button that opens a pop-up on how long sessions are kept. The
 * button sits inside a paragraph, so the pop-up goes to <body>: a <dialog>
 * with a heading inside a <p> is not valid HTML. It only opens after a click,
 * in the browser.
 */
export function HowSavingWorks({
  what = 'Lessons',
}: {
  /** What is saved, as the sentence starts: 'Lessons' or 'Sessions'. */
  what?: string;
}): ReactNode {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type='button'
        onClick={() => setOpen(true)}
        className='cursor-pointer font-[550] text-night underline underline-offset-[3px] hover:text-[#b00056]'
      >
        How saving works
      </button>
      {open &&
        createPortal(
          <Modal title='How saving works' onClose={() => setOpen(false)}>
            <p className='leading-[1.65] text-[#53515d]'>
              {what} are saved in My sessions, where only you can open them. In
              this browser they are kept for 24 hours. When you are signed in,
              they are kept for 30 days.
            </p>
            <div className='mt-6 flex justify-end'>
              <button
                type='button'
                onClick={() => setOpen(false)}
                className={PRIMARY}
              >
                Done
              </button>
            </div>
          </Modal>,
          document.body,
        )}
    </>
  );
}
