import type { ReactNode } from 'react';

import { MAX_PDF_PAGES } from '@/lib/sources/limits';
import type { SessionLimits } from '@/lib/sources/sessions';

function count(value: number): string {
  return value.toLocaleString('en-US');
}

/**
 * Tells the reader when a limit cut the source, so a "does not say" answer
 * about a part the AI never saw does not look like a wrong answer. In a
 * lesson (`lesson`), the AI teaches from the start of the file only.
 */
export function PartialWarning({
  limits,
  kind,
  lesson = false,
}: {
  limits: SessionLimits;
  kind: 'url' | 'text' | 'file';
  /** On a lesson page: lesson words, and no paste-box advice. */
  lesson?: boolean;
}): ReactNode {
  const charCut = limits.keptChars < limits.totalChars;
  if (!charCut && !limits.pageCut) {
    return null;
  }
  const source = { url: 'page', text: 'text', file: 'file' }[kind];
  const percent = Math.floor((limits.keptChars / limits.totalChars) * 100);

  return (
    <div
      role='note'
      aria-label='Only part of the source is here'
      className='mt-4 border-l-[3px] border-rose pl-3 text-[0.9375rem] leading-[1.6] text-[#53515d]'
    >
      <p className='font-semibold text-night'>
        Only part of this {source} is here.
      </p>
      {charCut && !lesson && (
        <p className='mt-1'>
          The {source} has about {count(limits.totalChars)} characters. The AI
          reads only the first {count(limits.keptChars)} ({percent}%): the
          paragraphs below. For a question about a later part, it answers
          &ldquo;The article does not say.&rdquo;
        </p>
      )}
      {charCut && lesson && (
        <p className='mt-1'>
          The {source} has about {count(limits.totalChars)} characters. The
          lesson uses only the first {count(limits.keptChars)} ({percent}%).
        </p>
      )}
      {limits.pageCut && kind !== 'file' && (
        <p className='mt-1'>
          The page is larger than the 2 MB download limit, so its end was not
          read. It may have more text than this.
        </p>
      )}
      {limits.pageCut && kind === 'file' && (
        <p className='mt-1'>
          The file was too long to read to the end. We read the first{' '}
          {MAX_PDF_PAGES} pages of a PDF, and the text of a long image can be
          cut off. It may have more text than this.
        </p>
      )}
      {lesson ? (
        <p className='mt-1'>
          To learn about a later part, start a new lesson with a file of just
          that part.
        </p>
      ) : (
        <p className='mt-1'>
          To use a later part, copy it, choose &ldquo;Text you paste&rdquo; on
          the home page, and paste it there.
        </p>
      )}
    </div>
  );
}
