import { cookies } from 'next/headers';

import { findUserBySession } from '@/lib/auth';
import { parseCookies, SESSION_COOKIE, VISITOR_COOKIE } from '@/lib/cookies';
import type { Db } from '@/lib/db/client';
import type { Identity } from '@/lib/identity';
import { claimVisitorSessions } from '@/lib/sources/sessions';
import { tokenSchema, uuidSchema } from '@/lib/validation';

/** Who owns a help session: a signed-in user, or a visitor's browser. */
export type Owner =
  { kind: 'user'; userId: string } | { kind: 'visitor'; visitorId: string };

export function ownerOf(identity: Identity): Owner {
  return identity.kind === 'user'
    ? { kind: 'user', userId: identity.user.id }
    : { kind: 'visitor', visitorId: identity.visitorId };
}

async function ownerFromCookies(
  db: Db,
  read: (name: string) => string | undefined,
): Promise<Owner | null> {
  const token = tokenSchema.safeParse(read(SESSION_COOKIE));
  const user = token.success ? await findUserBySession(db, token.data) : null;
  if (user && !user.mustChangePassword) {
    return { kind: 'user', userId: user.id };
  }
  const visitor = uuidSchema.safeParse(read(VISITOR_COOKIE));
  return visitor.success ? { kind: 'visitor', visitorId: visitor.data } : null;
}

/**
 * The owner for a server page, from its cookies, or null when the browser has
 * neither a sign-in nor a visitor id. A user who must still change a
 * temporary password counts as a visitor, as in `resolveIdentity`.
 */
export async function currentOwner(db: Db): Promise<Owner | null> {
  const jar = await cookies();
  return ownerFromCookies(db, (name) => jar.get(name)?.value);
}

/**
 * The same owner, from a request's cookies, for an API route that only
 * reads. Unlike `resolveIdentity`, it never makes a new visitor id.
 */
export async function requestOwner(
  db: Db,
  request: Request,
): Promise<Owner | null> {
  const jar = parseCookies(request.headers.get('cookie'));
  return ownerFromCookies(db, (name) => jar[name]);
}

/**
 * Moves the sessions this browser made as a visitor to the user. Called when
 * the user gets account rights: at sign-in, or when they replace a temporary
 * password. A failure is logged; the sign-in goes on.
 */
export async function claimBrowserSessions(
  db: Db,
  cookieHeader: string | null,
  userId: string,
): Promise<void> {
  const visitor = uuidSchema.safeParse(
    parseCookies(cookieHeader)[VISITOR_COOKIE],
  );
  if (!visitor.success) {
    return;
  }
  await claimVisitorSessions(db, visitor.data, userId).catch(
    (error: unknown) => {
      // eslint-disable-next-line no-console -- server log; sign-in goes on
      console.error('Moving visitor sessions failed', error);
    },
  );
}
