import { usePathname } from 'next/navigation';

import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { announceAccountChange } from '@/components/use-usage';

import { AccountNav } from './account-nav';

jest.mock('next/navigation', () => ({ usePathname: jest.fn() }));

const fetchMock = jest.fn();

function signedIn(user: unknown): void {
  fetchMock.mockResolvedValue({
    ok: true,
    status: 200,
    json: () => Promise.resolve({ usage: null, user }),
  } as Response);
}

beforeEach(() => {
  jest.mocked(usePathname).mockReturnValue('/sessions');
  fetchMock.mockReset();
  global.fetch = fetchMock;
});

describe('AccountNav', () => {
  it('shows Sign in to a visitor', async () => {
    signedIn(null);
    render(<AccountNav />);
    expect(await screen.findByRole('link', { name: 'Sign in' })).toBeVisible();
  });

  it('gives an admin a menu with Account requests, Settings and Sign out, and no username', async () => {
    signedIn({ username: 'boss', role: 'admin', mustChangePassword: false });
    render(<AccountNav />);
    const button = await screen.findByRole('button', { name: 'Account' });
    expect(screen.queryByText('boss')).not.toBeInTheDocument();
    expect(button).toHaveAttribute('aria-expanded', 'false');

    await userEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute(
      'href',
      '/account',
    );
    expect(
      screen.getByRole('link', { name: 'Admin · Account requests' }),
    ).toHaveAttribute('href', '/admin/requests');
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeVisible();
  });

  it('shows initials in the avatar, and the main links for small screens', async () => {
    signedIn({ username: 'ana', role: 'user', mustChangePassword: false });
    render(<AccountNav />);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Account' }),
    );
    expect(screen.getByText('AN')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Home' })).toHaveAttribute(
      'href',
      '/',
    );
    expect(screen.getByRole('link', { name: 'My sessions' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(screen.getByRole('link', { name: 'Demo' })).not.toHaveAttribute(
      'aria-current',
    );
  });

  it('gives a visitor a Menu button with the main links', async () => {
    signedIn(null);
    render(<AccountNav />);
    await userEvent.click(await screen.findByRole('button', { name: 'Menu' }));
    expect(screen.getByRole('link', { name: 'Demo' })).toHaveAttribute(
      'href',
      '/demo',
    );
    // Learn needs an account, and the AI Dashboard an admin.
    expect(screen.getAllByRole('link', { name: 'Learn' })[0]).toHaveAttribute(
      'href',
      '/learn',
    );
    expect(screen.queryByRole('link', { name: 'Admin' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'AI Dashboard' })).toBeNull();
    expect(
      screen.queryByRole('link', { name: 'Settings' }),
    ).not.toBeInTheDocument();
  });

  it('gives an admin the AI Dashboard link, and a user only Learn', async () => {
    signedIn({ username: 'boss', role: 'admin', mustChangePassword: false });
    const { unmount } = render(<AccountNav />);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Account' }),
    );
    expect(screen.getByRole('link', { name: 'AI Dashboard' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Learn' })).toBeVisible();
    unmount();

    signedIn({ username: 'ana', role: 'user', mustChangePassword: false });
    render(<AccountNav />);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Account' }),
    );
    expect(screen.getByRole('link', { name: 'Learn' })).toBeVisible();
    expect(screen.queryByRole('link', { name: 'AI Dashboard' })).toBeNull();
  });

  it('gives a user an Account menu whose Settings opens /account', async () => {
    signedIn({ username: 'ana', role: 'user', mustChangePassword: false });
    render(<AccountNav />);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Account' }),
    );
    expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute(
      'href',
      '/account',
    );
    expect(screen.queryByText('ana')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: 'Admin · Account requests' }),
    ).toBeNull();
    expect(
      screen.getByRole('link', { name: 'Saved sessions' }),
    ).toHaveAttribute('href', '/sessions?saved=1');
  });

  it('closes the menu on Escape', async () => {
    signedIn({ username: 'ana', role: 'user', mustChangePassword: false });
    render(<AccountNav />);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Account' }),
    );
    await userEvent.keyboard('{Escape}');
    expect(
      screen.queryByRole('link', { name: 'Settings' }),
    ).not.toBeInTheDocument();
  });

  it('swaps "Choose your password" for the menu after a password change', async () => {
    signedIn({ username: 'ana', role: 'user', mustChangePassword: true });
    render(<AccountNav />);
    await screen.findByRole('link', { name: 'Choose your password' });

    signedIn({ username: 'ana', role: 'user', mustChangePassword: false });
    act(() => announceAccountChange());

    expect(
      await screen.findByRole('button', { name: 'Account' }),
    ).toBeVisible();
    expect(
      screen.queryByRole('link', { name: 'Choose your password' }),
    ).not.toBeInTheDocument();
  });

  it('sends a user on a temporary password to choose one', async () => {
    signedIn({ username: 'ana', role: 'user', mustChangePassword: true });
    render(<AccountNav />);
    expect(
      await screen.findByRole('link', { name: 'Choose your password' }),
    ).toHaveAttribute('href', '/account/password');
    expect(
      screen.queryByRole('button', { name: 'Account' }),
    ).not.toBeInTheDocument();
  });
});
