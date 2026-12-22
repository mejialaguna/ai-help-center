'use client';

import { useEffect, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent, ReactNode } from 'react';

import Link from 'next/link';

import { ArticleAudio } from '@/components/article-audio';
import { CapDialog } from '@/components/cap-dialog';
import {
  BookmarkButton,
  CategoryBadge,
  useBookmarks,
} from '@/components/help-articles';
import { Icon } from '@/components/icons';
import { LongText } from '@/components/long-text';
import { PRIMARY, SECONDARY, useToast } from '@/components/modal';
import { SaveSessionButton } from '@/components/save-session-button';
import { usageLine, useUsage } from '@/components/use-usage';
import { requestAi } from '@/lib/ai/client';
import type { Article } from '@/content/articles';
import type { ArticleRequest } from '@/lib/ai/client';
import type { AiOutcome } from '@/lib/ai/types';
import { shortText } from '@/lib/short-text';
import { narrationOf } from '@/lib/sources/audio';
import { MAX_QUESTION_CHARS } from '@/lib/sources/limits';

import { AnswerActions } from './answer-actions';
import { ReaderPanel } from './reader-panel';

type Phase = 'idle' | 'streaming' | 'done' | 'error';

/** One finished summary or question, shown in the conversation. */
export interface ReaderTurn {
  kind: 'summary' | 'ask';
  question: string | null;
  answer: string;
  citedParagraphs: number[];
  refused: boolean;
  /** No AI wrote it: the answer is quoted from the article. */
  fallback?: boolean;
}

/**
 * "Dec 18, 2026" for "2026-12-18". Read in UTC, so the day stays the one the
 * page gave, and the server and the browser render the same text.
 */
function dayLabel(day: string): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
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

function citedParagraphs(outcome: AiOutcome): number[] {
  const found = outcome.citations
    .map((citation) => citation.paragraph)
    .filter((paragraph) => paragraph >= 0);
  return [...new Set(found)].sort((a, b) => a - b);
}

/** A grey box with a magenta bar: demo mode, fallback and budget notes. */
function Note({ children }: { children: ReactNode }): ReactNode {
  return (
    <p className='my-3 border-l-[3px] border-rose pl-3 text-sm leading-[1.55] text-[#53515d]'>
      {children}
    </p>
  );
}

export function ArticleReader({
  article,
  textShare = 1,
  history = [],
  notice,
  crumb = { href: '/demo', label: 'Help articles' },
  sample = false,
  favorite,
  demoMode = false,
  turnstileSiteKey,
}: {
  article: Article;
  /**
   * How much of the source's text the article holds, 0 to 1 (0: not known).
   * It places the highlight while the page's own recording plays.
   */
  textShare?: number;
  /** Saved questions and answers of a session, oldest first. */
  history?: ReaderTurn[];
  /** Shown under the title, e.g. where a visitor's page came from. */
  notice?: ReactNode;
  /** The page one level up, shown before the section name. */
  crumb?: { href: string; label: string };
  /** A demo help article: it gets a bookmark and a link back to the list. */
  sample?: boolean;
  /** A saved session: whether it is in the owner's favorites. */
  favorite?: boolean;
  /** True when no AI model is on (AI_PROVIDER=mock). */
  demoMode?: boolean;
  /** Cloudflare Turnstile site key for the account request form. */
  turnstileSiteKey?: string;
}): ReactNode {
  const { usage, setUsage, textLimits } = useUsage();
  // This person's own limit. Until it is here, the default holds.
  const maxQuestion = textLimits?.question ?? MAX_QUESTION_CHARS;
  const bookmarks = useBookmarks();
  const [toast, showToast] = useToast();
  const [capOpen, setCapOpen] = useState(false);
  const [budgetReached, setBudgetReached] = useState(false);
  const [phase, setPhase] = useState<Phase>('idle');
  const [pending, setPending] = useState<ArticleRequest | null>(null);
  const [text, setText] = useState('');
  const [outcome, setOutcome] = useState<AiOutcome | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [question, setQuestion] = useState('');
  const questionLeft = maxQuestion - question.length;
  const [highlight, setHighlight] = useState<number | null>(null);
  // The paragraph the browser's voice is reading.
  const [reading, setReading] = useState<number | null>(null);
  const lastRead = useRef<number | null>(null);
  const [turns, setTurns] = useState<ReaderTurn[]>(history);
  const controllerRef = useRef<AbortController | null>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  // The citation that showed a paragraph, for 'Return to answer'.
  const citedFrom = useRef('');
  // The question being answered now.
  const pendingRef = useRef<HTMLDivElement>(null);

  useEffect(() => () => controllerRef.current?.abort(), []);

  /**
   * Call before a question with no answer leaves the page. If the keyboard
   * focus is on its "Show all" button, it goes to the question box, or on
   * mobile to the conversation, so the on-screen keyboard stays closed.
   */
  function keepFocus(): void {
    if (pendingRef.current?.contains(document.activeElement)) {
      (sheet.current ? logRef : inputRef).current?.focus();
    }
  }

  function showLatest(): void {
    const log = logRef.current;
    const last = log?.querySelector(
      phase === 'error' ? '[role="alert"]' : '[role="log"] > :last-child',
    );
    if (log && last instanceof HTMLElement) {
      // Scroll only the conversation, never the article beneath it.
      log.scrollTop =
        phase === 'streaming'
          ? last.offsetTop + last.offsetHeight - log.clientHeight
          : Math.max(0, last.offsetTop - 4);
    }
  }

  useEffect(showLatest, [turns.length, phase, text]);

  async function run(body: ArticleRequest): Promise<void> {
    if (controllerRef.current) return;
    const controller = new AbortController();
    controllerRef.current = controller;

    setPhase('streaming');
    setPending(body);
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
            // Clear the box only now, and only if it still holds the
            // question sent. A failed request leaves it there to send again.
            if (body.kind === 'ask') {
              setQuestion((current) =>
                current === body.question ? '' : current,
              );
            }
            setPending(null);
            setPhase('done');
          } else if (event.code === 'cap_reached') {
            // The server sends the usage with a cap refusal. Without it,
            // keep what is known and show no requests left.
            const known = event.usage ?? (usage && { ...usage, remaining: 0 });
            if (known) {
              setUsage(known);
            }
            keepFocus();
            setCapOpen(true);
            setPending(null);
            setPhase('idle');
          } else {
            keepFocus();
            setError(event.message);
            setPhase('error');
          }
        },
        controller.signal,
      );
    } catch {
      if (!controller.signal.aborted) {
        keepFocus();
        setError('The request failed. Check your connection and try again.');
        setPhase('error');
      }
    } finally {
      controllerRef.current = null;
    }
  }

  function ask(value: string): void {
    void run({ kind: 'ask', slug: article.slug, question: value });
  }

  function handleAsk(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    // Enter calls requestSubmit(), which ignores the disabled Ask button.
    // A second request now would cancel the answer still coming in, and
    // that answer is already paid for. The typed question stays.
    if (phase === 'streaming') {
      return;
    }
    if (!question.trim()) return;
    if (sheet.current) inputRef.current?.blur();
    ask(question);
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
    if (
      event.key === 'Enter' &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  }

  // A summary from demo mode, or one the AI declined, can be asked again.
  const summaryIndex = turns.findIndex(
    (turn) => turn.kind === 'summary' && !turn.fallback && !turn.refused,
  );

  function summarize(): void {
    if (summaryIndex >= 0) {
      // Already here: show it instead of asking again.
      const summary = document.getElementById(`turn-${summaryIndex}`);
      summary?.focus({ preventScroll: true });
      summary?.scrollIntoView({ block: 'nearest' });
      return;
    }
    void run({ kind: 'summary', slug: article.slug });
  }

  // Follow the voice: when it moves to a paragraph off the screen, and the
  // reader could see the one before, scroll to the new one. A reader who
  // has scrolled away is left there.
  useEffect(() => {
    const before = lastRead.current;
    lastRead.current = reading;
    if (reading === null || before === null || before === reading) {
      return;
    }
    const onScreen = (element: HTMLElement | null): boolean => {
      const box = element?.getBoundingClientRect();
      const top = document
        .querySelector('body > header')
        ?.getBoundingClientRect().bottom;
      return (
        box !== undefined && box.bottom > (top ?? 0) && box.top < innerHeight
      );
    };
    const next = document.getElementById(`paragraph-${reading}`);
    if (
      next &&
      !onScreen(next) &&
      onScreen(document.getElementById(`paragraph-${before}`))
    ) {
      next.scrollIntoView({
        block: 'center',
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches
          ? 'auto'
          : 'smooth',
      });
    }
  }, [reading]);

  function showParagraph(index: number, from: HTMLButtonElement): void {
    citedFrom.current = from.id;
    sheet.current?.close();
    setHighlight(index);
    const paragraph = document.getElementById(`paragraph-${index}`);
    paragraph?.focus({ preventScroll: true });
    paragraph?.scrollIntoView({
      block:
        paragraph.offsetHeight > window.innerHeight * 0.7 ? 'start' : 'center',
    });
  }

  function backToAnswer(): void {
    const from = document.getElementById(citedFrom.current);
    sheet.current?.showModal();
    if (from?.isConnected) {
      from.focus({ preventScroll: true });
      from.scrollIntoView({ block: 'nearest' });
    }
  }

  const busy = phase === 'streaming';
  // The question being answered now. Null for a summary too.
  const asking = busy && pending?.kind === 'ask' ? pending.question : null;
  const chat = busy && pending ? [...turns, null] : turns;
  const refused = outcome?.status === 'refused';
  const asked = new Set(turns.map((turn) => turn.question));
  const ideas = (article.suggestions ?? []).filter(
    (idea) => !asked.has(idea) && idea !== question,
  );
  const lastSource = turns.at(-1)?.citedParagraphs[0];
  if (!ideas.length && lastSource !== undefined) {
    const excerpt = article.paragraphs[lastSource]
      ?.split(/\s+/)
      .slice(0, 7)
      .join(' ')
      .slice(0, 100);
    const followUp = `What does “${excerpt}…” mean in paragraph ${lastSource + 1}?`;
    if (excerpt && !asked.has(followUp)) ideas.push(followUp);
  }
  const saved = sample && bookmarks.isSaved(article.slug);

  function cite(index: number, turnId: string): ReactNode {
    return (
      <button
        key={index}
        id={`${turnId}-source-${index}`}
        type='button'
        aria-pressed={highlight === index}
        aria-controls={`paragraph-${index}`}
        aria-label={`Show paragraph ${index + 1}`}
        onClick={(event) => showParagraph(index, event.currentTarget)}
        className='inline-flex min-h-9 cursor-pointer items-center gap-[5px] rounded-[7px] bg-rose-tint px-[9px] py-1 text-[0.8125rem] font-semibold text-[#a50850] hover:underline aria-pressed:ring-1'
      >
        <Icon name='text' size={14} />
        Paragraph {index + 1}
      </button>
    );
  }

  return (
    <main className='mx-auto max-w-[1080px] pb-24 font-ui text-base text-night'>
      <nav
        aria-label='Breadcrumb'
        className='flex items-center gap-3 py-7 text-[0.9375rem] text-dim max-[700px]:py-5'
      >
        <Link
          href={crumb.href}
          className='text-night hover:text-rose-ink hover:underline'
        >
          {crumb.label}
        </Link>
        <span aria-hidden='true' className='text-[#aaa7b1]'>
          /
        </span>
        <span>{article.section}</span>
      </nav>

      <div className='grid grid-cols-[minmax(0,1fr)_minmax(335px,36%)] items-start gap-[clamp(30px,5vw,72px)] max-[990px]:grid-cols-[minmax(0,1fr)_minmax(310px,39%)] max-[990px]:gap-[26px] max-[820px]:grid-cols-1'>
        <article className='min-w-0'>
          {favorite !== undefined && (
            <div className='flex justify-end'>
              <SaveSessionButton slug={article.slug} favorite={favorite} />
            </div>
          )}
          {sample && (
            <div className='flex items-center justify-between gap-3'>
              <CategoryBadge section={article.section} small />
              <BookmarkButton
                title={article.title}
                saved={saved}
                onToggle={() =>
                  showToast(
                    bookmarks.toggle(article.slug)
                      ? 'Article saved in this browser'
                      : 'Bookmark removed',
                  )
                }
              />
            </div>
          )}
          <h1 className='mt-[22px] mb-3.5 font-display text-[clamp(2.35rem,3.65vw,3.25rem)] leading-[1.1] font-bold tracking-[-0.043em] [overflow-wrap:anywhere] max-[820px]:text-[2.5rem] max-[700px]:mt-4 max-[700px]:mb-3 max-[700px]:text-[2.15rem]'>
            {article.title}
          </h1>
          {article.intro !== '' && (
            <p className='mb-2 text-lg leading-[1.55] text-[#54525e] max-[700px]:text-base'>
              {article.intro}
            </p>
          )}
          {(article.author !== undefined ||
            article.published !== undefined) && (
            <p className='text-sm text-dim'>
              {article.author !== undefined && <>By {article.author}</>}
              {article.author !== undefined &&
                article.published !== undefined && <> · </>}
              {article.published !== undefined && (
                <>
                  Published{' '}
                  <time dateTime={article.published}>
                    {dayLabel(article.published)}
                  </time>
                </>
              )}
            </p>
          )}
          {article.updated && (
            <p className='text-sm text-dim'>
              Updated <time dateTime={article.updated}>{article.updated}</time>
            </p>
          )}
          <ArticleAudio
            {...(article.audio !== undefined
              ? {
                  src: article.audio,
                  narration: narrationOf(article.audio, article),
                }
              : {})}
            paragraphs={article.paragraphs}
            textShare={textShare}
            onReading={setReading}
          />
          {notice}
          <ol className='mt-6 border-t border-line pt-3'>
            {article.paragraphs.map((paragraph, index) => {
              const marked = highlight === index;
              return (
                <li
                  // Paragraphs are static content and never reorder.
                  // eslint-disable-next-line react/no-array-index-key
                  key={index}
                  id={`paragraph-${index}`}
                  tabIndex={-1}
                  aria-label={`Paragraph ${index + 1}`}
                  data-active={marked}
                  // The paragraph the voice is reading: the same mark as a
                  // cited one, paler. A cited paragraph keeps its own.
                  data-reading={reading === index && !marked}
                  aria-current={reading === index ? 'true' : undefined}
                  className='-mx-3 grid scroll-my-5 grid-cols-[29px_minmax(0,1fr)] gap-3 rounded-[10px] px-3 py-3.5 outline-none transition-[background-color,box-shadow] duration-300 motion-reduce:transition-none data-[reading=true]:bg-paper data-[reading=true]:shadow-[inset_3px_0_var(--color-rose)] data-[active=true]:bg-rose-tint data-[active=true]:shadow-[inset_3px_0_var(--color-rose)] max-[700px]:-mx-2 max-[700px]:gap-2 max-[700px]:px-2 max-[700px]:py-[13px]'
                >
                  <span
                    aria-hidden='true'
                    className={`grid h-[27px] w-[27px] place-items-center rounded-lg text-sm leading-none font-semibold ${
                      marked
                        ? 'bg-[#d50069] text-white'
                        : 'bg-[#f2f1f5] text-[#605f6a]'
                    }`}
                  >
                    {index + 1}
                  </span>
                  <div>
                    <p className='leading-[1.7] text-[#424049] [overflow-wrap:anywhere]'>
                      {paragraph}
                    </p>
                    {marked && (
                      <button
                        type='button'
                        onClick={backToAnswer}
                        className='mt-1 inline-flex min-h-10 cursor-pointer items-center text-sm font-semibold text-rose-ink hover:underline'
                      >
                        Return to answer
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
          {sample && (
            <div className='mt-[17px] flex flex-wrap items-center justify-between gap-3 border-t border-line pt-[19px] text-sm text-dim'>
              <span>Fernhill · Sample article</span>
              <Link
                href='/demo'
                className='font-[550] text-night underline underline-offset-[3px] hover:text-rose-ink'
              >
                All help articles
              </Link>
            </div>
          )}
        </article>

        <ReaderPanel
          sheet={sheet}
          onOpen={showLatest}
          busy={busy}
          starter={sample ? article.suggestions?.[0] : undefined}
          onStarter={(value) => {
            setQuestion(value);
            inputRef.current?.focus();
          }}
        >
          <div className='flex items-center gap-2.5'>
            <span className='grid h-[37px] w-[37px] place-items-center rounded-[11px] bg-[#ffe3f0] text-[#c50060]'>
              <Icon name='sparkle' size={23} />
            </span>
            <h2
              id='ask-heading'
              className='font-display text-[1.625rem] font-bold tracking-[-0.035em]'
            >
              Ask AI
            </h2>
            <span className='sr-only' role='status'>
              {busy
                ? text
                  ? 'Writing the answer…'
                  : 'Reading the article…'
                : ''}
            </span>
            <button
              type='button'
              aria-label='Close Ask AI'
              onClick={() => sheet.current?.close()}
              className='ml-auto grid size-11 cursor-pointer place-items-center rounded-full hover:bg-rose-tint min-[820px]:hidden'
            >
              <Icon name='close' />
            </button>
          </div>
          <div className='mt-3 flex flex-wrap items-center gap-2'>
            <button
              type='button'
              disabled={busy}
              onClick={summarize}
              className={`${SECONDARY} flex-1 whitespace-nowrap`}
            >
              <Icon name='summary' />
              {summaryIndex >= 0 ? 'View summary' : 'Summarize article'}
            </button>

            {turns.length > 0 && (
              <select
                className='min-h-11 w-28 cursor-pointer rounded-lg border border-line bg-white px-2 text-sm'
                aria-label='Answer history'
                value=''
                onChange={(event) => {
                  const turn = document.getElementById(event.target.value);
                  turn?.focus({ preventScroll: true });
                  turn?.scrollIntoView({ block: 'nearest' });
                }}
              >
                <option value='' disabled>
                  History ({turns.length})
                </option>
                {turns.map((turn, index) => (
                  // Turns are append-only.
                  // eslint-disable-next-line react/no-array-index-key
                  <option key={index} value={`turn-${index}`}>
                    {index + 1}. {shortText(turn.question ?? 'Summary', 300)}
                  </option>
                ))}
              </select>
            )}
          </div>
          <div
            ref={logRef}
            tabIndex={-1}
            className='relative mt-3 min-h-0 overflow-y-auto overscroll-contain px-1 max-[820px]:flex-1'
          >
            {turns.length === 0 && !busy && (
              <p className='text-sm leading-relaxed text-dim'>
                Ask about this article, then select a numbered source to check
                the answer.
              </p>
            )}
            {demoMode && turns.length === 0 && (
              <Note>
                <strong className='font-semibold text-night'>
                  Demo mode: the AI is off.
                </strong>{' '}
                Use words from the article to find the closest matching
                sentence.
              </Note>
            )}
            <div
              role='log'
              aria-label='Article conversation'
              aria-busy={busy}
              aria-live='polite'
              className='not-empty:mt-2'
            >
              {chat.map((turn, index) => {
                const query = turn ? turn.question : asking;
                return (
                  // Turns only grow at the end. The one being answered (null)
                  // has the place its finished turn gets, so a long question
                  // that the reader opened stays open, with its focus.
                  // eslint-disable-next-line react/no-array-index-key
                  <div key={index} ref={turn ? undefined : pendingRef}>
                    {query && (
                      <Query text={query} what={`question ${index + 1}`} />
                    )}
                    {turn ? (
                      <Answer id={`turn-${index}`} turn={turn} cite={cite} />
                    ) : (
                      <PendingAnswer
                        title={
                          pending?.kind === 'summary' ? 'Summary' : 'Answer'
                        }
                        text={text}
                      />
                    )}
                  </div>
                );
              })}
            </div>

            {phase === 'done' && budgetReached && (
              <Note>
                <strong className='font-semibold text-night'>
                  Demo mode for today.
                </strong>{' '}
                The site has used its AI budget for today, so these answers are
                quotes from the article. The AI is back tomorrow (UTC).
              </Note>
            )}
            {phase === 'done' && outcome?.degraded && (
              <Note>
                <strong className='font-semibold text-night'>
                  Fallback mode.
                </strong>{' '}
                The AI is not available. This text is quoted from the article.
              </Note>
            )}
            {phase === 'done' && refused && (
              <p className='text-sm text-[#53515d]'>
                The AI declined this request. Try a different question.
              </p>
            )}
            {phase === 'done' && outcome && (
              <p className='mt-1 text-[0.8125rem] text-dim'>
                {outcomeLine(outcome)}
              </p>
            )}
            {error && (
              <p
                role='alert'
                className='mt-3 text-[0.9375rem] font-semibold text-danger'
              >
                {error}{' '}
                {pending && (
                  <button
                    className='link min-h-10 cursor-pointer'
                    type='button'
                    onClick={() => void run(pending)}
                  >
                    Retry
                  </button>
                )}
              </p>
            )}

            {ideas.length > 0 && (
              <div className='mt-3 border-t border-line pt-3'>
                <h3 className='mb-[7px] text-sm font-[550] text-[#61606a]'>
                  {turns.length ? 'Follow-up questions' : 'Suggested questions'}
                </h3>
                {ideas.map((idea) => (
                  <button
                    key={idea}
                    type='button'
                    disabled={busy}
                    onClick={() => {
                      // Move focus before this idea disappears. On mobile,
                      // keep the keyboard closed so the answer stays visible.
                      if (sheet.current) logRef.current?.focus();
                      else inputRef.current?.focus();
                      ask(idea);
                    }}
                    className='flex w-full cursor-pointer items-start gap-[9px] py-[7px] text-left text-[0.9375rem] leading-[1.4] font-[550] [overflow-wrap:anywhere] hover:text-rose-ink disabled:cursor-not-allowed disabled:opacity-60'
                  >
                    <Icon
                      name='question'
                      size={16}
                      className='mt-0.5 text-[#787481]'
                    />
                    {idea}
                  </button>
                ))}
              </div>
            )}
          </div>
          <form
            onSubmit={handleAsk}
            className='mt-3 rounded-xl border border-[#8f8d99] p-3 focus-within:border-rose focus-within:shadow-[0_0_0_3px_#dc006e12]'
          >
            <label htmlFor='question' className='sr-only'>
              Ask a question about this article
            </label>
            <textarea
              ref={inputRef}
              id='question'
              rows={2}
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              onKeyDown={onKeyDown}
              minLength={3}
              maxLength={maxQuestion}
              required
              aria-describedby='question-count'
              placeholder='Ask about this article…'
              className='block min-h-12 max-h-[15dvh] w-full resize-y border-0 bg-transparent p-0 text-base leading-[1.4] outline-none placeholder:text-[#71717c]'
            />
            <div className='flex items-center justify-between gap-3 text-[0.8125rem] text-dim'>
              <span>
                <span
                  id='question-count'
                  className={`tabular-nums ${
                    questionLeft <= 50 ? 'font-semibold text-[#992b33]' : ''
                  }`}
                >
                  {questionLeft.toLocaleString('en-US')}{' '}
                  {questionLeft === 1 ? 'character' : 'characters'} left
                </span>{' '}
                · Enter to send
              </span>
              <button
                type='submit'
                disabled={busy}
                className={`${PRIMARY} min-h-9! rounded-lg! px-4! text-sm!`}
              >
                Ask
              </button>
            </div>
          </form>
          {usage && usageLine(usage) && (
            <p className='mt-2.5 text-[0.8125rem] leading-[1.5] text-dim'>
              {usageLine(usage)}
            </p>
          )}
        </ReaderPanel>
      </div>
      <CapDialog
        open={capOpen}
        limit={usage?.limit ?? null}
        budgetUsd={usage?.budgetUsd ?? null}
        reached={usage?.reached}
        kind={usage?.kind === 'user' ? 'user' : 'visitor'}
        onClose={() => setCapOpen(false)}
        turnstileSiteKey={turnstileSiteKey}
      />
      {toast}
    </main>
  );
}

function Query({ text, what }: { text: string; what: string }): ReactNode {
  return (
    <div className='my-1.5 mb-3 ml-auto w-fit max-w-[94%] rounded-[12px_12px_2px_12px] bg-[#f3f2f6] px-3 py-2.5 text-[0.9375rem] [overflow-wrap:anywhere]'>
      <LongText text={text} what={what} />
    </div>
  );
}

/** The answer or summary that is coming in now. */
function PendingAnswer({
  title,
  text,
}: {
  title: string;
  text: string;
}): ReactNode {
  return (
    <section className='mb-3 [overflow-wrap:anywhere]'>
      <h3 className='mb-1.5 flex items-center gap-[7px] text-[0.9375rem] font-semibold'>
        <Icon name='sparkle' size={16} className='text-[#c50060]' />
        {title}
      </h3>
      <p className='text-[0.9375rem] leading-[1.55] whitespace-pre-line text-[#36353d]'>
        {text === '' ? (
          <span className='block text-dim'>
            Reading the article…
            <span
              aria-hidden='true'
              className='mt-2 block h-3 w-4/5 rounded-full bg-line motion-safe:animate-pulse'
            />
          </span>
        ) : (
          <>
            <span>{text}</span>
            <span
              aria-hidden='true'
              className='ml-1 inline-block h-4 w-1 bg-rose motion-safe:animate-pulse'
            />
          </>
        )}
      </p>
    </section>
  );
}

/** A finished answer or summary, with its sources. */
function Answer({
  id,
  turn,
  cite,
}: {
  id: string;
  turn: ReaderTurn;
  cite: (index: number, turnId: string) => ReactNode;
}): ReactNode {
  return (
    <section id={id} tabIndex={-1} className='mb-3 [overflow-wrap:anywhere]'>
      <h3 className='mb-1.5 flex items-center gap-[7px] text-[0.9375rem] font-semibold'>
        <Icon name='sparkle' size={16} className='text-[#c50060]' />
        {turn.kind === 'summary' ? 'Summary' : 'Answer'}
      </h3>
      {turn.fallback === true && !turn.refused && (
        <p className='mb-1 text-[0.8125rem] font-semibold text-[#a90c53]'>
          Quoted from the article: no AI wrote this answer.
        </p>
      )}
      <p className='text-[0.9375rem] leading-[1.55] whitespace-pre-line text-[#36353d]'>
        {turn.refused ? 'The AI declined this request.' : turn.answer}
      </p>
      {turn.citedParagraphs.length > 0 && (
        <div className='mt-[9px] flex flex-wrap items-center gap-1.5'>
          {turn.citedParagraphs.map((source) => cite(source, id))}
        </div>
      )}
      {!turn.refused && <AnswerActions answer={turn.answer} />}
    </section>
  );
}
