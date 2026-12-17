import { mkdir } from 'node:fs/promises';
import path from 'node:path';

import { env } from '@/env';

import * as schema from './schema';

import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

// On globalThis so every route and page in one process shares a connection,
// and a dev reload does not open a new one.
const holder = globalThis as { __db?: Promise<Db> };

/**
 * The database. With DATABASE_URL it is Postgres on Neon, over HTTP: each
 * query is one request, so a serverless function holds no connection open.
 * Without it, outside production, it is PGlite: Postgres compiled to
 * WebAssembly, in a folder (.data/pglite) or, in tests, in memory.
 */
export function getDb(): Promise<Db> {
  holder.__db ??= createDb().catch((error: unknown) => {
    holder.__db = undefined;
    throw error;
  });
  return holder.__db;
}

async function createDb(): Promise<Db> {
  if (env.DATABASE_URL) {
    const { neon } = await import('@neondatabase/serverless');
    const { drizzle } = await import('drizzle-orm/neon-http');
    return drizzle({ client: neon(env.DATABASE_URL), schema }) as unknown as Db;
  }
  if (env.NODE_ENV === 'production') {
    throw new Error('DATABASE_URL is required in production.');
  }
  return createPgliteDb(env.NODE_ENV === 'test' ? undefined : '.data/pglite');
}

/** A PGlite database with every migration in drizzle/ applied. */
export async function createPgliteDb(dataDir?: string): Promise<Db> {
  const { PGlite } = await import('@electric-sql/pglite');
  const { drizzle } = await import('drizzle-orm/pglite');
  const { migrate } = await import('drizzle-orm/pglite/migrator');
  // PGlite makes only the last folder of the path, so make the parents first.
  if (dataDir) await mkdir(dataDir, { recursive: true });
  const db = drizzle({ client: new PGlite(dataDir), schema });
  await migrate(db, { migrationsFolder: path.join(process.cwd(), 'drizzle') });
  return db as unknown as Db;
}
