import type { ReactNode } from 'react';

import Image from 'next/image';

import { Icon } from '@/components/icons';
import { HowSavingWorks } from '@/components/start-lesson-form';

import { StartSessionForm } from './start-session-form';

/**
 * Bring your own web page or text: a title with its picture, the form, and
 * the privacy line. The Ask a page page and the home page show it.
 */
export function OwnPageSection({
  heading = 'h2',
  title = 'Try it on your own page',
  priority = false,
}: {
  /** h1 on its own page; h2 on the home page, under the home title. */
  heading?: 'h1' | 'h2';
  title?: string;
  /** Load the picture first: it is at the top of the page. */
  priority?: boolean;
}): ReactNode {
  const Heading = heading;
  return (
    <section aria-labelledby='own-page-heading'>
      {heading === 'h2' ? (
        <Heading id='own-page-heading' className='sr-only'>
          {title}
        </Heading>
      ) : (
        <div className='flex items-center justify-between gap-6 pt-[30px] pb-[23px] max-[640px]:relative max-[640px]:block max-[640px]:pt-[33px] max-[640px]:pb-[22px]'>
          <div>
            <Heading
              id='own-page-heading'
              className='mb-[13px] font-display text-[clamp(2.8rem,4.85vw,3.95rem)] leading-[1.1] font-bold tracking-[-0.052em] text-[#131216] max-[820px]:text-[2.65rem] max-[640px]:mb-3.5 max-[640px]:max-w-[65%] max-[640px]:text-[clamp(2.1rem,8.2vw,2.7rem)] max-[640px]:text-balance'
            >
              {title}
            </Heading>
            <p className='max-w-[620px] text-[1.0625rem] leading-[1.6] tracking-[-0.01em] text-pretty text-[#575662] max-[820px]:text-base'>
              Get a summary or ask a question, and jump to the paragraph that
              answers it.
            </p>
          </div>
          <Image
            src='/home-hero.svg'
            alt=''
            width={294}
            height={146}
            priority={priority}
            className='mr-[2.4%] h-auto w-[28%] max-w-[300px] flex-none max-[1020px]:mr-0 max-[640px]:absolute max-[640px]:top-[35px] max-[640px]:right-0 max-[640px]:w-[34%] max-[640px]:max-w-[158px]'
          />
        </div>
      )}
      <StartSessionForm />
      <div className='mx-0.5 mt-[15px] flex items-start gap-[9px] text-sm leading-[1.55] text-dim max-[380px]:text-[0.8125rem]'>
        <Icon name='lock' size={16} className='mt-0.5' />
        <p>
          Leave out private or personal information. Your sessions are saved in
          My sessions for 24 hours in this browser, or 30 days when you are
          signed in. <HowSavingWorks what='Sessions' />
        </p>
      </div>
    </section>
  );
}
