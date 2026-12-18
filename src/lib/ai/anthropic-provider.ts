import Anthropic from '@anthropic-ai/sdk';

import { articleText } from '@/content/articles';
import { env } from '@/env';

import { locateParagraph } from './citations';
import { SYSTEM_PROMPT, userPrompt } from './prompts';

import type {
  AiProvider,
  AiStatus,
  AiTask,
  Citation,
  ProviderOptions,
  ProviderResult,
} from './types';

/**
 * A hard limit on what one request can cost. Thinking tokens count toward it,
 * so it is well above the two or three sentences the prompt asks for.
 */
export const MAX_TOKENS = 4096;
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

export const anthropicProvider: AiProvider = {
  name: 'anthropic',
  async run(task: AiTask, options: ProviderOptions): Promise<ProviderResult> {
    const model = options.model ?? env.AI_MODEL;
    const stream = getClient().beta.messages.stream(
      {
        model,
        max_tokens: MAX_TOKENS,
        // Reading one short article is a simple task. Low effort keeps
        // latency and cost down; the evals check that quality holds.
        output_config: { effort: 'low' },
        // If the model declines, the API retries on the model Anthropic
        // recommends, inside the same call.
        ...(hasServerFallback(model)
          ? {
              betas: ['server-side-fallback-2026-07-01'],
              fallbacks: 'default' as const,
            }
          : {}),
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
                // The article is the same for every question about it, so
                // it is the cached prefix. The question comes after it.
                cache_control: { type: 'ephemeral' },
              },
              { type: 'text', text: userPrompt(task) },
            ],
          },
        ],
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
        if (citation.type === 'char_location') {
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
