import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { articles } from '@/content/articles';

import { HelpArticles } from './help-articles';

function titles(): string[] {
  return within(screen.getByRole('region', { name: 'Help articles' }))
    .queryAllByRole('link')
    .map((link) => link.textContent ?? '');
}

beforeEach(() => {
  window.localStorage.clear();
});

describe('HelpArticles', () => {
  it('links every article under /demo/articles', () => {
    render(<HelpArticles articles={articles} />);
    for (const article of articles) {
      expect(screen.getByRole('link', { name: article.title })).toHaveAttribute(
        'href',
        `/demo/articles/${article.slug}`,
      );
    }
  });

  it('searches the article text, not only the titles', async () => {
    render(<HelpArticles articles={articles} />);
    // Only the team article's paragraphs mention seats.
    await userEvent.type(
      screen.getByRole('searchbox', { name: 'Search help articles' }),
      'extra seat',
    );
    expect(titles()).toEqual(['Invite teammates and set roles']);
  });

  it('filters by category and says when nothing matches', async () => {
    render(<HelpArticles articles={articles} />);
    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'Filter by category' }),
      'Payments',
    );
    expect(titles()).toEqual(['Refunds and credit notes']);

    await userEvent.type(
      screen.getByRole('searchbox', { name: 'Search help articles' }),
      'zebra',
    );
    expect(screen.getByText('No matching articles')).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', { name: 'Show all articles' }),
    );
    expect(titles()).toHaveLength(articles.length);
  });

  it('keeps bookmarks in this browser and shows only them under Saved', async () => {
    render(<HelpArticles articles={articles} />);
    const saved = screen.getByRole('button', { name: 'Saved' });

    await userEvent.click(saved);
    expect(screen.getByText('No saved articles yet')).toBeInTheDocument();
    await userEvent.click(saved);

    const second = articles[1];
    if (!second) {
      throw new Error('Test needs two articles');
    }
    await userEvent.click(
      screen.getByRole('button', { name: `Bookmark ${second.title}` }),
    );
    await userEvent.click(screen.getByRole('button', { name: /^Saved/ }));
    expect(titles()).toEqual([second.title]);
    expect(window.localStorage.getItem('help-bookmarks')).toBe(
      JSON.stringify([second.slug]),
    );
  });
});
