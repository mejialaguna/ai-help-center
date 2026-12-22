import { env } from '@/env';
import { anthropicProvider, maxTokensFor } from '@/lib/ai/anthropic-provider';
import { budgetCostUsd, reserveCostUsd } from '@/lib/ai/cost';
import { NO_TEXT_REPLY } from '@/lib/ai/prompts';
import { runAi } from '@/lib/ai/run';
import type { AiProvider, ReadImageTask } from '@/lib/ai/types';
import {
  ADMIN_BUDGET_MULTIPLE,
  budgetReached,
  chargePerson,
  consumeAiRequest,
} from '@/lib/caps';
import type { UsageStatus } from '@/lib/caps';
import type { Db } from '@/lib/db/client';
import type { Identity } from '@/lib/identity';
import { addSpend, utcDay } from '@/lib/usage';

/**
 * The most input tokens one image read can take, for the cost hold. Claude
 * reads an image in squares of 28 x 28 pixels, one token each, and makes a
 * bigger image smaller first. On Claude 4.7 and later models (Haiku 5.5
 * included) one image is at most 4,784 tokens; the prompts add a few
 * hundred more. Source: the Vision page of the Claude docs.
 */
export const IMAGE_HOLD_TOKENS = 6_000;
/** The same, as characters: `reserveCostUsd` counts 3 characters a token. */
const IMAGE_HOLD_CHARS = IMAGE_HOLD_TOKENS * 3;

export type ImageReadResult =
  | {
      ok: true;
      /** The text in the image. Empty: it has none. */
      text: string;
      /** The reply hit the output limit, so the end may be missing. */
      truncated: boolean;
    }
  | {
      ok: false;
      /**
       * demo: no AI model is on. budget: the site's AI budget for today is
       * spent. cap: the person's own requests or allowance are spent.
       * failed: the model failed or declined.
       */
      reason: 'demo' | 'budget' | 'cap' | 'failed';
      usage?: UsageStatus;
    };

/**
 * Reads the text in an uploaded image with one AI call, through `runAi`.
 * It counts as one AI request for the person, and is paid as every AI
 * request is: the most it can cost is held against the person's allowance
 * and the site's budget first, then both are set to the real cost. A call
 * that fails keeps the site's hold, since the API may bill it; the person
 * gets theirs back, since they got no text. A cancelled call keeps both.
 */
export async function readImage(
  db: Db,
  identity: Identity,
  image: ReadImageTask['image'],
  options: { signal?: AbortSignal; provider?: AiProvider } = {},
): Promise<ImageReadResult> {
  const provider =
    options.provider ??
    (env.AI_PROVIDER === 'anthropic' ? anthropicProvider : undefined);
  if (!provider) {
    return { ok: false, reason: 'demo' };
  }
  const day = utcDay();
  const isAdmin = identity.kind === 'user' && identity.user.role === 'admin';
  if (await budgetReached(db, day, isAdmin ? ADMIN_BUDGET_MULTIPLE : 1)) {
    return { ok: false, reason: 'budget' };
  }
  const task: ReadImageTask = { kind: 'read_image', image };
  const model = env.AI_FILE_MODEL;
  const hold = reserveCostUsd(IMAGE_HOLD_CHARS, maxTokensFor(task), model);
  const cap = await consumeAiRequest(db, identity, day, hold);
  if (!cap.allowed) {
    return { ok: false, reason: 'cap', usage: cap.usage };
  }
  try {
    await addSpend(db, day, hold);
  } catch (caught) {
    await chargePerson(db, identity, day, 0 - cap.heldUsd).catch(
      () => undefined,
    );
    throw caught;
  }
  try {
    const outcome = await runAi(task, {
      provider,
      model,
      // One person's private image: never cached.
      useCache: false,
      ...(options.signal ? { signal: options.signal } : {}),
    });
    const actual = budgetCostUsd(outcome.usage, outcome.model);
    await addSpend(db, day, actual - hold);
    await chargePerson(db, identity, day, actual - cap.heldUsd);
    if (outcome.status === 'refused') {
      return { ok: false, reason: 'failed' };
    }
    const text = outcome.text.trim();
    return {
      ok: true,
      text: text === NO_TEXT_REPLY ? '' : text,
      truncated: outcome.status === 'truncated',
    };
  } catch (caught) {
    if (!options.signal?.aborted) {
      // eslint-disable-next-line no-console -- server log for a failed image read
      console.error('Reading an uploaded image failed', caught);
      await chargePerson(db, identity, day, 0 - cap.heldUsd).catch(
        () => undefined,
      );
    }
    return { ok: false, reason: 'failed' };
  }
}
