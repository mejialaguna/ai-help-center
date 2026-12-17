import { randomUUID } from 'node:crypto';

import { findUserBySession } from '@/lib/auth';
import type { User } from '@/lib/auth';
import { clientKey } from '@/lib/client-key';
import {
  parseCookies,
  serializeCookie,
  SESSION_COOKIE,
  VISITOR_COOKIE,
} from '@/lib/cookies';
import type { Db } from '@/lib/db/client';
import { hashIp } from '@/lib/security/ip';
import { tokenSchema, uuidSchema } from '@/lib/validation';

const VISITOR_TTL_SECONDS = 365 * 24 * 60 * 60;

export type Identity =
  | { kind: 'user'; user: User; ipHash: string }
  | { kind: 'visitor'; visitorId: string; ipHash: string };

export interface ResolvedIdentity {
  identity: Identity;
  /** Set-Cookie values to send back: a new visitor id, when there was none. */
  setCookies: string[];
}

/** Who is asking: a signed-in user, or an anonymous visitor. */
export async function resolveIdentity(
  db: Db,
  request: Request,
): Promise<ResolvedIdentity> {
  const cookies = parseCookies(request.headers.get('cookie'));
  const ipHash = hashIp(clientKey(request));

  const session = tokenSchema.safeParse(cookies[SESSION_COOKIE]);
  if (session.success) {
    const user = await findUserBySession(db, session.data);
    if (user) {
      return { identity: { kind: 'user', user, ipHash }, setCookies: [] };
    }
  }

  const visitor = uuidSchema.safeParse(cookies[VISITOR_COOKIE]);
  if (visitor.success) {
    return {
      identity: { kind: 'visitor', visitorId: visitor.data, ipHash },
      setCookies: [],
    };
  }
  const visitorId = randomUUID();
  return {
    identity: { kind: 'visitor', visitorId, ipHash },
    setCookies: [
      serializeCookie(VISITOR_COOKIE, visitorId, VISITOR_TTL_SECONDS),
    ],
  };
}

export function actorOf(identity: Identity): string {
  return identity.kind === 'user'
    ? `user:${identity.user.id}`
    : `visitor:${identity.visitorId}`;
}
