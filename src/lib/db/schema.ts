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

import { TEACHERS } from '@/lib/ai/teachers';
import type { Quiz } from '@/lib/ai/quiz';

/**
 * The database tables. `npm run db:generate` turns a change here into a SQL
 * migration in drizzle/, and `npm run db:migrate` applies it.
 *
 * Privacy: no table holds a raw IP address (see src/lib/security/ip.ts) or a
 * password (only scrypt hashes), and only users and account_requests hold an
 * email address. help_sessions holds the text people brought, and
 * help_session_turns their questions; both are deleted when they expire.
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
    // This user's daily AI allowance, in millionths of a dollar, set by an
    // admin. Null: USER_DAILY_BUDGET_USD.
    dailyBudgetMicroUsd: bigint('daily_budget_micro_usd', { mode: 'number' }),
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

/**
 * A page or a paste someone brought, with its text, so they can come back to
 * it, or a Learn lesson. Owned by a signed-in user (kept 30 days) or by a
 * visitor's browser cookie (kept 24 hours). Exactly one of user_id and
 * visitor_id is set.
 *
 * A lesson has no document: its title is the subject, its section is
 * 'Lesson' (an old lesson holds its level there: 'kid', 'teen' or 'adult'),
 * and its paragraphs are empty. The lesson text is its 'lesson' turn.
 */
export const helpSessions = pgTable(
  'help_sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    // The URL part: /help/<slug>. A readable start and a random end.
    slug: text('slug').notNull(),
    userId: uuid('user_id').references(() => users.id, {
      onDelete: 'cascade',
    }),
    visitorId: uuid('visitor_id'),
    // The title found in the document, or a lesson's subject. The AI reads
    // this one.
    title: text('title').notNull(),
    // The owner's own name for it, from Rename. Null: show the title.
    name: text('name'),
    section: text('section').notNull(),
    // Null for documents and lessons created before subject teachers.
    teacher: text('teacher', { enum: TEACHERS }),
    sourceKind: text('source_kind', {
      enum: ['url', 'text', 'lesson'],
    }).notNull(),
    sourceUrl: text('source_url'),
    // A web page's writer and publish day, from its metadata. Null: not
    // found, a paste, a lesson, or a session from before this was kept.
    author: text('author'),
    publishedOn: date('published_on'),
    // The page's own audio of the article, an https link the reader's
    // browser plays. Null: none found, or a session from before this.
    audioUrl: text('audio_url'),
    paragraphs: jsonb('paragraphs').$type<string[]>().notNull(),
    keptChars: integer('kept_chars').notNull(),
    totalChars: integer('total_chars').notNull(),
    pageCut: boolean('page_cut').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    // When the owner saved it to their favorites. Null: not saved.
    favoritedAt: timestamp('favorited_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('help_sessions_slug_idx').on(table.slug),
    index('help_sessions_user_idx').on(table.userId, table.createdAt),
    index('help_sessions_visitor_idx').on(table.visitorId, table.createdAt),
    index('help_sessions_expires_idx').on(table.expiresAt),
  ],
);

/**
 * Each summary or question in a help session, and its answer. A lesson has a
 * 'lesson' turn (the lesson itself) and an 'ask' turn per follow-up.
 */
export const helpSessionTurns = pgTable(
  'help_session_turns',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => helpSessions.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: ['summary', 'ask', 'lesson'] }).notNull(),
    // Null for a summary or a lesson.
    question: text('question'),
    answer: text('answer').notNull(),
    // The paragraphs the answer cites, by index, for the source buttons.
    citedParagraphs: jsonb('cited_paragraphs').$type<number[]>().notNull(),
    // 'ok', 'truncated' or 'refused', from the AI outcome.
    status: text('status').notNull(),
    // True when no AI model wrote the answer: the model failed, or the daily
    // budget was spent, and the answer is quoted from the document.
    fallback: boolean('fallback').notNull().default(false),
    // A Learn follow-up the AI answered with a quiz: the questions, choices,
    // right answers and reasons. Null for every other turn.
    quiz: jsonb('quiz').$type<Quiz>(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index('help_session_turns_session_idx').on(
      table.sessionId,
      table.createdAt,
    ),
  ],
);
