import { z } from 'zod';

import { clientKey } from '@/lib/client-key';
import { getDb } from '@/lib/db/client';
import { loggable } from '@/lib/db/loggable';
import { resolveIdentity } from '@/lib/identity';
import { SharedRateLimiter } from '@/lib/rate-limit';
import { isSameOrigin } from '@/lib/security/origin';
import {
  sizeProblem,
  UPLOAD_CEILING_BYTES,
  UPLOAD_PART_BYTES,
  uploadLimitsOf,
} from '@/lib/sources/limits';
import {
  partCount,
  partSize,
  saveUploadPart,
} from '@/lib/sources/upload-parts';

// The largest file has 9 pieces, and a person can start 5 sessions a minute.
const PARTS_PER_MINUTE = 60;
const limiter = new SharedRateLimiter('upload-part', PARTS_PER_MINUTE, 60_000);

const querySchema = z
  .object({
    id: z.uuid(),
    /** The size of the whole file, in bytes. */
    size: z.coerce.number().int().min(1).max(UPLOAD_CEILING_BYTES),
    part: z.coerce.number().int().min(0),
  })
  .strict()
  .refine(({ size, part }) => part < partCount(size));

function error(
  status: number,
  message: string,
  headers: Record<string, string> = {},
): Response {
  return Response.json({ error: message }, { status, headers });
}

/** A cross-site page cannot send this type without a preflight. */
function isBytes(request: Request): boolean {
  return request.headers.get('content-type') === 'application/octet-stream';
}

/**
 * One piece of a file too big for one request: POST
 * /api/uploads?id=<uuid>&size=<bytes>&part=<n>, with the bytes as the body.
 * Only a signed-in user whose own cap allows the whole file can send one, and
 * each piece must have its exact size, so what is kept never passes the cap.
 * POST /api/sessions then joins the pieces and checks the file.
 */
export async function POST(request: Request): Promise<Response> {
  if (!isSameOrigin(request) || !isBytes(request)) {
    return error(403, 'Request refused.');
  }
  if (Number(request.headers.get('content-length') ?? 0) > UPLOAD_PART_BYTES) {
    return error(413, 'That piece of the file is too big.');
  }
  const query = querySchema.safeParse(
    Object.fromEntries(new URL(request.url).searchParams),
  );
  if (!query.success) {
    return error(400, 'Invalid request.');
  }
  const { id, size, part } = query.data;
  const limit = await limiter.check(clientKey(request));
  if (!limit.allowed) {
    return error(429, 'Too many uploads. Try again in a minute.', {
      'Retry-After': String(limit.retryAfterSeconds),
    });
  }
  try {
    const db = await getDb();
    const { identity } = await resolveIdentity(db, request);
    if (identity.kind !== 'user') {
      return error(401, 'Sign in to upload a file this big.');
    }
    // The type is not known yet: POST /api/sessions checks an image's limit.
    const problem = sizeProblem(
      size,
      false,
      uploadLimitsOf(identity.user).maxBytes,
    );
    if (problem) {
      return error(413, problem);
    }
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (bytes.length !== partSize(size, part)) {
      return error(400, 'The upload was cut short. Try again.');
    }
    const saved = await saveUploadPart(db, identity.user.id, id, part, bytes);
    if (saved === 'gone') {
      return error(409, 'A newer upload replaced this one. Try again.');
    }
    return Response.json({ ok: true });
  } catch (caught) {
    // eslint-disable-next-line no-console -- server log; holds none of the file
    console.error('Upload part failed', loggable(caught));
    return error(503, 'The service is not available right now. Try again.');
  }
}
