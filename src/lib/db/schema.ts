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

import type { Quiz } from '@/lib/ai/quiz';
import type { TeacherStarter } from '@/lib/ai/teachers';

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
    // This user's file upload cap, set by an admin (uploadLimitsOf in
    // src/lib/sources/limits.ts). False: no cap, only the site's safety
    // limits. The two sizes stay while it is off. Null: the default size.
    uploadCapped: boolean('upload_capped').notNull().default(true),
    uploadMaxBytes: integer('upload_max_bytes'),
    uploadMaxChars: integer('upload_max_chars'),
    // The longest text this user can type in each place, set by an admin
    // (textLimitsOf in src/lib/sources/limits.ts). Null: the default.
    questionMaxChars: integer('question_max_chars'),
    subjectMaxChars: integer('subject_max_chars'),
    followupMaxChars: integer('followup_max_chars'),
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

/**
 * Requests per network in the current minute, one row per limit and network,
 * shared by every server (src/lib/rate-limit.ts). The key holds the hash of
 * the IP, never the IP. Rows past `resets_at` are deleted by cleanup.
 */
export const rateLimits = pgTable(
  'rate_limits',
  {
    key: text('key').primaryKey(),
    count: integer('count').notNull(),
    resetsAt: timestamp('resets_at', { withTimezone: true }).notNull(),
  },
  (table) => [index('rate_limits_resets_idx').on(table.resetsAt)],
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
    // A teacher's slug (the teachers table). Null for documents and lessons
    // created before subject teachers. Not a foreign key: an old lesson may
    // name a teacher that was retired ('history'); toTeacher reads it.
    teacher: text('teacher'),
    // A General AI lesson's one switch: the teacher Jev (or the keywords)
    // found for the subject when the lesson was made, or 'general' for none.
    // Null: a lesson from before this was kept, a subject teacher's lesson,
    // or a document; the page then asks the keywords. Not a foreign key.
    suggestedTeacher: text('suggested_teacher'),
    // 'file': a PDF or an image the owner uploaded. Its text is in
    // `paragraphs` and the file itself in help_session_files. A lesson can
    // have a file too; it stays 'lesson'.
    sourceKind: text('source_kind', {
      enum: ['url', 'text', 'file', 'lesson'],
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
 * The file a session or a lesson was made from, kept so its owner can open
 * it again. One per session, deleted with it. `data` is the file in base64:
 * a text column reads and writes the same way on Neon over HTTP and on
 * PGlite. `type` is the type read from the bytes, never the browser's.
 */
export const helpSessionFiles = pgTable('help_session_files', {
  sessionId: uuid('session_id')
    .primaryKey()
    .references(() => helpSessions.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  type: text('type', {
    enum: ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'],
  }).notNull(),
  bytes: integer('bytes').notNull(),
  data: text('data').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

/**
 * The pieces of a file too big for one request, in base64, until POST
 * /api/sessions joins them (src/lib/sources/upload-parts.ts). A user has one
 * upload at a time. Pieces nobody joined are deleted by cleanup.
 */
export const uploadParts = pgTable(
  'upload_parts',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    // Made by the browser, one per upload.
    uploadId: uuid('upload_id').notNull(),
    part: integer('part').notNull(),
    data: text('data').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.uploadId, table.part] }),
    index('upload_parts_created_idx').on(table.createdAt),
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

/**
 * The Learn teachers. The six the site started with are added by
 * ensureBuiltInTeachers (src/lib/teachers/store.ts); "Request a teacher"
 * adds more, and an admin edits any of them. The shared rules every teacher
 * follows are in code (src/lib/ai/teacher-prompts.ts), not here.
 */
export const teachers = pgTable(
  'teachers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    // What help_sessions.teacher holds. Never changes.
    slug: text('slug').notNull(),
    name: text('name').notNull(),
    focus: text('focus').notNull(),
    role: text('role').notNull(),
    steps: jsonb('steps').$type<string[]>().notNull(),
    rules: jsonb('rules').$type<string[]>().notNull(),
    example: text('example').notNull(),
    starters: jsonb('starters').$type<TeacherStarter[]>().notNull(),
    keywords: jsonb('keywords').$type<string[]>().notNull(),
    icon: text('icon').notNull(),
    tone: text('tone').notNull(),
    // 'disabled': not offered for new lessons; its old lessons still work.
    status: text('status', { enum: ['active', 'disabled'] })
      .notNull()
      .default('active'),
    // Who made it: the code ('built_in'), the AI from a request, or an admin.
    origin: text('origin', { enum: ['built_in', 'ai', 'admin'] }).notNull(),
    // Goes up with each edit. The lesson cache keys on it.
    version: integer('version').notNull().default(1),
    // Cards on /learn come in this order.
    position: integer('position').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    // The admin who made the last edit. Null: the code or the AI.
    updatedBy: uuid('updated_by').references(() => users.id, {
      onDelete: 'set null',
    }),
  },
  (table) => [uniqueIndex('teachers_slug_idx').on(table.slug)],
);

/** Each version of a teacher, so an admin can see and bring back an old one. */
export const teacherVersions = pgTable(
  'teacher_versions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    teacherId: uuid('teacher_id')
      .notNull()
      .references(() => teachers.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    // The teacher's fields as they were: name, focus, role, steps, rules,
    // example, starters, keywords, icon, tone, status.
    fields: jsonb('fields').$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    // Null: the code or the AI made this version.
    createdBy: uuid('created_by').references(() => users.id, {
      onDelete: 'set null',
    }),
  },
  (table) => [
    uniqueIndex('teacher_versions_teacher_idx').on(
      table.teacherId,
      table.version,
    ),
  ],
);

/**
 * A learner's "Request a teacher". The AI review decides: a teacher the site
 * has fits ('redirected'), the request is not a subject ('declined'), a new
 * teacher is built at once ('building', then 'live' or 'failed'), or an admin
 * must approve it first ('needs_approval', then 'building' or 'denied').
 */
export const teacherRequests = pgTable(
  'teacher_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').references(() => users.id, {
      onDelete: 'cascade',
    }),
    // The learner's words, as sent. Shown to admins; never put in a prompt
    // of the build.
    type: text('type').notNull(),
    details: text('details').notNull(),
    status: text('status', {
      enum: [
        'reviewing',
        'redirected',
        'declined',
        'needs_approval',
        'denied',
        'building',
        'live',
        'failed',
      ],
    }).notNull(),
    // The review's answer: its decision, the plan, and why. Null until the
    // review is done.
    review: jsonb('review').$type<Record<string, unknown>>(),
    // The teacher that fits ('redirected'), or the one built.
    teacherSlug: text('teacher_slug'),
    // Why a build failed, in a few words for the admin.
    error: text('error'),
    // Who decided: the AI, or an admin (decided_by).
    decidedByKind: text('decided_by_kind', { enum: ['ai', 'admin'] }),
    decidedBy: uuid('decided_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    // What the review and the build cost, in millionths of a dollar.
    costMicroUsd: bigint('cost_micro_usd', { mode: 'number' })
      .notNull()
      .default(0),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index('teacher_requests_created_idx').on(table.createdAt),
    index('teacher_requests_user_idx').on(table.userId, table.createdAt),
  ],
);
