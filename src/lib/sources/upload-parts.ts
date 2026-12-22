import { and, asc, eq, ne } from 'drizzle-orm';

import type { Db } from '@/lib/db/client';
import { uploadParts } from '@/lib/db/schema';

import { UPLOAD_PART_BYTES } from './limits';

/**
 * A file over the host's request limit comes in pieces: the browser sends
 * each to POST /api/uploads, then POST /api/sessions names the upload and
 * the pieces are joined here. Every query holds the user's id, so nobody can
 * add to or read another person's upload.
 */

/** How many pieces a file of this size has. */
export function partCount(size: number): number {
  return Math.ceil(size / UPLOAD_PART_BYTES);
}

/** The exact size of one piece: all are full but the last. */
export function partSize(size: number, part: number): number {
  return Math.min(UPLOAD_PART_BYTES, size - part * UPLOAD_PART_BYTES);
}

/**
 * Keeps one piece. The first piece ends the user's other uploads, so one
 * person never holds more than one file here. 'gone': the first piece is not
 * here, because a newer upload replaced this one.
 */
export async function saveUploadPart(
  db: Db,
  userId: string,
  uploadId: string,
  part: number,
  bytes: Uint8Array,
): Promise<'ok' | 'gone'> {
  if (part > 0) {
    const [first] = await db
      .select({ part: uploadParts.part })
      .from(uploadParts)
      .where(
        and(
          eq(uploadParts.userId, userId),
          eq(uploadParts.uploadId, uploadId),
          eq(uploadParts.part, 0),
        ),
      );
    if (!first) {
      return 'gone';
    }
  }
  const data = Buffer.from(bytes).toString('base64');
  await db
    .insert(uploadParts)
    .values({ userId, uploadId, part, data })
    .onConflictDoUpdate({
      target: [uploadParts.userId, uploadParts.uploadId, uploadParts.part],
      set: { data },
    });
  if (part === 0) {
    await db
      .delete(uploadParts)
      .where(
        and(eq(uploadParts.userId, userId), ne(uploadParts.uploadId, uploadId)),
      );
  }
  return 'ok';
}

/**
 * Joins the pieces of a user's upload and deletes them. Null: a piece is
 * missing, or the file is not the size the browser said.
 */
export async function takeUpload(
  db: Db,
  userId: string,
  uploadId: string,
  size: number,
): Promise<Uint8Array | null> {
  const mine = and(
    eq(uploadParts.userId, userId),
    eq(uploadParts.uploadId, uploadId),
  );
  const rows = await db
    .select({ part: uploadParts.part, data: uploadParts.data })
    .from(uploadParts)
    .where(mine)
    .orderBy(asc(uploadParts.part));
  await db.delete(uploadParts).where(mine);
  if (
    rows.length !== partCount(size) ||
    rows.some((row, index) => row.part !== index)
  ) {
    return null;
  }
  const bytes = Buffer.concat(
    rows.map((row) => Buffer.from(row.data, 'base64')),
  );
  return bytes.length === size ? new Uint8Array(bytes) : null;
}
