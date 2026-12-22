'use client';

import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';

import Link from 'next/link';

import { requestAi } from '@/lib/ai/client';
import type { LessonRequest } from '@/lib/ai/client';
import { QUIZ_ME_MESSAGE, lessonQuestionLimit } from '@/lib/ai/prompts';
import {
  asksForAnotherTeacher,
  GENERAL,
  isOtherSubjectReply,
  lessonSuggestion,
} from '@/lib/ai/teachers';
import type { Teacher, TeacherCard } from '@/lib/ai/teachers';
import type { Quiz } from '@/lib/ai/quiz';
import type { AiOutcome } from '@/lib/ai/types';
import { MAX_FOLLOWUP_CHARS } from '@/lib/sources/limits';
import { AiSuggestionBadge } from '@/components/ai-suggestion-badge';
import { CapDialog } from '@/components/cap-dialog';
import { Icon } from '@/components/icons';
import { LongText } from '@/components/long-text';
import { PRIMARY, SECONDARY } from '@/components/modal';
import { QuizCard } from '@/components/quiz-card';
import { SaveSessionButton } from '@/components/save-session-button';
import { Speaker } from '@/components/teacher-emblem';
import { usageLine, useUsage } from '@/components/use-usage';

type Phase = 'idle' | 'streaming' | 'done' | 'error';

/** One-tap follow-ups under the lesson. Each counts as a question. */
const NUDGES = [
  { label: 'Explain it more simply', question: 'Explain it more simply.' },
  { label: 'Give an example', question: 'Give me an example.' },
  { label: 'Quiz me', question: QUIZ_ME_MESSAGE },
  { label: 'Go deeper', question: 'Go deeper into this.' },
];

const NOTE_BOX =
  'my-[23px] flex items-start gap-3 rounded-[11px] border border-[#e6e3ea] bg-[#f9f8fb] px-[17px] py-[15px] text-[0.9375rem] text-[#4c4b57] max-[700px]:gap-[9px] max-[700px]:p-[13px]';
const FLAG = 'mb-3 text-sm font-semibold text-[#a60053]';
const OUTCOME = 'mt-4 border-t border-line pt-2.5 text-sm text-dim';
const MINE =
  'my-6 ml-auto w-fit max-w-[83%] rounded-[14px_14px_3px_14px] bg-[#f2f1f5] px-[17px] py-3 whitespace-pre-wrap [overflow-wrap:anywhere]';

/** A subject longer than this is a paragraph: its heading is smaller. */
const LONG_SUBJECT_CHARS = 120;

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

const FIXED_TEACHER_NOTE =
  'Your teacher stays the same for this whole session, so the AI does not mix up two teachers. To use another teacher, start a new session.';
const SWITCH_ONCE_NOTE =
  'To change the teacher, use the switch above. You can switch once, before your first question.';
const STALE_NOTE =
  'This session changed in another tab or window, and its teacher is now fixed.';
const SWITCH_UNAVAILABLE_NOTE =
  'The AI cannot write a new lesson right now, so your lesson stays. You can switch when the AI is back.';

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

// Keep line breaks and indentation in quoted text and code.
function LessonText({ text }: { text: string }): ReactNode {
  return (
    <div className='whitespace-pre-wrap [overflow-wrap:anywhere]'>{text}</div>
  );
}

/** A finished answer to a follow-up question. */
function FollowupAnswer({ turn }: { turn: LessonTurn }): ReactNode {
  return (
    <>
      {turn.fallback && !turn.refused && (
        <p className={FLAG}>Demo mode answered: the AI was not available.</p>
      )}
      {turn.refused ? (
        <p>The AI declined this request. Try a different question.</p>
      ) : isOtherSubjectReply(turn.answer) ? (
        <p>
          That question is about a different subject.{' '}
          <Link
            href='/learn'
            className='font-semibold text-[#ab0056] underline underline-offset-[3px]'
          >
            Start a new session
          </Link>{' '}
          to learn it with the right teacher.
        </p>
      ) : (
        <LessonText text={turn.answer} />
      )}
      {turn.quiz && !turn.refused && <QuizCard quiz={turn.quiz} />}
      {turn.truncated && !turn.fallback && !turn.quiz && (
        // A quiz cut off at the output limit has no text at all.
        <p className={`${FLAG} mt-2`}>This answer was cut short. Ask again.</p>
      )}
    </>
  );
}

function lastLessonIndex(turns: LessonTurn[]): number {
  return turns.findLastIndex((turn) => turn.kind === 'lesson');
}

export function LessonReader({
  slug,
  subject,
  teacher: initialTeacher,
  suggestedTeacher,
  teachers,
  history = [],
  notice,
  favorite,
  isAdmin = false,
  fromFile = false,
  demoMode = false,
  turnstileSiteKey,
}: {
  slug: string;
  subject: string;
  /**
   * The session's saved teacher. Required, so a page cannot drop it and show
   * a subject teacher's session as General AI. General AI may switch once
   * (see canSwitch).
   */
  teacher: Teacher;
  /**
   * The teacher saved for the one switch when the lesson was made (Jev's
   * pick), or GENERAL for none. Absent: an older lesson, so the keywords
   * decide.
   */
  suggestedTeacher?: Teacher;
  /**
   * The teachers a learner can pick now, and the session's own teacher even
   * if it was turned off: for names, emblems and the one switch.
   */
  teachers: TeacherCard[];
  /** The saved lesson and follow-ups, oldest first. */
  history?: LessonTurn[];
  /** Shown under the title, e.g. how long the lesson is kept. */
  notice?: ReactNode;
  /** Saved to the owner's favorites. Absent: no Save button. */
  favorite?: boolean;
  /** The reader is an admin, from the server: a higher question limit. */
  isAdmin?: boolean;
  /** The lesson was made from a file the learner attached. */
  fromFile?: boolean;
  /** True when no AI model is on (AI_PROVIDER=mock). */
  demoMode?: boolean;
  /** Cloudflare Turnstile site key for the account request form. */
  turnstileSiteKey?: string;
}): ReactNode {
  const { usage, setUsage, textLimits } = useUsage();
  // This learner's own limit. Until it is here, the default holds.
  const maxFollowup = textLimits?.followup ?? MAX_FOLLOWUP_CHARS;
  const [capOpen, setCapOpen] = useState(false);
  const [budgetReached, setBudgetReached] = useState(false);
  const [phase, setPhase] = useState<Phase>('idle');
  const [pending, setPending] = useState<LessonRequest | null>(null);
  const [text, setText] = useState('');
  const [outcome, setOutcome] = useState<AiOutcome | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [question, setQuestion] = useState('');
  const followupLeft = maxFollowup - question.length;
  const [turns, setTurns] = useState<LessonTurn[]>(history);
  // Set when the server says the lesson has no questions left, e.g. after
  // another tab used them up.
  const [full, setFull] = useState(false);
  const [teacher, setTeacher] = useState<Teacher>(initialTeacher);
  // Shown when the learner asks for another teacher, which this session
  // cannot have.
  const [teacherNote, setTeacherNote] = useState<string | null>(null);
  const [switching, setSwitching] = useState(false);
  // Set when another tab changed this session's teacher.
  const [stale, setStale] = useState(false);
  // General AI offers one switch, and only to the teacher that fits the
  // subject (saved when the lesson was made). No teacher fits: no switch.
  const suggested = lessonSuggestion(subject, suggestedTeacher, teachers);
  const switchTo: TeacherCard | null =
    suggested === GENERAL
      ? null
      : (teachers.find((card) => card.slug === suggested) ?? null);
  const card: Pick<TeacherCard, 'name' | 'icon' | 'tone'> = teachers.find(
    (one) => one.slug === teacher,
  ) ?? { name: 'General AI', icon: 'sparkle', tone: 'rose' };
  const controllerRef = useRef<AbortController | null>(null);
  const followupRef = useRef<HTMLTextAreaElement>(null);
  const lessonRef = useRef<HTMLElement>(null);
  // The question being answered now.
  const pendingRef = useRef<HTMLDivElement>(null);

  /**
   * Call before a question with no answer leaves the page. If the keyboard
   * focus is on its "Show all" button, the focus goes to `next`, not away.
   */
  function moveFocusTo(next: HTMLElement | null): void {
    if (pendingRef.current?.contains(document.activeElement)) {
      next?.focus();
    }
  }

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
          } else if (event.type === 'done' && event.teacherChanged === true) {
            // Another tab switched the teacher while this streamed: the
            // server did not keep the answer, and this page is out of date.
            if (event.usage) {
              setUsage(event.usage);
            }
            // The question box goes away too: to the lesson.
            moveFocusTo(lessonRef.current);
            setStale(true);
            setTeacherNote(STALE_NOTE);
            setPhase('done');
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
            // Clear the box only if it still holds the question sent. A
            // one-tap follow-up ("Quiz me"), or text typed while the answer
            // streamed, stays.
            if (body.kind === 'followup') {
              setQuestion((current) =>
                current === body.question ? '' : current,
              );
            }
            setPhase('done');
          } else if (event.code === 'cap_reached') {
            // The server sends the usage with a cap refusal. Without it,
            // keep what is known and show no requests left.
            const known = event.usage ?? (usage && { ...usage, remaining: 0 });
            if (known) {
              setUsage(known);
            }
            // The dialog gives the focus back to it when it closes.
            moveFocusTo(followupRef.current);
            setCapOpen(true);
            setPhase('idle');
          } else if (event.code === 'lesson_full') {
            moveFocusTo(lessonRef.current);
            setFull(true);
            setPhase('idle');
          } else if (event.code === 'teacher_changed') {
            // Another tab switched the teacher: the server refused this
            // question before any cost, and this page is out of date.
            moveFocusTo(lessonRef.current);
            setStale(true);
            setTeacherNote(STALE_NOTE);
            setPhase('idle');
          } else if (event.code === 'lesson_written') {
            // Another tab wrote it: the saved lesson shows after a reload.
            window.location.reload();
          } else {
            moveFocusTo(followupRef.current);
            setError(event.message);
            setPhase('error');
          }
        },
        controller.signal,
      );
    } catch {
      if (!controller.signal.aborted) {
        moveFocusTo(followupRef.current);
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
      void run({ kind: 'lesson', slug, teacher: initialTeacher });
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
    // Enter calls requestSubmit(), which ignores the disabled Send button.
    // A second request now would cancel the answer still coming in, and
    // that answer is already paid for. A switch in flight deletes the lesson,
    // and a question sent now would be lost with it.
    if (phase === 'streaming' || switching) {
      return;
    }
    // One teacher a session: answered here, with no AI request.
    if (asksForAnotherTeacher(question)) {
      setTeacherNote(canSwitch ? SWITCH_ONCE_NOTE : FIXED_TEACHER_NOTE);
      return;
    }
    setTeacherNote(null);
    void run({ kind: 'followup', slug, question, teacher });
  }

  /**
   * General AI's one switch, before the first follow-up. The server removes
   * the lesson, so the new teacher writes it again.
   */
  async function switchTeacher(next: Teacher): Promise<void> {
    setSwitching(true);
    setTeacherNote(null);
    setError(null);
    const response = await fetch(`/api/sessions/${slug}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ teacher: next }),
    }).catch(() => null);
    setSwitching(false);
    if (response?.ok) {
      // The switch box and the question box go away while the new lesson
      // is written: keep keyboard focus on the page, at the lesson.
      lessonRef.current?.focus();
      setTeacher(next);
      setTurns([]);
      setOutcome(null);
      // `next`, not `teacher`: this render's `teacher` is still the old one.
      void run({ kind: 'lesson', slug, teacher: next });
    } else if (response?.status === 409) {
      const payload = (await response.json().catch(() => null)) as {
        code?: string;
      } | null;
      if (payload?.code === 'switch_unavailable') {
        setTeacherNote(SWITCH_UNAVAILABLE_NOTE);
      } else if (payload?.code === 'teacher_locked') {
        // Another tab already switched: the server has a new teacher and
        // removed this lesson. What this page shows is out of date, so it
        // offers no switch and no question until a reload.
        setStale(true);
        setTeacherNote(STALE_NOTE);
      } else {
        // Any other refusal (such as teacher_not_suggested): nothing changed
        // elsewhere, so the lesson and the questions stay.
        setError(
          'Could not switch the teacher. Reload the page and try again.',
        );
      }
    } else {
      setError('Could not switch the teacher. Try again.');
    }
  }

  const busy = phase === 'streaming';
  const streamingLesson = busy && pending?.kind === 'lesson';
  // The follow-up being answered now.
  const asking = busy && pending?.kind === 'followup' ? pending.question : null;
  const lessonIndex = lastLessonIndex(turns);
  const lesson = turns[lessonIndex];
  const followups = lessonIndex === -1 ? [] : turns.slice(lessonIndex + 1);
  const chat = asking === null ? followups : [...followups, null];
  // A lesson from demo mode, or one cut short, can be written again. Only
  // a whole lesson takes follow-up questions.
  const canRewrite =
    lesson !== undefined && (lesson.fallback || lesson.truncated === true);
  const canAsk =
    !stale && lesson !== undefined && !canRewrite && !lesson.refused;
  // The lesson itself is one of the questions. The server counts the same
  // turns and refuses past the limit. An admin has a higher limit.
  // The server page says who the reader is, so the limit is right before
  // /api/usage answers, and if it never does.
  const questionLimit = lessonQuestionLimit(isAdmin || usage?.kind === 'admin');
  const questionsLeft = full
    ? 0
    : Math.max(0, questionLimit - 1 - followups.length);
  const lastWasLesson = pending?.kind === 'lesson';

  const canNudge = canAsk && questionsLeft > 0 && !busy && !switching;
  // General AI may switch to the suggested teacher once: after the lesson,
  // and before the first follow-up. Any other teacher is fixed from the start.
  // The switch removes this lesson, so it is offered only while a new one
  // can be written: a request and allowance left, and the AI on. The
  // server checks the same.
  const aiAvailable =
    !budgetReached && usage?.remaining !== 0 && usage?.budgetRemainingUsd !== 0;
  const canSwitch =
    switchTo !== null &&
    teacher === GENERAL &&
    canAsk &&
    followups.length === 0 &&
    aiAvailable &&
    !busy;
  const locked = teacher !== GENERAL || followups.length > 0;

  return (
    <main className='mx-auto max-w-[850px] pt-[35px] pb-[50px] font-ui text-base text-night max-[700px]:pt-[23px]'>
      <div className='mb-[25px] flex items-center justify-between gap-4 max-[700px]:gap-2'>
        <Speaker teacher={card} />
        <div className='flex items-center gap-2'>
          {favorite !== undefined && (
            <SaveSessionButton
              slug={slug}
              favorite={favorite}
              className='max-[700px]:px-2.5 max-[700px]:text-sm'
            />
          )}
          <Link
            href='/learn'
            className={`${SECONDARY} min-h-10! max-[700px]:px-2.5 max-[700px]:text-sm`}
          >
            <Icon name='plus' size={17} className='max-[390px]:hidden' />
            New lesson
          </Link>
        </div>
      </div>
      <h1
        className={`font-display font-bold whitespace-pre-wrap [overflow-wrap:anywhere] ${
          subject.length > LONG_SUBJECT_CHARS
            ? 'text-xl leading-[1.4] tracking-[-0.02em]'
            : 'text-[clamp(2rem,4vw,3rem)] leading-[1.15] tracking-[-0.04em]'
        }`}
      >
        <LongText text={subject} what='the subject' />
      </h1>
      <div className='mt-2 mb-4 text-[0.9375rem] text-dim'>
        <p>Lesson</p>
        {notice}
        {locked && (
          <p className='mt-1 flex items-start gap-2 text-sm'>
            <Icon name='lock' size={16} className='mt-0.5' />
            <span>
              Your teacher is fixed for this session. For another subject,{' '}
              <Link
                href='/learn'
                className='font-semibold text-[#ab0056] underline underline-offset-[3px]'
              >
                start a new session
              </Link>
              .
            </span>
          </p>
        )}
      </div>

      {demoMode && (
        <p className={NOTE_BOX}>
          <Icon name='info' size={19} className='mt-0.5' />
          <span>
            <strong className='text-night'>Demo mode: the AI is off.</strong>{' '}
            The lesson and the answers here are placeholders. With the AI on,
            you get a real lesson.
          </span>
        </p>
      )}

      {budgetReached && (
        <p className={NOTE_BOX}>
          <Icon name='info' size={19} className='mt-0.5' />
          <span>
            <strong className='text-night'>Demo mode for today.</strong> The
            site has used its AI budget for today. The AI is back tomorrow
            (UTC).
          </span>
        </p>
      )}

      <section
        ref={lessonRef}
        tabIndex={-1}
        aria-label='Lesson'
        aria-live='polite'
        className='pt-0.5 leading-[1.7]'
      >
        <div className='mt-3 mb-[26px] [overflow-wrap:anywhere]'>
          <Speaker teacher={card} />
          <div className='mt-[9px]'>
            {streamingLesson ? (
              text === '' ? (
                <p className='text-dim'>Writing the lesson…</p>
              ) : (
                <LessonText text={text} />
              )
            ) : (
              lesson && (
                <>
                  {lesson.fallback && !lesson.refused && (
                    <p className={FLAG}>
                      Demo mode wrote this: the AI was not available.
                    </p>
                  )}
                  {lesson.refused ? (
                    <p>
                      The AI declined to teach this subject. Try another one.
                    </p>
                  ) : (
                    <LessonText text={lesson.answer} />
                  )}
                  {lesson.truncated && !lesson.fallback && (
                    <p className={`${FLAG} mt-4`}>This lesson was cut short.</p>
                  )}
                  {canRewrite && (
                    <button
                      type='button'
                      disabled={busy}
                      onClick={() =>
                        void run({ kind: 'lesson', slug, teacher })
                      }
                      className={`${SECONDARY} mt-5`}
                    >
                      Write the lesson again
                    </button>
                  )}
                </>
              )
            )}
            {!lesson && !busy && lastWasLesson && !stale && (
              // The first request failed (error, cap, cut-off stream): there
              // is no lesson to show, so offer to ask again.
              <button
                type='button'
                onClick={() => void run({ kind: 'lesson', slug, teacher })}
                className={SECONDARY}
              >
                Try again
              </button>
            )}
            {outcome && lastWasLesson && phase === 'done' && (
              <p className={OUTCOME}>{outcomeLine(outcome, 'Written')}</p>
            )}
          </div>
        </div>

        {chat.map((turn, index) => (
          // Turns only grow at the end. The question being answered (null) has
          // the place its saved turn gets, so a long one that the reader
          // opened stays open, with its focus, when the answer is done.
          // eslint-disable-next-line react/no-array-index-key
          <div key={index} ref={turn ? undefined : pendingRef}>
            <p className={MINE}>
              <LongText
                text={(turn ? turn.question : asking) ?? ''}
                what={`question ${index + 1}`}
              />
            </p>
            <div className='mt-3 mb-[26px] [overflow-wrap:anywhere]'>
              <Speaker teacher={card} />
              <div className='mt-[9px]'>
                {turn ? (
                  <FollowupAnswer turn={turn} />
                ) : text === '' ? (
                  <p className='text-dim'>Thinking…</p>
                ) : (
                  <LessonText text={text} />
                )}
              </div>
            </div>
          </div>
        ))}
        {outcome && !lastWasLesson && phase === 'done' && (
          <p className={OUTCOME}>{outcomeLine(outcome, 'Answered')}</p>
        )}
      </section>

      {error && (
        <p
          role='alert'
          className='my-4 text-[0.9375rem] font-semibold text-danger'
        >
          {error}
        </p>
      )}

      {canSwitch && switchTo && (
        <div className='my-4 rounded-xl bg-[#fff6fa] px-4 py-3 text-sm text-[#523b47]'>
          {/* Saved when the lesson was made: the AI chose this teacher. In
              demo mode the demo router chose, and the page says no AI. */}
          {suggestedTeacher !== undefined && !demoMode && (
            <AiSuggestionBadge className='mb-2' />
          )}
          <p>
            The <strong>{switchTo.name}</strong> teacher fits this subject. You
            can switch once, before your first question. The new teacher writes
            the lesson again.
          </p>
          <div className='mt-2'>
            <button
              type='button'
              disabled={switching}
              onClick={() => void switchTeacher(switchTo.slug)}
              className={`${SECONDARY} min-h-10!`}
            >
              {switching
                ? 'Switching…'
                : `Switch to the ${switchTo.name} teacher`}
            </button>
          </div>
        </div>
      )}

      {teacherNote && (
        <p role='status' className={NOTE_BOX}>
          <Icon name='lock' size={19} className='mt-0.5' />
          <span>
            {teacherNote}{' '}
            {teacherNote === FIXED_TEACHER_NOTE && (
              <Link
                href='/learn'
                className='font-semibold text-[#ab0056] underline underline-offset-[3px]'
              >
                Start a new session
              </Link>
            )}
            {teacherNote === STALE_NOTE && (
              <button
                type='button'
                onClick={() => window.location.reload()}
                className='cursor-pointer font-semibold text-[#ab0056] underline underline-offset-[3px]'
              >
                Reload the page
              </button>
            )}
          </span>
        </p>
      )}

      {canAsk && questionsLeft === 0 && (
        <p className={NOTE_BOX}>
          <Icon name='info' size={19} className='mt-0.5' />
          <span>
            This lesson has had all {questionLimit} of its questions.{' '}
            <Link
              href='/learn'
              className='font-semibold text-[#ab0056] underline underline-offset-[3px]'
            >
              Start a new lesson
            </Link>{' '}
            to keep learning.
          </span>
        </p>
      )}

      {canNudge && (
        <div className='mt-[18px] flex flex-wrap gap-2'>
          {NUDGES.map((nudge) => (
            <button
              key={nudge.label}
              type='button'
              onClick={() => {
                // The nudges hide while the answer comes in: keep keyboard
                // focus on the page by moving it to the question box.
                followupRef.current?.focus();
                void run({
                  kind: 'followup',
                  slug,
                  question: nudge.question,
                  teacher,
                });
              }}
              className='min-h-[33px] cursor-pointer rounded-[20px] border border-line px-[13px] py-[7px] text-sm font-medium text-[#46454f] hover:border-[#eda3c9] hover:bg-[#fff6fb] hover:text-[#ad0058]'
            >
              {nudge.label}
            </button>
          ))}
        </div>
      )}

      {canAsk && questionsLeft > 0 && (
        <form onSubmit={handleAsk} className='mt-[19px] mb-3'>
          <div className='flex items-end gap-3'>
            <label htmlFor='followup' className='sr-only'>
              Ask a follow-up question
            </label>
            <textarea
              ref={followupRef}
              id='followup'
              aria-describedby='followup-count'
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              onKeyDown={(event) => {
                // Enter sends; Shift+Enter starts a new line.
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }
              }}
              minLength={3}
              maxLength={maxFollowup}
              required
              rows={1}
              placeholder='Ask a follow-up question…'
              className='block field-sizing-content max-h-[300px] min-h-[52px] w-full resize-y rounded-xl border border-[#d6d5db] bg-white px-4 py-[13px] text-base leading-[1.55] placeholder:text-[#71717c] focus:border-rose focus:shadow-[0_0_0_3px_#dc006e12] focus:outline-none'
            />
            <button
              type='submit'
              disabled={busy || switching}
              className={`${PRIMARY} min-h-[52px]! px-[27px]! max-[700px]:px-[15px]`}
            >
              Send
            </button>
          </div>
          <p
            id='followup-count'
            className={`mt-1.5 text-sm tabular-nums ${
              followupLeft <= 50 ? 'font-semibold text-[#992b33]' : 'text-dim'
            }`}
          >
            {followupLeft.toLocaleString('en-US')}{' '}
            {followupLeft === 1 ? 'character' : 'characters'} left
          </p>
        </form>
      )}

      <div className='space-y-1 text-sm text-dim'>
        {canAsk && questionsLeft > 0 && (
          <p>
            {`${questionsLeft} of ${questionLimit} questions left for this lesson.`}{' '}
            Ask for a quiz any time, such as &ldquo;Quiz me with 5
            questions.&rdquo;{' '}
            {fromFile
              ? 'The AI teaches from your file and what it knows. Check important facts against your file.'
              : 'The AI teaches from what it knows. It has no sources to check, so check important facts elsewhere.'}
          </p>
        )}
        {usage && usageLine(usage) && <p>{usageLine(usage)}</p>}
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
    </main>
  );
}
