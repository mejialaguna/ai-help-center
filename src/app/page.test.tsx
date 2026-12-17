import { render, screen } from '@testing-library/react';

import Home from './page';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn() }),
}));

describe('Home page', () => {
  it('names both skills the project shows', () => {
    render(<Home />);
    expect(
      screen.getByRole('heading', { name: '1. AI inside a product' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: '2. AI in the development loop' }),
    ).toBeInTheDocument();
  });

  it('offers the URL or text form first', () => {
    render(<Home />);
    expect(
      screen.getByRole('heading', { name: 'Try it on your own page' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Go' })).toBeInTheDocument();
  });

  it('links to the demo and the dashboard', () => {
    render(<Home />);
    expect(screen.getByRole('link', { name: 'Try the demo' })).toHaveAttribute(
      'href',
      '/demo',
    );
    expect(
      screen.getByRole('link', { name: 'See the AI dashboard' }),
    ).toHaveAttribute('href', '/dashboard');
  });
});
