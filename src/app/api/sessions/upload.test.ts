/** @jest-environment node */
import { eq } from 'drizzle-orm';

import { setUploadCap } from '@/lib/admin';
import { runAi } from '@/lib/ai/run';
import type * as RunModule from '@/lib/ai/run';
import { getDb } from '@/lib/db/client';
import { helpSessionFiles, helpSessions } from '@/lib/db/schema';
import { readImage } from '@/lib/sources/read-image';
import type * as ReadImageModule from '@/lib/sources/read-image';
import { MAX_FILE_BYTES } from '@/lib/sources/limits';
import { getSession, saveSessionFile } from '@/lib/sources/sessions';
import type * as SessionsModule from '@/lib/sources/sessions';
import { makePdf, PNG_BYTES } from '@/test/pdf';
import { makeUser } from '@/test/server';

import { POST as askAi } from '../ai/route';
import { GET as getFile } from './[slug]/file/route';
import { POST } from './route';

// The real image reader; a test can give one answer. Its own tests
// (src/lib/sources/read-image.test.ts) cover the AI call and the money.
jest.mock('@/lib/sources/read-image', () => {
  const actual = jest.requireActual<typeof ReadImageModule>(
    '@/lib/sources/read-image',
  );
  return { ...actual, readImage: jest.fn(actual.readImage) };
});
const readImageMock = jest.mocked(readImage);

// The real runAi, watched, to see the task a lesson sends.
jest.mock('@/lib/ai/run', () => {
  const actual = jest.requireActual<typeof RunModule>('@/lib/ai/run');
  return { ...actual, runAi: jest.fn(actual.runAi) };
});
const runAiMock = jest.mocked(runAi);

// The real file save; a test can make it fail.
jest.mock('@/lib/sources/sessions', () => {
  const actual = jest.requireActual<typeof SessionsModule>(
    '@/lib/sources/sessions',
  );
  return { ...actual, saveSessionFile: jest.fn(actual.saveSessionFile) };
});
const saveSessionFileMock = jest.mocked(saveSessionFile);

async function sessionCount(): Promise<number> {
  const db = await getDb();
  return (await db.select({ id: helpSessions.id }).from(helpSessions)).length;
}

const PDF = makePdf([
  [
    'Refund rules',
    'You can refund a payment for up to 180 days after it was made, to',
    'the card that paid it.',
    'A credit note lowers what the customer owes on future invoices, and',
    'it is made for every refund.',
  ],
]);

let ip = 0;

function upload(
  fields: Record<string, string>,
  files: { name: string; bytes: Uint8Array; type?: string }[],
  headers: Record<string, string> = {},
): Promise<Response> {
  ip += 1;
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    form.append(key, value);
  }
  for (const file of files) {
    form.append(
      'file',
      new File([new Uint8Array(file.bytes)], file.name, {
        type: file.type ?? '',
      }),
    );
  }
  return POST(
    new Request('http://localhost/api/sessions', {
      method: 'POST',
      headers: {
        origin: 'http://localhost',
        'x-forwarded-for': `192.0.2.${ip}`,
        ...headers,
      },
      body: form,
    }),
  );
}

function openFile(slug: string, cookie?: string): Promise<Response> {
  ip += 1;
  return getFile(
    new Request(`http://localhost/api/sessions/${slug}/file`, {
      headers: {
        'x-forwarded-for': `192.0.2.${ip}`,
        ...(cookie ? { cookie } : {}),
      },
    }),
    { params: Promise.resolve({ slug }) },
  );
}

function visitorCookie(response: Response): string {
  const match = /ahc_visitor=([0-9a-f-]{36})/.exec(
    response.headers.get('set-cookie') ?? '',
  );
  if (!match?.[1]) {
    throw new Error('no visitor cookie');
  }
  return `ahc_visitor=${match[1]}`;
}

async function body(response: Response): Promise<{
  slug?: string;
  error?: string;
  code?: string;
}> {
  return (await response.json()) as {
    slug?: string;
    error?: string;
    code?: string;
  };
}

describe('POST /api/sessions with a file', () => {
  it('reads a PDF into a session, keeps the file for its owner only, and the AI answers from it', async () => {
    const response = await upload({ type: 'file' }, [
      { name: 'Refunds.pdf', bytes: PDF, type: 'application/pdf' },
    ]);
    expect(response.status).toBe(201);
    const { slug } = await body(response);
    if (!slug) throw new Error('no slug');
    const cookie = visitorCookie(response);

    const db = await getDb();
    const visitorId = cookie.split('=')[1] ?? '';
    const session = await getSession(db, slug, {
      kind: 'visitor',
      visitorId,
    });
    expect(session?.source).toEqual({ kind: 'file', name: 'Refunds.pdf' });
    expect(session?.article.title).toBe('Refunds');
    expect(session?.article.paragraphs).toEqual([
      'Refund rules',
      'You can refund a payment for up to 180 days after it was made, to the card that paid it.',
      'A credit note lowers what the customer owes on future invoices, and it is made for every refund.',
    ]);

    const file = await openFile(slug, cookie);
    expect(file.status).toBe(200);
    expect(file.headers.get('content-type')).toBe('application/pdf');
    expect(file.headers.get('x-content-type-options')).toBe('nosniff');
    expect(file.headers.get('content-disposition')).toContain(
      'filename="Refunds.pdf"',
    );
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(PDF);

    // Anyone else, or no one, gets the same answer as for no file at all.
    expect((await openFile(slug)).status).toBe(404);
    expect(
      (await openFile(slug, 'ahc_visitor=00000000-0000-4000-8000-000000000000'))
        .status,
    ).toBe(404);

    const answer = await askAi(
      new Request('http://localhost/api/ai', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          origin: 'http://localhost',
          'x-forwarded-for': `198.51.100.${ip}`,
          cookie,
        },
        body: JSON.stringify({
          kind: 'ask',
          slug,
          question: 'How long can I refund a payment?',
        }),
      }),
    );
    expect(answer.status).toBe(200);
    expect(await answer.text()).toContain('180 days');
  });

  it('deletes the file with its session', async () => {
    const response = await upload({ type: 'file' }, [
      { name: 'Refunds.pdf', bytes: PDF },
    ]);
    const { slug } = await body(response);
    const db = await getDb();
    const [row] = await db
      .select({ id: helpSessions.id })
      .from(helpSessions)
      .where(eq(helpSessions.slug, slug ?? ''));
    if (!row) throw new Error('no session');
    await db.delete(helpSessions).where(eq(helpSessions.id, row.id));
    expect(
      await db
        .select()
        .from(helpSessionFiles)
        .where(eq(helpSessionFiles.sessionId, row.id)),
    ).toEqual([]);
  });

  it('trusts the bytes, not the name or the browser’s type', async () => {
    const svg = new TextEncoder().encode(
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
    );
    const response = await upload({ type: 'file' }, [
      { name: 'photo.png', bytes: svg, type: 'image/png' },
    ]);
    expect(response.status).toBe(415);
    expect((await body(response)).error).toContain('PDF, PNG, JPG or WebP');
  });

  it('refuses an empty file, a file past the limit, two files, or an unknown field', async () => {
    expect(
      (
        await upload({ type: 'file' }, [
          { name: 'empty.pdf', bytes: new Uint8Array() },
        ])
      ).status,
    ).toBe(413);
    const big = new Uint8Array(MAX_FILE_BYTES + 1);
    big.set(new TextEncoder().encode('%PDF-1.4'));
    expect(
      (await upload({ type: 'file' }, [{ name: 'big.pdf', bytes: big }]))
        .status,
    ).toBe(413);
    expect(
      (
        await upload({ type: 'file' }, [
          { name: 'a.pdf', bytes: PDF },
          { name: 'b.pdf', bytes: PDF },
        ])
      ).status,
    ).toBe(400);
    expect(
      (
        await upload({ type: 'file', owner: 'someone-else' }, [
          { name: 'a.pdf', bytes: PDF },
        ])
      ).status,
    ).toBe(400);
    expect((await upload({ type: 'file' }, [])).status).toBe(400);
  });

  it('refuses a form from another site', async () => {
    const response = await upload(
      { type: 'file' },
      [{ name: 'Refunds.pdf', bytes: PDF }],
      { origin: 'https://evil.example' },
    );
    expect(response.status).toBe(403);
  });

  it('says so when a PDF has no text, as a scan has none', async () => {
    const response = await upload({ type: 'file' }, [
      { name: 'Scan.pdf', bytes: makePdf([[]]) },
    ]);
    expect(response.status).toBe(422);
    expect((await body(response)).error).toContain('no text in that file');
  });

  it('refuses an image in demo mode, before any AI call', async () => {
    const response = await upload({ type: 'file' }, [
      { name: 'photo.png', bytes: PNG_BYTES },
    ]);
    expect(response.status).toBe(422);
    expect((await body(response)).error).toContain('demo mode');
    expect(runAiMock).not.toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'read_image' }),
      expect.anything(),
    );
  });

  it('makes a session from the text the AI read in an image', async () => {
    readImageMock.mockResolvedValueOnce({
      ok: true,
      text: 'Invoice 42\n\nThe total due is $120, paid by card on 3 March, with no late fee added.',
      truncated: false,
    });
    const response = await upload({ type: 'file' }, [
      { name: 'invoice.png', bytes: PNG_BYTES },
    ]);
    expect(response.status).toBe(201);
    const { slug } = await body(response);
    const file = await openFile(slug ?? '', visitorCookie(response));
    expect(file.headers.get('content-type')).toBe('image/png');
    expect(file.headers.get('content-security-policy')).toContain('sandbox');
    expect(readImageMock).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ kind: 'visitor' }),
      { type: 'image/png', data: Buffer.from(PNG_BYTES).toString('base64') },
      expect.anything(),
    );
  });

  it('cuts the text of an image at the user’s own character cap', async () => {
    const db = await getDb();
    const { user, cookie } = await makeUser(db, 'imagecap@example.com');
    await setUploadCap(db, user.id, {
      uploadCapped: true,
      uploadMaxBytes: null,
      uploadMaxChars: 1000,
    });
    readImageMock.mockResolvedValueOnce({
      ok: true,
      text: Array.from(
        { length: 40 },
        (_, index) => `Line ${index + 1} of the made-up letter is here.`,
      ).join('\n\n'),
      truncated: false,
    });
    const response = await upload(
      { type: 'file' },
      [{ name: 'letter.png', bytes: PNG_BYTES }],
      { cookie },
    );
    expect(response.status).toBe(201);
    const answer = (await response.json()) as {
      slug: string;
      partial: boolean;
    };
    expect(answer.partial).toBe(true);
    const session = await getSession(db, answer.slug, {
      kind: 'user',
      userId: user.id,
    });
    expect(session?.limits.keptChars).toBeLessThanOrEqual(1000);
    expect(session?.limits.keptChars).toBeGreaterThan(900);
  });

  it('passes on a cap the image read reached', async () => {
    readImageMock.mockResolvedValueOnce({ ok: false, reason: 'cap' });
    const response = await upload({ type: 'file' }, [
      { name: 'invoice.png', bytes: PNG_BYTES },
    ]);
    expect(response.status).toBe(429);
    expect((await body(response)).code).toBe('cap_reached');
  });

  it('says try again when the database fails during an image read', async () => {
    const quiet = jest.spyOn(console, 'error').mockImplementation(() => {});
    readImageMock.mockRejectedValueOnce(new Error('made-up database failure'));
    const response = await upload({ type: 'file' }, [
      { name: 'invoice.png', bytes: PNG_BYTES },
    ]);
    expect(response.status).toBe(503);
    expect((await body(response)).error).toBe(
      'The service is not available right now. Try again.',
    );
    quiet.mockRestore();
  });

  it('charges the image read to the visitor who owns the new session', async () => {
    readImageMock.mockResolvedValueOnce({
      ok: true,
      text: 'Invoice 42\n\nThe total due is $120, paid by card on 3 March, with no late fee added.',
      truncated: false,
    });
    const response = await upload({ type: 'file' }, [
      { name: 'invoice.png', bytes: PNG_BYTES },
    ]);
    expect(response.status).toBe(201);
    const visitorId = visitorCookie(response).split('=')[1];
    expect(readImageMock).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ kind: 'visitor', visitorId }),
      expect.anything(),
      expect.anything(),
    );
  });

  it('refuses a damaged PDF', async () => {
    const quiet = jest.spyOn(console, 'error').mockImplementation(() => {});
    const response = await upload({ type: 'file' }, [
      {
        name: 'Broken.pdf',
        bytes: new TextEncoder().encode('%PDF-1.4\nnot really a pdf'),
      },
    ]);
    expect(response.status).toBe(422);
    expect((await body(response)).error).toContain('could not read that PDF');
    quiet.mockRestore();
  });

  it.each([
    ['budget', 429, 'AI budget for today'],
    ['failed', 502, 'could not read that image'],
  ] as const)(
    'passes on an image read that ends in %s',
    async (reason, status, message) => {
      readImageMock.mockResolvedValueOnce({ ok: false, reason });
      const response = await upload({ type: 'file' }, [
        { name: 'invoice.png', bytes: PNG_BYTES },
      ]);
      expect(response.status).toBe(status);
      expect((await body(response)).error).toContain(message);
    },
  );

  it('deletes the new session again when its file cannot be saved', async () => {
    const quiet = jest.spyOn(console, 'error').mockImplementation(() => {});
    const before = await sessionCount();
    saveSessionFileMock.mockRejectedValueOnce(
      new Error('made-up database failure'),
    );
    const response = await upload({ type: 'file' }, [
      { name: 'Refunds.pdf', bytes: PDF },
    ]);
    expect(response.status).toBe(503);
    expect(await sessionCount()).toBe(before);
    quiet.mockRestore();
  });
});

describe('GET /api/sessions/<slug>/file', () => {
  it('limits one client to 20 reads a minute', async () => {
    const read = (): Promise<Response> =>
      getFile(
        new Request('http://localhost/api/sessions/none-abc123/file', {
          headers: { 'x-forwarded-for': '203.0.113.77' },
        }),
        { params: Promise.resolve({ slug: 'none-abc123' }) },
      );
    for (let count = 0; count < 20; count += 1) {
      expect((await read()).status).toBe(404);
    }
    const limited = await read();
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toMatch(/^\d+$/);
  });

  it('gives no file once its session has expired, to its owner either', async () => {
    const response = await upload({ type: 'file' }, [
      { name: 'Refunds.pdf', bytes: PDF },
    ]);
    const { slug } = await body(response);
    if (!slug) throw new Error('no slug');
    const cookie = visitorCookie(response);
    expect((await openFile(slug, cookie)).status).toBe(200);

    const db = await getDb();
    await db
      .update(helpSessions)
      .set({ expiresAt: new Date(Date.now() - 60_000) })
      .where(eq(helpSessions.slug, slug));
    expect((await openFile(slug, cookie)).status).toBe(404);
  });
});

describe('POST /api/sessions with a file for a lesson', () => {
  it('asks a visitor to sign in', async () => {
    const response = await upload({ type: 'lesson' }, [
      { name: 'Refunds.pdf', bytes: PDF },
    ]);
    expect(response.status).toBe(401);
  });

  it('keeps the file text with the lesson, and every request of the lesson sends it', async () => {
    const db = await getDb();
    const { user, cookie } = await makeUser(db, 'filelearner@example.com');
    const response = await upload(
      { type: 'lesson', subject: '', teacher: 'general' },
      [{ name: 'Refunds.pdf', bytes: PDF }],
      { cookie },
    );
    expect(response.status).toBe(201);
    const { slug } = await body(response);
    if (!slug) throw new Error('no slug');
    const session = await getSession(db, slug, {
      kind: 'user',
      userId: user.id,
    });
    // No subject: the file name stands in.
    expect(session?.article.title).toBe('Refunds');
    expect(session?.source.kind).toBe('lesson');
    expect(session?.article.paragraphs).toHaveLength(3);
    expect((await openFile(slug, cookie)).status).toBe(200);

    runAiMock.mockClear();
    const lesson = await askAi(
      new Request('http://localhost/api/ai', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          origin: 'http://localhost',
          'x-forwarded-for': `198.51.100.${ip}`,
          cookie,
        },
        body: JSON.stringify({ kind: 'lesson', slug }),
      }),
    );
    expect(lesson.status).toBe(200);
    await lesson.text();
    expect(runAiMock).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'lesson',
        subject: 'Refunds',
        material: expect.stringContaining('180 days') as unknown,
      }),
      expect.anything(),
    );

    const followup = await askAi(
      new Request('http://localhost/api/ai', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          origin: 'http://localhost',
          'x-forwarded-for': `198.51.100.${ip}`,
          cookie,
        },
        body: JSON.stringify({
          kind: 'followup',
          slug,
          question: 'What is a credit note for?',
        }),
      }),
    );
    expect(followup.status).toBe(200);
    await followup.text();
    expect(runAiMock).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'followup',
        material: expect.stringContaining('180 days') as unknown,
      }),
      expect.anything(),
    );
  });

  it('refuses a file with no text, and takes one with a short text', async () => {
    const db = await getDb();
    const { cookie } = await makeUser(db, 'shortfile@example.com');
    const empty = await upload(
      { type: 'lesson', subject: 'My homework' },
      [{ name: 'Scan.pdf', bytes: makePdf([[]]) }],
      { cookie },
    );
    expect(empty.status).toBe(422);
    expect((await body(empty)).error).toContain('no text in that file');

    // Shorter than a session needs (MIN_DOCUMENT_CHARS), enough for a lesson.
    const short = await upload(
      { type: 'lesson', subject: 'My homework' },
      [{ name: 'Sum.pdf', bytes: makePdf([['What is 7 x 8?']]) }],
      { cookie },
    );
    expect(short.status).toBe(201);
  });

  it('keeps with the lesson that its file was cut', async () => {
    const db = await getDb();
    const { user, cookie } = await makeUser(db, 'cutlearner@example.com');
    readImageMock.mockResolvedValueOnce({
      ok: true,
      text: 'Question 1: What is 7 x 8?',
      truncated: true,
    });
    const response = await upload(
      { type: 'lesson', subject: 'My homework' },
      [{ name: 'sheet.png', bytes: PNG_BYTES }],
      { cookie },
    );
    expect(response.status).toBe(201);
    const session = await getSession(db, (await body(response)).slug ?? '', {
      kind: 'user',
      userId: user.id,
    });
    expect(session?.limits.pageCut).toBe(true);
    // The image read is paid by the learner the lesson is saved for.
    expect(readImageMock).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({
        kind: 'user',
        user: expect.objectContaining({ id: user.id }) as unknown,
      }),
      expect.anything(),
      expect.anything(),
    );
  });

  it('says try again when the database fails during an image read', async () => {
    const quiet = jest.spyOn(console, 'error').mockImplementation(() => {});
    const db = await getDb();
    const { cookie } = await makeUser(db, 'imagelearner@example.com');
    readImageMock.mockRejectedValueOnce(new Error('made-up database failure'));
    const response = await upload(
      { type: 'lesson', subject: 'My homework' },
      [{ name: 'sum.png', bytes: PNG_BYTES }],
      { cookie },
    );
    expect(response.status).toBe(503);
    quiet.mockRestore();
  });

  it('keeps the subject the learner typed', async () => {
    const db = await getDb();
    const { user, cookie } = await makeUser(db, 'asker@example.com');
    const response = await upload(
      { type: 'lesson', subject: 'What is a credit note?' },
      [{ name: 'Refunds.pdf', bytes: PDF }],
      { cookie },
    );
    const { slug } = await body(response);
    const session = await getSession(db, slug ?? '', {
      kind: 'user',
      userId: user.id,
    });
    expect(session?.article.title).toBe('What is a credit note?');
  });
});
