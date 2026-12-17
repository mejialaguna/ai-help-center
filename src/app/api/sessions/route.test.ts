/** @jest-environment node */
import { findArticle } from '@/lib/documents';
import { getSession } from '@/lib/sources/sessions';
import type { AiStreamEvent } from '@/lib/ai/types';

import { POST as askAi } from '../ai/route';
import { POST } from './route';

// The route handler runs in process. Text sessions need no network. The URL
// tests use addresses the guard blocks before any connection.

const TEXT = `Refund rules

You can refund a payment for up to 180 days after it was made.

A credit note lowers what the customer owes on future invoices.`;

let ip = 0;

function post(
  body: unknown,
  headers: Record<string, string> = {},
): Promise<Response> {
  ip += 1;
  return POST(
    new Request('http://localhost/api/sessions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        origin: 'http://localhost',
        'x-forwarded-for': `203.0.113.${ip}`,
        ...headers,
      },
      body: JSON.stringify(body),
    }),
  );
}

async function errorOf(response: Response): Promise<string> {
  return ((await response.json()) as { error: string }).error;
}

describe('POST /api/sessions', () => {
  it('turns pasted text into a session the AI route can read', async () => {
    const response = await post({ type: 'text', text: TEXT });
    expect(response.status).toBe(201);
    const { slug } = (await response.json()) as { slug: string };
    expect(slug).toMatch(/^refund-rules-[0-9a-f]{12}$/);

    const session = getSession(slug);
    expect(session?.source).toEqual({ kind: 'text' });
    expect(session?.article.title).toBe('Refund rules');
    expect(findArticle(slug)?.paragraphs).toHaveLength(2);

    const answer = await askAi(
      new Request('http://localhost/api/ai', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          origin: 'http://localhost',
          'x-forwarded-for': `198.51.100.${ip}`,
        },
        body: JSON.stringify({
          kind: 'ask',
          slug,
          question: 'How long can I refund a payment?',
        }),
      }),
    );
    const events = (await answer.text())
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as AiStreamEvent);
    const done = events.at(-1);
    expect(done?.type).toBe('done');
    if (done?.type === 'done') {
      expect(done.outcome.citations[0]?.paragraph).toBe(0);
    }
  });

  it('accepts text over the AI limit, keeps the start, and says so', async () => {
    const paragraph = 'Refunds go back to the card that paid. '
      .repeat(25)
      .trim();
    const text = Array.from({ length: 30 }, () => paragraph).join('\n\n');
    expect(text.length).toBeGreaterThan(20_000);

    const response = await post({ type: 'text', text });
    expect(response.status).toBe(201);
    const { slug, partial } = (await response.json()) as {
      slug: string;
      partial: boolean;
    };
    expect(partial).toBe(true);
    const limits = getSession(slug)?.limits;
    expect(limits?.totalChars).toBe(text.length);
    expect(limits?.keptChars).toBeLessThanOrEqual(20_000);
    expect(limits?.pageCut).toBe(false);
  });

  it('refuses text that is too short', async () => {
    const response = await post({ type: 'text', text: 'Too short.' });
    expect(response.status).toBe(400);
  });

  it('refuses a body that is too large before it parses it', async () => {
    const response = await post(
      { type: 'text', text: TEXT },
      { 'content-length': String(2 * 1024 * 1024) },
    );
    expect(response.status).toBe(413);
  });

  it.each([
    'http://localhost/',
    'http://169.254.169.254/latest/meta-data/',
    'http://[::1]/admin',
  ])('blocks the private address %s', async (url) => {
    const response = await post({ type: 'url', url });
    expect(response.status).toBe(400);
    expect(await errorOf(response)).toMatch(/not allowed/);
  });

  it('refuses a URL that is not http or https', async () => {
    const response = await post({ type: 'url', url: 'file:///etc/passwd' });
    expect(response.status).toBe(400);
    expect(await errorOf(response)).toMatch(/http:\/\/ or https:\/\//);
  });

  it('rate limits new sessions per visitor', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 6; i += 1) {
      const response = await POST(
        new Request('http://localhost/api/sessions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            origin: 'http://localhost',
            'x-forwarded-for': '192.0.2.99',
          },
          body: JSON.stringify({ type: 'text', text: TEXT }),
        }),
      );
      statuses.push(response.status);
    }
    expect(statuses).toEqual([201, 201, 201, 201, 201, 429]);
  });
});
