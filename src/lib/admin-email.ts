import { env } from '@/env';
import type { Db } from '@/lib/db/client';
import { sendEmail } from '@/lib/email';
import { logEvent } from '@/lib/events';
import { increment, utcDay } from '@/lib/usage';

/*
 * Every notice to the admins (a seat or password request, a teacher request
 * to approve) goes through here. Many accounts could otherwise fill the
 * admins' inboxes, so the site sends at most ADMIN_EMAILS_PER_DAY notices a
 * UTC day. Past that, the request still waits on /admin/requests; only the
 * email is skipped.
 */

export interface AdminNotice {
  /** Fixed text: never a user's words in a header. */
  subject: string;
  text: string;
}

/** Sends one notice to every admin. False: the day's cap was reached. */
export async function emailAdmins(
  db: Db,
  notice: AdminNotice,
): Promise<boolean> {
  if (env.ADMIN_EMAILS.length === 0) {
    return true;
  }
  // Counted first, in one statement, so two notices at once cannot pass.
  const sent = await increment(db, 'admin-emails', utcDay());
  if (sent > env.ADMIN_EMAILS_PER_DAY) {
    await logEvent(db, {
      type: 'admin.email',
      status: 'cap_reached',
      detail: { subject: notice.subject },
    });
    return false;
  }
  await Promise.all(
    env.ADMIN_EMAILS.map((admin) =>
      sendEmail({ to: admin, subject: notice.subject, text: notice.text }),
    ),
  );
  return true;
}
