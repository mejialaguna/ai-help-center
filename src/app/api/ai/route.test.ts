/** @jest-environment node */
import { env } from '@/env';
import { getDb } from '@/lib/db/client';
import { createSession, listTurns } from '@/lib/sources/sessions';
import { summarizeMetrics } from '@/lib/metrics';
import type { AiStreamEvent } from '@/lib/ai/types';

import { POST } from './route';

// These tests call the route handler in process, with the default mock
// provider. Nothing here opens a port or calls an API.

function post(body: unknown, ip: string): Promise<Response> {
  return POST(
    new Request('http://localhost/api/ai', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        origin: 'http://localhost',
        'x-forwarded-for': ip,
      },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  );
}

async function readEvents(response: Response): Promise<AiStreamEvent[]> {
  const text = await response.text();
  return text
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as AiStreamEvent);
}

const question = {
  kind: 'ask',
  slug: 'payment-reminders',
  question: 'When do reminders stop?',
};

describe('POST /api/ai', () => {
  it('rejects a body that is not valid', async () => {
    const tooShort = await post({ ...question, question: 'a' }, '10.0.0.1');
    const notJson = await post('not json', '10.0.0.1');
    const noKind = await post({ slug: 'payment-reminders' }, '10.0.0.1');

    expect(tooShort.status).toBe(400);
    expect(notJson.status).toBe(400);
    expect(noKind.status).toBe(400);
  });

  it('answers 404 for an article that does not exist', async () => {
    const response = await post({ kind: 'summary', slug: 'nope' }, '10.0.0.1');

    expect(response.status).toBe(404);
  });

  it('streams the answer as text lines, then one done line', async () => {
    const response = await post(question, '10.0.0.2');
    const events = await readEvents(response);

    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toContain(
      'application/x-ndjson',
    );

    const done = events.at(-1);
    if (done?.type !== 'done') {
      throw new Error('The last line must be the done event');
    }
    const streamed = events
      .slice(0, -1)
      .map((event) => (event.type === 'text' ? event.text : ''))
      .join('');
    expect(events.length).toBeGreaterThan(2);
    expect(streamed).toBe(
      'Reminders stop as soon as an invoice is marked paid or void.',
    );
    expect(done.outcome).toMatchObject({
      text: streamed,
      citations: [{ citedText: streamed, paragraph: 2 }],
      provider: 'mock',
      status: 'ok',
      answered: true,
      cached: false,
      degraded: false,
      costUsd: 0,
    });
  });

  // The response cache is shared by every test in this file, so each test
  // asks its own question. A shared question would make them depend on order.
  it('serves the same question from the cache the second time', async () => {
    const body = {
      kind: 'ask',
      slug: 'team-roles',
      question: 'Which role can only read?',
    };

    const first = await readEvents(await post(body, '10.0.0.3'));
    const second = await readEvents(
      await post(
        { ...body, question: ' which ROLE can only   read? ' },
        '10.0.0.3',
      ),
    );

    expect(first.at(-1)).toMatchObject({
      type: 'done',
      outcome: { cached: false },
    });
    expect(second.at(-1)).toMatchObject({
      type: 'done',
      outcome: { cached: true },
    });
    // A cache hit sends the whole answer in one text line.
    expect(second).toHaveLength(2);
  });

  it('blocks a visitor past the limit and counts it in the metrics', async () => {
    const body = {
      kind: 'ask',
      slug: 'export-data',
      question: 'Who is allowed to start an export?',
    };
    const ip = '10.0.0.4';
    for (let i = 0; i < env.AI_RATE_LIMIT_PER_MINUTE; i += 1) {
      const response = await post(body, ip);
      expect(response.status).toBe(200);
      await response.text();
    }

    const blocked = await post(body, ip);
    const otherVisitor = await post(body, '10.0.0.5');
    await otherVisitor.text();

    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get('Retry-After'))).toBeGreaterThan(0);
    expect(otherVisitor.status).toBe(200);
    expect(summarizeMetrics().rateLimitedCount).toBe(1);
  });

  it('sets a visitor cookie and reports what is left today', async () => {
    const response = await post(
      { kind: 'summary', slug: 'export-data' },
      '192.0.2.50',
    );
    expect(response.headers.get('set-cookie')).toMatch(
      /^ahc_visitor=[0-9a-f-]{36};.*HttpOnly/,
    );
    const done = (await readEvents(response)).at(-1);
    expect(done).toMatchObject({
      type: 'done',
      usage: {
        kind: 'visitor',
        limit: env.ANON_DAILY_LIMIT,
        remaining: env.ANON_DAILY_LIMIT - 1,
      },
    });
  });

  it('refuses a visitor past the daily cap, even from new networks', async () => {
    const cookie = 'ahc_visitor=11111111-1111-4111-8111-111111111111';
    const summary = { kind: 'summary', slug: 'team-roles' };
    const send = (ip: string): Promise<Response> =>
      POST(
        new Request('http://localhost/api/ai', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            origin: 'http://localhost',
            'x-forwarded-for': ip,
            cookie,
          },
          body: JSON.stringify(summary),
        }),
      );

    for (let i = 0; i < env.ANON_DAILY_LIMIT; i += 1) {
      const response = await send(`198.18.0.${i + 1}`);
      expect(response.status).toBe(200);
      await response.text();
    }
    const blocked = await send('198.18.1.1');
    expect(blocked.status).toBe(429);
    expect(await blocked.json()).toMatchObject({
      code: 'cap_reached',
      usage: { remaining: 0, limit: env.ANON_DAILY_LIMIT },
    });
  });

  it.each([
    [
      'another site',
      { origin: 'https://evil.example', 'Content-Type': 'application/json' },
    ],
    ['no Origin header', { 'Content-Type': 'application/json' }],
    [
      'a plain-text body',
      { origin: 'http://localhost', 'Content-Type': 'text/plain' },
    ],
  ])(
    'refuses a request from %s before it counts anything',
    async (_, headers) => {
      const response = await POST(
        new Request('http://localhost/api/ai', {
          method: 'POST',
          headers: { ...headers, 'x-forwarded-for': '192.0.2.77' },
          body: JSON.stringify(question),
        }),
      );
      expect(response.status).toBe(403);
      expect(response.headers.get('set-cookie')).toBeNull();
    },
  );
});

describe('POST /api/ai with saved sessions', () => {
  const owner = '1d2e3f4a-5b6c-4d7e-8f9a-0b1c2d3e4f5a';
  const stranger = '9f8e7d6c-5b4a-4392-8170-6f5e4d3c2b1a';
  const document = {
    title: 'Refund rules',
    paragraphs: ['You can refund a payment for up to 180 days.'],
    totalChars: 45,
    truncated: false,
  };

  function postAs(
    body: unknown,
    visitorId: string,
    ip: string,
  ): Promise<Response> {
    return POST(
      new Request('http://localhost/api/ai', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          origin: 'http://localhost',
          'x-forwarded-for': ip,
          cookie: `ahc_visitor=${visitorId}`,
        },
        body: JSON.stringify(body),
      }),
    );
  }

  it("answers 404 for another owner's session and uses none of the daily cap", async () => {
    const db = await getDb();
    const session = await createSession(
      db,
      { kind: 'visitor', visitorId: owner },
      document,
      { kind: 'text' },
    );

    const refused = await postAs(
      { kind: 'summary', slug: session.article.slug },
      stranger,
      '10.0.9.1',
    );
    expect(refused.status).toBe(404);
    expect(await listTurns(db, session.id)).toHaveLength(0);

    // The stranger's first real request is still their first.
    const allowed = await postAs(
      { kind: 'summary', slug: 'payment-reminders' },
      stranger,
      '10.0.9.1',
    );
    const done = (await readEvents(allowed)).at(-1);
    expect(done?.type).toBe('done');
    if (done?.type === 'done') {
      expect(done.usage?.used).toBe(1);
    }
  });

  it("saves a finished answer to the owner's session", async () => {
    const db = await getDb();
    const session = await createSession(
      db,
      { kind: 'visitor', visitorId: owner },
      document,
      { kind: 'text' },
    );
    const response = await postAs(
      {
        kind: 'ask',
        slug: session.article.slug,
        question: 'How long can I refund a payment?',
      },
      owner,
      '10.0.9.2',
    );
    expect((await readEvents(response)).at(-1)?.type).toBe('done');
    expect(await listTurns(db, session.id)).toEqual([
      expect.objectContaining({
        kind: 'ask',
        question: 'How long can I refund a payment?',
        fallback: false,
      }),
    ]);
  });
});
