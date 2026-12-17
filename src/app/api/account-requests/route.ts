import { z } from 'zod';

import { ACCEPTED, storeRequest } from '@/lib/account-requests';
import { afterResponse } from '@/lib/after-response';
import { findUserByEmail } from '@/lib/auth';
import { clientKey } from '@/lib/client-key';
import { getDb } from '@/lib/db/client';
import { logEvent } from '@/lib/events';
import { hashIp } from '@/lib/security/ip';
import { isSameOrigin } from '@/lib/security/origin';
import { verifyTurnstile } from '@/lib/security/turnstile';
import { increment, utcDay } from '@/lib/usage';
import { emailSchema } from '@/lib/validation';

const bodySchema = z.object({
  email: emailSchema,
  // 'seat': a new account. 'reset': a new password for an existing account.
  kind: z.enum(['seat', 'reset']).default('seat'),
  // The honeypot: a field people never see, so only a bot fills it in.
  website: z.string().max(200).optional(),
  turnstileToken: z.string().max(2048).optional(),
});

const MAX_BODY_BYTES = 8 * 1024;
const REQUESTS_PER_IP_PER_DAY = 3;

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
  const { email, kind, website, turnstileToken } = parsed.data;
  const ip = clientKey(request);

  if (website) {
    // Answer as if it worked, so the bot learns nothing.
    await logEvent(db, { type: 'account.request', status: 'blocked_bot' });
    return Response.json(ACCEPTED[kind], { status: 202 });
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

  // The form tells people whether an email has an account (the owner's
  // choice), so they can ask for a reset instead of a seat. The network
  // limit above runs first, so one network can check only a few emails a day.
  const hasAccount = Boolean(await findUserByEmail(db, email));
  if (kind === 'seat' && hasAccount) {
    await logEvent(db, { type: 'account.request', status: 'account_exists' });
    return Response.json(
      {
        error:
          'This email already has an account. If you forgot the password, request a reset.',
        code: 'account_exists',
      },
      { status: 409 },
    );
  }
  if (kind === 'reset' && !hasAccount) {
    await logEvent(db, { type: 'account.request', status: 'no_account' });
    return Response.json(
      {
        error: 'No account has this email. You can request a seat instead.',
        code: 'no_account',
      },
      { status: 404 },
    );
  }

  // One request per email and kind per day. Storing it and emailing the
  // admins run after the response.
  await afterResponse(() => storeRequest(db, email, kind, ipHash));
  return Response.json(ACCEPTED[kind], { status: 202 });
}
