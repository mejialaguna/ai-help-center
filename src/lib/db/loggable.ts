import { DrizzleQueryError } from 'drizzle-orm';

/**
 * What to print for a caught error when the query may hold a person's file
 * or text. Drizzle puts every value of a failed query in its error, and a
 * driver can keep them on the cause too, so only the cause's name, code and
 * message are kept. Any other error is given back as it is.
 */
export function loggable(caught: unknown): unknown {
  if (!(caught instanceof DrizzleQueryError)) {
    return caught;
  }
  const { cause } = caught;
  if (!(cause instanceof Error)) {
    return 'Database query failed';
  }
  const code =
    'code' in cause && typeof cause.code === 'string' ? ` ${cause.code}` : '';
  return `Database query failed: ${cause.name}${code}: ${cause.message}`;
}
