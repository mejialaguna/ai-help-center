import { usePathname } from 'next/navigation';

import { render, screen, waitFor } from '@testing-library/react';

import { MainNav } from './main-nav';

jest.mock('next/navigation', () => ({ usePathname: jest.fn() }));
const mockedPathname = jest.mocked(usePathname);

const fetchMock = jest.fn();

function signedInAs(user: unknown): void {
  fetchMock.mockResolvedValue({
    ok: true,
    status: 200,
    json: () => Promise.resolve({ usage: null, user }),
  } as Response);
}

const admin = { username: 'boss', role: 'admin', mustChangePassword: false };

function links(): (string | null)[][] {
  return screen
    .getAllByRole('link')
    .map((link) => [link.textContent, link.getAttribute('href')]);
}

beforeEach(() => {
  fetchMock.mockReset();
  global.fetch = fetchMock;
  signedInAs(null);
});

describe('MainNav', () => {
  it('marks the current page, and a page under it', () => {
    mockedPathname.mockReturnValue('/demo/articles/refunds');
    render(<MainNav />);
    expect(screen.getByRole('link', { name: 'Demo' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(
      screen.getByRole('link', { name: 'My sessions' }),
    ).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: 'Home' })).toHaveAttribute(
      'href',
      '/',
    );
  });

  it('marks nothing on the home page and hides the home icon', () => {
    mockedPathname.mockReturnValue('/');
    render(<MainNav />);
    expect(screen.queryByRole('link', { name: 'Home' })).toBeNull();
    for (const link of screen.getAllByRole('link')) {
      expect(link).not.toHaveAttribute('aria-current');
    }
  });

  it('gives an admin every main page in order', async () => {
    signedInAs(admin);
    mockedPathname.mockReturnValue('/learn/tides-abc');
    render(<MainNav />);
    await screen.findByRole('link', { name: 'AI dashboard' });
    expect(links()).toEqual([
      ['', '/'],
      ['Ask a page', '/ask'],
      ['Learn', '/learn'],
      ['Demo', '/demo'],
      ['My sessions', '/sessions'],
      ['AI dashboard', '/dashboard'],
    ]);
    expect(screen.getByRole('link', { name: 'Learn' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('shows Learn to a signed-in user, but not the AI dashboard', async () => {
    signedInAs({ username: 'ana', role: 'user', mustChangePassword: false });
    mockedPathname.mockReturnValue('/demo');
    render(<MainNav />);
    await screen.findByRole('link', { name: 'Learn' });
    expect(screen.queryByRole('link', { name: 'AI dashboard' })).toBeNull();
  });

  it('shows neither to a visitor, nor to an account on a temporary password', async () => {
    mockedPathname.mockReturnValue('/demo');
    render(<MainNav />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(links().map(([, href]) => href)).toEqual([
      '/',
      '/ask',
      '/demo',
      '/sessions',
    ]);

    signedInAs({ ...admin, mustChangePassword: true });
    render(<MainNav />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('link', { name: 'Learn' })).toBeNull();
  });
});
