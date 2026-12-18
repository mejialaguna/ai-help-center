/**
 * Creates the first admin, or makes an existing user an admin, with a
 * temporary password:
 *
 *   npm run admin:create -- you@example.com
 *
 * It prints the username and the temporary password once. Sign in with them
 * at /login, and choose your own password.
 *
 * It uses DATABASE_URL from .env / .env.local, or the local PGlite database
 * when that is unset. Stop `npm run dev` first when you use the local
 * database: only one program can open it at a time.
 */
import nextEnv from '@next/env';

// Load .env files before any module reads the environment.
// @next/env is CommonJS, so in an ES module it is a default import.
nextEnv.loadEnvConfig(process.cwd());

const { eq } = await import('drizzle-orm');
const { issueTemporaryPassword } = await import('@/lib/auth');
const { getDb } = await import('@/lib/db/client');
const { users } = await import('@/lib/db/schema');
const { emailSchema } = await import('@/lib/validation');

const email = emailSchema.safeParse(process.argv[2]);
if (!email.success) {
  // eslint-disable-next-line no-console -- a command-line tool
  console.error('Usage: npm run admin:create -- you@example.com');
  process.exit(1);
}

const db = await getDb();
const credentials = await issueTemporaryPassword(db, email.data);
await db
  .update(users)
  // An admin is never deactivated: this also restores a deactivated account.
  .set({ role: 'admin', deactivatedAt: null })
  .where(eq(users.email, email.data));

// eslint-disable-next-line no-console -- a command-line tool
console.log(`
Admin ready.
  Username:           ${credentials.username}
  Temporary password: ${credentials.temporaryPassword}

Sign in at /login. You will choose your own password right away.
`);
process.exit(0);
