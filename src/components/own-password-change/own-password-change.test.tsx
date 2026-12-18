import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { OwnPasswordChange } from './own-password-change';

const fetchMock = jest.fn();

function reply(status: number, body: unknown): Promise<Response> {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  } as Response);
}

beforeEach(() => {
  fetchMock.mockReset();
  global.fetch = fetchMock;
});

async function openAndFill(): Promise<void> {
  await userEvent.click(screen.getByRole('button', { name: 'Change' }));
  await userEvent.type(screen.getByLabelText('Current password'), 'old pass');
  await userEvent.type(
    screen.getByLabelText(/New password/),
    'a long new password',
  );
}

describe('OwnPasswordChange', () => {
  it('opens the form in place of the Change button', async () => {
    render(<OwnPasswordChange />);
    await userEvent.click(screen.getByRole('button', { name: 'Change' }));
    expect(screen.getByLabelText('Current password')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Change' }),
    ).not.toBeInTheDocument();
  });

  it('saves on Accept and shows the Change button again', async () => {
    fetchMock.mockReturnValue(reply(200, { ok: true }));
    render(<OwnPasswordChange />);
    await openAndFill();
    await userEvent.click(screen.getByRole('button', { name: 'Accept' }));

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth/password',
      expect.objectContaining({
        body: JSON.stringify({
          currentPassword: 'old pass',
          newPassword: 'a long new password',
        }),
      }),
    );
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Password changed.',
    );
    expect(screen.getByRole('button', { name: 'Change' })).toBeVisible();
  });

  it('keeps the form and shows the error when the change fails', async () => {
    fetchMock.mockReturnValue(
      reply(400, { error: 'The current password is wrong.' }),
    );
    render(<OwnPasswordChange />);
    await openAndFill();
    await userEvent.click(screen.getByRole('button', { name: 'Accept' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The current password is wrong.',
    );
    expect(screen.getByLabelText('Current password')).toBeInTheDocument();
  });

  it('closes on Cancel without saving', async () => {
    render(<OwnPasswordChange />);
    await openAndFill();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Change' })).toBeVisible();
    // The typed passwords are gone when the form opens again.
    await userEvent.click(screen.getByRole('button', { name: 'Change' }));
    expect(screen.getByLabelText('Current password')).toHaveValue('');
  });
});
