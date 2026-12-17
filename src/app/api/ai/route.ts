import { z } from 'zod';

import { env } from '@/env';
import { anthropicProvider, MAX_TOKENS } from '@/lib/ai/anthropic-provider';
import { budgetCostUsd, reserveCostUsd } from '@/lib/ai/cost';
import { createMockProvider } from '@/lib/ai/mock-provider';
import { runAi } from '@/lib/ai/run';
import type { AiErrorCode, AiStreamEvent, AiTask } from '@/lib/ai/types';
import { budgetReached, consumeAiRequest } from '@/lib/caps';
import { clientKey } from '@/lib/client-key';
import { getDb } from '@/lib/db/client';
import type { Db } from '@/lib/db/client';
import { articleText } from '@/content/articles';
import { findArticle } from '@/lib/documents';
import { logEvent } from '@/lib/events';
import { actorOf, resolveIdentity } from '@/lib/identity';
import { recordMetric } from '@/lib/metrics';
import { RateLimiter } from '@/lib/rate-limit';
import { isJson, isSameOrigin } from '@/lib/security/origin';
import { addSpend, utcDay } from '@/lib/usage';

const bodySchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('summary'), slug: z.string().max(80) }),
  z.object({
    kind: z.literal('ask'),
    slug: z.string().max(80),
    // The length limit bounds cost and leaves little room for prompt tricks.
    question: z.string().trim().min(3).max(300),
  }),
]);

const mockProvider = createMockProvider({ chunkDelayMs: 20 });
const provider =
  env.AI_PROVIDER === 'anthropic' ? anthropicProvider : mockProvider;
const fallback = provider === mockProvider ? undefined : mockProvider;

const limiter = new RateLimiter(env.AI_RATE_LIMIT_PER_MINUTE, 60_000);

function refuse(
  status: number,
  message: string,
  code: AiErrorCode | undefined,
  headers: Headers = new Headers(),
  extra: Record<string, unknown> = {},
): Response {
  headers.set('Content-Type', 'application/json');
  return new Response(JSON.stringify({ error: message, code, ...extra }), {
    status,
    headers,
  });
}

/** Who is asking, whether their cap allows it, and whether to use demo mode. */
async function admit(
  db: Db,
  request: Request,
  day: string,
): Promise<{
  actor: string;
  cap: Awaited<ReturnType<typeof consumeAiRequest>>;
  headers: Headers;
  overBudget: boolean;
}> {
  const { identity, setCookies } = await resolveIdentity(db, request);
  const headers = new Headers();
  for (const cookie of setCookies) {
    headers.append('Set-Cookie', cookie);
  }
  const cap = await consumeAiRequest(db, identity, day);
  // Past the daily budget, the whole site answers in demo mode until the
  // next UTC day. Demo mode costs nothing.
  const overBudget =
    cap.allowed && provider !== mockProvider && (await budgetReached(db, day));
  return { actor: actorOf(identity), cap, headers, overBudget };
}

export async function POST(request: Request): Promise<Response> {
  // Another site can make a browser send a plain-text POST here with no
  // preflight. Lax cookies stay home, but the IP count and the spend would
  // still go up. Only this site's own JSON requests pass.
  if (!isSameOrigin(request) || !isJson(request)) {
    return refuse(403, 'Request refused.', undefined);
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return refuse(400, 'Invalid request.', undefined);
  }
  const body = parsed.data;

  const article = findArticle(body.slug);
  if (!article) {
    return refuse(404, 'Article not found.', undefined);
  }

  const limit = limiter.check(clientKey(request));
  if (!limit.allowed) {
    recordMetric({
      at: Date.now(),
      kind: body.kind,
      slug: body.slug,
      status: 'rate_limited',
    });
    return refuse(
      429,
      'Too many requests. Try again in a minute.',
      'rate_limited',
      new Headers({ 'Retry-After': String(limit.retryAfterSeconds) }),
    );
  }

  // The cap and the budget live in the database. Without it, refuse: an
  // open door here would be an open API bill.
  const day = utcDay();
  let db: Db;
  let gate: Awaited<ReturnType<typeof admit>>;
  try {
    db = await getDb();
    gate = await admit(db, request, day);
  } catch (error) {
    // eslint-disable-next-line no-console -- server log for a database failure
    console.error('Database unavailable', error);
    return refuse(
      503,
      'The service is not available right now. Try again.',
      undefined,
    );
  }
  const { actor, cap, headers, overBudget } = gate;

  if (!cap.allowed) {
    await logEvent(db, {
      type: 'ai.request',
      status: 'cap_reached',
      actor,
      detail: { kind: body.kind, slug: body.slug, limit: cap.usage.limit },
    });
    return refuse(
      429,
      `You have used all ${cap.usage.limit ?? 0} of today's AI requests.`,
      'cap_reached',
      headers,
      { usage: cap.usage },
    );
  }

  const served = overBudget ? mockProvider : provider;

  // Hold the most this call can cost against today's budget before it runs.
  // Requests in flight then count, and a call that fails or is cancelled
  // keeps the charge, since the API may bill it. Corrected on success.
  const reserved =
    served === mockProvider
      ? 0
      : reserveCostUsd(
          articleText(article).length +
            (body.kind === 'ask' ? body.question.length : 0),
          MAX_TOKENS,
          env.AI_MODEL,
        );
  try {
    await addSpend(db, day, reserved);
  } catch (error) {
    // eslint-disable-next-line no-console -- server log for a database failure
    console.error('Database unavailable', error);
    return refuse(
      503,
      'The service is not available right now. Try again.',
      undefined,
    );
  }

  const task: AiTask =
    body.kind === 'ask'
      ? { kind: 'ask', article, question: body.question }
      : { kind: 'summary', article };

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller): Promise<void> {
      const send = (event: AiStreamEvent): void => {
        controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      };

      try {
        const outcome = await runAi(task, {
          provider: served,
          fallback: overBudget ? undefined : fallback,
          signal: request.signal,
          onText: (text) => {
            send({ type: 'text', text });
          },
        });
        recordMetric({
          at: Date.now(),
          kind: body.kind,
          slug: body.slug,
          status: outcome.status,
          outcome,
        });
        // A fallback answer means the model call failed: keep the hold.
        if (reserved > 0 && !outcome.degraded) {
          const actual = outcome.cached
            ? 0
            : budgetCostUsd(outcome.usage, outcome.model);
          await addSpend(db, day, actual - reserved);
        }
        await logEvent(db, {
          type: 'ai.request',
          status: overBudget ? 'budget_demo' : 'ok',
          actor,
          detail: {
            kind: body.kind,
            slug: body.slug,
            provider: outcome.provider,
            result: outcome.status,
            cached: outcome.cached,
            degraded: outcome.degraded,
            costUsd: outcome.costUsd,
          },
        });
        send({
          type: 'done',
          outcome,
          usage: cap.usage,
          ...(overBudget ? { budgetReached: true } : {}),
        });
        controller.close();
      } catch (error) {
        if (request.signal.aborted) {
          // The reader left. There is no one to answer and nothing failed.
          return;
        }
        // eslint-disable-next-line no-console -- server log for a failed AI call
        console.error('AI request failed', error);
        recordMetric({
          at: Date.now(),
          kind: body.kind,
          slug: body.slug,
          status: 'error',
        });
        await logEvent(db, {
          type: 'ai.request',
          status: 'failed',
          actor,
          detail: { kind: body.kind, slug: body.slug },
        });
        send({
          type: 'error',
          message: 'The AI service is not available right now. Try again.',
        });
        controller.close();
      }
    },
  });

  headers.set('Content-Type', 'application/x-ndjson; charset=utf-8');
  headers.set('Cache-Control', 'no-store');
  return new Response(stream, { headers });
}
