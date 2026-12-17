import { z } from 'zod';

import { afterResponse } from '@/lib/after-response';
import { loginLinkFor } from '@/lib/auth';
import { clientKey } from '@/lib/client-key';
import { getDb } from '@/lib/db/client';
import { sendEmail } from '@/lib/email';
import { logEvent } from '@/lib/events';
import { hashIp } from '@/lib/security/ip';
import { isSameOrigin } from '@/lib/security/origin';
import { increment, utcDay } from '@/lib/usage';
import { emailSchema } from '@/lib/validation';

const bodySchema = z.object({ email: emailSchema });
const LINKS_PER_IP_PER_DAY = 10;

const SENT = {
  message: 'If that email has an account, a sign-in link is on its way.',
};

/** Emails a one-time sign-in link to an existing user or an admin. */
export async function POST(request: Request): Promise<Response> {
  if (!isSameOrigin(request)) {
    return Response.json({ error: 'Request refused.' }, { status: 403 });
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json(
      { error: 'Enter a valid email address.' },
      { status: 400 },
    );
  }

  try {
    const db = await getDb();
    const ipHash = hashIp(clientKey(request));
    if (
      (await increment(db, `login-link-ip:${ipHash}`, utcDay())) >
      LINKS_PER_IP_PER_DAY
    ) {
      await logEvent(db, { type: 'auth.link', status: 'rate_limited' });
      return Response.json(
        { error: 'Too many sign-in links today. Try again tomorrow.' },
        { status: 429 },
      );
    }

    const email = parsed.data.email;
    await afterResponse(async () => {
      const link = await loginLinkFor(db, email);
      if (!link) {
        await logEvent(db, { type: 'auth.link', status: 'forbidden' });
        return;
      }
      const result = await sendEmail({
        to: email,
        subject: 'Your sign-in link',
        text: `Sign in to AI Help Center:\n\n${link}\n\nThe link works once, for 15 minutes. If you did not ask for it, ignore this email.`,
      });
      await logEvent(db, {
        type: 'auth.link',
        status:
          result.sent || result.reason === 'not_configured' ? 'ok' : 'failed',
        detail: { emailed: result.sent },
      });
    });
    // The same answer either way: the form does not reveal who has an account.
    return Response.json(SENT, { status: 202 });
  } catch (error) {
    // eslint-disable-next-line no-console -- server log for a failed sign-in link
    console.error('Login link failed', error);
    return Response.json(
      { error: 'The service is not available right now. Try again.' },
      { status: 503 },
    );
  }
}
