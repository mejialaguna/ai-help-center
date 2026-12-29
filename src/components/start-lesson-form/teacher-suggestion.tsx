'use client';

import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { AiSuggestionBadge } from '@/components/ai-suggestion-badge';
import { GENERAL, suggestTeacher } from '@/lib/ai/teachers';
import type { Teacher, TeacherCard } from '@/lib/ai/teachers';
import { MAX_SUBJECT_CHARS } from '@/lib/sources/limits';

/** A suggested teacher, and whether the AI chose it (not the keywords). */
interface SuggestedPick {
  subject: string;
  teacher: Teacher;
  ai: boolean;
}

/** How long the learner stops typing before the server is asked. */
export const SUGGEST_DEBOUNCE_MS = 600;

/**
 * Names the subject teacher that fits what the learner typed, when it is
 * not the teacher picked: under General AI, or under a subject teacher when
 * the subject belongs to another one. The keyword rules answer at once;
 * once the learner stops typing, the server (Jev) answers, and its answer
 * wins. The learner chooses: nothing changes until they click. The live
 * region is always there, so a screen reader hears the suggestion, and
 * after a click it says which teacher is now picked. The parent moves
 * focus: the button goes away when it is used.
 */
export function TeacherSuggestion({
  teachers,
  subject,
  teacher,
  onUse,
}: {
  /** The teachers a learner can pick. */
  teachers: TeacherCard[];
  subject: string;
  teacher: Teacher;
  onUse: (teacher: Teacher) => void;
}): ReactNode {
  // What the server reads: no spaces around it, and only the start of a long
  // subject. A keystroke that does not change this asks nothing new.
  const asked = subject.trim().slice(0, MAX_SUBJECT_CHARS);
  // The server's answer, for the subject it was given.
  const [checked, setChecked] = useState<SuggestedPick | null>(null);
  useEffect(() => {
    if (asked.length < 2) {
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const response = await fetch('/api/teacher-suggestion', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ subject: asked }),
            signal: controller.signal,
          });
          if (!response.ok) {
            return;
          }
          const body = (await response.json()) as {
            teacher?: unknown;
            ai?: unknown;
          };
          const slug = body.teacher;
          if (
            typeof slug === 'string' &&
            (slug === GENERAL || teachers.some((card) => card.slug === slug))
          ) {
            setChecked({
              subject: asked,
              teacher: slug,
              ai: body.ai === true,
            });
          }
        } catch {
          // Cancelled, offline, or a bad answer: the keywords stay.
        }
      })();
    }, SUGGEST_DEBOUNCE_MS);
    // A changed subject, or leaving the page, cancels the wait and the call.
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [asked, teachers]);
  // The suggestion on the button while it has keyboard focus. A late answer
  // from the server must not remove the button, or change its teacher,
  // under the learner's focus: it applies once focus leaves.
  const [held, setHeld] = useState<SuggestedPick | null>(null);
  const latest: SuggestedPick =
    checked?.subject === asked
      ? checked
      : {
          subject: asked,
          teacher: suggestTeacher(subject, teachers),
          ai: false,
        };
  const current = held?.subject === asked ? held : latest;
  const suggested = current.teacher;
  const show = suggested !== GENERAL && suggested !== teacher;
  const nameOf = (slug: Teacher): string =>
    teachers.find((card) => card.slug === slug)?.name ?? slug;
  // The teacher picked with the button, while it is still the one picked.
  const [used, setUsed] = useState<Teacher | null>(null);
  return (
    <div aria-live='polite'>
      {used !== null && used === teacher && (
        <p className='sr-only'>The {nameOf(used)} teacher is picked.</p>
      )}
      {show && (
        <p
          // A new line when the AI's answer arrives, even for the same
          // teacher: the live region then reads it whole ('AI suggestion.
          // The Science teacher fits…'), not the badge alone. While the
          // button has focus, `current` is held, so the key does not change
          // under it.
          key={current.ai ? 'ai' : 'keywords'}
          className='mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl bg-[#fff6fa] px-4 py-3 text-sm text-[#523b47]'
        >
          {current.ai && <AiSuggestionBadge />}
          <span>
            The <strong>{nameOf(suggested)}</strong> teacher fits this subject.
          </span>
          <button
            type='button'
            onFocus={() => {
              setHeld(current);
            }}
            onBlur={() => {
              setHeld(null);
            }}
            onClick={() => {
              setHeld(null);
              setUsed(suggested);
              onUse(suggested);
            }}
            className='cursor-pointer font-semibold text-[#a60053] underline underline-offset-[3px]'
          >
            Use the {nameOf(suggested)} teacher
          </button>
        </p>
      )}
    </div>
  );
}
