import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { ResetPasswordButton } from './reset-password-button';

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

const USER_ID = '3f1e2d4c-5b6a-4789-9abc-def012345678';

async function openConfirm(): Promise<void> {
  render(<ResetPasswordButton userId={USER_ID} username='reader42' />);
  await userEvent.click(screen.getByRole('button', { name: 'Reset password' }));
}

describe('ResetPasswordButton', () => {
  it('asks before it resets', async () => {
    await openConfirm();
    expect(
      screen.getByText('Reset the password of reader42 and sign them out?'),
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('goes back on Cancel without a request', async () => {
    await openConfirm();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(
      screen.getByRole('button', { name: 'Reset password' }),
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shows the new credentials after a reset', async () => {
    fetchMock.mockReturnValueOnce(
      reply(200, {
        credentials: {
          username: 'reader42',
          temporaryPassword: 'tmp-Pass-123',
        },
        emailed: true,
      }),
    );
    await openConfirm();
    await userEvent.click(screen.getByRole('button', { name: 'Yes, reset' }));
    expect(await screen.findByText('tmp-Pass-123')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(
      'Done. These were emailed to the person.',
    );
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/admin/users/${USER_ID}/reset`,
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('shows the server error and the button again when the reset fails', async () => {
    fetchMock.mockReturnValueOnce(reply(404, { error: 'No such user.' }));
    await openConfirm();
    await userEvent.click(screen.getByRole('button', { name: 'Yes, reset' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No such user.');
    expect(
      screen.getByRole('button', { name: 'Reset password' }),
    ).toBeInTheDocument();
  });

  it('treats a reply without credentials as a failure', async () => {
    fetchMock.mockReturnValueOnce(reply(200, { emailed: true }));
    await openConfirm();
    await userEvent.click(screen.getByRole('button', { name: 'Yes, reset' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'It failed. Try again.',
    );
  });

  it('shows an error when fetch fails', async () => {
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    await openConfirm();
    await userEvent.click(screen.getByRole('button', { name: 'Yes, reset' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The request failed. Try again.',
    );
  });
});
