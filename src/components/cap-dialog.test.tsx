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
    expect(dialog).toHaveTextContent('contact an admin');
    expect(dialog).toHaveTextContent(
      'Would you like to ask the admin for an account?',
    );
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
        body: JSON.stringify({ email: 'ana@example.com', website: '' }),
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
});
