'use client';

import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';

import { requestAi } from '@/lib/ai/client';
import type { Article } from '@/content/articles';
import type { ArticleRequest } from '@/lib/ai/client';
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
  /** No AI wrote it: the answer is quoted from the article. */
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

/**
 * The line under an answer. It says "AI" and never the model's name: the
 * site does not name its AI vendor or model.
 */
function outcomeLine(outcome: AiOutcome): string {
  const cut =
    outcome.status === 'truncated' ? ' The answer was cut short.' : '';
  if (outcome.provider === 'mock') {
    return `Demo mode (no AI). ${Math.round(outcome.ms)} ms, ${formatCost(outcome)}.${cut}`;
  }
  return `Answered by AI in ${Math.round(outcome.ms)} ms for ${formatCost(outcome)}.${cut}`;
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

  async function run(body: ArticleRequest): Promise<void> {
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
    <main className='grid gap-x-14 gap-y-10 pt-10 pb-4 lg:grid-cols-[minmax(0,1fr)_23rem]'>
      <article className='min-w-0'>
        <p className='ml-11 font-label text-base font-semibold text-muted'>
          {article.section}
        </p>
        <h1 className='mt-2 ml-11 max-w-[20ch] text-[clamp(2.25rem,5vw,3.25rem)] leading-[1.05] font-semibold tracking-[-0.02em]'>
          {article.title}
        </h1>
        {article.intro !== '' && (
          <p className='mt-4 ml-11 max-w-[36rem] text-xl text-muted'>
            {article.intro}
          </p>
        )}
        {article.updated && (
          <p className='mt-2 ml-11 font-label text-[0.9375rem] text-muted'>
            Updated <time dateTime={article.updated}>{article.updated}</time>
          </p>
        )}
        {notice && <div className='ml-11'>{notice}</div>}
        <ol className='mt-8 space-y-5 text-[1.1875rem] leading-[1.7]'>
          {article.paragraphs.map((paragraph, index) => {
            const marked = highlight === index;
            return (
              <li
                // Paragraphs are static content and never reorder.
                // eslint-disable-next-line react/no-array-index-key
                key={index}
                className='grid grid-cols-[2.75rem_minmax(0,38rem)]'
              >
                <span
                  aria-hidden='true'
                  className={`pt-[0.45rem] font-label text-sm leading-none ${
                    marked ? 'font-bold text-ink' : 'text-muted'
                  }`}
                >
                  ¶ {index + 1}
                </span>
                <p
                  id={`paragraph-${index}`}
                  className={
                    marked
                      ? '-ml-5 border-l-2 border-magenta bg-magenta-tint py-0.5 pl-[18px]'
                      : undefined
                  }
                >
                  {paragraph}
                </p>
              </li>
            );
          })}
        </ol>
      </article>

      <aside
        aria-label='AI tools for this article'
        className='h-fit border-2 border-ink p-5 lg:sticky lg:top-6'
      >
        <h2 className='text-2xl font-semibold'>Ask the article</h2>
        <p className='help mt-1.5'>
          Answers come only from this article. Each one points to the paragraph
          it uses.
        </p>
        {demoMode && (
          <p className='note mt-3 font-label text-[0.9375rem]'>
            <strong>Demo mode: the AI is off.</strong> Ask finds the one
            sentence that shares the most words with your question. Use words
            from the article. With the AI on, answers understand the question.
          </p>
        )}

        <button
          type='button'
          disabled={busy}
          onClick={() => void run({ kind: 'summary', slug: article.slug })}
          className='btn btn-outline mt-5 w-full'
        >
          Summarize this article
        </button>

        <form onSubmit={handleAsk} className='mt-5'>
          <label htmlFor='question' className='label'>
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
            className='field mt-1'
          />
          <button type='submit' disabled={busy} className='btn mt-3 w-full'>
            Ask
          </button>
        </form>

        {usage && usageLine(usage) && (
          <p className='mt-2.5 font-label text-[0.9375rem] text-muted'>
            {usageLine(usage)}
          </p>
        )}

        <div aria-live='polite' className='mt-6 text-base'>
          {busy && text === '' && <p className='text-muted'>Reading…</p>}

          {budgetReached && (
            <p className='note mb-3 font-label'>
              <strong>Demo mode for today.</strong> The site has used its AI
              budget for today, so these answers are quotes from the article.
              The AI is back tomorrow (UTC).
            </p>
          )}

          {outcome?.degraded && (
            <p className='note mb-3 font-label'>
              <strong>Fallback mode.</strong> The AI is not available. This text
              is quoted from the article.
            </p>
          )}

          {refused ? (
            <p>The AI declined this request. Try a different question.</p>
          ) : (
            text !== '' && <p className='leading-relaxed'>{text}</p>
          )}

          {error && (
            <p role='alert' className='alert'>
              {error}
            </p>
          )}

          {outcome && !refused && citedParagraphs(outcome).length > 0 && (
            <div className='mt-4'>
              <h3 className='sr-only'>Sources in the article</h3>
              <ul className='flex flex-wrap gap-2'>
                {citedParagraphs(outcome).map((index) => (
                  <li key={index}>
                    <CiteButton
                      index={index}
                      pressed={highlight === index}
                      onShow={showParagraph}
                    />
                  </li>
                ))}
              </ul>
            </div>
          )}

          {outcome && (
            <p className='mt-4 border-t border-ink pt-2.5 font-label text-sm text-muted'>
              {outcomeLine(outcome)}
            </p>
          )}
        </div>

        {earlier.length > 0 && (
          <section aria-label='Earlier in this session' className='mt-7'>
            <h3 className='border-b-2 border-ink pb-1.5 font-label text-base font-bold'>
              Earlier
            </h3>
            <ol className='text-base'>
              {earlier.map((turn, index) => (
                <li
                  // Newest first; the list only grows at the top.
                  // eslint-disable-next-line react/no-array-index-key
                  key={earlier.length - index}
                  className='border-b border-ink'
                >
                  <details>
                    <summary className='cursor-pointer py-2.5 font-label font-semibold'>
                      {turn.kind === 'ask' ? turn.question : 'Summary'}
                    </summary>
                    <div className='pb-3'>
                      {turn.fallback === true && !turn.refused && (
                        <p className='mb-1 font-label text-sm font-semibold text-magenta-ink'>
                          Quoted from the article: no AI wrote this answer.
                        </p>
                      )}
                      <p className='leading-relaxed'>
                        {turn.refused
                          ? 'The AI declined this request.'
                          : turn.answer}
                      </p>
                      {turn.citedParagraphs.length > 0 && (
                        <ul className='mt-2 flex flex-wrap gap-2'>
                          {turn.citedParagraphs.map((paragraph) => (
                            <li key={paragraph}>
                              <CiteButton
                                index={paragraph}
                                pressed={highlight === paragraph}
                                onShow={showParagraph}
                              />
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

/** A citation: shows and highlights the paragraph an answer came from. */
function CiteButton({
  index,
  pressed,
  onShow,
}: {
  index: number;
  pressed: boolean;
  onShow: (index: number) => void;
}): ReactNode {
  return (
    <button
      type='button'
      aria-pressed={pressed}
      aria-label={`From paragraph ${index + 1}`}
      onClick={() => onShow(index)}
      className='chip'
    >
      From ¶ {index + 1}
    </button>
  );
}
