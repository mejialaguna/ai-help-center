import type { ReactNode } from 'react';

import Image from 'next/image';
import Link from 'next/link';

import { Icon } from '@/components/icons';
import type { IconName } from '@/components/icons';
import { OwnPageSection } from '@/components/start-session-form';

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
      <section aria-labelledby='hero-heading' className='pt-14 pb-14 sm:pt-16'>
        <h1
          id='hero-heading'
          className='max-w-[15ch] text-[clamp(3rem,8vw,5.5rem)] leading-[0.98] font-semibold tracking-[-0.025em]'
        >
          Every answer marks its source.
        </h1>

        <figure className='mt-14 grid items-start gap-8 lg:grid-cols-[minmax(0,40rem)_minmax(0,1fr)] lg:gap-0'>
          <div className='text-xl leading-[1.65]'>
            <p className='text-muted'>
              Fernhill can email your customers when an invoice is close to or
              past its due date. Reminders are off by default.
            </p>
            <p className='mt-[18px] -ml-5 border-l-2 border-magenta pl-[18px]'>
              The default schedule sends three reminders: 3 days before the due
              date, on the due date, and 7 days after it. You can change these
              dates.
            </p>
            <p className='mt-[18px] text-muted'>
              Reminders stop as soon as an invoice is marked paid or void.
            </p>
          </div>
          <div className='flex items-start lg:pt-[70px]'>
            <span
              aria-hidden='true'
              className='mt-[13px] hidden min-w-6 flex-1 border-t border-magenta lg:block'
            />
            <figcaption className='max-w-[19rem] flex-none border-2 border-magenta px-[18px] py-3.5 font-label text-[1.0625rem] leading-snug'>
              <span className='block font-bold text-magenta-ink'>
                When do reminders go out?
              </span>
              <span className='mt-1.5 block font-medium'>
                Three times: 3 days before the due date, on the due date, and 7
                days after.
              </span>
              <span className='mt-2.5 block text-[0.9375rem] text-muted'>
                Source: paragraph 2. An example from the sample help center.
              </span>
            </figcaption>
          </div>
        </figure>
      </section>

      <div className='mx-auto max-w-[1080px] border-t border-line pb-[50px] font-ui text-base text-night'>
        <OwnPageSection />

        <div className='mt-9 mb-[42px] grid grid-cols-2 gap-5 max-[1000px]:gap-3.5 max-[640px]:mt-[26px] max-[640px]:mb-[34px] max-[640px]:grid-cols-1'>
          <Choice
            title='Learn something new'
            text='Pick a topic and a level, from Kid to Adult, for a short lesson you can ask about.'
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
