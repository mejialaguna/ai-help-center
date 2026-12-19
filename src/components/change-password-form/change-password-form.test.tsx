import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { ACCOUNT_CHANGED_EVENT } from '@/components/use-usage';

import { ChangePasswordForm } from './change-password-form';

const fetchMock = jest.fn();

beforeEach(() => {
  fetchMock.mockReset();
  global.fetch = fetchMock;
});

describe('ChangePasswordForm', () => {
  it('tells the header the account changed after a new password', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ ok: true }),
    } as Response);
    const listener = jest.fn();
    window.addEventListener(ACCOUNT_CHANGED_EVENT, listener);
    render(<ChangePasswordForm required />);

    await userEvent.type(screen.getByLabelText('Temporary password'), 'temp');
    await userEvent.type(
      screen.getByLabelText('New password'),
      'a long new password',
    );
    await userEvent.type(
      screen.getByLabelText('Confirm new password'),
      'a long new password',
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Save and continue' }),
    );

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Your password is changed.',
    );
    expect(listener).toHaveBeenCalledTimes(1);
    window.removeEventListener(ACCOUNT_CHANGED_EVENT, listener);
  });
});

describe('ChangePasswordForm on Settings', () => {
  it('checks the length and the match as the user types, and keeps the form after a change', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ ok: true }),
    } as Response);
    render(<ChangePasswordForm required={false} />);

    await userEvent.type(screen.getByLabelText('Current password'), 'old one');
    await userEvent.type(screen.getByLabelText('New password'), 'short');
    expect(
      screen.getByText('At least 12 characters. Spaces are allowed.'),
    ).toBeInTheDocument();
    await userEvent.type(
      screen.getByLabelText('New password'),
      ' but now long',
    );
    expect(
      screen.getByText('Minimum length met. Spaces are allowed.'),
    ).toBeInTheDocument();
    await userEvent.type(
      screen.getByLabelText('Confirm new password'),
      'short but now long',
    );
    expect(screen.getByText('Passwords match.')).toBeInTheDocument();

    await userEvent.click(
      screen.getByRole('button', { name: 'Change password' }),
    );
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Your password is changed.',
    );
    expect(screen.getByLabelText('Current password')).toHaveValue('');
  });

  it('clears the fields', async () => {
    render(<ChangePasswordForm required={false} />);
    await userEvent.type(screen.getByLabelText('Current password'), 'old one');
    await userEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.getByLabelText('Current password')).toHaveValue('');
    expect(screen.getByLabelText('Current password')).toHaveFocus();
  });

  it('refuses two different new passwords before asking the server', async () => {
    render(<ChangePasswordForm required={false} />);
    await userEvent.type(screen.getByLabelText('Current password'), 'old one');
    await userEvent.type(
      screen.getByLabelText('New password'),
      'a long new password',
    );
    await userEvent.type(
      screen.getByLabelText('Confirm new password'),
      'another long password',
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Change password' }),
    );
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The passwords don’t match.',
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
