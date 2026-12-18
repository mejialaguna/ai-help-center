import nodemailer from 'nodemailer';

import { env } from '@/env';

import type { Transporter } from 'nodemailer';

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
}

export type SendResult =
  { sent: true } | { sent: false; reason: 'not_configured' | 'failed' };

// One SMTP connection setup per process, reused by every send.
const holder = globalThis as { __mailer?: Transporter };

function mailer(host: string, user: string, password: string): Transporter {
  holder.__mailer ??= nodemailer.createTransport({
    host,
    port: env.SMTP_PORT,
    secure: env.SMTP_PORT === 465,
    // Port 587 must upgrade to TLS: never send the password in the clear.
    requireTLS: env.SMTP_PORT !== 465,
    auth: { user, pass: password },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
  return holder.__mailer;
}

/**
 * Sends a plain-text email over SMTP with Nodemailer. With no SMTP settings
 * it sends nothing; in development it prints the message to the server log
 * so the flows can be tried on a laptop.
 */
export async function sendEmail(message: EmailMessage): Promise<SendResult> {
  const { SMTP_HOST, SMTP_USER, SMTP_PASSWORD } = env;
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASSWORD) {
    if (env.NODE_ENV === 'development') {
      // eslint-disable-next-line no-console -- dev stand-in for an email
      console.info(
        `\n[email not configured] To: ${message.to}\nSubject: ${message.subject}\n\n${message.text}\n`,
      );
    }
    return { sent: false, reason: 'not_configured' };
  }

  try {
    await mailer(SMTP_HOST, SMTP_USER, SMTP_PASSWORD).sendMail({
      from: env.EMAIL_FROM ?? SMTP_USER,
      to: message.to,
      subject: message.subject,
      text: message.text,
    });
    return { sent: true };
  } catch (error) {
    // The error names the SMTP step that failed. It never holds the password.
    // eslint-disable-next-line no-console -- server log for a failed send
    console.error(
      'Email send failed:',
      error instanceof Error ? error.message : error,
    );
    return { sent: false, reason: 'failed' };
  }
}
