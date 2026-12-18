import Anthropic from '@anthropic-ai/sdk';

import { articleText } from '@/content/articles';
import { env } from '@/env';

import { locateParagraph } from './citations';
import {
  followupPrompt,
  LEARN_SYSTEM_PROMPT,
  lessonPrompt,
  SYSTEM_PROMPT,
  userPrompt,
} from './prompts';
import { isLessonTask } from './types';

import type {
  AiProvider,
  AiStatus,
  AiTask,
  ArticleTask,
  Citation,
  LessonTask,
  ProviderOptions,
  ProviderResult,
} from './types';

/**
 * A hard limit on what one request can cost. Thinking tokens count toward it,
 * so it is well above the two or three sentences the prompt asks for.
 */
export const MAX_TOKENS = 4096;

/**
 * A lesson is at most 250 words and a follow-up 120, so a lower cap keeps
 * room for medium-effort thinking and halves the cost held before the call
 * on the most expensive model.
 */
export const LESSON_MAX_TOKENS = 2048;

/** The output cap for a task, also used to hold its cost before the call. */
export function maxTokensFor(task: AiTask): number {
  return isLessonTask(task) ? LESSON_MAX_TOKENS : MAX_TOKENS;
}
const TIMEOUT_MS = 30_000;

let client: Anthropic | undefined;

function getClient(): Anthropic {
  // Created on first use so mock mode never needs credentials.
  client ??= new Anthropic({ timeout: TIMEOUT_MS, maxRetries: 1 });
  return client;
}

function toStatus(stopReason: string | null): AiStatus {
  if (stopReason === 'refusal') {
    return 'refused';
  }
  if (stopReason === 'max_tokens') {
    return 'truncated';
  }
  return 'ok';
}

/**
 * Haiku has no server-side fallback: the API ignores `fallbacks: 'default'`
 * for it and rejects a list. Its requests leave the parameter out.
 */
export function hasServerFallback(model: string): boolean {
  return !model.startsWith('claude-haiku');
}

type MessageParams = Pick<
  Anthropic.Beta.MessageCreateParamsNonStreaming,
  'system' | 'messages' | 'output_config'
>;

function articleRequest(task: ArticleTask): MessageParams {
  return {
    // Reading one short article is a simple task. Low effort keeps latency
    // and cost down; the evals check that quality holds.
    output_config: { effort: 'low' },
    system: SYSTEM_PROMPT,
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'document',
            source: {
              type: 'text',
              media_type: 'text/plain',
              data: articleText(task.article),
            },
            title: task.article.title,
            // The API returns the exact article text behind each claim.
            citations: { enabled: true },
            // The article is the same for every question about it, so it is
            // the cached prefix. The question comes after it.
            cache_control: { type: 'ephemeral' },
          },
          { type: 'text', text: userPrompt(task) },
        ],
      },
    ],
  };
}

/**
 * A lesson is a conversation: the subject, the lesson, then each follow-up
 * and its answer. The learner's words stay in user turns.
 */
function lessonRequest(task: LessonTask): MessageParams {
  const messages: Anthropic.Beta.BetaMessageParam[] = [
    { role: 'user', content: lessonPrompt(task) },
  ];
  if (task.kind === 'followup') {
    messages.push({ role: 'assistant', content: task.lesson });
    for (const exchange of task.history) {
      messages.push(
        {
          role: 'user',
          content: followupPrompt(task.level, exchange.question),
        },
        { role: 'assistant', content: exchange.answer },
      );
    }
    messages.push({
      role: 'user',
      content: followupPrompt(task.level, task.question),
    });
  }
  return {
    // Teaching from memory is harder than reading one article, and a wrong
    // fact has no document to catch it. Medium effort buys more care.
    output_config: { effort: 'medium' },
    system: LEARN_SYSTEM_PROMPT,
    messages,
  };
}

export const anthropicProvider: AiProvider = {
  name: 'anthropic',
  async run(task: AiTask, options: ProviderOptions): Promise<ProviderResult> {
    const model = options.model ?? env.AI_MODEL;
    const stream = getClient().beta.messages.stream(
      {
        model,
        max_tokens: maxTokensFor(task),
        // If the model declines, the API retries on the model Anthropic
        // recommends, inside the same call.
        ...(hasServerFallback(model)
          ? {
              betas: ['server-side-fallback-2026-07-01'],
              fallbacks: 'default' as const,
            }
          : {}),
        ...(isLessonTask(task) ? lessonRequest(task) : articleRequest(task)),
      },
      { signal: options.signal },
    );

    stream.on('text', (delta) => {
      options.onText(delta);
    });

    const message = await stream.finalMessage();

    let text = '';
    const citations: Citation[] = [];
    for (const block of message.content) {
      if (block.type !== 'text') {
        continue;
      }
      text += block.text;
      for (const citation of block.citations ?? []) {
        if (citation.type === 'char_location' && !isLessonTask(task)) {
          citations.push({
            citedText: citation.cited_text,
            paragraph: locateParagraph(
              task.article,
              citation.cited_text,
              citation.start_char_index,
            ),
          });
        }
      }
    }

    return {
      text,
      citations,
      usage: {
        inputTokens: message.usage.input_tokens,
        outputTokens: message.usage.output_tokens,
        cacheReadTokens: message.usage.cache_read_input_tokens ?? 0,
        cacheWriteTokens: message.usage.cache_creation_input_tokens ?? 0,
      },
      model: message.model,
      status: toStatus(message.stop_reason),
    };
  },
};
