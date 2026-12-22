import { z } from 'zod';

/**
 * Typed, validated environment variables.
 *
 * Add new variables to the schema below, then import `env` instead of reading
 * `process.env` directly. Anything client-side MUST be prefixed NEXT_PUBLIC_
 * (Next.js only inlines those into the browser bundle).
 *
 * Validation runs when this module is first imported (see next.config.ts),
 * so a missing/invalid var fails the build rather than blowing up at runtime.
 */

/** An optional var. An empty string counts as unset. */
const optional = <T extends z.ZodType<string>>(
  inner: T,
): z.ZodPreprocess<z.ZodOptional<T>> =>
  z.preprocess((value) => (value === '' ? undefined : value), inner.optional());

const schema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),

  // --- Server-only ---
  // 'mock' needs no credentials and costs nothing (demo, tests, CI).
  // 'anthropic' calls the Claude API; the SDK reads ANTHROPIC_API_KEY itself.
  AI_PROVIDER: z.enum(['mock', 'anthropic']).default('mock'),
  AI_MODEL: z.string().min(1).default('claude-sonnet-5-5'),
  // The Fernhill demo articles are short and invented, so a small model
  // answers them well and costs far less. Visitor sessions use AI_MODEL.
  AI_DEMO_MODEL: z.string().min(1).default('claude-haiku-5-5'),
  // Learn lessons have no document to lean on: the model's own knowledge is
  // the source, so they get the strongest model.
  AI_LEARN_MODEL: z.string().min(1).default('claude-opus-5-5'),
  // An uploaded image is read once: a small model writes down its text.
  AI_FILE_MODEL: z.string().min(1).default('claude-haiku-5-5'),
  // "Request a teacher": a small model checks each request against the
  // teachers the site has, and the strongest model writes a new teacher.
  AI_TEACHER_REVIEW_MODEL: z.string().min(1).default('claude-haiku-5-5'),
  AI_TEACHER_BUILD_MODEL: z.string().min(1).default('claude-fable-5-2'),
  // Before the review, Jev (TypeSafe) answers fast and cheap whether a
  // teacher the site has fits, and whether the request is harmful or needs
  // a person. Unset key, or a failed call: the review alone decides.
  AI_TEACHER_ROUTE_MODEL: z.string().min(1).default('jev-1.16.0'),
  TYPESAFE_API_KEY: optional(z.string().min(1)),
  // New teachers a day, for the whole site and for one learner's requests.
  TEACHER_BUILDS_PER_DAY: z.coerce.number().int().nonnegative().default(10),
  TEACHER_REQUESTS_PER_USER_PER_DAY: z.coerce
    .number()
    .int()
    .positive()
    .default(3),
  // An admin's own teacher requests a day, in place of the learner's cap.
  TEACHER_REQUESTS_PER_ADMIN_PER_DAY: z.coerce
    .number()
    .int()
    .positive()
    .default(10),
  AI_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(10),
  // Notices to the admins a day, for the whole site: a seat or password
  // request, a teacher request to approve. Past it the request still waits
  // on the admin page, with no email.
  ADMIN_EMAILS_PER_DAY: z.coerce.number().int().nonnegative().default(10),

  // Usage caps. A day is a UTC calendar day. Each person has two caps, a
  // count of requests and a dollar allowance; the first one reached stops
  // them. An admin can give one user a different allowance on the admin
  // page. Admins have no caps.
  ANON_DAILY_LIMIT: z.coerce.number().int().positive().default(10),
  USER_DAILY_LIMIT: z.coerce.number().int().positive().default(100),
  ANON_DAILY_BUDGET_USD: z.coerce.number().nonnegative().default(1),
  USER_DAILY_BUDGET_USD: z.coerce.number().nonnegative().default(2),
  // Above this spend in one day, the whole site answers in demo mode.
  DAILY_BUDGET_USD: z.coerce.number().nonnegative().default(2),
  // "Request a teacher" has its own daily budget, apart from the one above:
  // making teachers never uses up the learners' AI for the day.
  TEACHER_DAILY_BUDGET_USD: z.coerce.number().nonnegative().default(2),

  // Postgres (Neon). Unset: a local PGlite database in .data/. Production
  // needs it; the database module refuses to start without it there.
  DATABASE_URL: optional(z.url()),
  // Keys the IP hashes, so the database never holds a raw IP address.
  // Production needs it; see src/lib/security/ip.ts.
  IP_HASH_SECRET: optional(z.string().min(32)),
  // Comma-separated. These people get an email about each new seat request.
  // Admins are made with `npm run admin:create`, not here.
  ADMIN_EMAILS: z
    .string()
    .default('')
    .transform((value) =>
      value
        .split(',')
        .map((email) => email.trim().toLowerCase())
        .filter((email) => email !== ''),
    ),

  // Email over SMTP (a normal mailbox, such as Gmail or Yahoo, with an app
  // password). Unset: new usernames and temporary passwords show only on the
  // admin page, and emails print to the server log in development.
  SMTP_HOST: optional(z.string().min(1)),
  // 465 uses TLS from the start; 587 upgrades with STARTTLS.
  SMTP_PORT: z.coerce.number().int().positive().default(465),
  SMTP_USER: optional(z.string().min(1)),
  SMTP_PASSWORD: optional(z.string().min(1)),
  // The From line. Unset: SMTP_USER. Gmail and Yahoo send only from the
  // mailbox's own address.
  EMAIL_FROM: optional(z.string().min(3)),

  // Cloudflare Turnstile bot check on the account request form. Optional.
  TURNSTILE_SECRET_KEY: optional(z.string().min(1)),

  // --- Public / client-safe (must start with NEXT_PUBLIC_) ---
  NEXT_PUBLIC_APP_URL: z.url().default('http://localhost:3000'),
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: optional(z.string().min(1)),
});

const parsed = schema.safeParse(process.env);

if (!parsed.success) {
  const issues = parsed.error.issues
    .map((i) => `  - ${i.path.join('.')}: ${i.message}`)
    .join('\n');
  throw new Error(`❌ Invalid environment variables:\n${issues}`);
}

export const env = parsed.data;
export type Env = z.infer<typeof schema>;
