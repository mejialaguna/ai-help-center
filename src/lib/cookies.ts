import { env } from '@/env';

export const VISITOR_COOKIE = 'ahc_visitor';
export const SESSION_COOKIE = 'ahc_session';

export function parseCookies(header: string | null): Record<string, string> {
  const cookies: Record<string, string> = {};
  for (const part of (header ?? '').split(';')) {
    const index = part.indexOf('=');
    if (index > 0) {
      const name = part.slice(0, index).trim();
      const value = part.slice(index + 1).trim();
      try {
        cookies[name] = decodeURIComponent(value);
      } catch {
        // A malformed value is ignored, as if the cookie were not there.
      }
    }
  }
  return cookies;
}

/**
 * HttpOnly: page scripts cannot read it. SameSite=Lax: another site cannot
 * send it with a POST. Secure on https, so it never travels unencrypted.
 */
export function serializeCookie(
  name: string,
  value: string,
  maxAgeSeconds: number,
): string {
  const secure =
    env.NODE_ENV === 'production' ||
    env.NEXT_PUBLIC_APP_URL.startsWith('https:');
  return [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    `Max-Age=${maxAgeSeconds}`,
    'HttpOnly',
    'SameSite=Lax',
    ...(secure ? ['Secure'] : []),
  ].join('; ');
}

export function clearCookie(name: string): string {
  return serializeCookie(name, '', 0);
}
