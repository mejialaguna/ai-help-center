import { and, eq, gt } from 'drizzle-orm';
import { z } from 'zod';

import { env } from '@/env';
import { afterResponse } from '@/lib/after-response';
import { findUserByEmail } from '@/lib/auth';
import { cleanupIfDue } from '@/lib/cleanup';
import { clientKey } from '@/lib/client-key';
import { getDb } from '@/lib/db/client';
import type { Db } from '@/lib/db/client';
import { accountRequests } from '@/lib/db/schema';
import { sendEmail } from '@/lib/email';
import { logEvent } from '@/lib/events';
import { hashIp } from '@/lib/security/ip';
import { isSameOrigin } from '@/lib/security/origin';
import { verifyTurnstile } from '@/lib/security/turnstile';
import { increment, utcDay } from '@/lib/usage';
import { emailSchema } from '@/lib/validation';

const bodySchema = z.object({
  email: emailSchema,
  // The honeypot: a field people never see, so only a bot fills it in.
  website: z.string().max(200).optional(),
  turnstileToken: z.string().max(2048).optional(),
});

const MAX_BODY_BYTES = 8 * 1024;
const REQUESTS_PER_IP_PER_DAY = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The same answer for every accepted request, new or not, user or not. */
const ACCEPTED = {
  message:
    'Request sent. If the admin approves it, you get a sign-in link by email.',
};

async function storeRequest(
  db: Db,
  email: string,
  ipHash: string,
): Promise<void> {
  const [recent] = await db
    .select({ id: accountRequests.id })
    .from(accountRequests)
    .where(
      and(
        eq(accountRequests.email, email),
        gt(accountRequests.createdAt, new Date(Date.now() - DAY_MS)),
      ),
    )
    .limit(1);
  if (recent || (await findUserByEmail(db, email))) {
    await logEvent(db, { type: 'account.request', status: 'duplicate' });
    return;
  }

  const [created] = await db
    .insert(accountRequests)
    .values({ email, ipHash })
    .returning({ id: accountRequests.id });
  await logEvent(db, {
    type: 'account.request',
    status: 'ok',
    detail: { requestId: created?.id },
  });

  const adminUrl = new URL(
    '/admin/requests',
    env.NEXT_PUBLIC_APP_URL,
  ).toString();
  await Promise.all(
    env.ADMIN_EMAILS.map((admin) =>
      sendEmail({
        to: admin,
        subject: 'New account request',
        // The requester's address goes in the body as plain text only.
        text: `Someone asked for an account: ${email}\n\nApprove or deny it at ${adminUrl}`,
      }),
    ),
  );
  await cleanupIfDue(db).catch(() => false);
}

export async function POST(request: Request): Promise<Response> {
  if (!isSameOrigin(request)) {
    return Response.json({ error: 'Request refused.' }, { status: 403 });
  }
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) {
    return Response.json({ error: 'Request too large.' }, { status: 413 });
  }

  let db;
  try {
    db = await getDb();
  } catch (error) {
    // eslint-disable-next-line no-console -- server log for a database failure
    console.error('Database unavailable', error);
    return Response.json(
      { error: 'The service is not available right now. Try again.' },
      { status: 503 },
    );
  }

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    await logEvent(db, { type: 'account.request', status: 'invalid' });
    const emailIssue = parsed.error.issues.find(
      (issue) => issue.path[0] === 'email',
    );
    return Response.json(
      { error: emailIssue?.message ?? 'Invalid request.' },
      { status: 400 },
    );
  }
  const { email, website, turnstileToken } = parsed.data;
  const ip = clientKey(request);

  if (website) {
    // Answer as if it worked, so the bot learns nothing.
    await logEvent(db, { type: 'account.request', status: 'blocked_bot' });
    return Response.json(ACCEPTED, { status: 202 });
  }
  if (!(await verifyTurnstile(turnstileToken, ip))) {
    await logEvent(db, {
      type: 'account.request',
      status: 'blocked_bot',
      detail: { check: 'turnstile' },
    });
    return Response.json(
      { error: 'The bot check failed. Reload the page and try again.' },
      { status: 400 },
    );
  }

  const ipHash = hashIp(ip);
  const count = await increment(db, `account-request-ip:${ipHash}`, utcDay());
  if (count > REQUESTS_PER_IP_PER_DAY) {
    await logEvent(db, { type: 'account.request', status: 'rate_limited' });
    return Response.json(
      {
        error: 'Too many requests from this network today. Try again tomorrow.',
      },
      { status: 429 },
    );
  }

  // One request per email per day. An existing user needs no request. All
  // of it runs after the response, so neither the answer nor its timing
  // tells a stranger whether an email has an account.
  await afterResponse(() => storeRequest(db, email, ipHash));
  return Response.json(ACCEPTED, { status: 202 });
}
