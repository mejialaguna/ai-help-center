'use client';

import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';

import { requestAi } from '@/lib/ai/client';
import type { Article } from '@/content/articles';
import type { AiRequest } from '@/lib/ai/client';
import type { AiOutcome, UsageInfo } from '@/lib/ai/types';
import { CapDialog } from '@/components/cap-dialog';
import { useUsage } from '@/components/use-usage';

type Phase = 'idle' | 'streaming' | 'done' | 'error';

/** One finished summary or question, shown in the list of earlier ones. */
export interface ReaderTurn {
  kind: 'summary' | 'ask';
  question: string | null;
  answer: string;
  citedParagraphs: number[];
  refused: boolean;
  /** No AI model wrote it: the answer is quoted from the article. */
  fallback?: boolean;
}

function formatCost(outcome: AiOutcome): string {
  if (outcome.cached) {
    return 'no cost (cached)';
  }
  if (outcome.costUsd === null) {
    return 'cost unknown';
  }
  return outcome.costUsd === 0 ? 'no cost' : `$${outcome.costUsd.toFixed(4)}`;
}

function usageLine(usage: UsageInfo): string | null {
  if (usage.limit === null || usage.remaining === null) {
    return null;
  }
  const who = usage.kind === 'visitor' ? 'free AI requests' : 'AI requests';
  return `${usage.remaining} of ${usage.limit} ${who} left today`;
}

function citedParagraphs(outcome: AiOutcome): number[] {
  const found = outcome.citations
    .map((citation) => citation.paragraph)
    .filter((paragraph) => paragraph >= 0);
  return [...new Set(found)].sort((a, b) => a - b);
}

export function ArticleReader({
  article,
  history = [],
  notice,
  demoMode = false,
  turnstileSiteKey,
}: {
  article: Article;
  /** Saved questions and answers of a session, oldest first. */
  history?: ReaderTurn[];
  /** Shown under the title, e.g. where a visitor's page came from. */
  notice?: ReactNode;
  /** True when no AI model is on (AI_PROVIDER=mock). */
  demoMode?: boolean;
  /** Cloudflare Turnstile site key for the account request form. */
  turnstileSiteKey?: string;
}): ReactNode {
  const { usage, setUsage } = useUsage();
  const [capOpen, setCapOpen] = useState(false);
  const [budgetReached, setBudgetReached] = useState(false);
  const [phase, setPhase] = useState<Phase>('idle');
  const [text, setText] = useState('');
  const [outcome, setOutcome] = useState<AiOutcome | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [question, setQuestion] = useState('');
  const [highlight, setHighlight] = useState<number | null>(null);
  const [turns, setTurns] = useState<ReaderTurn[]>(history);
  const controllerRef = useRef<AbortController | null>(null);

  useEffect(() => () => controllerRef.current?.abort(), []);

  async function run(body: AiRequest): Promise<void> {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;

    setPhase('streaming');
    setText('');
    setOutcome(null);
    setError(null);
    setHighlight(null);

    try {
      await requestAi(
        body,
        (event) => {
          if (event.type === 'text') {
            setText((previous) => previous + event.text);
          } else if (event.type === 'done') {
            setOutcome(event.outcome);
            setTurns((previous) => [
              ...previous,
              {
                kind: body.kind,
                question: body.kind === 'ask' ? body.question : null,
                answer: event.outcome.text,
                citedParagraphs: citedParagraphs(event.outcome),
                refused: event.outcome.status === 'refused',
                fallback:
                  event.outcome.degraded || event.budgetReached === true,
              },
            ]);
            setBudgetReached(event.budgetReached === true);
            if (event.usage) {
              setUsage(event.usage);
            }
            setPhase('done');
          } else if (event.code === 'cap_reached') {
            setUsage(
              event.usage ?? {
                kind: usage?.kind ?? 'visitor',
                limit: usage?.limit ?? null,
                used: usage?.limit ?? 0,
                remaining: 0,
              },
            );
            setCapOpen(true);
            setPhase('idle');
          } else {
            setError(event.message);
            setPhase('error');
          }
        },
        controller.signal,
      );
    } catch {
      if (!controller.signal.aborted) {
        setError('The request failed. Check your connection and try again.');
        setPhase('error');
      }
    }
  }

  function handleAsk(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    void run({ kind: 'ask', slug: article.slug, question });
  }

  function showParagraph(index: number): void {
    setHighlight(index);
    document
      .getElementById(`paragraph-${index}`)
      ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  const busy = phase === 'streaming';
  const refused = outcome?.status === 'refused';
  // The newest turn is on show above while its answer is the current one.
  const earlier = (phase === 'done' ? turns.slice(0, -1) : turns)
    .slice()
    .reverse();

  return (
    <main className='mx-auto grid max-w-5xl gap-8 px-4 py-8 lg:grid-cols-[minmax(0,1fr)_22rem]'>
      <article>
        <p className='text-xs font-semibold tracking-wide text-stone-600 uppercase'>
          {article.section}
        </p>
        <h1 className='mt-1 font-serif text-3xl leading-tight font-bold sm:text-4xl'>
          {article.title}
        </h1>
        {article.intro !== '' && (
          <p className='mt-3 text-lg text-stone-700'>{article.intro}</p>
        )}
        {article.updated && (
          <p className='mt-3 text-sm text-stone-600'>
            Updated <time dateTime={article.updated}>{article.updated}</time>
          </p>
        )}
        {notice}
        <div className='mt-6 space-y-4 font-serif text-lg leading-relaxed'>
          {article.paragraphs.map((paragraph, index) => (
            <p
              // Paragraphs are static content and never reorder.
              // eslint-disable-next-line react/no-array-index-key
              key={index}
              id={`paragraph-${index}`}
              className={
                highlight === index
                  ? 'rounded bg-amber-100 outline-4 outline-amber-100'
                  : undefined
              }
            >
              {paragraph}
            </p>
          ))}
        </div>
      </article>

      <aside
        aria-label='AI tools for this article'
        className='h-fit rounded-lg border border-stone-300 bg-white p-5 lg:sticky lg:top-6'
      >
        <h2 className='text-base font-bold'>Ask the article</h2>
        <p className='mt-1 text-sm text-stone-600'>
          Answers come only from this article and point to the paragraph they
          use.
        </p>
        {demoMode && (
          <p className='mt-2 rounded border border-stone-300 bg-stone-50 p-2 text-xs text-stone-700'>
            <strong>Demo mode: no AI model is on.</strong> Ask finds the one
            sentence that shares the most words with your question. Use words
            from the article. With Claude on, answers understand the question.
          </p>
        )}

        <button
          type='button'
          disabled={busy}
          onClick={() => void run({ kind: 'summary', slug: article.slug })}
          className='mt-4 w-full rounded bg-stone-900 px-3 py-2 text-sm font-semibold text-white hover:bg-stone-700 disabled:opacity-50'
        >
          Summarize this article
        </button>

        <form onSubmit={handleAsk} className='mt-4'>
          <label htmlFor='question' className='text-sm font-semibold'>
            Your question
          </label>
          <input
            id='question'
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            minLength={3}
            maxLength={300}
            required
            placeholder='Which plans include this?'
            className='mt-1 w-full rounded border border-stone-400 px-3 py-2 text-sm'
          />
          <button
            type='submit'
            disabled={busy}
            className='mt-2 w-full rounded border border-stone-900 px-3 py-2 text-sm font-semibold hover:bg-stone-100 disabled:opacity-50'
          >
            Ask
          </button>
        </form>

        {usage && usageLine(usage) && (
          <p className='mt-2 text-xs text-stone-600'>{usageLine(usage)}</p>
        )}

        <div aria-live='polite' className='mt-5 text-sm'>
          {busy && text === '' && <p className='text-stone-600'>Reading…</p>}

          {budgetReached && (
            <p className='mb-2 rounded border border-amber-400 bg-amber-50 p-2'>
              <strong>Demo mode for today.</strong> The site has used its AI
              budget for today, so these answers are quotes from the article.
              The AI model is back tomorrow (UTC).
            </p>
          )}

          {outcome?.degraded && (
            <p className='mb-2 rounded border border-amber-400 bg-amber-50 p-2'>
              <strong>Fallback mode.</strong> The AI model is not available.
              This text is quoted from the article.
            </p>
          )}

          {refused ? (
            <p>The AI model declined this request. Try a different question.</p>
          ) : (
            text !== '' && <p className='leading-relaxed'>{text}</p>
          )}

          {error && (
            <p role='alert' className='rounded border border-red-400 p-2'>
              {error}
            </p>
          )}

          {outcome && !refused && citedParagraphs(outcome).length > 0 && (
            <div className='mt-3'>
              <h3 className='font-semibold'>Sources in the article</h3>
              <ul className='mt-1 flex flex-wrap gap-2'>
                {citedParagraphs(outcome).map((index) => (
                  <li key={index}>
                    <button
                      type='button'
                      onClick={() => showParagraph(index)}
                      className='rounded border border-stone-400 px-2 py-1 hover:bg-amber-100'
                    >
                      Paragraph {index + 1}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {outcome && (
            <p className='mt-3 border-t border-stone-200 pt-2 text-xs text-stone-600'>
              {outcome.provider === 'mock'
                ? 'Demo mode (no AI model)'
                : outcome.model}{' '}
              · {Math.round(outcome.ms)} ms · {formatCost(outcome)}
              {outcome.status === 'truncated' && ' · answer was cut short'}
            </p>
          )}
        </div>

        {earlier.length > 0 && (
          <section aria-label='Earlier in this session' className='mt-6'>
            <h3 className='border-t border-stone-200 pt-4 text-sm font-bold'>
              Earlier
            </h3>
            <ol className='mt-2 space-y-2 text-sm'>
              {earlier.map((turn, index) => (
                <li
                  // Newest first; the list only grows at the top.
                  // eslint-disable-next-line react/no-array-index-key
                  key={earlier.length - index}
                  className='rounded border border-stone-200'
                >
                  <details>
                    <summary className='cursor-pointer px-3 py-2 font-semibold'>
                      {turn.kind === 'ask' ? turn.question : 'Summary'}
                    </summary>
                    <div className='px-3 pb-3'>
                      {turn.fallback === true && !turn.refused && (
                        <p className='mb-1 text-xs font-semibold text-amber-800'>
                          Quoted from the article: no AI model wrote this
                          answer.
                        </p>
                      )}
                      <p className='leading-relaxed'>
                        {turn.refused
                          ? 'The AI model declined this request.'
                          : turn.answer}
                      </p>
                      {turn.citedParagraphs.length > 0 && (
                        <ul className='mt-2 flex flex-wrap gap-2'>
                          {turn.citedParagraphs.map((paragraph) => (
                            <li key={paragraph}>
                              <button
                                type='button'
                                onClick={() => showParagraph(paragraph)}
                                className='rounded border border-stone-400 px-2 py-1 text-xs hover:bg-amber-100'
                              >
                                Paragraph {paragraph + 1}
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </details>
                </li>
              ))}
            </ol>
          </section>
        )}
      </aside>
      <CapDialog
        open={capOpen}
        limit={usage?.limit ?? null}
        kind={usage?.kind === 'user' ? 'user' : 'visitor'}
        onClose={() => setCapOpen(false)}
        turnstileSiteKey={turnstileSiteKey}
      />
    </main>
  );
}
