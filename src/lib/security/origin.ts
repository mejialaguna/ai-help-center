import { env } from '@/env';

/**
 * A guard against cross-site request forgery (CSRF) for requests that change
 * something. Browsers send an Origin header with every POST, and a page on
 * another site cannot fake it. The session cookie is also SameSite=Lax.
 */
export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (!origin) {
    return false;
  }
  return (
    origin === new URL(request.url).origin ||
    origin === new URL(env.NEXT_PUBLIC_APP_URL).origin
  );
}

/**
 * True for a JSON body. A cross-site form or `text/plain` POST cannot set
 * this type without a CORS preflight, which this site does not allow.
 */
export function isJson(request: Request): boolean {
  const type = request.headers.get('content-type') ?? '';
  return type.split(';')[0]?.trim().toLowerCase() === 'application/json';
}
