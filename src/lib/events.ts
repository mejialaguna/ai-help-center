import { gte, sql } from 'drizzle-orm';

import type { Db } from '@/lib/db/client';
import { events } from '@/lib/db/schema';

export type EventType =
  | 'ai.request'
  | 'session.create'
  | 'session.rename'
  | 'session.favorite'
  | 'session.teacher'
  | 'session.delete'
  | 'account.request'
  | 'auth.signin'
  | 'auth.signout'
  | 'auth.password'
  | 'admin.decision'
  | 'admin.reset'
  | 'admin.user'
  | 'admin.teacher'
  | 'admin.email'
  | 'teacher.request'
  | 'teacher.build';

export type EventStatus =
  | 'ok'
  | 'failed'
  | 'invalid'
  | 'cap_reached'
  | 'rate_limited'
  | 'budget_demo'
  | 'blocked_bot'
  | 'blocked_origin'
  | 'duplicate'
  | 'account_exists'
  | 'no_account'
  | 'deactivated'
  | 'expired'
  | 'forbidden';

export interface EventInput {
  type: EventType;
  status: EventStatus;
  /** `visitor:<id>` or `user:<id>`. Never an email or a raw IP. */
  actor?: string;
  detail?: Record<string, unknown>;
}

/**
 * Records what happened. A failure to log never fails the request that is
 * being logged: it goes to the server log instead.
 */
export async function logEvent(
  db: Db | null,
  input: EventInput,
): Promise<void> {
  if (!db) {
    return;
  }
  try {
    await db.insert(events).values(input);
  } catch (error) {
    // eslint-disable-next-line no-console -- the event log itself failed
    console.error('Could not log event', input.type, input.status, error);
  }
}

export interface EventCount {
  type: string;
  status: string;
  count: number;
}

export async function countEvents(db: Db, since: Date): Promise<EventCount[]> {
  const rows = await db
    .select({
      type: events.type,
      status: events.status,
      count: sql<number>`count(*)::int`,
    })
    .from(events)
    .where(gte(events.at, since))
    .groupBy(events.type, events.status)
    .orderBy(events.type, events.status);
  return rows;
}
