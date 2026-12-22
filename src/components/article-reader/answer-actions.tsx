'use client';

import { useState } from 'react';
import type { ReactNode } from 'react';

const action =
  'min-h-9 cursor-pointer rounded-lg px-2 text-[0.8125rem] font-medium text-dim hover:text-rose-ink aria-pressed:bg-rose-tint aria-pressed:text-rose-ink';

export function AnswerActions({ answer }: { answer: string }): ReactNode {
  const [vote, setVote] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(answer);
      setMessage('Answer copied.');
    } catch {
      setMessage('Copy unavailable. Select the answer and copy it manually.');
    }
  }
  return (
    <div className='mt-2 border-t border-line'>
      <div className='-mx-2 flex flex-wrap justify-between'>
        <button type='button' className={action} onClick={() => void copy()}>
          Copy answer
        </button>
        <div role='group' aria-label='Rate this answer'>
          {['Helpful', 'Unhelpful'].map((label) => (
            <button
              key={label}
              type='button'
              className={action}
              aria-pressed={vote === label}
              onClick={() => {
                setVote(vote === label ? null : label);
                setMessage(
                  vote === label
                    ? 'Rating removed.'
                    : 'Rating stays on this page until you leave.',
                );
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <p role='status' className='text-sm text-dim'>
        {message}
      </p>
    </div>
  );
}
