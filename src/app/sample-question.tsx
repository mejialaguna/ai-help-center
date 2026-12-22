'use client';

import { useState } from 'react';
import type { ReactNode } from 'react';

import Link from 'next/link';

import { Icon } from '@/components/icons';
import { getArticle } from '@/content/articles';

const article = getArticle('payment-reminders');
const examples = [
  {
    question: 'When do reminders go out?',
    answer:
      'By default, three days before the due date, on the due date, and seven days after.',
    number: 2,
  },
  {
    question: 'When do reminders stop?',
    answer:
      'Marking the invoice paid or void stops reminders. A partial payment keeps them going.',
    number: 3,
  },
  {
    question: 'Which time zone applies?',
    answer:
      'Emails go out at 9 a.m. in the customer’s time zone. If it’s missing, Fernhill uses yours.',
    number: 4,
  },
] as const;

export function SampleQuestion(): ReactNode {
  const [selected, setSelected] = useState<(typeof examples)[number]>(
    examples[0],
  );
  return (
    <section
      id='sample'
      tabIndex={-1}
      aria-labelledby='sample-title'
      className='rounded-2xl border border-line bg-paper p-5 sm:p-8 lg:p-10'
    >
      <div className='flex flex-wrap items-baseline justify-between gap-2'>
        <h2
          id='sample-title'
          className='flex items-center gap-2 text-sm font-bold text-rose-ink'
        >
          <Icon name='sparkle' size={17} /> Fernhill · Preset example
        </h2>
        <p className='text-sm text-dim'>No sign-in, AI call or quota use</p>
      </div>
      <div className='mt-5 grid gap-6 md:grid-cols-[minmax(0,0.82fr)_minmax(0,1.18fr)] md:gap-10'>
        <div>
          <h3 className='mb-4 font-display text-3xl font-bold tracking-tight'>
            Try a question
          </h3>
          <div className='flex flex-col items-start gap-2'>
            {examples.map((item) => (
              <button
                type='button'
                key={item.number}
                aria-pressed={item === selected}
                aria-controls='sample-result'
                onClick={() => setSelected(item)}
                className='min-h-11 cursor-pointer rounded-full border border-line bg-white px-4 text-left text-[0.9375rem] font-medium hover:border-rose aria-pressed:border-rose aria-pressed:bg-rose-tint aria-pressed:text-rose-ink'
              >
                {item.question}
              </button>
            ))}
          </div>
        </div>
        <div
          id='sample-result'
          aria-live='polite'
          aria-atomic='true'
          className='rounded-xl border border-line bg-white p-5 sm:p-6'
        >
          <p className='font-display text-[1.375rem] leading-snug tracking-tight'>
            {selected.answer}
          </p>
          <p className='mt-4 mb-2 text-sm font-semibold'>
            Payment reminders · Paragraph {selected.number}
          </p>
          <blockquote className='flex gap-3 rounded-r-lg border-l-[3px] border-rose bg-rose-tint p-3 text-[0.9375rem] leading-relaxed'>
            <strong className='text-rose-ink' aria-hidden='true'>
              {selected.number}
            </strong>
            {article?.paragraphs[selected.number - 1]}
          </blockquote>
        </div>
      </div>
      <div className='mt-5 flex flex-wrap justify-between gap-4 text-sm font-semibold'>
        <Link className='link' href='/demo'>
          Explore the full demo
        </Link>
        <Link className='link' href='/demo/articles/payment-reminders'>
          Read the sample article
        </Link>
      </div>
    </section>
  );
}
