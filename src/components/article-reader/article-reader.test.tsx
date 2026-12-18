import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { articles } from '@/content/articles';
import { requestAi } from '@/lib/ai/client';
import type { AiOutcome, AiStreamEvent } from '@/lib/ai/types';

import { ArticleReader } from './article-reader';

jest.mock('@/lib/ai/client');
const mockedRequestAi = jest.mocked(requestAi);

const article = articles[0];
if (!article) {
  throw new Error('Test needs at least one article');
}

const outcome: AiOutcome = {
  text: 'Reminders are off by default.',
  citations: [{ citedText: article.paragraphs[3] ?? '', paragraph: 3 }],
  usage: {
    inputTokens: 900,
    outputTokens: 40,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
  },
  model: 'claude-opus-5-5',
  status: 'ok',
  provider: 'anthropic',
  answered: true,
  cached: false,
  degraded: false,
  costUsd: 0.0044,
  ms: 1234,
  ttftMs: 400,
};

function respondWith(events: AiStreamEvent[]): void {
  mockedRequestAi.mockImplementation(async (_body, onEvent) => {
    events.forEach(onEvent);
  });
}

beforeEach(() => {
  Element.prototype.scrollIntoView = jest.fn();
});

describe('ArticleReader', () => {
  it('shows a streamed summary with its cost and source', async () => {
    respondWith([
      { type: 'text', text: 'Reminders are ' },
      { type: 'text', text: 'off by default.' },
      { type: 'done', outcome },
    ]);
    render(<ArticleReader article={article} />);

    await userEvent.click(
      screen.getByRole('button', { name: 'Summarize this article' }),
    );

    expect(
      await screen.findByText('Reminders are off by default.'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Answered by AI in 1234 ms for $0.0044.'),
    ).toBeInTheDocument();
    expect(mockedRequestAi).toHaveBeenCalledWith(
      { kind: 'summary', slug: article.slug },
      expect.any(Function),
      expect.any(AbortSignal),
    );
  });

  it('never shows the name of the AI model', async () => {
    respondWith([
      { type: 'text', text: 'Reminders are off by default.' },
      { type: 'done', outcome: { ...outcome, model: 'claude-haiku-5-5' } },
    ]);
    const { container } = render(<ArticleReader article={article} />);
    await userEvent.click(
      screen.getByRole('button', { name: 'Summarize this article' }),
    );
    expect(
      await screen.findByText('Answered by AI in 1234 ms for $0.0044.'),
    ).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/claude|haiku|sonnet|opus/i);
  });

  it('highlights the cited paragraph when the reader picks a source', async () => {
    respondWith([{ type: 'done', outcome }]);
    render(<ArticleReader article={article} />);
    await userEvent.type(
      screen.getByLabelText('Your question'),
      'When do reminders stop?',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Ask' }));

    await userEvent.click(
      await screen.findByRole('button', { name: 'From paragraph 4' }),
    );

    expect(screen.getByText(article.paragraphs[3] ?? '')).toHaveClass(
      'bg-magenta-tint',
    );
    expect(
      screen.getByRole('button', { name: 'From paragraph 4' }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(mockedRequestAi).toHaveBeenCalledWith(
      { kind: 'ask', slug: article.slug, question: 'When do reminders stop?' },
      expect.any(Function),
      expect.any(AbortSignal),
    );
  });

  it('tells the reader when the answer is a fallback', async () => {
    respondWith([
      {
        type: 'done',
        outcome: {
          ...outcome,
          provider: 'mock',
          model: 'mock',
          degraded: true,
        },
      },
    ]);
    render(<ArticleReader article={article} />);

    await userEvent.click(
      screen.getByRole('button', { name: 'Summarize this article' }),
    );

    expect(await screen.findByText('Fallback mode.')).toBeInTheDocument();
  });

  it('shows an error the server reports', async () => {
    respondWith([{ type: 'error', message: 'Too many requests.' }]);
    render(<ArticleReader article={article} />);

    await userEvent.click(
      screen.getByRole('button', { name: 'Summarize this article' }),
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Too many requests.',
    );
  });

  it('explains demo mode only when the AI is off', () => {
    const { rerender } = render(<ArticleReader article={article} />);
    expect(
      screen.queryByText(/Demo mode: the AI is off/),
    ).not.toBeInTheDocument();

    rerender(<ArticleReader article={article} demoMode />);
    expect(screen.getByText(/Demo mode: the AI is off/)).toBeInTheDocument();
  });

  it('opens the cap dialog when the daily limit is reached', async () => {
    respondWith([
      {
        type: 'error',
        message: "You have used all 10 of today's AI requests.",
        code: 'cap_reached',
      },
    ]);
    render(<ArticleReader article={article} />);

    await userEvent.click(
      screen.getByRole('button', { name: 'Summarize this article' }),
    );

    expect(
      await screen.findByRole('dialog', {
        name: 'You reached your free limit',
      }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('says when the daily budget switched the site to demo mode', async () => {
    respondWith([
      { type: 'text', text: 'Quoted.' },
      {
        type: 'done',
        outcome: { ...outcome, provider: 'mock' },
        budgetReached: true,
      },
    ]);
    render(<ArticleReader article={article} />);
    await userEvent.click(
      screen.getByRole('button', { name: 'Summarize this article' }),
    );
    expect(await screen.findByText('Demo mode for today.')).toBeInTheDocument();
  });

  it('shows saved questions under Earlier, and adds each new answer to it', async () => {
    respondWith([
      { type: 'text', text: 'Reminders are off by default.' },
      { type: 'done', outcome },
    ]);
    render(
      <ArticleReader
        article={article}
        history={[
          {
            kind: 'ask',
            question: 'Are reminders on?',
            answer: 'Saved answer text.',
            citedParagraphs: [2],
            refused: false,
          },
        ]}
      />,
    );

    const earlier = screen.getByRole('region', {
      name: 'Earlier in this session',
    });
    expect(earlier.textContent).toContain('Are reminders on?');
    expect(earlier.textContent).toContain('Saved answer text.');
    await userEvent.click(
      screen.getByRole('button', { name: 'From paragraph 3' }),
    );
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();

    // A new summary shows above; the saved question stays under Earlier.
    await userEvent.click(
      screen.getByRole('button', { name: 'Summarize this article' }),
    );
    expect(
      await screen.findByText('Reminders are off by default.'),
    ).toBeTruthy();
    expect(
      screen.getByRole('region', { name: 'Earlier in this session' })
        .textContent,
    ).not.toContain('Summary');

    // The next request moves the summary down into Earlier.
    await userEvent.type(
      screen.getByLabelText('Your question'),
      'Who can change it?',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Ask' }));
    const items = screen
      .getByRole('region', { name: 'Earlier in this session' })
      .querySelectorAll('summary');
    expect([...items].map((item) => item.textContent)).toEqual([
      'Summary',
      'Are reminders on?',
    ]);
  });

  it('marks a saved fallback answer as quoted', () => {
    render(
      <ArticleReader
        article={article}
        history={[
          {
            kind: 'summary',
            question: null,
            answer: 'Quoted text.',
            citedParagraphs: [],
            refused: false,
            fallback: true,
          },
        ]}
      />,
    );
    expect(
      screen.getByRole('region', { name: 'Earlier in this session' })
        .textContent,
    ).toContain('Quoted from the article: no AI wrote this answer.');
  });
});
