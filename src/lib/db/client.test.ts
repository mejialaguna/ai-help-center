/** @jest-environment node */
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { createPgliteDb } from './client';
import { users } from './schema';

describe('createPgliteDb', () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'pglite-'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('makes missing parent folders and applies the migrations', async () => {
    const dataDir = path.join(root, '.data', 'pglite');
    const db = await createPgliteDb(dataDir);

    // The users table exists only if the migrations ran.
    expect(await db.select().from(users)).toEqual([]);

    // Close it, so the test leaves no open handle.
    await (
      db as unknown as { $client: { close(): Promise<void> } }
    ).$client.close();
  }, 30_000);
});
