import { z } from 'zod';

import { env } from '@/env';

const reply = z.object({ success: z.boolean() });

export function turnstileEnabled(): boolean {
  return Boolean(
    env.TURNSTILE_SECRET_KEY && env.NEXT_PUBLIC_TURNSTILE_SITE_KEY,
  );
}

/**
 * Checks a Cloudflare Turnstile token on the server. A token from the browser
 * proves nothing until Cloudflare confirms it. With Turnstile off, every
 * request passes and the honeypot field is the only bot check.
 */
export async function verifyTurnstile(
  token: string | undefined,
  ip: string,
): Promise<boolean> {
  if (!turnstileEnabled()) {
    return true;
  }
  if (!token || !env.TURNSTILE_SECRET_KEY) {
    return false;
  }
  try {
    const response = await fetch(
      'https://challenges.cloudflare.com/turnstile/v0/siteverify',
      {
        method: 'POST',
        body: new URLSearchParams({
          secret: env.TURNSTILE_SECRET_KEY,
          response: token,
          remoteip: ip,
        }),
        signal: AbortSignal.timeout(5_000),
      },
    );
    const parsed = reply.safeParse(await response.json());
    return parsed.success && parsed.data.success;
  } catch {
    return false;
  }
}
