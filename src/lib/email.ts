import { z } from 'zod';

import { env } from '@/env';

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
}

export type SendResult =
  { sent: true } | { sent: false; reason: 'not_configured' | 'failed' };

const resendReply = z.object({ id: z.string() });

/**
 * Sends a plain-text email through Resend. With no RESEND_API_KEY it sends
 * nothing; in development it prints the message to the server log so the
 * sign-in flow can be tried on a laptop.
 */
export async function sendEmail(message: EmailMessage): Promise<SendResult> {
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM) {
    if (env.NODE_ENV === 'development') {
      // eslint-disable-next-line no-console -- dev stand-in for an email
      console.info(
        `\n[email not configured] To: ${message.to}\nSubject: ${message.subject}\n\n${message.text}\n`,
      );
    }
    return { sent: false, reason: 'not_configured' };
  }

  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: env.EMAIL_FROM,
        to: [message.to],
        subject: message.subject,
        text: message.text,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok || !resendReply.safeParse(await response.json()).success) {
      // eslint-disable-next-line no-console -- server log for a failed send
      console.error('Email send failed with status', response.status);
      return { sent: false, reason: 'failed' };
    }
    return { sent: true };
  } catch (error) {
    // eslint-disable-next-line no-console -- server log for a failed send
    console.error('Email send failed', error);
    return { sent: false, reason: 'failed' };
  }
}
