import { render, screen } from '@testing-library/react';

import { articles } from '@/content/articles';

import DemoHome from './page';

describe('Demo home page', () => {
  it('shows the title and every article', () => {
    render(<DemoHome />);
    expect(
      screen.getByRole('heading', { level: 1, name: 'Help articles' }),
    ).toBeInTheDocument();
    for (const article of articles) {
      expect(screen.getByRole('link', { name: article.title })).toHaveAttribute(
        'href',
        `/demo/articles/${article.slug}`,
      );
    }
  });
});
