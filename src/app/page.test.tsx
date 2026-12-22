import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { getArticle } from '@/content/articles';

import Home from './page';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn() }),
}));

describe('Home page', () => {
  it('names both skills the project shows', () => {
    render(<Home />);
    expect(
      screen.getByRole('heading', { name: 'AI inside a product' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'AI in the development loop' }),
    ).toBeInTheDocument();
  });

  it('offers the URL or text form first', () => {
    render(<Home />);
    expect(
      screen.getByRole('heading', { name: 'Try it on your own page' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Open page' }),
    ).toBeInTheDocument();
  });

  it('never names the AI vendor or model', () => {
    const { container } = render(<Home />);
    expect(container.textContent).not.toMatch(/claude|haiku|sonnet|opus/i);
  });

  it('links to Learn', () => {
    render(<Home />);
    expect(
      screen.getByRole('heading', { name: 'Learn something new' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Start a lesson' }),
    ).toHaveAttribute('href', '/learn');
  });

  it('links to the sample help articles', () => {
    render(<Home />);
    expect(
      screen.getByRole('link', { name: 'Browse articles' }),
    ).toHaveAttribute('href', '/demo');
  });

  it('links to the demo, and not to the admin-only dashboard', () => {
    render(<Home />);
    expect(screen.getByRole('link', { name: 'Try the demo' })).toHaveAttribute(
      'href',
      '/demo',
    );
    expect(
      screen.queryByRole('link', { name: 'See the AI dashboard' }),
    ).toBeNull();
  });
});

it('changes the preset answer and numbered source locally', async () => {
  const original = global.fetch;
  const fetchMock = jest.fn();
  global.fetch = fetchMock;
  try {
    render(<Home />);
    expect(
      screen.getByRole('link', { name: 'Try a sample question' }),
    ).toHaveAttribute('href', '#sample');
    for (const [index, label] of [
      'When do reminders go out?',
      'When do reminders stop?',
      'Which time zone applies?',
    ].entries()) {
      const question = screen.getByRole('button', { name: label });
      await userEvent.click(question);
      expect(question).toHaveAttribute('aria-pressed', 'true');
      expect(
        screen.getByText(`Payment reminders · Paragraph ${index + 2}`),
      ).toBeVisible();
      expect(document.querySelector('blockquote')).toHaveTextContent(
        getArticle('payment-reminders')?.paragraphs[index + 1] ??
          'Missing paragraph',
      );
    }
    // Only the upload form's own request, for the reader's file limit.
    expect(fetchMock.mock.calls.map(([url]: [string]) => url)).toEqual([
      '/api/usage',
    ]);
  } finally {
    global.fetch = original;
  }
});
