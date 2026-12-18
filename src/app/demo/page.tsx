import type { ReactNode } from 'react';

import Link from 'next/link';

import { articles } from '@/content/articles';

export default function DemoHome(): ReactNode {
  return (
    <main className='pt-12 pb-4'>
      <h1 className='page-title'>Help articles</h1>
      <p className='mt-4 max-w-[36rem] text-xl leading-relaxed text-muted'>
        Open an article to try the AI features: summarize it, or ask it a
        question and get an answer that cites the paragraph it came from.
      </p>
      <ul className='mt-10 border-b border-ink'>
        {articles.map((article) => (
          <li
            key={article.slug}
            className='grid gap-x-10 gap-y-1 border-t border-ink py-5 md:grid-cols-[11rem_minmax(0,1fr)]'
          >
            <p className='pt-1.5 font-label text-base font-semibold text-muted'>
              {article.section}
            </p>
            <div>
              <h2 className='text-2xl leading-snug font-semibold'>
                <Link
                  href={`/demo/articles/${article.slug}`}
                  className='hover:text-magenta-ink hover:underline hover:decoration-magenta hover:decoration-2 hover:underline-offset-4'
                >
                  {article.title}
                </Link>
              </h2>
              <p className='mt-1.5 max-w-[40rem] text-muted'>{article.intro}</p>
            </div>
          </li>
        ))}
      </ul>
    </main>
  );
}
