import { desc, eq, inArray } from 'drizzle-orm';

import type { RouteAnswer, TeacherSpec } from '@/lib/ai/types';
import type { Db } from '@/lib/db/client';
import { teacherRequests, users } from '@/lib/db/schema';

/*
 * Reads of teacher requests, for the pages. Kept apart from requests.ts,
 * which calls the AI: a page that only lists requests does not load the
 * AI client.
 */

type RequestRow = typeof teacherRequests.$inferSelect;
export type TeacherRequestStatus = RequestRow['status'];

/**
 * A review or build with no news for this long is treated as stuck: a
 * restart or a deploy can stop the work that runs after the response. A
 * build takes a few minutes at most.
 */
export const STUCK_AFTER_MS = 15 * 60 * 1000;

/** True when a request in 'reviewing' or 'building' has stopped moving. */
export function isStuck(
  status: TeacherRequestStatus,
  updatedAt: Date,
  now: number = Date.now(),
): boolean {
  return (
    (status === 'reviewing' || status === 'building') &&
    now - updatedAt.getTime() > STUCK_AFTER_MS
  );
}

/** What the request row keeps of the review. */
export interface ReviewRecord {
  decision: 'existing' | 'new' | 'decline' | 'unclear';
  /** The teacher that fits ('existing'). */
  existing?: string;
  spec?: TeacherSpec;
  needsApproval: boolean;
  /** Why an admin must approve it. */
  reason?: string;
  /** The router's first look, when it ran. */
  route?: RouteAnswer;
}

/** A request as the admin page shows it. */
export interface TeacherRequestRecord {
  id: string;
  type: string;
  details: string;
  status: TeacherRequestStatus;
  review: ReviewRecord | null;
  teacherSlug: string | null;
  error: string | null;
  /** Who asked. Null: the account was deleted. */
  requester: { username: string | null; email: string } | null;
  decidedByKind: 'ai' | 'admin' | null;
  decidedByName: string | null;
  decidedAt: Date | null;
  costUsd: number;
  createdAt: Date;
  updatedAt: Date;
  /** Reviewing or building, with no news for a long time. */
  stuck: boolean;
}

/** The newest requests first, for the admin page. */
export async function listTeacherRequests(
  db: Db,
): Promise<TeacherRequestRecord[]> {
  const requester = users;
  const rows = await db
    .select({
      request: teacherRequests,
      username: requester.username,
      email: requester.email,
    })
    .from(teacherRequests)
    .leftJoin(requester, eq(requester.id, teacherRequests.userId))
    .orderBy(desc(teacherRequests.createdAt))
    .limit(200);
  const deciders = new Map<string, string | null>();
  const ids = [
    ...new Set(
      rows.flatMap(({ request }) =>
        request.decidedBy ? [request.decidedBy] : [],
      ),
    ),
  ];
  if (ids.length > 0) {
    const admins = await db
      .select({ id: users.id, username: users.username })
      .from(users)
      .where(inArray(users.id, ids));
    for (const admin of admins) {
      deciders.set(admin.id, admin.username);
    }
  }
  return rows.map(({ request, username, email }) => ({
    id: request.id,
    type: request.type,
    details: request.details,
    status: request.status,
    review: (request.review as ReviewRecord | null) ?? null,
    teacherSlug: request.teacherSlug,
    error: request.error,
    requester: email === null ? null : { username, email },
    decidedByKind: request.decidedByKind,
    decidedByName: request.decidedBy
      ? (deciders.get(request.decidedBy) ?? null)
      : null,
    decidedAt: request.decidedAt,
    costUsd: request.costMicroUsd / 1_000_000,
    createdAt: request.createdAt,
    updatedAt: request.updatedAt,
    stuck: isStuck(request.status, request.updatedAt),
  }));
}

/** A learner's own newest requests, for /learn. */
export async function listMyTeacherRequests(
  db: Db,
  userId: string,
): Promise<
  Pick<RequestRow, 'id' | 'type' | 'status' | 'teacherSlug' | 'createdAt'>[]
> {
  return db
    .select({
      id: teacherRequests.id,
      type: teacherRequests.type,
      status: teacherRequests.status,
      teacherSlug: teacherRequests.teacherSlug,
      createdAt: teacherRequests.createdAt,
    })
    .from(teacherRequests)
    .where(eq(teacherRequests.userId, userId))
    .orderBy(desc(teacherRequests.createdAt))
    .limit(5);
}
