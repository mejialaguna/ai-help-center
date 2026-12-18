/** @jest-environment node */
import { getArticle } from '@/content/articles';

import { anthropicProvider } from './anthropic-provider';
import { LEARN_SYSTEM_PROMPT } from './prompts';

const stream = jest.fn();

// The SDK is replaced, so these tests cover how this app builds the request
// and reads the reply. They do not prove the live API accepts the request.
jest.mock('@anthropic-ai/sdk', () => ({
  __esModule: true,
  default: jest.fn(() => ({ beta: { messages: { stream } } })),
}));

const article = getArticle('payment-reminders');
if (!article) {
  throw new Error('Test article is missing');
}
const citedParagraph = article.paragraphs[3] ?? '';

function reply(message: Record<string, unknown>, deltas: string[] = []): void {
  stream.mockReturnValue({
    on: (_event: 'text', listener: (delta: string) => void) => {
      deltas.forEach(listener);
    },
    finalMessage: async () => ({
      model: 'claude-opus-5-5',
      stop_reason: 'end_turn',
      usage: {
        input_tokens: 800,
        output_tokens: 60,
        cache_read_input_tokens: 700,
        cache_creation_input_tokens: null,
      },
      ...message,
    }),
  });
}

describe('anthropicProvider', () => {
  it('sends the article as a cited, cached document before the question', async () => {
    reply({ content: [] });

    await anthropicProvider.run(
      { kind: 'ask', article, question: 'When do reminders stop?' },
      { onText: () => {} },
    );

    const [request] = stream.mock.calls[0] as [
      { messages: { content: Record<string, unknown>[] }[] },
    ];
    const [document, question] = request.messages[0]?.content ?? [];
    expect(document).toMatchObject({
      type: 'document',
      source: { type: 'text', data: article.paragraphs.join('\n\n') },
      citations: { enabled: true },
      cache_control: { type: 'ephemeral' },
    });
    expect(question?.text).toContain('When do reminders stop?');
  });

  it('sends the server-side fallback for a model that has one', async () => {
    reply({ content: [] });

    await anthropicProvider.run(
      { kind: 'summary', article },
      { onText: () => {}, model: 'claude-sonnet-5-5' },
    );

    expect(stream.mock.lastCall?.[0]).toMatchObject({
      model: 'claude-sonnet-5-5',
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
    });
  });

  it('asks the model it is given, with no fallback for Haiku', async () => {
    reply({ content: [], model: 'claude-haiku-5-5' });

    await anthropicProvider.run(
      { kind: 'summary', article },
      { onText: () => {}, model: 'claude-haiku-5-5' },
    );

    const [request] = stream.mock.lastCall as [Record<string, unknown>];
    expect(request.model).toBe('claude-haiku-5-5');
    expect(request).not.toHaveProperty('fallbacks');
    expect(request).not.toHaveProperty('betas');
  });

  it('joins text blocks and maps each citation to its paragraph', async () => {
    reply(
      {
        content: [
          { type: 'thinking', thinking: '' },
          { type: 'text', text: 'When the invoice ', citations: null },
          {
            type: 'text',
            text: 'is paid or void.',
            citations: [
              {
                type: 'char_location',
                cited_text: citedParagraph,
                start_char_index: 0,
                end_char_index: 10,
              },
            ],
          },
        ],
      },
      ['When the invoice ', 'is paid or void.'],
    );
    const chunks: string[] = [];

    const result = await anthropicProvider.run(
      { kind: 'ask', article, question: 'When do reminders stop?' },
      { onText: (delta) => chunks.push(delta) },
    );

    expect(chunks.join('')).toBe('When the invoice is paid or void.');
    expect(result).toMatchObject({
      text: 'When the invoice is paid or void.',
      citations: [{ citedText: citedParagraph, paragraph: 3 }],
      usage: {
        inputTokens: 800,
        outputTokens: 60,
        cacheReadTokens: 700,
        cacheWriteTokens: 0,
      },
      status: 'ok',
    });
  });

  it('reports a declined request and the model that served it', async () => {
    reply({ content: [], stop_reason: 'refusal', model: 'claude-opus-4-8' });

    const result = await anthropicProvider.run(
      { kind: 'summary', article },
      { onText: () => {} },
    );

    expect(result).toMatchObject({
      text: '',
      status: 'refused',
      model: 'claude-opus-4-8',
    });
  });

  it('reports an answer cut off at the token limit', async () => {
    reply({
      content: [{ type: 'text', text: 'Reminders', citations: null }],
      stop_reason: 'max_tokens',
    });

    const result = await anthropicProvider.run(
      { kind: 'summary', article },
      { onText: () => {} },
    );

    expect(result.status).toBe('truncated');
  });

  it('sends a lesson with the learn prompt, the subject in the user turn, and no document', async () => {
    reply({ content: [{ type: 'text', text: 'Plants eat light.' }] });

    const result = await anthropicProvider.run(
      { kind: 'lesson', subject: 'Photosynthesis', level: 'kid' },
      { onText: () => {}, model: 'claude-opus-5-5' },
    );

    const request = stream.mock.lastCall?.[0] as {
      system: string;
      output_config: { effort: string };
      messages: { role: string; content: unknown }[];
    };
    expect(request.system).toBe(LEARN_SYSTEM_PROMPT);
    expect(request.system).not.toContain('Photosynthesis');
    expect(request.output_config).toEqual({ effort: 'medium' });
    expect(stream.mock.lastCall?.[0]).toMatchObject({ max_tokens: 2048 });
    expect(request.messages).toHaveLength(1);
    expect(request.messages[0]?.content).toEqual(
      expect.stringContaining('Subject: Photosynthesis'),
    );
    expect(request.messages[0]?.content).toEqual(
      expect.stringContaining('child of about 8'),
    );
    expect(result).toMatchObject({ text: 'Plants eat light.', citations: [] });
  });

  it('sends a follow-up as a conversation: lesson, earlier follow-ups, then the question', async () => {
    reply({ content: [] });

    await anthropicProvider.run(
      {
        kind: 'followup',
        subject: 'Tides',
        level: 'adult',
        lesson: 'The moon pulls the sea.',
        history: [{ question: 'Why twice a day?', answer: 'Two bulges.' }],
        question: 'What is a spring tide?',
      },
      { onText: () => {} },
    );

    const request = stream.mock.lastCall?.[0] as {
      messages: { role: string; content: string }[];
    };
    expect(request.messages.map((message) => message.role)).toEqual([
      'user',
      'assistant',
      'user',
      'assistant',
      'user',
    ]);
    expect(request.messages[1]?.content).toBe('The moon pulls the sea.');
    expect(request.messages[2]?.content).toContain('Why twice a day?');
    expect(request.messages[3]?.content).toBe('Two bulges.');
    expect(request.messages[4]?.content).toContain('What is a spring tide?');
  });
});
