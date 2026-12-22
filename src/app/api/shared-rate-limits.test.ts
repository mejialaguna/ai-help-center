/** @jest-environment node */
import { randomUUID } from 'node:crypto';

import { articles } from '@/content/articles';
import { env } from '@/env';
import { getDb } from '@/lib/db/client';
import { rateLimits } from '@/lib/db/schema';
import { hashIp } from '@/lib/security/ip';
import { jsonRequest, nextIp } from '@/test/server';

import { POST as askAi } from './ai/route';
import { GET as readFile } from './sessions/[slug]/file/route';
import {
  DELETE as deleteSession,
  GET as readSession,
  PATCH as changeSession,
} from './sessions/[slug]/route';
import { GET as searchSessions, POST as createSession } from './sessions/route';
import { POST as requestTeacher } from './teacher-requests/route';
import { POST as suggestTeacher } from './teacher-suggestion/route';
import { POST as uploadPart } from './uploads/route';

const API = 'http://localhost/api';
const SLUG = 'refund-rules-0123456789abcdef';
const context = { params: Promise.resolve({ slug: SLUG }) };

function get(path: string, ip: string): Request {
  return new Request(`${API}${path}`, { headers: { 'x-forwarded-for': ip } });
}

function send(path: string, body: unknown, ip: string): Request {
  return jsonRequest(`${API}${path}`, body, { 'x-forwarded-for': ip });
}

const LIMITS: {
  name: string;
  route: string;
  max: number;
  call: (ip: string) => Promise<Response>;
}[] = [
  {
    name: 'ai',
    route: 'POST /api/ai',
    max: env.AI_RATE_LIMIT_PER_MINUTE,
    call: (ip) =>
      askAi(send('/ai', { kind: 'summary', slug: articles[0]?.slug }, ip)),
  },
  {
    name: 'session-create',
    route: 'POST /api/sessions',
    max: 5,
    call: (ip) =>
      createSession(
        send(
          '/sessions',
          { type: 'text', text: 'Refunds take 5 days to arrive. '.repeat(20) },
          ip,
        ),
      ),
  },
  {
    name: 'session-search',
    route: 'GET /api/sessions',
    max: 60,
    call: (ip) => searchSessions(get('/sessions?q=refund', ip)),
  },
  {
    name: 'session-read',
    route: 'GET /api/sessions/[slug]',
    max: 60,
    call: (ip) => readSession(get(`/sessions/${SLUG}`, ip), context),
  },
  {
    name: 'session-change',
    route: 'PATCH /api/sessions/[slug]',
    max: 30,
    call: (ip) =>
      changeSession(send(`/sessions/${SLUG}`, { name: 'New' }, ip), context),
  },
  {
    name: 'session-change',
    route: 'DELETE /api/sessions/[slug]',
    max: 30,
    call: (ip) => deleteSession(send(`/sessions/${SLUG}`, {}, ip), context),
  },
  {
    name: 'session-file',
    route: 'GET /api/sessions/[slug]/file',
    max: 20,
    call: (ip) => readFile(get(`/sessions/${SLUG}/file`, ip), context),
  },
  {
    name: 'teacher-request',
    route: 'POST /api/teacher-requests',
    max: 5,
    call: (ip) =>
      requestTeacher(send('/teacher-requests', { type: 'Chess' }, ip)),
  },
  {
    name: 'teacher-suggestion',
    route: 'POST /api/teacher-suggestion',
    max: 30,
    call: (ip) =>
      suggestTeacher(send('/teacher-suggestion', { subject: 'Chess' }, ip)),
  },
  {
    name: 'upload-part',
    route: 'POST /api/uploads',
    max: 60,
    call: (ip) =>
      uploadPart(
        new Request(`${API}/uploads?id=${randomUUID()}&size=1&part=0`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/octet-stream',
            origin: 'http://localhost',
            'x-forwarded-for': ip,
          },
          body: 'x',
        }),
      ),
  },
];

/** Requests this network already sent this minute, to another server. */
async function countedElsewhere(
  name: string,
  ip: string,
  count: number,
): Promise<void> {
  const db = await getDb();
  await db.insert(rateLimits).values({
    key: `${name}:${hashIp(ip)}`,
    count,
    resetsAt: new Date(Date.now() + 60_000),
  });
}

describe.each(LIMITS)('$route', ({ name, max, call }) => {
  it('answers 429 when other servers have counted up to the limit', async () => {
    const ip = nextIp();
    await countedElsewhere(name, ip, max);

    const response = await call(ip);

    expect(response.status).toBe(429);
    expect(Number(response.headers.get('Retry-After'))).toBeGreaterThan(0);
  });

  it('still lets the last request of the minute through', async () => {
    const ip = nextIp();
    await countedElsewhere(name, ip, max - 1);

    expect((await call(ip)).status).not.toBe(429);
  });
});
