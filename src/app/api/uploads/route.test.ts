/** @jest-environment node */
import { randomUUID } from 'node:crypto';
import { inspect } from 'node:util';

import { eq, sql } from 'drizzle-orm';

import { setTextCap, setUploadCap } from '@/lib/admin';
import { cleanupIfDue } from '@/lib/cleanup';
import { getDb } from '@/lib/db/client';
import { uploadParts } from '@/lib/db/schema';
import { UPLOAD_PART_BYTES } from '@/lib/sources/limits';
import type { UploadCap } from '@/lib/sources/limits';
import { getSession } from '@/lib/sources/sessions';
import { makePdf, PNG_BYTES } from '@/test/pdf';
import { makeUser, nextIp } from '@/test/server';

import { GET as getFile } from '../sessions/[slug]/file/route';
import { POST as createSession } from '../sessions/route';
import { GET as getUsage } from '../usage/route';
import { POST } from './route';

const MB = 1024 * 1024;
const NO_CAP: UploadCap = {
  uploadCapped: false,
  uploadMaxBytes: null,
  uploadMaxChars: null,
};

/** A real PDF made bigger with a comment, its end repeated after it. */
function bigPdf(size: number, pages: string[][]): Uint8Array {
  const pdf = Buffer.from(makePdf(pages));
  const end = pdf.subarray(pdf.lastIndexOf('startxref'));
  const padding = Buffer.alloc(size - pdf.length - end.length, ' ');
  padding.write('\n%');
  padding.write('\n', padding.length - 1);
  return new Uint8Array(Buffer.concat([pdf, padding, end]));
}

const BIG = bigPdf(5 * MB, [
  ['You can refund a payment for up to 180 days after it was made.'],
  ['A credit note lowers what the customer owes on future invoices.'],
]);

function sendPart(
  options: {
    id: string;
    part?: number;
    size?: number;
    bytes?: Uint8Array;
    cookie?: string;
  },
  headers: Record<string, string> = {},
): Promise<Response> {
  const { id, part = 0, bytes = new Uint8Array(1), cookie } = options;
  const size = options.size ?? bytes.length;
  return POST(
    new Request(
      `http://localhost/api/uploads?id=${id}&size=${size}&part=${part}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream',
          origin: 'http://localhost',
          'x-forwarded-for': nextIp(),
          ...(cookie ? { cookie } : {}),
          ...headers,
        },
        body: new Uint8Array(bytes),
      },
    ),
  );
}

/** A first piece whose body is a stream, so it has no Content-Length. */
function streamedPart(
  body: ReadableStream<Uint8Array>,
  size: number,
  cookie: string,
): Request {
  const init: RequestInit & { duplex: 'half' } = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/octet-stream',
      origin: 'http://localhost',
      'x-forwarded-for': nextIp(),
      cookie,
    },
    body,
    duplex: 'half',
  };
  return new Request(
    `http://localhost/api/uploads?id=${randomUUID()}&size=${size}&part=0`,
    init,
  );
}

/** Sends the whole file, piece by piece, and gives the last answer. */
async function sendAll(
  file: Uint8Array,
  id: string,
  cookie: string,
): Promise<Response> {
  let response: Response | undefined;
  for (let part = 0; part * UPLOAD_PART_BYTES < file.length; part += 1) {
    response = await sendPart({
      id,
      part,
      size: file.length,
      bytes: file.subarray(
        part * UPLOAD_PART_BYTES,
        (part + 1) * UPLOAD_PART_BYTES,
      ),
      cookie,
    });
  }
  if (!response) throw new Error('empty file');
  return response;
}

function finish(
  fields: Record<string, string>,
  cookie?: string,
  file?: Uint8Array,
): Promise<Response> {
  const form = new FormData();
  for (const [key, value] of Object.entries({ type: 'file', ...fields })) {
    form.append(key, value);
  }
  if (file) {
    form.append('file', new File([new Uint8Array(file)], 'a.pdf'));
  }
  return createSession(
    new Request('http://localhost/api/sessions', {
      method: 'POST',
      headers: {
        origin: 'http://localhost',
        'x-forwarded-for': nextIp(),
        ...(cookie ? { cookie } : {}),
      },
      body: form,
    }),
  );
}

async function errorOf(response: Response): Promise<string | undefined> {
  return ((await response.json()) as { error?: string }).error;
}

async function partsOf(userId: string): Promise<number> {
  const db = await getDb();
  return (
    await db
      .select({ part: uploadParts.part })
      .from(uploadParts)
      .where(eq(uploadParts.userId, userId))
  ).length;
}

describe('a file over the size of one request', () => {
  it('comes in pieces, is joined, and opens again whole', async () => {
    const db = await getDb();
    const { user, cookie } = await makeUser(db, 'biguser@example.com');
    await setUploadCap(db, user.id, {
      ...NO_CAP,
      uploadCapped: true,
      uploadMaxBytes: 10 * MB,
    });
    const id = randomUUID();
    expect((await sendAll(BIG, id, cookie)).status).toBe(200);
    expect(await partsOf(user.id)).toBe(2);

    const response = await finish(
      { upload: id, name: 'Rules.pdf', size: String(BIG.length) },
      cookie,
    );
    expect(response.status).toBe(201);
    expect(await partsOf(user.id)).toBe(0);
    const { slug } = (await response.json()) as { slug: string };
    const session = await getSession(db, slug, {
      kind: 'user',
      userId: user.id,
    });
    expect(session?.article.title).toBe('Rules');
    expect(session?.article.paragraphs).toHaveLength(2);

    const opened = await getFile(
      new Request(`http://localhost/api/sessions/${slug}/file`, {
        headers: { cookie, 'x-forwarded-for': nextIp() },
      }),
      { params: Promise.resolve({ slug }) },
    );
    expect(opened.headers.get('content-length')).toBe(String(BIG.length));
    expect(
      Buffer.from(await opened.arrayBuffer()).equals(Buffer.from(BIG)),
    ).toBe(true);
  });

  it('keeps the bytes in order when a piece arrives in chunks', async () => {
    const db = await getDb();
    const { user, cookie } = await makeUser(db, 'chunks@example.com');
    await setUploadCap(db, user.id, NO_CAP);
    const chunks = [
      new Uint8Array(700).fill(1),
      new Uint8Array(3).fill(2),
      new Uint8Array(1500).fill(3),
    ];
    const whole = Buffer.concat(chunks);
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        chunks.forEach((chunk) => controller.enqueue(chunk));
        controller.close();
      },
    });
    const response = await POST(streamedPart(body, whole.length, cookie));
    expect(response.status).toBe(200);

    const saved = await db
      .select({ data: uploadParts.data })
      .from(uploadParts)
      .where(eq(uploadParts.userId, user.id));
    expect(saved).toEqual([{ data: whole.toString('base64') }]);
  });

  it('is refused at its first piece for a user on the default cap', async () => {
    const db = await getDb();
    const { user, cookie } = await makeUser(db, 'plainuser@example.com');
    const response = await sendAll(BIG, randomUUID(), cookie);
    expect(response.status).toBe(413);
    expect(await errorOf(response)).toBe(
      'That file is 5.0 MB. The limit is 4.0 MB.',
    );
    expect(await partsOf(user.id)).toBe(0);
  });

  it('is refused when the admin lowers the cap before the end', async () => {
    const db = await getDb();
    const { user, cookie } = await makeUser(db, 'lowered@example.com');
    await setUploadCap(db, user.id, NO_CAP);
    const id = randomUUID();
    await sendAll(BIG, id, cookie);
    await setUploadCap(db, user.id, { ...NO_CAP, uploadCapped: true });
    const response = await finish(
      { upload: id, size: String(BIG.length) },
      cookie,
    );
    expect(response.status).toBe(413);
  });

  it('cannot be finished by another person, or with a piece missing', async () => {
    const db = await getDb();
    const owner = await makeUser(db, 'owner@example.com');
    const other = await makeUser(db, 'other@example.com');
    await setUploadCap(db, owner.user.id, NO_CAP);
    await setUploadCap(db, other.user.id, NO_CAP);
    const id = randomUUID();
    await sendPart({
      id,
      size: BIG.length,
      bytes: BIG.subarray(0, UPLOAD_PART_BYTES),
      cookie: owner.cookie,
    });
    const fields = { upload: id, size: String(BIG.length) };
    expect((await finish(fields, other.cookie)).status).toBe(409);
    expect(await partsOf(owner.user.id)).toBe(1);

    const cut = await finish(fields, owner.cookie);
    expect(cut.status).toBe(409);
    expect(await errorOf(cut)).toBe(
      'Part of the file did not arrive. Try again.',
    );
  });

  it('keeps one upload a person: a new one replaces the old', async () => {
    const db = await getDb();
    const { user, cookie } = await makeUser(db, 'twotabs@example.com');
    await setUploadCap(db, user.id, NO_CAP);
    const first = {
      id: randomUUID(),
      size: BIG.length,
      bytes: BIG.subarray(0, UPLOAD_PART_BYTES),
      cookie,
    };
    await sendPart(first);
    await sendPart({ ...first, id: randomUUID() });
    expect(await partsOf(user.id)).toBe(1);

    const late = await sendPart({
      ...first,
      part: 1,
      bytes: BIG.subarray(UPLOAD_PART_BYTES),
    });
    expect(late.status).toBe(409);
    expect(await partsOf(user.id)).toBe(1);
  });

  it('checks the joined bytes: the type, and the limit of an image', async () => {
    const db = await getDb();
    const { user, cookie } = await makeUser(db, 'typeuser@example.com');
    await setUploadCap(db, user.id, NO_CAP);
    const text = new Uint8Array(5 * MB).fill(65);
    const png = new Uint8Array(8 * MB);
    png.set(PNG_BYTES);
    for (const [file, status, message] of [
      [text, 415, 'Choose one PDF, PNG, JPG or WebP file.'],
      [png, 413, 'That file is 8.0 MB. The limit for an image is 7.0 MB.'],
    ] as const) {
      const id = randomUUID();
      await sendAll(file, id, cookie);
      const response = await finish(
        { upload: id, name: 'book.pdf', size: String(file.length) },
        cookie,
      );
      expect(response.status).toBe(status);
      expect(await errorOf(response)).toBe(message);
    }
  });

  it('is deleted after an hour when nobody finished it', async () => {
    const db = await getDb();
    const { user, cookie } = await makeUser(db, 'leftover@example.com');
    expect((await sendPart({ id: randomUUID(), cookie })).status).toBe(200);
    expect(await partsOf(user.id)).toBe(1);
    // Cleanup runs once an hour per process; the reset lets it run now.
    const minutesLater = (minutes: number): Promise<boolean> => {
      (globalThis as { __lastCleanup?: number }).__lastCleanup = 0;
      return cleanupIfDue(db, new Date(Date.now() + minutes * 60_000));
    };
    // Still being sent: kept.
    expect(await minutesLater(30)).toBe(true);
    expect(await partsOf(user.id)).toBe(1);
    expect(await minutesLater(120)).toBe(true);
    expect(await partsOf(user.id)).toBe(0);
  });
});

describe('a failed save', () => {
  const SECRET = 'made-up private words of a person';

  /** Everything the server printed, as the console prints it. */
  function printed(log: jest.SpyInstance): string {
    return log.mock.calls
      .map((call: unknown[]) => call.map((one) => inspect(one)).join(' '))
      .join('\n');
  }

  it.each([
    [
      'a piece',
      'upload_parts',
      (cookie: string) =>
        sendPart({ id: randomUUID(), bytes: Buffer.from(SECRET), cookie }),
      'Upload part failed',
    ],
    [
      'a file',
      'help_session_files',
      (cookie: string) =>
        finish({}, cookie, makePdf([[SECRET.repeat(3)], [SECRET.repeat(3)]])),
      'Session save failed',
    ],
  ])(
    'of %s prints none of it in the server log',
    async (_what, table, act, message) => {
      const db = await getDb();
      const { user, cookie } = await makeUser(db, `fail${table}@example.com`);
      await setUploadCap(db, user.id, NO_CAP);
      const log = jest.spyOn(console, 'error').mockImplementation(() => {});
      // A real failed query: the table is not there for a moment.
      await db.execute(sql.raw(`alter table ${table} rename to gone_for_now`));
      let response: Response;
      try {
        response = await act(cookie);
      } finally {
        await db.execute(
          sql.raw(`alter table gone_for_now rename to ${table}`),
        );
      }
      const text = printed(log);
      log.mockRestore();

      expect(response.status).toBe(503);
      expect(text).toContain(message);
      expect(text).toContain('does not exist');
      expect(text).not.toContain(SECRET);
      expect(text).not.toContain('params');
      expect(text).not.toContain(
        Buffer.from(SECRET).toString('base64').slice(0, 24),
      );
      expect(text).not.toContain(Buffer.from('%PDF-1.4').toString('base64'));
    },
  );
});

describe('POST /api/uploads refuses', () => {
  it('another site, another type, and a visitor', async () => {
    const id = randomUUID();
    expect(
      (await sendPart({ id }, { origin: 'https://evil.example' })).status,
    ).toBe(403);
    expect(
      (await sendPart({ id }, { 'Content-Type': 'text/plain' })).status,
    ).toBe(403);
    expect((await sendPart({ id })).status).toBe(401);
    const db = await getDb();
    const temporary = await makeUser(db, 'temp@example.com', 'user', {
      mustChangePassword: true,
    });
    expect((await sendPart({ id, cookie: temporary.cookie })).status).toBe(401);
  });

  it('a bad id, a piece past the end, and a piece of the wrong size', async () => {
    const db = await getDb();
    const { user, cookie } = await makeUser(db, 'badparts@example.com');
    await setUploadCap(db, user.id, NO_CAP);
    const id = randomUUID();
    expect((await sendPart({ id: 'mine', cookie })).status).toBe(400);
    expect((await sendPart({ id, part: 1, cookie })).status).toBe(400);
    expect((await sendPart({ id, size: 26 * MB, cookie })).status).toBe(400);
    expect((await sendPart({ id, size: 2, cookie })).status).toBe(400);
    expect(await partsOf(user.id)).toBe(0);
  });

  it('a body with no Content-Length that is too long, before its end', async () => {
    const db = await getDb();
    const { user, cookie } = await makeUser(db, 'nolength@example.com');
    await setUploadCap(db, user.id, NO_CAP);
    const chunks = 100;
    let sent = 0;
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent === chunks) {
          controller.close();
          return;
        }
        sent += 1;
        controller.enqueue(new Uint8Array(1024));
      },
      cancel() {
        cancelled = true;
      },
    });
    const request = streamedPart(body, 2048, cookie);
    expect(request.headers.get('content-length')).toBeNull();

    const response = await POST(request);
    expect(response.status).toBe(413);
    expect(await errorOf(response)).toBe('That piece of the file is too big.');
    expect(cancelled).toBe(true);
    // Two chunks fit; a few more may wait in the stream's own queue.
    expect(sent).toBeLessThan(10);
    expect(await partsOf(user.id)).toBe(0);
  });
});

describe('a user’s own cap on a file sent in one request', () => {
  const PDF = makePdf(
    Array.from({ length: 30 }, (_, index) => [
      `Page ${index + 1} says a refund takes ${index + 1} days to arrive.`,
    ]),
  );

  it('refuses a file over a lowered size', async () => {
    const db = await getDb();
    const { user, cookie } = await makeUser(db, 'smallcap@example.com');
    await setUploadCap(db, user.id, {
      uploadCapped: true,
      uploadMaxBytes: 1024,
      uploadMaxChars: null,
    });
    const response = await finish({}, cookie, PDF);
    expect(response.status).toBe(413);
    expect(await errorOf(response)).toContain('The limit is 1 KB.');
  });

  it('cuts the text at a lowered character cap', async () => {
    const db = await getDb();
    const { user, cookie } = await makeUser(db, 'fewchars@example.com');
    await setUploadCap(db, user.id, {
      uploadCapped: true,
      uploadMaxBytes: null,
      uploadMaxChars: 1000,
    });
    const response = await finish({}, cookie, PDF);
    expect(response.status).toBe(201);
    const { slug, partial } = (await response.json()) as {
      slug: string;
      partial: boolean;
    };
    expect(partial).toBe(true);
    const session = await getSession(db, slug, {
      kind: 'user',
      userId: user.id,
    });
    expect(session?.limits.keptChars).toBeLessThanOrEqual(1000);
    expect(session?.limits.keptChars).toBeGreaterThan(900);
  });

  it('refuses a form with a file and an upload, or with neither', async () => {
    const id = randomUUID();
    expect(
      (await finish({ upload: id, size: '5' }, undefined, PDF)).status,
    ).toBe(400);
    expect((await finish({ upload: id })).status).toBe(400);
    expect((await finish({})).status).toBe(400);
    // A visitor has no pieces.
    expect((await finish({ upload: id, size: '5' })).status).toBe(409);
  });
});

describe('GET /api/usage', () => {
  it('tells the form the size and the characters this person can send', async () => {
    const db = await getDb();
    const { user, cookie } = await makeUser(db, 'usageuser@example.com');
    const read = async (headers: Record<string, string>): Promise<unknown> => {
      const response = await getUsage(
        new Request('http://localhost/api/usage', { headers }),
      );
      return response.json();
    };
    expect(await read({})).toMatchObject({
      maxFileBytes: 4 * MB,
      maxTextChars: 20_000,
      textLimits: { question: 300, subject: 1000, followup: 1000 },
    });
    await setTextCap(db, user.id, {
      questionMaxChars: 400,
      subjectMaxChars: 500,
      followupMaxChars: 600,
    });
    await setUploadCap(db, user.id, {
      uploadCapped: true,
      uploadMaxBytes: 10 * MB,
      uploadMaxChars: 50_000,
    });
    expect(await read({ cookie })).toMatchObject({
      maxFileBytes: 10 * MB,
      maxTextChars: 50_000,
      textLimits: { question: 400, subject: 500, followup: 600 },
    });
    const admin = await makeUser(db, 'usageboss@example.com', 'admin');
    expect(await read({ cookie: admin.cookie })).toMatchObject({
      maxFileBytes: 25 * MB,
      maxTextChars: 500_000,
    });
  });
});
