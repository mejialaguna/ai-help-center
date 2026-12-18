import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { announceAccountChange } from '@/components/use-usage';

import { AccountNav } from './account-nav';

const fetchMock = jest.fn();

function signedIn(user: unknown): void {
  fetchMock.mockResolvedValue({
    ok: true,
    status: 200,
    json: () => Promise.resolve({ usage: null, user }),
  } as Response);
}

beforeEach(() => {
  fetchMock.mockReset();
  global.fetch = fetchMock;
});

describe('AccountNav', () => {
  it('shows Sign in to a visitor', async () => {
    signedIn(null);
    render(<AccountNav />);
    expect(await screen.findByRole('link', { name: 'Sign in' })).toBeVisible();
  });

  it('gives an admin a menu with Settings and Sign out, and no username', async () => {
    signedIn({ username: 'boss', role: 'admin', mustChangePassword: false });
    render(<AccountNav />);
    const button = await screen.findByRole('button', { name: 'Admin' });
    expect(screen.queryByText('boss')).not.toBeInTheDocument();
    expect(button).toHaveAttribute('aria-expanded', 'false');

    await userEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute(
      'href',
      '/admin/requests',
    );
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeVisible();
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
