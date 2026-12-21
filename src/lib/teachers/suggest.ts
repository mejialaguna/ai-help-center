import { env } from '@/env';
import { maxTokensFor } from '@/lib/ai/anthropic-provider';
import { budgetCostUsd, reserveCostUsd } from '@/lib/ai/cost';
import { routeRequestBody } from '@/lib/ai/jev-provider';
import { runAi } from '@/lib/ai/run';
import { GENERAL, suggestTeacher } from '@/lib/ai/teachers';
import type { Teacher, TeacherCard } from '@/lib/ai/teachers';
import { NO_TEACHER } from '@/lib/ai/types';
import type { RouteAnswer, TeacherRouteTask } from '@/lib/ai/types';
import { budgetReached, chargePerson, holdPersonSpend } from '@/lib/caps';
import type { Db } from '@/lib/db/client';
import type { Identity } from '@/lib/identity';
import { addSpend, utcDay } from '@/lib/usage';

import { ROUTE_THRESHOLDS, routeProvider, routeSchema } from './requests';

/*
 * The teacher suggestion under "What would you like to learn?" on /learn,
 * before the lesson starts. Jev reads the subject and picks the teacher that
 * fits; the keyword rules answer when there is no router, the site's budget
 * is spent, or Jev fails or is not sure. Only the start of a lesson: in a
 * lesson, everything works as before.
 */

export interface Suggestion {
  /** The teacher that fits the subject, or GENERAL when none does. */
  teacher: Teacher;
  /** Who chose: Jev, the demo router, or the keyword rules. */
  by: 'jev' | 'mock' | 'keywords';
}

/** What the code does with Jev's answer. Null: not sure, ask the keywords. */
function pick(
  answer: RouteAnswer,
  subjectTeachers: TeacherCard[],
): Teacher | null {
  const t = ROUTE_THRESHOLDS;
  if (answer.teacherProbability < t.teacher) {
    return null;
  }
  const card = subjectTeachers.find(
    (teacher) => teacher.slug === answer.teacher,
  );
  if (card && answer.fits >= t.fits) {
    return card.slug;
  }
  // Sure that no teacher fits: suggest none, even if a keyword matched.
  if (answer.teacher === NO_TEACHER && answer.fits <= 1 - t.fits) {
    return GENERAL;
  }
  return null;
}

export interface SuggestOptions {
  /** Who asks: the call is held against their own dollar allowance. */
  identity: Identity;
  /** Ends the router call when the learner types on or leaves the page. */
  signal?: AbortSignal;
}

export async function suggestTeacherFor(
  db: Db,
  subject: string,
  teachers: TeacherCard[],
  { identity, signal }: SuggestOptions,
): Promise<Suggestion> {
  const byKeywords: Suggestion = {
    teacher: suggestTeacher(subject, teachers),
    by: 'keywords',
  };
  const router = routeProvider();
  const subjectTeachers = teachers.filter((t) => t.slug !== GENERAL);
  if (!router || subjectTeachers.length === 0 || signal?.aborted) {
    return byKeywords;
  }
  const day = utcDay();
  // Paid as lessons are: from the learner's own dollar allowance (with no
  // lesson counted) and from the site's AI budget. Past either, keywords.
  if (await budgetReached(db, day)) {
    return byKeywords;
  }
  const task: TeacherRouteTask = {
    kind: 'teacher_route',
    request: { type: subject, details: '' },
    teachers: subjectTeachers.map(({ slug, name, focus, keywords }) => ({
      slug,
      name,
      focus,
      keywords,
    })),
  };
  const model = env.AI_TEACHER_ROUTE_MODEL;
  // The most it can cost is held first, then set to the real cost, in whole
  // micro-dollars. A call that fails keeps the hold: the API may bill it.
  const held = Math.round(
    reserveCostUsd(
      JSON.stringify(routeRequestBody(task, model)).length,
      maxTokensFor(task),
      model,
    ) * 1_000_000,
  );
  const person = await holdPersonSpend(db, identity, day, held / 1_000_000);
  if (!person.allowed) {
    return byKeywords;
  }
  await addSpend(db, day, held / 1_000_000);
  let text: string;
  try {
    const outcome = await runAi(task, {
      provider: router,
      model,
      useCache: false,
      ...(signal ? { signal } : {}),
    });
    const change =
      Math.round(budgetCostUsd(outcome.usage, outcome.model) * 1_000_000) -
      held;
    await addSpend(db, day, change / 1_000_000);
    if (person.heldUsd > 0) {
      await chargePerson(db, identity, day, change / 1_000_000);
    }
    text = outcome.text;
  } catch (error) {
    // eslint-disable-next-line no-console -- server log for a failed suggestion
    console.error('Teacher suggestion failed; the keywords answer', error);
    return byKeywords;
  }
  let answer: RouteAnswer;
  try {
    const parsed = routeSchema.safeParse(JSON.parse(text));
    if (!parsed.success) {
      return byKeywords;
    }
    answer = parsed.data;
  } catch {
    return byKeywords;
  }
  const picked = pick(answer, subjectTeachers);
  const suggestion: Suggestion =
    picked === null
      ? byKeywords
      : { teacher: picked, by: router.name === 'jev' ? 'jev' : 'mock' };
  // Numbers and slugs only: the learner's words never go in the log.
  // eslint-disable-next-line no-console -- server log of the suggestion
  console.info('Teacher suggestion', {
    router: router.name,
    model: router.name === 'mock' ? 'mock' : model,
    teacher: suggestion.teacher,
    by: suggestion.by,
    answer,
  });
  return suggestion;
}
