import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { StartSessionForm } from './start-session-form';

const push = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

const fetchMock = jest.fn();

function reply(status: number, body: unknown): Promise<Response> {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  } as Response);
}

beforeEach(() => {
  push.mockReset();
  fetchMock.mockReset();
  global.fetch = fetchMock;
});

describe('StartSessionForm', () => {
  it('sends a URL and opens the new session', async () => {
    fetchMock.mockReturnValue(reply(201, { slug: 'refunds-abc123' }));
    render(<StartSessionForm />);

    await userEvent.type(
      screen.getByLabelText('Web page address'),
      'https://example.com/help',
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Start a session' }),
    );

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/sessions',
      expect.objectContaining({
        body: JSON.stringify({ type: 'url', url: 'https://example.com/help' }),
      }),
    );
    expect(push).toHaveBeenCalledWith('/help/refunds-abc123');
  });

  it('switches to text and sends the pasted text', async () => {
    fetchMock.mockReturnValue(reply(201, { slug: 'pasted-text-abc123' }));
    render(<StartSessionForm />);

    await userEvent.click(
      screen.getByRole('button', { name: 'Text you paste' }),
    );
    expect(
      screen.getByRole('button', { name: 'Text you paste' }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByLabelText('Web page address')).not.toBeInTheDocument();

    const text = 'Refunds take five days. '.repeat(5).trim();
    await userEvent.click(screen.getByLabelText('Text to read'));
    await userEvent.paste(text);
    await userEvent.click(
      screen.getByRole('button', { name: 'Start a session' }),
    );

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/sessions',
      expect.objectContaining({ body: JSON.stringify({ type: 'text', text }) }),
    );
    expect(push).toHaveBeenCalledWith('/help/pasted-text-abc123');
  });

  it('shows the server error and stays on the page', async () => {
    fetchMock.mockReturnValue(
      reply(400, { error: 'That address is not allowed.' }),
    );
    render(<StartSessionForm />);

    await userEvent.type(
      screen.getByLabelText('Web page address'),
      'http://localhost/',
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Start a session' }),
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'That address is not allowed.',
    );
    expect(push).not.toHaveBeenCalled();
    expect(
      screen.getByRole('button', { name: 'Start a session' }),
    ).toBeEnabled();
  });

  it('warns when pasted text is over the AI limit', async () => {
    render(<StartSessionForm />);
    await userEvent.click(
      screen.getByRole('button', { name: 'Text you paste' }),
    );
    await userEvent.click(screen.getByLabelText('Text to read'));

    await userEvent.paste('a'.repeat(20_000));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();

    await userEvent.paste('b');
    expect(screen.getByRole('status')).toHaveTextContent(
      'longer than the 20,000-character limit',
    );
    expect(screen.getByLabelText('Text to read')).toHaveValue(
      `${'a'.repeat(20_000)}b`,
    );
  });
});
