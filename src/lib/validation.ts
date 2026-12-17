import { z } from 'zod';

/**
 * Shared input rules. zod checks the shape and size of what a visitor sends.
 * It does not make a value safe to put into SQL or HTML by itself: queries
 * go through Drizzle, which sends values apart from the SQL text, and React
 * escapes every value it renders.
 */

// Control characters, including CR and LF: a line break in an address could
// add a header to an email.

const CONTROL = /[\u0000-\u001f\u007f]/;

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, 'That email address is too long.')
  .refine((value) => !CONTROL.test(value), 'Enter a valid email address.')
  .pipe(z.string().email('Enter a valid email address.'));

/** A token from newToken(): 43 URL-safe characters. */
export const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

export const uuidSchema = z.string().uuid();
