import {
  bigint,
  boolean,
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
 * Privacy: no table holds a raw IP address (see src/lib/security/ip.ts) or a
 * password (only scrypt hashes), and only users and account_requests hold an
 * email address.
 */

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: text('email').notNull(),
    // Lowercase letters, digits, '.', '_' and '-'. Null only for a row
    // from before usernames existed.
    username: text('username'),
    // scrypt; see src/lib/security/password.ts. Never the password itself.
    passwordHash: text('password_hash'),
    // True for a temporary password from the admin: the next sign-in must
    // set a new one before the account can do anything else.
    mustChangePassword: boolean('must_change_password').notNull().default(true),
    // When the temporary password stops working (7 days after it is issued).
    // Null once the user has chosen their own password.
    temporaryPasswordExpiresAt: timestamp('temporary_password_expires_at', {
      withTimezone: true,
    }),
    role: text('role', { enum: ['user', 'admin'] })
      .notNull()
      .default('user'),
    // Set when an admin deactivates the seat: the account cannot sign in and
    // has no sessions. Null means active. Admin accounts are never set.
    deactivatedAt: timestamp('deactivated_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex('users_email_unique').on(table.email),
    uniqueIndex('users_username_unique').on(table.username),
  ],
);

export const accountRequests = pgTable(
  'account_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: text('email').notNull(),
    // 'seat': a new account. 'reset': a new temporary password for an
    // existing account.
    kind: text('kind', { enum: ['seat', 'reset'] })
      .notNull()
      .default('seat'),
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
