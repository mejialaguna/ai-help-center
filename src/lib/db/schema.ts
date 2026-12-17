import {
  bigint,
  bigserial,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

/**
 * The database tables. `npm run db:generate` turns a change here into a SQL
 * migration in drizzle/, and `npm run db:migrate` applies it.
 *
 * Privacy: no table holds a raw IP address (see src/lib/security/ip.ts), and
 * only users and account_requests hold an email address.
 */

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: text('email').notNull(),
    role: text('role', { enum: ['user', 'admin'] })
      .notNull()
      .default('user'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [uniqueIndex('users_email_unique').on(table.email)],
);

export const accountRequests = pgTable(
  'account_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: text('email').notNull(),
    status: text('status', { enum: ['pending', 'approved', 'denied'] })
      .notNull()
      .default('pending'),
    ipHash: text('ip_hash').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    decidedBy: uuid('decided_by').references(() => users.id, {
      onDelete: 'set null',
    }),
  },
  (table) => [
    index('account_requests_email_idx').on(table.email),
    index('account_requests_status_idx').on(table.status, table.createdAt),
  ],
);

/** One-time sign-in links. Only a hash of the token is stored. */
export const loginTokens = pgTable('login_tokens', {
  tokenHash: text('token_hash').primaryKey(),
  email: text('email').notNull(),
  purpose: text('purpose', { enum: ['invite', 'login'] }).notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }),
});

/** Signed-in browsers. Only a hash of the cookie value is stored. */
export const authSessions = pgTable(
  'auth_sessions',
  {
    tokenHash: text('token_hash').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index('auth_sessions_user_idx').on(table.userId)],
);

/** Counters per key per UTC day: visitor, IP hash, user, or form limits. */
export const usageDaily = pgTable(
  'usage_daily',
  {
    key: text('key').notNull(),
    day: date('day').notNull(),
    count: integer('count').notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.key, table.day] })],
);

/** AI spend per UTC day, in millionths of a dollar so sums stay exact. */
export const spendDaily = pgTable('spend_daily', {
  day: date('day').primaryKey(),
  microUsd: bigint('micro_usd', { mode: 'number' }).notNull().default(0),
});

/** What happened, and whether it worked. No email addresses or raw IPs. */
export const events = pgTable(
  'events',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
    type: text('type').notNull(),
    status: text('status').notNull(),
    actor: text('actor'),
    detail: jsonb('detail').$type<Record<string, unknown>>(),
  },
  (table) => [
    index('events_at_idx').on(table.at),
    index('events_type_idx').on(table.type, table.at),
  ],
);
