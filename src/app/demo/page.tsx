import type { ReactNode } from 'react';

import Link from 'next/link';

import { articles } from '@/content/articles';

export default function DemoHome(): ReactNode {
  return (
    <main className='mx-auto max-w-5xl px-4 py-8'>
      <h1 className='font-serif text-3xl font-bold'>Help articles</h1>
      <p className='mt-2 max-w-2xl text-sm text-stone-600'>
        Open an article to try the AI features: summarize it, or ask it a
        question and get an answer that cites the paragraph it came from.
      </p>
      <ul className='mt-6 grid gap-6 sm:grid-cols-2'>
        {articles.map((article) => (
          <li
            key={article.slug}
            className='rounded-lg border border-stone-300 bg-white p-5'
          >
            <p className='text-xs font-semibold tracking-wide text-stone-600 uppercase'>
              {article.section}
            </p>
            <h2 className='mt-1 font-serif text-xl leading-snug font-bold'>
              <Link
                href={`/demo/articles/${article.slug}`}
                className='hover:underline'
              >
                {article.title}
              </Link>
            </h2>
            <p className='mt-2 text-stone-700'>{article.intro}</p>
          </li>
        ))}
      </ul>
    </main>
  );
}
