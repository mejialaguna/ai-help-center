import type { ReactNode } from 'react';

import Link from 'next/link';

import { StartSessionForm } from '@/components/start-session-form';

const productFeatures = [
  'It works on any public web page or pasted text, and on a sample help center.',
  'Answers stream in as they are written.',
  'Each answer cites the article paragraph it came from, and the page highlights it.',
  'If the article does not have the answer, the reply says so.',
  'Repeat questions come from a cache, and each visitor has a rate limit.',
  'A dashboard shows cost, speed, cache hits, and errors.',
  'An eval set grades the answers, and CI fails if a score drops.',
];

const devLoopSteps = [
  'A person writes a GitHub issue and labels it ai-task.',
  'Claude writes the change on a branch.',
  'CI runs the checks and the evals.',
  'Claude reviews the pull request.',
  'A person decides whether to merge.',
];

export default function Home(): ReactNode {
  return (
    <main className='mx-auto max-w-5xl px-4 py-10'>
      <h1 className='font-serif text-4xl font-bold'>AI Help Center</h1>
      <p className='mt-3 max-w-2xl text-lg text-stone-700'>
        A portfolio project. It shows two ways to use AI in real work: as a
        feature inside a product, and as a helper in the way the product is
        built.
      </p>

      <section aria-labelledby='try-heading' className='mt-10'>
        <h2 id='try-heading' className='font-serif text-2xl font-bold'>
          Try it on your own page
        </h2>
        <p className='mt-2 max-w-2xl text-stone-700'>
          Give it a web page address or paste some text. You get a page where
          you can summarize the text, or ask it questions and get answers that
          cite the paragraph they came from.
        </p>
        <div className='mt-4 max-w-2xl'>
          <StartSessionForm />
        </div>
        <p className='mt-3 text-sm text-stone-600'>
          No page in mind?{' '}
          <Link href='/demo' className='font-semibold underline'>
            Try the sample help center
          </Link>
          .
        </p>
      </section>

      <div className='mt-12 grid gap-6 md:grid-cols-2'>
        <section
          aria-labelledby='product-heading'
          className='rounded-lg border border-stone-300 bg-white p-6'
        >
          <h2
            id='product-heading'
            className='font-serif text-2xl leading-snug font-bold'
          >
            1. AI inside a product
          </h2>
          <p className='mt-2 text-stone-700'>
            Two AI features for any document: summarize it, or ask it a
            question. The sample is a help center for Fernhill, a made-up
            invoicing product.
          </p>
          <ul className='mt-4 list-disc space-y-1 pl-5 text-stone-700'>
            {productFeatures.map((feature) => (
              <li key={feature}>{feature}</li>
            ))}
          </ul>
          <div className='mt-6 flex flex-wrap gap-3'>
            <Link
              href='/demo'
              className='rounded-md bg-stone-900 px-4 py-2 text-sm font-semibold text-white hover:bg-stone-700'
            >
              Try the demo
            </Link>
            <Link
              href='/dashboard'
              className='rounded-md border border-stone-400 px-4 py-2 text-sm font-semibold hover:bg-stone-100'
            >
              See the AI dashboard
            </Link>
          </div>
        </section>

        <section
          aria-labelledby='dev-loop-heading'
          className='rounded-lg border border-stone-300 bg-white p-6'
        >
          <h2
            id='dev-loop-heading'
            className='font-serif text-2xl leading-snug font-bold'
          >
            2. AI in the development loop
          </h2>
          <p className='mt-2 text-stone-700'>
            Claude helps build this repo, and a person stays in charge.
          </p>
          <ol className='mt-4 list-decimal space-y-1 pl-5 text-stone-700'>
            {devLoopSteps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          <p className='mt-4 text-sm text-stone-600'>
            Claude cannot approve or merge its own work. The repo README and{' '}
            <code>docs/ai-workflow.md</code> describe the guardrails.
          </p>
        </section>
      </div>
    </main>
  );
}
