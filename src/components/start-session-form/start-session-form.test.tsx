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
    await userEvent.click(screen.getByRole('button', { name: 'Open page' }));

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

    await userEvent.click(screen.getByRole('button', { name: 'Paste text' }));
    expect(screen.getByRole('button', { name: 'Paste text' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.queryByLabelText('Web page address')).not.toBeInTheDocument();

    const text = 'Refunds take five days. '.repeat(5).trim();
    await userEvent.click(screen.getByLabelText('Your text'));
    await userEvent.paste(text);
    await userEvent.click(screen.getByRole('button', { name: 'Open text' }));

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
    await userEvent.click(screen.getByRole('button', { name: 'Open page' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'That address is not allowed.',
    );
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Open page' })).toBeEnabled();
  });

  it('warns when pasted text is over the AI limit', async () => {
    render(<StartSessionForm />);
    await userEvent.click(screen.getByRole('button', { name: 'Paste text' }));
    await userEvent.click(screen.getByLabelText('Your text'));

    await userEvent.paste('a'.repeat(20_000));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();

    await userEvent.paste('b');
    expect(screen.getByRole('status')).toHaveTextContent(
      'longer than the 20,000-character limit',
    );
    expect(screen.getByLabelText('Your text')).toHaveValue(
      `${'a'.repeat(20_000)}b`,
    );
  });

  it('offers the paste box when a page cannot be read', async () => {
    fetchMock.mockReturnValue(
      reply(422, { error: 'That page has no readable text.' }),
    );
    render(<StartSessionForm />);
    await userEvent.type(
      screen.getByLabelText('Web page address'),
      'https://example.com/app',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Open page' }));

    await userEvent.click(
      await screen.findByRole('button', { name: 'Paste text instead' }),
    );
    expect(screen.getByLabelText('Your text')).toHaveFocus();
  });

  it('fills a sample text, and asks before it replaces a draft', async () => {
    render(<StartSessionForm />);
    await userEvent.click(screen.getByRole('button', { name: 'Use a sample' }));
    const box = screen.getByLabelText('Your text');
    expect((box as HTMLTextAreaElement).value).toMatch(/^You can refund/);

    await userEvent.clear(box);
    await userEvent.type(box, 'My own draft');
    await userEvent.click(screen.getByRole('button', { name: 'Use a sample' }));
    expect(
      screen.getByRole('dialog', { name: 'Replace your draft?' }),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(box).toHaveValue('My own draft');
  });

  it('cancels a page that takes too long to read', async () => {
    fetchMock.mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () =>
            reject(new DOMException('Aborted', 'AbortError')),
          );
        }),
    );
    render(<StartSessionForm />);
    await userEvent.type(
      screen.getByLabelText('Web page address'),
      'https://example.com/slow',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Open page' }));
    expect(screen.getByRole('button', { name: 'Reading…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Paste text' })).toBeDisabled();
    await userEvent.click(screen.getByLabelText('Web page address'));
    await userEvent.keyboard('{Enter}');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.getByRole('button', { name: 'Open page' })).toBeEnabled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('stops reading the page when the person leaves, and opens nothing', async () => {
    let signal: AbortSignal | undefined;
    // Like a real fetch: it rejects when its signal aborts.
    fetchMock.mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          signal = init.signal ?? undefined;
          signal?.addEventListener('abort', () =>
            reject(new DOMException('Aborted', 'AbortError')),
          );
        }),
    );
    const { unmount } = render(<StartSessionForm />);
    await userEvent.type(
      screen.getByLabelText('Web page address'),
      'https://example.com/slow',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Open page' }));
    unmount();
    expect(signal?.aborted).toBe(true);

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(push).not.toHaveBeenCalled();
  });
});
