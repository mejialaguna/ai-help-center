import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { CapDialog } from './cap-dialog';

const fetchMock = jest.fn();

beforeEach(() => {
  fetchMock.mockReset();
  global.fetch = fetchMock;
});

function reply(status: number, body: unknown): Promise<Response> {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  } as Response);
}

describe('CapDialog', () => {
  it('says the limit is reached and asks about an account', () => {
    render(<CapDialog open limit={10} onClose={jest.fn()} />);
    const dialog = screen.getByRole('dialog', {
      name: 'You reached your free limit',
    });
    expect(dialog).toHaveTextContent(
      'Free visitors get 10 AI requests per day',
    );
    expect(dialog).toHaveTextContent('refills at midnight UTC');
    expect(dialog).toHaveTextContent(
      'Would you like to ask the admin for an account?',
    );
  });

  it('brings Send back when the email is edited after the offer', async () => {
    fetchMock.mockReturnValue(
      reply(409, { error: 'Has an account.', code: 'account_exists' }),
    );
    render(<CapDialog open limit={null} reason='seat' onClose={jest.fn()} />);
    await userEvent.click(
      screen.getByRole('button', { name: 'Yes, request a seat' }),
    );
    const input = screen.getByLabelText('Your email address');
    await userEvent.type(input, 'ana@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Send request' }));
    await screen.findByRole('alert');
    await userEvent.type(input, 'x');
    expect(
      screen.getByRole('button', { name: 'Send request' }),
    ).toBeInTheDocument();
  });

  it('closes with the X button, with no Cancel button', async () => {
    const onClose = jest.fn();
    render(<CapDialog open limit={null} reason='seat' onClose={onClose} />);
    await userEvent.click(
      screen.getByRole('button', { name: 'Yes, request a seat' }),
    );
    expect(
      screen.queryByRole('button', { name: 'Cancel' }),
    ).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Close dialog' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('closes on No', async () => {
    const onClose = jest.fn();
    render(<CapDialog open limit={10} onClose={onClose} />);
    await userEvent.click(screen.getByRole('button', { name: 'No, thanks' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('on Yes, asks for an email and sends the request', async () => {
    fetchMock.mockReturnValue(
      reply(202, { message: 'Request sent. If approved…' }),
    );
    render(<CapDialog open limit={10} onClose={jest.fn()} />);

    await userEvent.click(
      screen.getByRole('button', { name: 'Yes, ask for an account' }),
    );
    await userEvent.type(
      screen.getByLabelText('Your email address'),
      'ana@example.com',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Send request' }));

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/account-requests',
      expect.objectContaining({
        body: JSON.stringify({
          email: 'ana@example.com',
          kind: 'seat',
          website: '',
        }),
      }),
    );
    expect(
      await screen.findByRole('dialog', { name: 'Request sent' }),
    ).toHaveTextContent('Request sent. If approved…');
  });

  it('shows the server error and keeps the form', async () => {
    fetchMock.mockReturnValue(
      reply(400, { error: 'Enter a valid email address.' }),
    );
    render(<CapDialog open limit={10} onClose={jest.fn()} />);
    await userEvent.click(
      screen.getByRole('button', { name: 'Yes, ask for an account' }),
    );
    await userEvent.type(
      screen.getByLabelText('Your email address'),
      'ana@example.com',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Send request' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Enter a valid email address.',
    );
    expect(screen.getByLabelText('Your email address')).toBeInTheDocument();
  });

  it('tells a signed-in user to wait, with no account request', () => {
    render(<CapDialog open limit={100} kind='user' onClose={jest.fn()} />);
    const dialog = screen.getByRole('dialog', {
      name: "You reached today's limit",
    });
    expect(dialog).toHaveTextContent(
      'Your account gets 100 AI requests per day',
    );
    expect(
      screen.queryByRole('button', { name: 'Yes, ask for an account' }),
    ).not.toBeInTheDocument();
  });

  it('sends a reset request when opened for a forgotten password', async () => {
    fetchMock.mockReturnValue(reply(202, { message: 'Request sent.' }));
    render(<CapDialog open limit={null} reason='reset' onClose={jest.fn()} />);
    expect(
      screen.getByRole('dialog', { name: 'Forgot your password?' }),
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', { name: 'Yes, request a reset' }),
    );
    expect(
      screen.getByRole('dialog', { name: 'Request a password reset' }),
    ).toBeInTheDocument();
    await userEvent.type(
      screen.getByLabelText('Your email address'),
      'ana@example.com',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Send request' }));
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/account-requests',
      expect.objectContaining({
        body: JSON.stringify({
          email: 'ana@example.com',
          kind: 'reset',
          website: '',
        }),
      }),
    );
  });

  it('offers a reset when the email already has an account', async () => {
    fetchMock
      .mockReturnValueOnce(
        reply(409, {
          error: 'This email already has an account.',
          code: 'account_exists',
        }),
      )
      .mockReturnValueOnce(reply(202, { message: 'Reset request sent.' }));
    render(<CapDialog open limit={null} reason='seat' onClose={jest.fn()} />);
    await userEvent.click(
      screen.getByRole('button', { name: 'Yes, request a seat' }),
    );
    await userEvent.type(
      screen.getByLabelText('Your email address'),
      'ana@example.com',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Send request' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This email already has an account.',
    );
    // Only the switch is offered, not a second seat request.
    expect(
      screen.queryByRole('button', { name: 'Send request' }),
    ).not.toBeInTheDocument();

    await userEvent.click(
      screen.getByRole('button', { name: 'Request a password reset instead' }),
    );
    expect(
      screen.getByRole('dialog', { name: 'Request a password reset' }),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Send request' }));
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/account-requests',
      expect.objectContaining({
        body: JSON.stringify({
          email: 'ana@example.com',
          kind: 'reset',
          website: '',
        }),
      }),
    );
    expect(
      await screen.findByRole('dialog', { name: 'Request sent' }),
    ).toHaveTextContent('Reset request sent.');
  });

  it('offers a seat when a reset email has no account', async () => {
    fetchMock.mockReturnValue(
      reply(404, {
        error: 'No account has this email.',
        code: 'no_account',
      }),
    );
    render(<CapDialog open limit={null} reason='reset' onClose={jest.fn()} />);
    await userEvent.click(
      screen.getByRole('button', { name: 'Yes, request a reset' }),
    );
    await userEvent.type(
      screen.getByLabelText('Your email address'),
      'new@example.com',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Send request' }));
    await userEvent.click(
      await screen.findByRole('button', { name: 'Request a seat instead' }),
    );
    expect(
      screen.getByRole('dialog', { name: 'Request a seat' }),
    ).toBeInTheDocument();
  });

  it('asks for a seat when opened from the sign-in page', async () => {
    render(<CapDialog open limit={null} reason='seat' onClose={jest.fn()} />);
    const dialog = screen.getByRole('dialog', { name: 'Request a seat' });
    expect(dialog).toHaveTextContent(
      'Would you like to request a seat? We send your request to the admin.',
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Yes, request a seat' }),
    );
    expect(screen.getByLabelText('Your email address')).toBeInTheDocument();
  });
});
