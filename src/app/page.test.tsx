import { render, screen } from '@testing-library/react';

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
      screen.getByRole('button', { name: 'Start session' }),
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
