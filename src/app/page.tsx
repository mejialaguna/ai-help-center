import type { ReactNode } from 'react';

import Image from 'next/image';
import Link from 'next/link';

import { Icon } from '@/components/icons';
import type { IconName } from '@/components/icons';
import { OwnPageSection } from '@/components/start-session-form';

import { SampleQuestion } from './sample-question';

const devLoopSteps: { step: string; by: string }[] = [
  { step: 'Write the issue and label it ai-task', by: 'A person' },
  { step: 'Write the change on a branch', by: 'AI' },
  { step: 'Run the checks and the evals', by: 'CI' },
  { step: 'Review the pull request', by: 'AI' },
];

const TEXT_LINK =
  'font-[550] text-night underline underline-offset-[3px] hover:text-rose-ink';
const CELL =
  'border-b border-line px-3 py-2.5 max-[640px]:px-[7px] max-[640px]:py-[9px]';

/** A card that leads to another part of the site; the whole card is the link. */
function Choice({
  title,
  text,
  href,
  action,
  image,
  tone,
}: {
  title: string;
  text: string;
  href: string;
  action: string;
  image: string;
  tone: string;
}): ReactNode {
  return (
    <section
      className={`relative isolate flex items-center justify-between gap-1.5 rounded-[15px] border py-6 pr-4 pl-[25px] hover:border-[#bcafbc] max-[1000px]:py-[21px] max-[1000px]:pr-3 max-[1000px]:pl-5 max-[640px]:gap-[5px] max-[640px]:pr-3 max-[640px]:pl-[19px] ${tone}`}
    >
      <div>
        <h2 className='font-display text-[1.625rem] leading-[1.22] font-bold tracking-[-0.035em] max-[1000px]:text-2xl max-[640px]:text-[1.375rem]'>
          {title}
        </h2>
        <p className='mt-[9px] mb-[18px] max-w-[31ch] leading-normal text-[#565460] max-[640px]:mt-2 max-[640px]:mb-3.5 max-[640px]:text-[0.9375rem]'>
          {text}
        </p>
        <Link
          href={href}
          className='text-[0.9375rem] font-[650] underline decoration-rose decoration-2 underline-offset-[5px] after:absolute after:inset-0 after:rounded-[15px] after:content-[""] focus-visible:outline-none focus-visible:after:outline-[3px] focus-visible:after:outline-offset-[3px] focus-visible:after:outline-rose'
        >
          {action}
        </Link>
      </div>
      <Image
        src={image}
        alt=''
        width={294}
        height={146}
        className='pointer-events-none h-auto w-[38%] flex-none max-[1000px]:w-[31%] max-[640px]:max-w-[154px] max-[480px]:w-[27%]'
      />
    </section>
  );
}

/** One part of How it works: a row that opens to show its text. */
function HowItWorks({
  icon,
  title,
  children,
}: {
  icon: IconName;
  title: string;
  children: ReactNode;
}): ReactNode {
  return (
    <details className='group border-t border-line last:border-b'>
      <summary className='flex cursor-pointer list-none items-center gap-3 px-0.5 py-5 font-semibold hover:text-rose-ink [&::-webkit-details-marker]:hidden'>
        <Icon name={icon} className='text-[#605c70]' />
        <h3 className='text-base font-semibold'>{title}</h3>
        <Icon
          name='down'
          size={16}
          className='ml-auto transition-transform group-open:rotate-180'
        />
      </summary>
      <div className='max-w-[850px] space-y-3 px-[34px] pb-6 leading-[1.65] text-[#52505c] max-[640px]:px-0 max-[640px]:pb-5'>
        {children}
      </div>
    </details>
  );
}

export default function Home(): ReactNode {
  return (
    <main>
      <div className='mx-auto max-w-[1080px] pb-12 font-ui text-base text-night'>
        <section
          aria-labelledby='hero-heading'
          className='grid items-center gap-5 py-7 sm:gap-8 sm:py-12 min-[900px]:grid-cols-[1fr_1.04fr] lg:gap-14 lg:py-16'
        >
          <div>
            <h1
              id='hero-heading'
              className='font-display text-[clamp(2rem,12vw,4.4rem)] leading-[1.02] font-bold tracking-[-0.055em] min-[900px]:text-[clamp(3.25rem,5.45vw,4.4rem)]'
            >
              Ask a page.{' '}
              <span className='block text-rose-ink'>See the source.</span>
            </h1>
            <p className='mt-4 max-w-[44ch] leading-relaxed text-dim sm:mt-6 sm:text-lg'>
              Paste a link or text to get a summary, ask questions, and jump to
              the paragraph behind each answer.
            </p>
            <div className='mt-3 flex flex-wrap items-center gap-x-6 text-[0.9375rem] max-[365px]:gap-x-3 max-[365px]:text-[0.8125rem] font-semibold sm:mt-5'>
              <a
                href='#sample'
                className='inline-flex min-h-11 items-center gap-2 text-rose-ink hover:underline'
              >
                <Icon name='sparkle' size={18} /> Try a sample question
              </a>
              <a
                href='#how-heading'
                className='link inline-flex min-h-11 items-center'
              >
                How it works
              </a>
            </div>
          </div>
          <OwnPageSection />
        </section>
        <SampleQuestion />

        <div className='mt-9 mb-[42px] grid grid-cols-2 gap-5 max-[1000px]:gap-3.5 max-[640px]:mt-[26px] max-[640px]:mb-[34px] max-[640px]:grid-cols-1'>
          <Choice
            title='Learn something new'
            text='Sign in to pick a topic and a teacher, then ask about your lesson.'
            href='/learn'
            action='Start a lesson'
            image='/home-learn.svg'
            tone='border-[#e6e2ef] bg-[#fbfaff]'
          />
          <Choice
            title='Explore help articles'
            text='Try a summary or ask a question about a sample article.'
            href='/demo'
            action='Browse articles'
            image='/home-articles.svg'
            tone='border-[#f0e0e8] bg-[#fff9fc]'
          />
        </div>

        <section aria-labelledby='how-heading'>
          <h2
            id='how-heading'
            className='mb-[17px] font-display text-[1.625rem] leading-[1.22] font-bold tracking-[-0.035em] max-[1000px]:text-2xl max-[640px]:text-[1.375rem]'
          >
            How it works
          </h2>
          <HowItWorks icon='sparkle' title='AI inside a product'>
            <p>
              Summarize a document, or ask it a question. Answers stream in, and
              each one cites the paragraph it came from. When the document does
              not hold the answer, the reply says so. Repeat questions come from
              a cache, and each visitor has a daily limit.
            </p>
            <p>
              An admin dashboard shows what each answer cost and how long it
              took, and an eval set grades the answers on every pull request.
            </p>
            <div className='mt-3 flex flex-wrap gap-5 text-[0.9375rem] max-[640px]:text-sm'>
              <Link href='/demo' className={TEXT_LINK}>
                Try the demo
              </Link>
            </div>
          </HowItWorks>
          <HowItWorks icon='branch' title='AI in the development loop'>
            <p>AI helps build this repo. A person stays in charge.</p>
            <table className='my-[15px] w-full border-collapse text-left text-[0.9375rem]'>
              <caption className='sr-only'>
                How a change gets into this repo
              </caption>
              <thead>
                <tr>
                  <th scope='col' className={`${CELL} bg-[#f6f5f8] text-night`}>
                    Step
                  </th>
                  <th scope='col' className={`${CELL} bg-[#f6f5f8] text-night`}>
                    Done by
                  </th>
                </tr>
              </thead>
              <tbody>
                {devLoopSteps.map((row) => (
                  <tr key={row.step}>
                    <td className={CELL}>{row.step}</td>
                    <td className={CELL}>{row.by}</td>
                  </tr>
                ))}
                <tr className='font-semibold text-night'>
                  <td className={CELL}>Approve and merge</td>
                  <td className={CELL}>A person, never the AI</td>
                </tr>
              </tbody>
            </table>
            <p className='text-sm text-dim'>
              The repo README and{' '}
              <code className='text-sm [overflow-wrap:anywhere]'>
                docs/ai-workflow.md
              </code>{' '}
              describe the guardrails.
            </p>
          </HowItWorks>
        </section>
      </div>
    </main>
  );
}
