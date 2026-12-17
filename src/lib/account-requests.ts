import { and, eq, gt } from 'drizzle-orm';

import { env } from '@/env';
import { cleanupIfDue } from '@/lib/cleanup';
import type { Db } from '@/lib/db/client';
import { accountRequests } from '@/lib/db/schema';
import { sendEmail } from '@/lib/email';
import { logEvent } from '@/lib/events';

const DAY_MS = 24 * 60 * 60 * 1000;

export type RequestKind = 'seat' | 'reset';

/** The answer for an accepted request, new or a repeat. */
export const ACCEPTED: Record<RequestKind, { message: string }> = {
  seat: {
    message:
      'Request sent. If the admin approves it, you get your username and a temporary password.',
  },
  reset: {
    message:
      'Request sent. If the admin approves it, you get a new temporary password.',
  },
};

/**
 * Stores a seat or reset request and emails the admins. One request per
 * email and kind per day; a repeat is logged and dropped.
 */
export async function storeRequest(
  db: Db,
  email: string,
  kind: RequestKind,
  ipHash: string,
): Promise<void> {
  const [recent] = await db
    .select({ id: accountRequests.id })
    .from(accountRequests)
    .where(
      and(
        eq(accountRequests.email, email),
        eq(accountRequests.kind, kind),
        gt(accountRequests.createdAt, new Date(Date.now() - DAY_MS)),
      ),
    )
    .limit(1);
  if (recent) {
    await logEvent(db, {
      type: 'account.request',
      status: 'duplicate',
      detail: { kind },
    });
    return;
  }

  const [created] = await db
    .insert(accountRequests)
    .values({ email, kind, ipHash })
    .returning({ id: accountRequests.id });
  await logEvent(db, {
    type: 'account.request',
    status: 'ok',
    detail: { requestId: created?.id, kind },
  });

  const adminUrl = new URL(
    '/admin/requests',
    env.NEXT_PUBLIC_APP_URL,
  ).toString();
  await Promise.all(
    env.ADMIN_EMAILS.map((admin) =>
      sendEmail({
        to: admin,
        subject:
          kind === 'reset' ? 'New password reset request' : 'New seat request',
        // The requester's address goes in the body as plain text only.
        text: `${
          kind === 'reset'
            ? 'Someone asked for a new password for'
            : 'Someone asked for an account'
        }: ${email}\n\nApprove or deny it at ${adminUrl}`,
      }),
    ),
  );
  await cleanupIfDue(db).catch(() => false);
}
