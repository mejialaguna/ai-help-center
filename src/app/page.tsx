import type { ReactNode } from 'react';

import Link from 'next/link';

import { StartSessionForm } from '@/components/start-session-form';

const devLoopSteps: { step: string; by: string }[] = [
  { step: 'Write the issue and label it ai-task', by: 'A person' },
  { step: 'Write the change on a branch', by: 'AI' },
  { step: 'Run the checks and the evals', by: 'CI' },
  { step: 'Review the pull request', by: 'AI' },
];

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

      <section
        aria-labelledby='try-heading'
        className='border-t border-ink pt-10 pb-12'
      >
        <h2 id='try-heading' className='text-4xl font-semibold'>
          Try it on your own page
        </h2>
        <div className='mt-5 max-w-[52rem]'>
          <StartSessionForm />
        </div>
        <p className='mt-5'>
          No page in mind?{' '}
          <Link href='/demo' className='link'>
            Open the sample help center
          </Link>
          .
        </p>
      </section>

      <section
        aria-labelledby='learn-heading'
        className='border-t border-ink pt-10 pb-12'
      >
        <h2 id='learn-heading' className='text-4xl font-semibold'>
          Learn something new
        </h2>
        <p className='mt-3 max-w-[40rem] text-[1.1875rem] leading-relaxed'>
          Pick any subject and a level, from Kid to Adult. The AI writes a short
          lesson in plain words, and you can ask follow-up questions.
        </p>
        <p className='mt-4 font-label text-[1.0625rem] font-semibold'>
          <Link href='/learn' className='link'>
            Start a lesson
          </Link>
        </p>
      </section>

      <div className='flex flex-wrap gap-x-14 gap-y-10 border-t border-ink pt-10'>
        <section
          aria-labelledby='product-heading'
          className='min-w-0 flex-[1_1_22rem]'
        >
          <h2 id='product-heading' className='section-title'>
            AI inside a product
          </h2>
          <p className='mt-2.5 max-w-[32rem] text-[1.1875rem] leading-relaxed'>
            Summarize a document, or ask it a question. Answers stream in, and
            each one cites the paragraph it came from. When the document does
            not hold the answer, the reply says so. Repeat questions come from a
            cache, and each visitor has a daily limit. A dashboard shows what
            each answer cost, and an eval set grades the answers on every pull
            request.
          </p>
          <p className='mt-4 flex flex-wrap gap-x-6 gap-y-2 font-label text-[1.0625rem] font-semibold'>
            <Link href='/demo' className='link'>
              Try the demo
            </Link>
            <Link href='/dashboard' className='link'>
              See the AI dashboard
            </Link>
          </p>
        </section>

        <section
          aria-labelledby='dev-loop-heading'
          className='min-w-0 flex-[1.4_1_28rem]'
        >
          <h2 id='dev-loop-heading' className='section-title'>
            AI in the development loop
          </h2>
          <p className='mt-2.5 max-w-[34rem] text-[1.1875rem] leading-relaxed'>
            AI helps build this repo. A person stays in charge.
          </p>
          <div className='mt-4 overflow-x-auto'>
            <table className='data-table'>
              <caption className='sr-only'>
                How a change gets into this repo
              </caption>
              <thead>
                <tr>
                  <th scope='col'>Step</th>
                  <th scope='col'>Done by</th>
                </tr>
              </thead>
              <tbody>
                {devLoopSteps.map((row) => (
                  <tr key={row.step}>
                    <td>{row.step}</td>
                    <td>{row.by}</td>
                  </tr>
                ))}
                <tr className='font-bold'>
                  <td className='border-b-2! border-cyan!'>
                    Approve and merge
                  </td>
                  <td className='border-b-2! border-cyan!'>
                    A person, never the AI
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className='mt-4 text-base text-muted'>
            The repo README and <code>docs/ai-workflow.md</code> describe the
            guardrails.
          </p>
        </section>
      </div>
    </main>
  );
}
