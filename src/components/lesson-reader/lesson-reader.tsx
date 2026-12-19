'use client';

import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';

import Link from 'next/link';

import { requestAi } from '@/lib/ai/client';
import type { LessonRequest } from '@/lib/ai/client';
import {
  LEVELS,
  MAX_LESSON_QUESTIONS,
  QUIZ_ME_MESSAGE,
} from '@/lib/ai/prompts';
import type { Quiz } from '@/lib/ai/quiz';
import type { AiOutcome, LessonLevel } from '@/lib/ai/types';
import { CapDialog } from '@/components/cap-dialog';
import { QuizCard } from '@/components/quiz-card';
import { usageLine, useUsage } from '@/components/use-usage';

type Phase = 'idle' | 'streaming' | 'done' | 'error';

/** A saved lesson or follow-up question, oldest first. */
export interface LessonTurn {
  kind: 'lesson' | 'ask';
  question: string | null;
  answer: string;
  refused: boolean;
  /** Cut short at the output limit. A lesson like this can be rewritten. */
  truncated?: boolean;
  /** No AI wrote it: demo mode answered because the AI was not available. */
  fallback: boolean;
  /** The answer was a quiz. */
  quiz?: Quiz;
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
 * The line under a lesson or an answer. It says "AI" and never the model's
 * name: the site does not name its AI vendor or model.
 */
function outcomeLine(outcome: AiOutcome, verb: 'Written' | 'Answered'): string {
  const cut = outcome.status === 'truncated' ? ' The text was cut short.' : '';
  if (outcome.provider === 'mock') {
    return `Demo mode (no AI). ${Math.round(outcome.ms)} ms, ${formatCost(outcome)}.${cut}`;
  }
  return `${verb} by AI in ${Math.round(outcome.ms)} ms for ${formatCost(outcome)}.${cut}`;
}

/** Lesson text as paragraphs. A blank line starts a new one. */
function Paragraphs({ text }: { text: string }): ReactNode {
  const paragraphs = text
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph !== '');
  return (
    <div className='space-y-5'>
      {paragraphs.map((paragraph, index) => (
        // Paragraphs of one text never reorder.
        // eslint-disable-next-line react/no-array-index-key
        <p key={index}>{paragraph}</p>
      ))}
    </div>
  );
}

function lastLessonIndex(turns: LessonTurn[]): number {
  return turns.findLastIndex((turn) => turn.kind === 'lesson');
}

export function LessonReader({
  slug,
  subject,
  level,
  history = [],
  notice,
  demoMode = false,
  turnstileSiteKey,
}: {
  slug: string;
  subject: string;
  level: LessonLevel;
  /** The saved lesson and follow-ups, oldest first. */
  history?: LessonTurn[];
  /** Shown under the title, e.g. how long the lesson is kept. */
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
  const [pending, setPending] = useState<LessonRequest | null>(null);
  const [text, setText] = useState('');
  const [outcome, setOutcome] = useState<AiOutcome | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [question, setQuestion] = useState('');
  const [turns, setTurns] = useState<LessonTurn[]>(history);
  // Set when the server says the lesson has no questions left, e.g. after
  // another tab used them up.
  const [full, setFull] = useState(false);
  const controllerRef = useRef<AbortController | null>(null);

  async function run(body: LessonRequest): Promise<void> {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;

    setPhase('streaming');
    setPending(body);
    setText('');
    setOutcome(null);
    setError(null);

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
                kind: body.kind === 'lesson' ? 'lesson' : 'ask',
                question: body.kind === 'followup' ? body.question : null,
                answer: event.outcome.text,
                refused: event.outcome.status === 'refused',
                truncated: event.outcome.status === 'truncated',
                fallback:
                  event.outcome.degraded || event.budgetReached === true,
                ...(event.outcome.quiz ? { quiz: event.outcome.quiz } : {}),
              },
            ]);
            setBudgetReached(event.budgetReached === true);
            if (event.usage) {
              setUsage(event.usage);
            }
            // The "Quiz me" button leaves a half-typed question alone.
            if (body.kind === 'followup' && body.question !== QUIZ_ME_MESSAGE) {
              setQuestion('');
            }
            setPhase('done');
          } else if (event.code === 'cap_reached') {
            // The server sends the usage with a cap refusal. Without it,
            // keep what is known and show no requests left.
            const known = event.usage ?? (usage && { ...usage, remaining: 0 });
            if (known) {
              setUsage(known);
            }
            setCapOpen(true);
            setPhase('idle');
          } else if (event.code === 'lesson_full') {
            setFull(true);
            setPhase('idle');
          } else if (event.code === 'lesson_written') {
            // Another tab wrote it: the saved lesson shows after a reload.
            window.location.reload();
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

  useEffect(() => {
    if (lastLessonIndex(history) !== -1) {
      return undefined;
    }
    // Strict mode mounts, unmounts and mounts again in development. The
    // unmount clears this timer before any request starts, so exactly one
    // lesson is asked for. Starting at once would let the unmount cancel
    // the request, and a guard would then stop the second one.
    const timer = setTimeout(() => {
      void run({ kind: 'lesson', slug });
    }, 0);
    return () => {
      clearTimeout(timer);
    };
    // Runs once, for the lesson this page opened with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => () => controllerRef.current?.abort(), []);

  function handleAsk(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    void run({ kind: 'followup', slug, question });
  }

  const busy = phase === 'streaming';
  const streamingLesson = busy && pending?.kind === 'lesson';
  const streamingFollowup = busy && pending?.kind === 'followup';
  const lessonIndex = lastLessonIndex(turns);
  const lesson = turns[lessonIndex];
  const followups = lessonIndex === -1 ? [] : turns.slice(lessonIndex + 1);
  // A lesson from demo mode, or one cut short, can be written again. Only
  // a whole lesson takes follow-up questions.
  const canRewrite =
    lesson !== undefined && (lesson.fallback || lesson.truncated === true);
  const canAsk = lesson !== undefined && !canRewrite && !lesson.refused;
  // The server counts the same turns and refuses past the limit.
  const questionsLeft = full
    ? 0
    : Math.max(0, MAX_LESSON_QUESTIONS - followups.length);
  const lastWasLesson = pending?.kind === 'lesson';

  return (
    <main className='pt-10 pb-4'>
      <p className='font-label text-base font-semibold text-muted'>
        Lesson · {LEVELS[level].label} level
      </p>
      <h1 className='mt-2 max-w-[24ch] text-[clamp(2.25rem,5vw,3.25rem)] leading-[1.05] font-semibold tracking-[-0.02em]'>
        {subject}
      </h1>
      {notice}

      {demoMode && (
        <p className='note mt-5 max-w-[40rem] font-label text-[0.9375rem]'>
          <strong>Demo mode: the AI is off.</strong> The lesson and the answers
          here are placeholders. With the AI on, you get a real lesson.
        </p>
      )}

      {budgetReached && (
        <p className='note mt-5 max-w-[40rem] font-label'>
          <strong>Demo mode for today.</strong> The site has used its AI budget
          for today. The AI is back tomorrow (UTC).
        </p>
      )}

      <section
        aria-label='Lesson'
        aria-live='polite'
        className='mt-8 max-w-[38rem] text-[1.1875rem] leading-[1.7]'
      >
        {streamingLesson ? (
          text === '' ? (
            <p className='text-muted'>Writing the lesson…</p>
          ) : (
            <Paragraphs text={text} />
          )
        ) : (
          lesson && (
            <>
              {lesson.fallback && !lesson.refused && (
                <p className='mb-3 font-label text-sm font-semibold text-magenta-ink'>
                  Demo mode wrote this: the AI was not available.
                </p>
              )}
              {lesson.refused ? (
                <p>The AI declined to teach this subject. Try another one.</p>
              ) : (
                <Paragraphs text={lesson.answer} />
              )}
              {lesson.truncated && !lesson.fallback && (
                <p className='mt-4 font-label text-sm font-semibold text-magenta-ink'>
                  This lesson was cut short.
                </p>
              )}
              {canRewrite && (
                <button
                  type='button'
                  disabled={busy}
                  onClick={() => void run({ kind: 'lesson', slug })}
                  className='btn btn-outline mt-5'
                >
                  Write the lesson again
                </button>
              )}
            </>
          )
        )}
        {!lesson && !busy && lastWasLesson && (
          // The first request failed (error, cap, cut-off stream): there is
          // no lesson to show, so offer to ask again.
          <button
            type='button'
            onClick={() => void run({ kind: 'lesson', slug })}
            className='btn btn-outline'
          >
            Try again
          </button>
        )}
        {outcome && lastWasLesson && phase === 'done' && (
          <p className='mt-4 border-t border-ink pt-2.5 font-label text-sm text-muted'>
            {outcomeLine(outcome, 'Written')}
          </p>
        )}
      </section>

      {(followups.length > 0 || streamingFollowup) && (
        <section aria-label='Your questions' className='mt-10 max-w-[38rem]'>
          <h2 className='border-b-2 border-ink pb-1.5 font-label text-base font-bold'>
            Your questions
          </h2>
          <ol className='text-[1.0625rem]'>
            {followups.map((turn, index) => (
              <li
                // Turns only grow at the end.
                // eslint-disable-next-line react/no-array-index-key
                key={index}
                className='border-b border-ink py-4'
              >
                <p className='font-label font-semibold'>{turn.question}</p>
                {turn.fallback && !turn.refused && (
                  <p className='mt-1 font-label text-sm font-semibold text-magenta-ink'>
                    Demo mode answered: the AI was not available.
                  </p>
                )}
                <div className='mt-2 leading-relaxed'>
                  {turn.refused ? (
                    <p>
                      The AI declined this request. Try a different question.
                    </p>
                  ) : (
                    <Paragraphs text={turn.answer} />
                  )}
                  {turn.quiz && !turn.refused && <QuizCard quiz={turn.quiz} />}
                  {turn.truncated && !turn.fallback && !turn.quiz && (
                    // A quiz cut off at the output limit has no text at all.
                    <p className='mt-2 font-label text-sm font-semibold text-magenta-ink'>
                      This answer was cut short. Ask again.
                    </p>
                  )}
                </div>
              </li>
            ))}
            {streamingFollowup && (
              <li className='border-b border-ink py-4' aria-live='polite'>
                <p className='font-label font-semibold'>
                  {pending.kind === 'followup' ? pending.question : ''}
                </p>
                <div className='mt-2 leading-relaxed'>
                  {text === '' ? (
                    <p className='text-muted'>Thinking…</p>
                  ) : (
                    <Paragraphs text={text} />
                  )}
                </div>
              </li>
            )}
          </ol>
          {outcome && !lastWasLesson && phase === 'done' && (
            <p className='mt-2.5 font-label text-sm text-muted'>
              {outcomeLine(outcome, 'Answered')}
            </p>
          )}
        </section>
      )}

      {error && (
        <p role='alert' className='alert mt-6 max-w-[38rem]'>
          {error}
        </p>
      )}

      {canAsk && questionsLeft === 0 && (
        <p className='note mt-10 max-w-[38rem] font-label'>
          This lesson has had all {MAX_LESSON_QUESTIONS} of its questions.{' '}
          <Link href='/learn' className='link'>
            Start a new lesson
          </Link>{' '}
          to keep learning.
        </p>
      )}

      {canAsk && questionsLeft > 0 && (
        <form onSubmit={handleAsk} className='mt-10 max-w-[38rem]'>
          <label htmlFor='followup' className='label'>
            Ask a follow-up question
          </label>
          <input
            id='followup'
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            minLength={3}
            maxLength={300}
            required
            placeholder='Can you give another example?'
            className='field mt-1'
          />
          <div className='mt-3 flex flex-wrap gap-3'>
            <button type='submit' disabled={busy} className='btn'>
              Ask
            </button>
            <button
              type='button'
              disabled={busy}
              onClick={() =>
                void run({ kind: 'followup', slug, question: QUIZ_ME_MESSAGE })
              }
              className='btn btn-outline'
            >
              Quiz me
            </button>
          </div>
          <p className='help mt-3 text-[0.9375rem]'>
            {questionsLeft} of {MAX_LESSON_QUESTIONS} questions left for this
            lesson. Ask for a quiz any time, such as &ldquo;Quiz me with 5
            questions.&rdquo; The AI teaches from what it knows. It has no
            sources to check, so check important facts elsewhere.
          </p>
        </form>
      )}

      {usage && usageLine(usage) && (
        <p className='mt-3 font-label text-[0.9375rem] text-muted'>
          {usageLine(usage)}
        </p>
      )}

      <CapDialog
        open={capOpen}
        limit={usage?.limit ?? null}
        budgetUsd={usage?.budgetUsd ?? null}
        reached={usage?.reached}
        kind={usage?.kind === 'user' ? 'user' : 'visitor'}
        onClose={() => setCapOpen(false)}
        turnstileSiteKey={turnstileSiteKey}
      />
    </main>
  );
}
