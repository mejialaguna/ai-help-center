import { clientKey } from '@/lib/client-key';
import { getDb } from '@/lib/db/client';
import { requestOwner } from '@/lib/owner';
import { SharedRateLimiter } from '@/lib/rate-limit';
import { getSessionFile, SESSION_SLUG } from '@/lib/sources/sessions';

interface RouteContext {
  params: Promise<{ slug: string }>;
}

// Opening the file of a session reads all of it from the database: up to
// 4 MB, or 25 MB for a user with a raised upload cap.
const READS_PER_MINUTE = 20;
const limiter = new SharedRateLimiter('session-file', READS_PER_MINUTE, 60_000);

const GONE = { error: 'That file does not exist.' };

/** RFC 6266: the name in a form every browser reads, quotes made safe. */
function disposition(name: string): string {
  const plain = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `inline; filename="${plain}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

const CHUNK_BYTES = 1024 * 1024;

/**
 * The file as a stream. Vercel refuses a response over 4.5 MB unless it is
 * streamed, and a user with a raised upload cap can have a bigger file.
 */
function inChunks(data: Buffer): ReadableStream<Uint8Array> {
  let at = 0;
  return new ReadableStream({
    pull(controller) {
      if (at >= data.length) {
        controller.close();
        return;
      }
      controller.enqueue(new Uint8Array(data.subarray(at, at + CHUNK_BYTES)));
      at += CHUNK_BYTES;
    },
  });
}

/**
 * The file a session or lesson was made from, for its owner only. Anyone
 * else gets the same 404 as for a file that does not exist. The type sent
 * is the one read from the file's bytes when it was uploaded (a PDF, PNG,
 * JPG or WebP), and `nosniff` stops a browser from guessing another, so
 * the file never runs as a page of this site.
 */
export async function GET(
  request: Request,
  context: RouteContext,
): Promise<Response> {
  const limit = await limiter.check(clientKey(request));
  if (!limit.allowed) {
    return Response.json(
      { error: 'Too many requests. Try again in a minute.' },
      {
        status: 429,
        headers: { 'Retry-After': String(limit.retryAfterSeconds) },
      },
    );
  }
  const { slug } = await context.params;
  if (!SESSION_SLUG.test(slug)) {
    return Response.json(GONE, { status: 404 });
  }
  try {
    const db = await getDb();
    const file = await getSessionFile(
      db,
      slug,
      await requestOwner(db, request),
    );
    if (!file) {
      return Response.json(GONE, { status: 404 });
    }
    return new Response(inChunks(file.data), {
      headers: {
        'Content-Type': file.type,
        'Content-Length': String(file.data.length),
        'Content-Disposition': disposition(file.name),
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, no-store',
        // An image opens as a plain image page. A PDF opens in the browser's
        // own viewer, which runs apart from this site's pages; a sandbox
        // there would stop the viewer from loading.
        ...(file.type.startsWith('image/')
          ? {
              'Content-Security-Policy':
                "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
            }
          : {}),
        'Referrer-Policy': 'no-referrer',
      },
    });
  } catch (error) {
    // eslint-disable-next-line no-console -- server log for a failed read
    console.error('Session file read failed', error);
    return Response.json(
      { error: 'The service is not available right now. Try again.' },
      { status: 503 },
    );
  }
}
