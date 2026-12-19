import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { RequestResetButton } from './request-reset-button';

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

/** Opens the confirm step and sends the request. */
async function clickRequest(): Promise<void> {
  render(<RequestResetButton />);
  await userEvent.click(
    screen.getByRole('button', { name: 'Request a password reset' }),
  );
  await userEvent.click(screen.getByRole('button', { name: 'Request reset' }));
}

describe('RequestResetButton', () => {
  it('asks first, and sends nothing on Cancel', async () => {
    render(<RequestResetButton />);
    await userEvent.click(
      screen.getByRole('button', { name: 'Request a password reset' }),
    );
    expect(
      screen.getByRole('dialog', { name: 'Request a password reset?' }),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('posts the request and shows the server message', async () => {
    fetchMock.mockReturnValueOnce(
      reply(200, { message: 'The admin will send you a new password.' }),
    );
    await clickRequest();
    expect(await screen.findByRole('status')).toHaveTextContent(
      'The admin will send you a new password.',
    );
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/account/reset-request',
      expect.objectContaining({ method: 'POST', body: '{}' }),
    );
    expect(screen.getByText('Awaiting approval')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('says "Request sent." when the server gives no message', async () => {
    fetchMock.mockReturnValueOnce(reply(200, {}));
    await clickRequest();
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Request sent.',
    );
  });

  it('shows the server error and keeps the button', async () => {
    fetchMock.mockReturnValueOnce(
      reply(429, { error: 'You already sent a request today.' }),
    );
    await clickRequest();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'You already sent a request today.',
    );
    expect(
      screen.getByRole('button', { name: 'Request a password reset' }),
    ).toBeEnabled();
  });

  it('shows a general error when the reply is not JSON', async () => {
    fetchMock.mockReturnValueOnce(
      Promise.resolve({
        ok: false,
        status: 500,
        json: () => Promise.reject(new Error('not JSON')),
      } as Response),
    );
    await clickRequest();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The request failed. Try again.',
    );
  });

  it('tells the user to check the connection when fetch fails', async () => {
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    await clickRequest();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The request failed. Check your connection and try again.',
    );
  });
});
