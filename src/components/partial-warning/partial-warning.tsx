import type { ReactNode } from 'react';

import type { SessionLimits } from '@/lib/sources/sessions';

function count(value: number): string {
  return value.toLocaleString('en-US');
}

/**
 * Tells the reader when a limit cut the source, so a "does not say" answer
 * about a part the AI never saw does not look like a wrong answer.
 */
export function PartialWarning({
  limits,
  kind,
}: {
  limits: SessionLimits;
  kind: 'url' | 'text';
}): ReactNode {
  const charCut = limits.keptChars < limits.totalChars;
  if (!charCut && !limits.pageCut) {
    return null;
  }
  const source = kind === 'url' ? 'page' : 'text';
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
      {charCut && (
        <p className='mt-1'>
          The {source} has about {count(limits.totalChars)} characters. The AI
          reads only the first {count(limits.keptChars)} ({percent}%): the
          paragraphs below. For a question about a later part, it answers
          &ldquo;The article does not say.&rdquo;
        </p>
      )}
      {limits.pageCut && (
        <p className='mt-1'>
          The page is larger than the 2 MB download limit, so its end was not
          read. It may have more text than this.
        </p>
      )}
      <p className='mt-1'>
        To use a later part, copy it, choose &ldquo;Text you paste&rdquo; on the
        home page, and paste it there.
      </p>
    </div>
  );
}
