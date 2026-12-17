import { createHmac } from 'node:crypto';

import { env } from '@/env';

const DEV_SECRET = 'dev-only-ip-hash-secret-do-not-use-in-production';

/**
 * A keyed hash of an IP address. The database stores this, never the IP, so
 * a leaked table does not list visitors' addresses. A plain hash would not
 * do: there are few enough IPv4 addresses to hash them all and look one up.
 */
export function hashIp(ip: string): string {
  const secret = env.IP_HASH_SECRET;
  if (!secret && env.NODE_ENV === 'production') {
    throw new Error('IP_HASH_SECRET is required in production.');
  }
  return createHmac('sha256', secret ?? DEV_SECRET)
    .update(ip)
    .digest('hex')
    .slice(0, 32);
}
