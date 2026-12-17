import { render, screen } from '@testing-library/react';

import { articles } from '@/content/articles';

import DemoHome from './page';

describe('Demo home page', () => {
  it('links every article under /demo/articles', () => {
    render(<DemoHome />);
    for (const article of articles) {
      expect(screen.getByRole('link', { name: article.title })).toHaveAttribute(
        'href',
        `/demo/articles/${article.slug}`,
      );
    }
  });
});
