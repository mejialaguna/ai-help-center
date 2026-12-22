import type { ReactNode } from 'react';

import Image from 'next/image';
import Link from 'next/link';

import { HelpArticles } from '@/components/help-articles';
import { articles } from '@/content/articles';

export default function DemoHome(): ReactNode {
  return (
    <main className='mx-auto max-w-[1080px] pb-[50px] font-ui text-base text-night'>
      <section className='flex items-center justify-between gap-6 pt-8 pb-[26px] max-[700px]:relative max-[700px]:block max-[700px]:pt-[33px] max-[700px]:pb-[22px]'>
        <div>
          <h1 className='mb-[13px] font-display text-[clamp(3rem,5.1vw,4rem)] leading-[1.1] font-bold tracking-[-0.052em] text-[#131216] max-[700px]:mb-[22px] max-[700px]:max-w-[72%] max-[700px]:text-[clamp(1.85rem,9.5vw,2.9rem)]'>
            Help articles
          </h1>
          <p className='max-w-[620px] text-[1.0625rem] leading-[1.6] tracking-[-0.01em] text-[#575662] max-[820px]:text-base'>
            Choose a Fernhill sample article, ask a question, then select a
            numbered source to check the answer.
          </p>
        </div>
        <Image
          src='/demo-hero.svg'
          alt=''
          width={294}
          height={146}
          priority
          className='mr-[2.4%] h-auto w-[28%] max-w-[300px] flex-none max-[1020px]:mr-0 max-[700px]:absolute max-[700px]:top-5 max-[700px]:right-0 max-[700px]:w-[28%] max-[700px]:max-w-[126px]'
        />
      </section>
      <div className='mb-6 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-line bg-paper p-5'>
        <div>
          <p className='mb-1 text-sm text-dim'>
            Start with a question · Payments
          </p>
          <Link
            href='/demo/articles/refunds-credit-notes#ask-first'
            className='link font-display text-xl font-bold'
          >
            How long does a card refund take?
          </Link>
        </div>
        <Link href='/demo/dashboard' className='link text-sm font-semibold'>
          Preview AI Dashboard
        </Link>
      </div>
      <HelpArticles articles={articles} />
    </main>
  );
}
