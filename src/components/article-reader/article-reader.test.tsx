import { act, fireEvent, render, screen } from '@testing-library/react';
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
  mockedRequestAi.mockReset();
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
      screen.getByRole('button', { name: 'Summarize article' }),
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

  it('counts the characters left in the question', async () => {
    render(<ArticleReader article={article} />);
    const box = screen.getByLabelText('Ask a question about this article');
    expect(box).toHaveAttribute('maxLength', '300');
    expect(screen.getByText('300 characters left')).toBeInTheDocument();
    await userEvent.type(box, 'Why?');
    expect(screen.getByText('296 characters left')).toBeInTheDocument();
    expect(box).toHaveAccessibleDescription('296 characters left');
  });

  it('counts against this person’s own limit', async () => {
    const before = global.fetch;
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({
          usage: null,
          user: null,
          textLimits: { question: 2500, subject: 1, followup: 2 },
        }),
    });
    try {
      render(<ArticleReader article={article} />);
      expect(
        await screen.findByText('2,500 characters left'),
      ).toBeInTheDocument();
      expect(
        screen.getByLabelText('Ask a question about this article'),
      ).toHaveAttribute('maxLength', '2500');
    } finally {
      global.fetch = before;
    }
  });

  it('folds a very long question, also in the history list', async () => {
    const question = 'q'.repeat(3000);
    render(
      <ArticleReader
        article={article}
        history={[
          {
            kind: 'ask',
            question,
            answer: 'Yes.',
            citedParagraphs: [],
            refused: false,
          },
        ]}
      />,
    );
    const log = screen.getByRole('log', { name: 'Article conversation' });
    expect(log).toHaveTextContent('Yes.');
    expect(log).not.toHaveTextContent(question);
    expect(
      screen.getByRole('option', { name: `1. ${'q'.repeat(300)}…` }),
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', {
        name: 'Show all 3,000 characters of question 1',
      }),
    );
    expect(log).toHaveTextContent(question);
  });

  it('keeps a long question open, with its focus, when its answer is done', async () => {
    let finish: () => void = () => undefined;
    mockedRequestAi.mockImplementation(async (_body, onEvent) => {
      onEvent({ type: 'text', text: 'Some of it' });
      await new Promise<void>((resolve) => {
        finish = () => {
          onEvent({
            type: 'done',
            outcome: { ...outcome, text: 'All of it.' },
          });
          resolve();
        };
      });
    });
    render(<ArticleReader article={article} />);
    fireEvent.change(
      screen.getByLabelText('Ask a question about this article'),
      { target: { value: 'q'.repeat(3000) } },
    );
    await userEvent.click(screen.getByRole('button', { name: 'Ask' }));
    const toggle = await screen.findByRole('button', {
      name: 'Show all 3,000 characters of question 1',
    });
    await userEvent.click(toggle);
    expect(toggle).toHaveAccessibleName('Show less of question 1');

    await act(async () => finish());
    expect(await screen.findByText('All of it.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Show less/ })).toBe(toggle);
    expect(toggle).toHaveFocus();
  });

  it.each<[string, AiStreamEvent | null]>([
    ['the request fails', null],
    ['the server fails', { type: 'error', message: 'No.' }],
    [
      'the daily limit is reached',
      { type: 'error', message: 'No.', code: 'cap_reached' },
    ],
  ])('keeps the focus on the page when %s', async (_why, event) => {
    let fail: () => void = () => undefined;
    mockedRequestAi.mockImplementation(async (_body, onEvent) => {
      onEvent({ type: 'text', text: 'Some of it' });
      await new Promise<void>((resolve, reject) => {
        fail = () => {
          if (event) {
            onEvent(event);
            resolve();
          } else {
            reject(new Error('offline'));
          }
        };
      });
    });
    render(<ArticleReader article={article} />);
    fireEvent.change(
      screen.getByLabelText('Ask a question about this article'),
      {
        target: { value: 'q'.repeat(3000) },
      },
    );
    await userEvent.click(screen.getByRole('button', { name: 'Ask' }));
    await userEvent.click(
      await screen.findByRole('button', { name: /^Show all 3,000/ }),
    );
    await act(async () => fail());
    expect(screen.queryByRole('button', { name: /^Show less/ })).toBeNull();
    expect(
      screen.getByLabelText('Ask a question about this article'),
    ).toHaveFocus();
  });

  it('shows the question count in red when 50 or fewer are left', () => {
    render(<ArticleReader article={article} />);
    fireEvent.change(
      screen.getByLabelText('Ask a question about this article'),
      { target: { value: 'x'.repeat(250) } },
    );
    expect(screen.getByText('50 characters left')).toHaveClass(
      'text-[#992b33]',
    );
  });

  it("shows a web page's writer and publish day under the title", () => {
    const page = {
      slug: 'committee-abc',
      section: 'news.example.com',
      title: 'Committee named',
      intro: '',
      paragraphs: ['The mayor named a committee.'],
      author: 'Jane Doe',
      published: '2026-12-18',
    };
    const { rerender } = render(<ArticleReader article={page} />);
    expect(
      screen.getByText((_, element) => {
        return (
          element?.tagName === 'P' &&
          element.textContent === 'By Jane Doe · Published Dec 18, 2026'
        );
      }),
    ).toBeInTheDocument();
    expect(screen.getByText('Dec 18, 2026')).toHaveAttribute(
      'datetime',
      '2026-12-18',
    );

    // Only what the page gave: a writer alone, or nothing at all.
    rerender(<ArticleReader article={{ ...page, published: undefined }} />);
    expect(screen.getByText('By Jane Doe')).toBeInTheDocument();
    expect(screen.queryByText(/Published/)).not.toBeInTheDocument();
  });

  it('never shows the name of the AI model', async () => {
    respondWith([
      { type: 'text', text: 'Reminders are off by default.' },
      { type: 'done', outcome: { ...outcome, model: 'claude-haiku-5-5' } },
    ]);
    const { container } = render(<ArticleReader article={article} />);
    await userEvent.click(
      screen.getByRole('button', { name: 'Summarize article' }),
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
      screen.getByLabelText('Ask a question about this article'),
      'When do reminders stop?',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Ask' }));

    await userEvent.click(
      await screen.findByRole('button', { name: 'Show paragraph 4' }),
    );

    expect(
      screen.getByRole('listitem', { name: 'Paragraph 4' }),
    ).toHaveAttribute('data-active', 'true');
    expect(
      screen.getByRole('button', { name: 'Return to answer' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Show paragraph 4' }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(mockedRequestAi).toHaveBeenCalledWith(
      { kind: 'ask', slug: article.slug, question: 'When do reminders stop?' },
      expect.any(Function),
      expect.any(AbortSignal),
    );
  });

  it('marks the paragraph the browser voice is reading', async () => {
    const speak = jest.fn();
    Object.defineProperty(window, 'speechSynthesis', {
      value: {
        speak,
        cancel: jest.fn(),
        getVoices: () => [],
        addEventListener: jest.fn(),
        removeEventListener: jest.fn(),
      },
      configurable: true,
    });
    class Utterance {
      onend: (() => void) | null = null;
      constructor(public text: string) {}
    }
    Object.defineProperty(window, 'SpeechSynthesisUtterance', {
      value: Utterance,
      configurable: true,
    });
    try {
      render(<ArticleReader article={article} />);
      const first = screen.getByRole('listitem', { name: 'Paragraph 1' });
      expect(first).not.toHaveAttribute('aria-current');

      await userEvent.click(
        screen.getByRole('button', { name: 'Listen to this article' }),
      );
      expect(first).toHaveAttribute('aria-current', 'true');

      // Read on until the voice reaches the second paragraph.
      const second = screen.getByRole('listitem', { name: 'Paragraph 2' });
      for (let i = 0; i < 20 && !second.hasAttribute('aria-current'); i += 1) {
        const last = speak.mock.calls.at(-1)?.[0] as Utterance | undefined;
        act(() => last?.onend?.());
      }
      expect(second).toHaveAttribute('aria-current', 'true');
      expect(first).not.toHaveAttribute('aria-current');
    } finally {
      Reflect.deleteProperty(window, 'speechSynthesis');
      Reflect.deleteProperty(window, 'SpeechSynthesisUtterance');
    }
  });

  describe('with the browser voice', () => {
    const speak = jest.fn();
    class Utterance {
      onend: (() => void) | null = null;
      constructor(public text: string) {}
    }

    beforeEach(() => {
      speak.mockClear();
      window.localStorage.clear();
      Object.defineProperty(window, 'speechSynthesis', {
        value: {
          speak,
          cancel: jest.fn(),
          getVoices: () => [],
          addEventListener: jest.fn(),
          removeEventListener: jest.fn(),
        },
        configurable: true,
      });
      Object.defineProperty(window, 'SpeechSynthesisUtterance', {
        value: Utterance,
        configurable: true,
      });
      Object.defineProperty(window, 'matchMedia', {
        value: () => ({ matches: false }),
        configurable: true,
      });
    });

    afterEach(() => {
      Reflect.deleteProperty(window, 'speechSynthesis');
      Reflect.deleteProperty(window, 'SpeechSynthesisUtterance');
      Reflect.deleteProperty(window, 'matchMedia');
    });

    /** Reads on until the voice is in paragraph `n` (counted from 1). */
    function readTo(n: number): HTMLElement {
      const target = screen.getByRole('listitem', { name: `Paragraph ${n}` });
      for (let i = 0; i < 60 && !target.hasAttribute('aria-current'); i += 1) {
        const last = speak.mock.calls.at(-1)?.[0] as Utterance | undefined;
        act(() => last?.onend?.());
      }
      expect(target).toHaveAttribute('aria-current', 'true');
      return target;
    }

    /** Puts `element` at `top` to `top + 100` on the screen. */
    function at(element: HTMLElement, top: number): void {
      element.getBoundingClientRect = () =>
        ({ top, bottom: top + 100 }) as DOMRect;
    }

    it('scrolls to the next paragraph the voice reads when the reader was following', async () => {
      render(<ArticleReader article={article} />);
      const first = screen.getByRole('listitem', { name: 'Paragraph 1' });
      const second = screen.getByRole('listitem', { name: 'Paragraph 2' });
      at(first, 100);
      at(second, innerHeight + 100);
      second.scrollIntoView = jest.fn();
      await userEvent.click(
        screen.getByRole('button', { name: 'Listen to this article' }),
      );

      readTo(2);
      expect(second.scrollIntoView).toHaveBeenCalledWith({
        block: 'center',
        behavior: 'smooth',
      });
    });

    it('leaves a reader who scrolled away where they are', async () => {
      render(<ArticleReader article={article} />);
      const first = screen.getByRole('listitem', { name: 'Paragraph 1' });
      const second = screen.getByRole('listitem', { name: 'Paragraph 2' });
      at(first, -500);
      at(second, innerHeight + 100);
      second.scrollIntoView = jest.fn();
      await userEvent.click(
        screen.getByRole('button', { name: 'Listen to this article' }),
      );

      readTo(2);
      expect(second.scrollIntoView).not.toHaveBeenCalled();
    });

    it('keeps the cited mark on a paragraph the voice is reading', async () => {
      respondWith([{ type: 'done', outcome }]);
      render(<ArticleReader article={article} />);
      await userEvent.click(
        screen.getByRole('button', { name: 'Listen to this article' }),
      );
      const fourth = readTo(4);
      expect(fourth).toHaveAttribute('data-reading', 'true');

      await userEvent.type(
        screen.getByLabelText('Ask a question about this article'),
        'When do reminders stop?',
      );
      await userEvent.click(screen.getByRole('button', { name: 'Ask' }));
      await userEvent.click(
        await screen.findByRole('button', { name: 'Show paragraph 4' }),
      );
      // Cited wins over the paler reading mark; the voice's place stays told.
      expect(fourth).toHaveAttribute('data-active', 'true');
      expect(fourth).toHaveAttribute('data-reading', 'false');
      expect(fourth).toHaveAttribute('aria-current', 'true');
    });
  });

  it("plays a page's own recording", () => {
    render(
      <ArticleReader
        article={{ ...article, audio: 'https://cdn.example.com/a.mp3' }}
      />,
    );
    expect(screen.getByText('Audio from cdn.example.com')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Listen to this article' }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Article audio')).toBeInTheDocument();
  });

  it('lights no paragraph while a recording reads the headline, then skips the subheader', async () => {
    const media = HTMLMediaElement.prototype;
    const spies = [
      jest.spyOn(media, 'play').mockResolvedValue(undefined),
      jest.spyOn(media, 'pause').mockReturnValue(undefined),
      jest.spyOn(media, 'load').mockReturnValue(undefined),
    ];
    const { unmount } = render(
      <ArticleReader
        article={{
          ...article,
          // With the pauses: 50 of headline, no time for the subheader, 150
          // of story. 200 characters in 10 seconds.
          title: 'T'.repeat(40),
          paragraphs: ['A subheader.', 'a'.repeat(140)],
          audio: 'https://media.inquirer.com/story.mp3',
        }}
      />,
    );
    const audio = screen.getByLabelText<HTMLAudioElement>('Article audio');
    Object.defineProperties(audio, {
      duration: { value: 10 },
      paused: { value: false },
    });
    await userEvent.click(
      screen.getByRole('button', { name: 'Listen to this article' }),
    );
    fireEvent.loadedMetadata(audio);
    const [subheader, story] = [1, 2].map((n) =>
      screen.getByRole('listitem', { name: `Paragraph ${n}` }),
    );
    const at = (seconds: number): void => {
      audio.currentTime = seconds;
      fireEvent.timeUpdate(audio);
    };
    at(2.4);
    expect(subheader).toHaveAttribute('data-reading', 'false');
    expect(story).toHaveAttribute('data-reading', 'false');
    at(2.6);
    expect(subheader).toHaveAttribute('data-reading', 'false');
    expect(story).toHaveAttribute('data-reading', 'true');
    unmount();
    spies.forEach((spy) => spy.mockRestore());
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
      screen.getByRole('button', { name: 'Summarize article' }),
    );

    expect(await screen.findByText('Fallback mode.')).toBeInTheDocument();
  });

  it('shows an error the server reports', async () => {
    respondWith([{ type: 'error', message: 'Too many requests.' }]);
    render(<ArticleReader article={article} />);

    await userEvent.click(
      screen.getByRole('button', { name: 'Summarize article' }),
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
      screen.getByRole('button', { name: 'Summarize article' }),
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
      screen.getByRole('button', { name: 'Summarize article' }),
    );
    expect(await screen.findByText('Demo mode for today.')).toBeInTheDocument();
  });

  it('shows saved turns in the conversation, then adds each new one', async () => {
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

    const log = screen.getByRole('log', { name: 'Article conversation' });
    expect(log).toHaveTextContent('Are reminders on?');
    expect(log).toHaveTextContent('Saved answer text.');
    await userEvent.click(
      screen.getByRole('button', { name: 'Show paragraph 3' }),
    );
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();

    await userEvent.click(
      screen.getByRole('button', { name: 'Summarize article' }),
    );
    expect(
      await screen.findByText('Reminders are off by default.'),
    ).toBeInTheDocument();
    expect(
      [...log.querySelectorAll('h3')].map((heading) => heading.textContent),
    ).toEqual(['Answer', 'Summary']);
  });

  it('shows the summary again instead of asking for a new one', async () => {
    render(
      <ArticleReader
        article={article}
        history={[
          {
            kind: 'summary',
            question: null,
            answer: 'Saved summary.',
            citedParagraphs: [],
            refused: false,
          },
        ]}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'View summary' }));
    expect(mockedRequestAi).not.toHaveBeenCalled();
  });

  it('asks for a new summary when the saved one came from demo mode or was declined', async () => {
    respondWith([{ type: 'done', outcome }]);
    const saved = {
      kind: 'summary' as const,
      question: null,
      answer: 'Demo summary.',
      citedParagraphs: [],
    };
    render(
      <ArticleReader
        article={article}
        history={[
          { ...saved, refused: false, fallback: true },
          { ...saved, refused: true },
        ]}
      />,
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Summarize article' }),
    );
    expect(mockedRequestAi).toHaveBeenCalledWith(
      { kind: 'summary', slug: article.slug },
      expect.any(Function),
      expect.any(AbortSignal),
    );
    expect(
      await screen.findByRole('button', { name: 'View summary' }),
    ).toBeInTheDocument();
  });

  it('keeps the question in the box when the request fails', async () => {
    respondWith([{ type: 'error', message: 'Too many requests.' }]);
    render(<ArticleReader article={article} />);
    const box = screen.getByLabelText('Ask a question about this article');

    await userEvent.type(box, 'Who pays?{Enter}');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Too many requests.',
    );
    expect(box).toHaveValue('Who pays?');
  });

  it('asks a suggested question in one tap, then drops it from the list', async () => {
    respondWith([{ type: 'done', outcome }]);
    render(<ArticleReader article={article} />);
    const idea = article.suggestions?.[0] ?? '';

    await userEvent.click(screen.getByRole('button', { name: idea }));

    expect(mockedRequestAi).toHaveBeenCalledWith(
      { kind: 'ask', slug: article.slug, question: idea },
      expect.any(Function),
      expect.any(AbortSignal),
    );
    expect(
      screen.queryByRole('button', { name: idea }),
    ).not.toBeInTheDocument();
    // The button is gone: focus moved to the question box, not to <body>.
    expect(
      screen.getByLabelText('Ask a question about this article'),
    ).toHaveFocus();
  });

  it('ignores Enter while a summary is still coming in, and keeps the typed question', async () => {
    // The summary never finishes: it is still streaming.
    mockedRequestAi.mockImplementation(async (_body, onEvent) => {
      onEvent({ type: 'text', text: 'Refunds take' });
      await new Promise(() => undefined);
    });
    render(<ArticleReader article={article} />);
    await userEvent.click(
      screen.getByRole('button', { name: 'Summarize article' }),
    );
    expect(await screen.findByText('Refunds take')).toBeInTheDocument();

    const box = screen.getByLabelText('Ask a question about this article');
    await userEvent.type(box, 'Who pays?{Enter}');
    // One request: the paid summary still streaming is not cancelled.
    expect(mockedRequestAi).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Refunds take')).toBeInTheDocument();
    expect(box).toHaveValue('Who pays?');
  });

  it('sends the question on Enter and keeps Shift+Enter for a new line', async () => {
    respondWith([{ type: 'done', outcome }]);
    render(<ArticleReader article={article} />);
    const box = screen.getByLabelText('Ask a question about this article');

    await userEvent.type(box, 'Who pays?{Shift>}{Enter}{/Shift}Now');
    expect(mockedRequestAi).not.toHaveBeenCalled();
    await userEvent.type(box, '{Enter}');

    expect(mockedRequestAi).toHaveBeenCalledWith(
      { kind: 'ask', slug: article.slug, question: 'Who pays?\nNow' },
      expect.any(Function),
      expect.any(AbortSignal),
    );
    expect(box).toHaveValue('');
  });

  it('bookmarks a sample article in this browser', async () => {
    window.localStorage.clear();
    const { rerender } = render(<ArticleReader article={article} />);
    expect(
      screen.queryByRole('button', { name: `Bookmark ${article.title}` }),
    ).not.toBeInTheDocument();

    rerender(<ArticleReader article={article} sample />);
    const mark = screen.getByRole('button', {
      name: `Bookmark ${article.title}`,
    });
    await userEvent.click(mark);

    expect(mark).toHaveAttribute('aria-pressed', 'true');
    expect(window.localStorage.getItem('help-bookmarks')).toBe(
      JSON.stringify([article.slug]),
    );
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
      screen.getByRole('log', { name: 'Article conversation' }),
    ).toHaveTextContent('Quoted from the article: no AI wrote this answer.');
  });
});

describe('Reader interactions', () => {
  it('prepares the demo question without sending it', () => {
    const previous = window.location.href;
    try {
      window.history.replaceState(null, '', '#ask-first');
      render(<ArticleReader article={article} sample />);
      const input = screen.getByLabelText('Ask a question about this article');
      expect(input).toHaveValue(article.suggestions?.[0]);
      expect(input).toHaveFocus();
      expect(mockedRequestAi).not.toHaveBeenCalled();
    } finally {
      window.history.replaceState(null, '', previous);
    }
  });

  it('retries the failed question without overwriting a newer draft', async () => {
    respondWith([{ type: 'error', message: 'Disconnected.' }]);
    render(<ArticleReader article={article} />);
    const input = screen.getByLabelText('Ask a question about this article');
    await userEvent.type(input, 'What time?{Enter}');
    await userEvent.clear(input);
    await userEvent.type(input, 'Another question');
    respondWith([{ type: 'done', outcome }]);
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(mockedRequestAi.mock.calls[1]?.[0]).toEqual({
      kind: 'ask',
      slug: article.slug,
      question: 'What time?',
    });
    expect(input).toHaveValue('Another question');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('copies the answer and keeps ratings local', async () => {
    const user = userEvent.setup();
    respondWith([{ type: 'done', outcome }]);
    render(<ArticleReader article={article} />);
    await user.click(screen.getByRole('button', { name: 'Summarize article' }));
    await user.click(screen.getByRole('button', { name: 'Copy answer' }));
    expect(await navigator.clipboard.readText()).toBe(outcome.text);
    const yes = screen.getByRole('button', { name: 'Helpful' });
    const no = screen.getByRole('button', { name: 'Unhelpful' });
    await user.click(yes);
    expect(yes).toHaveAttribute('aria-pressed', 'true');
    await user.click(no);
    expect(yes).toHaveAttribute('aria-pressed', 'false');
    expect(no).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(/Rating stays on this page/)).toBeVisible();
    expect(mockedRequestAi).toHaveBeenCalledTimes(1);
  });

  it('restores the exact citation and draft in the mobile sheet, including older answers', async () => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: () => ({ matches: true }),
    });
    try {
      const turn = {
        kind: 'ask' as const,
        question: 'When?',
        answer: 'Saved answer.',
        citedParagraphs: [1],
        refused: false,
      };
      render(
        <ArticleReader
          article={article}
          history={[turn, { ...turn, question: 'Why?' }]}
        />,
      );
      await userEvent.click(
        await screen.findByRole('button', { name: 'Ask AI' }),
      );
      const sheet = screen.getByRole('dialog', { name: 'Ask AI' });
      const input = screen.getByLabelText('Ask a question about this article');
      await userEvent.type(input, 'Unsaved draft');
      await userEvent.selectOptions(
        screen.getByLabelText('Answer history'),
        'turn-0',
      );
      expect(document.getElementById('turn-0')).toHaveFocus();
      const [source] = screen.getAllByRole('button', {
        name: 'Show paragraph 2',
      });
      if (!source) throw new Error('Missing citation');
      await userEvent.click(source);
      expect(sheet).not.toHaveAttribute('open');
      expect(
        screen.getByRole('listitem', { name: 'Paragraph 2' }),
      ).toHaveFocus();
      await userEvent.click(
        screen.getByRole('button', { name: 'Return to answer' }),
      );
      expect(sheet).toHaveAttribute('open');
      expect(source).toHaveFocus();
      expect(input).toHaveValue('Unsaved draft');
      expect(mockedRequestAi).not.toHaveBeenCalled();
    } finally {
      Reflect.deleteProperty(window, 'matchMedia');
    }
  });
});
