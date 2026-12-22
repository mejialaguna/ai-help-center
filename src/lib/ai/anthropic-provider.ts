import Anthropic from '@anthropic-ai/sdk';

import { articleText } from '@/content/articles';
import { env } from '@/env';

import { GENERAL_PROFILE } from './built-in-teachers';
import { locateParagraph } from './citations';
import {
  followupPrompt,
  lessonPrompt,
  READ_IMAGE_PROMPT,
  READ_IMAGE_SYSTEM_PROMPT,
  SYSTEM_PROMPT,
  userPrompt,
} from './prompts';
import { MAX_QUIZ_QUESTIONS, parseQuiz, QUIZ_TOOL_NAME } from './quiz';
import { teacherPrompt } from './teacher-prompts';
import {
  BUILD_SCHEMA,
  BUILD_SYSTEM_PROMPT,
  buildUserPrompt,
  REVIEW_SCHEMA,
  REVIEW_SYSTEM_PROMPT,
  reviewUserPrompt,
} from './teacher-request-prompts';
import { isLessonTask, isTeacherTask } from './types';

import type {
  AiProvider,
  AiStatus,
  AiTask,
  ArticleTask,
  Citation,
  LessonTask,
  ProviderOptions,
  ProviderResult,
  ReadImageTask,
  TeacherTask,
} from './types';
import type { Quiz } from './quiz';

/**
 * A hard limit on what one request can cost. Thinking tokens count toward it,
 * so it is well above the two or three sentences the prompt asks for.
 */
export const MAX_TOKENS = 4096;

/**
 * Lessons and follow-ups are usually short. A lower cap keeps
 * room for medium-effort thinking and halves the cost held before the call
 * on the most expensive model.
 */
export const LESSON_MAX_TOKENS = 2048;

/**
 * Writing a whole teacher, with high-effort thinking first, is the longest
 * reply the site asks for. Most of the cap is room to think.
 */
export const TEACHER_BUILD_MAX_TOKENS = 16_000;

/** The output cap for a task, also used to hold its cost before the call. */
export function maxTokensFor(task: AiTask): number {
  if (task.kind === 'teacher_build') {
    return TEACHER_BUILD_MAX_TOKENS;
  }
  return isLessonTask(task) ? LESSON_MAX_TOKENS : MAX_TOKENS;
}
const TIMEOUT_MS = 30_000;

/**
 * A teacher request waits on the model, not a reader: the review thinks at
 * high effort, and the build runs after the response is sent.
 */
function timeoutFor(task: AiTask): number {
  if (task.kind === 'teacher_build') {
    return 200_000;
  }
  return task.kind === 'teacher_review' ? 60_000 : TIMEOUT_MS;
}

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
  'system' | 'messages' | 'output_config' | 'tools' | 'tool_choice'
> &
  Pick<Anthropic.Beta.MessageCreateParamsNonStreaming, 'cache_control'>;

/**
 * The Learn quiz. `strict` makes the API return input that fits the schema;
 * `parseQuiz` checks the counts and the answer index, which a strict schema
 * cannot express. The input is short and the page shows the quiz only when
 * it is whole, so it is not streamed (no `eager_input_streaming`).
 */
export const QUIZ_TOOL: Anthropic.Beta.BetaTool = {
  name: QUIZ_TOOL_NAME,
  description: `Shows the learner a short quiz about the lesson, with buttons to answer. Use it whenever the learner asks to be quizzed or tested. Give 1 to ${MAX_QUIZ_QUESTIONS} questions.`,
  strict: true,
  input_schema: {
    type: 'object',
    properties: {
      questions: {
        type: 'array',
        description: `1 to ${MAX_QUIZ_QUESTIONS} questions, in the order to ask them.`,
        items: {
          type: 'object',
          properties: {
            type: {
              type: 'string',
              enum: ['multiple_choice', 'true_false'],
            },
            question: {
              type: 'string',
              description: 'The question, in small, plain words.',
            },
            choices: {
              type: 'array',
              items: { type: 'string' },
              description:
                'multiple_choice: 3 or 4 short choices. true_false: exactly ["True", "False"].',
            },
            answer: {
              type: 'integer',
              description: 'The index of the right choice, counting from 0.',
            },
            why: {
              type: 'string',
              description:
                'Why the right answer is right, in one or two sentences.',
            },
          },
          required: ['type', 'question', 'choices', 'answer', 'why'],
          additionalProperties: false,
        },
      },
    },
    required: ['questions'],
    additionalProperties: false,
  },
};

/**
 * The result of a past quiz call. The page keeps the learner's picks to
 * itself, so the model must not claim to know them.
 */
export const QUIZ_SHOWN =
  'The quiz was shown to the learner. Their answers are not sent to you.';

/** The id of a past quiz call. The API only needs it to pair the result. */
function quizCallId(index: number): string {
  return `toolu_quiz_${index}`;
}

function assistantTurn(
  answer: string,
  quiz: Quiz | undefined,
  index: number,
): Anthropic.Beta.BetaMessageParam {
  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  if (answer.trim() !== '') {
    content.push({ type: 'text', text: answer });
  }
  if (quiz) {
    content.push({
      type: 'tool_use',
      id: quizCallId(index),
      name: QUIZ_TOOL_NAME,
      input: quiz,
    });
  }
  // The API refuses an empty assistant turn.
  return { role: 'assistant', content: content.length > 0 ? content : '…' };
}

/** A user turn; after a quiz it first says the quiz was shown. */
function userTurn(
  text: string,
  afterQuiz: number | null,
): Anthropic.Beta.BetaMessageParam {
  if (afterQuiz === null) {
    return { role: 'user', content: text };
  }
  return {
    role: 'user',
    content: [
      {
        type: 'tool_result',
        tool_use_id: quizCallId(afterQuiz),
        content: QUIZ_SHOWN,
      },
      { type: 'text', text },
    ],
  };
}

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
    {
      role: 'user',
      // An attached file goes first, as a document, so it is part of the
      // cached start of every request in the lesson. No citations: the
      // lesson page has no paragraphs to point at.
      content:
        task.material === undefined
          ? lessonPrompt(task)
          : [
              {
                type: 'document',
                source: {
                  type: 'text',
                  media_type: 'text/plain',
                  data: task.material,
                },
                title: 'Attached file',
              },
              { type: 'text', text: lessonPrompt(task) },
            ],
    },
  ];
  if (task.kind === 'followup') {
    messages.push({ role: 'assistant', content: task.lesson });
    // The quiz call the next user turn must answer, by its index.
    let afterQuiz: number | null = null;
    task.history.forEach((exchange, index) => {
      messages.push(
        userTurn(followupPrompt(exchange.question), afterQuiz),
        assistantTurn(exchange.answer, exchange.quiz, index),
      );
      afterQuiz = exchange.quiz ? index : null;
    });
    messages.push(userTurn(followupPrompt(task.question), afterQuiz));
  }
  return {
    // Teaching from memory is harder than reading one article, and a wrong
    // fact has no document to catch it. Medium effort buys more care.
    output_config: { effort: 'medium' },
    // A session with no stored teacher is General AI, as on the site.
    system: teacherPrompt(task.teacher ?? GENERAL_PROFILE),
    // A lesson must be text. Only a follow-up can call the quiz tool.
    tools: [QUIZ_TOOL],
    // At most one quiz per reply: the page shows and saves one.
    tool_choice:
      task.kind === 'lesson'
        ? { type: 'none' }
        : { type: 'auto', disable_parallel_tool_use: true },
    // The chat grows by one exchange a request and is sent whole each time.
    // This caches it up to the last message, so the next request reads the
    // earlier turns from the cache.
    cache_control: { type: 'ephemeral' },
    messages,
  };
}

/**
 * A teacher request: a fixed system prompt, the input in the user turn, and
 * JSON that must fit the schema. High effort on both steps: the review
 * guards what the site teaches, and the build writes a prompt that every
 * learner of that subject gets.
 */
function teacherRequest(task: TeacherTask): MessageParams {
  if (task.kind === 'teacher_review') {
    return {
      output_config: {
        effort: 'high',
        format: { type: 'json_schema', schema: REVIEW_SCHEMA },
      },
      system: REVIEW_SYSTEM_PROMPT,
      messages: [
        {
          role: 'user',
          content: reviewUserPrompt(task.request, task.teachers),
        },
      ],
    };
  }
  return {
    output_config: {
      effort: 'high',
      format: { type: 'json_schema', schema: BUILD_SCHEMA },
    },
    system: BUILD_SYSTEM_PROMPT,
    messages: [
      { role: 'user', content: buildUserPrompt(task.spec, task.patterns) },
    ],
  };
}

/**
 * Reads an uploaded image once: a fixed system prompt, the image in the user
 * turn, plain text back. Low effort: copying text needs care, not thought.
 */
function readImageRequest(task: ReadImageTask): MessageParams {
  return {
    output_config: { effort: 'low' },
    system: READ_IMAGE_SYSTEM_PROMPT,
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'image',
            source: {
              type: 'base64',
              media_type: task.image.type,
              data: task.image.data,
            },
          },
          { type: 'text', text: READ_IMAGE_PROMPT },
        ],
      },
    ],
  };
}

function requestFor(task: AiTask): MessageParams {
  if (task.kind === 'read_image') {
    return readImageRequest(task);
  }
  if (task.kind === 'teacher_route') {
    // Typed questions, not a prompt: only the router (jev-provider.ts) runs it.
    throw new Error('Claude does not run teacher_route.');
  }
  if (isTeacherTask(task)) {
    return teacherRequest(task);
  }
  return isLessonTask(task) ? lessonRequest(task) : articleRequest(task);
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
        // recommends, inside the same call. A teacher request has no
        // fallback: another model's JSON would not be checked by this one.
        ...(hasServerFallback(model) && !isTeacherTask(task)
          ? {
              betas: ['server-side-fallback-2026-07-01'],
              fallbacks: 'default' as const,
            }
          : {}),
        ...requestFor(task),
      },
      { signal: options.signal, timeout: timeoutFor(task) },
    );

    stream.on('text', (delta) => {
      options.onText(delta);
    });

    const message = await stream.finalMessage();

    let text = '';
    const citations: Citation[] = [];
    let quiz: Quiz | undefined;
    let quizUnusable = false;
    for (const block of message.content) {
      if (block.type === 'tool_use' && block.name === QUIZ_TOOL_NAME) {
        const parsed = parseQuiz(block.input);
        quiz = parsed ?? undefined;
        quizUnusable = parsed === null;
        continue;
      }
      if (block.type !== 'text') {
        continue;
      }
      text += block.text;
      for (const citation of block.citations ?? []) {
        if (
          citation.type === 'char_location' &&
          (task.kind === 'summary' || task.kind === 'ask')
        ) {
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

    let status = toStatus(message.stop_reason);
    // At the output limit the SDK fills a tool call from the JSON it has so
    // far, so a quiz can look whole while its last question is cut off. Such
    // a quiz, or one with no question that fits the rules, is dropped and the
    // answer is reported as cut short: the page says to ask again, the chat
    // history leaves it out, and the person keeps the charge for the billed
    // call. (Throwing instead would let the demo fallback answer and refund
    // the person for a real call.)
    if (status === 'truncated' || quizUnusable) {
      quiz = undefined;
    }
    if (quizUnusable) {
      status = 'truncated';
    }

    return {
      text,
      citations,
      ...(quiz ? { quiz } : {}),
      usage: {
        inputTokens: message.usage.input_tokens,
        outputTokens: message.usage.output_tokens,
        cacheReadTokens: message.usage.cache_read_input_tokens ?? 0,
        cacheWriteTokens: message.usage.cache_creation_input_tokens ?? 0,
      },
      model: message.model,
      status,
    };
  },
};
