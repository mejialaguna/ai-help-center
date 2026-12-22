import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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
    // The Cancel button is gone: focus goes back to the address.
    await waitFor(() =>
      expect(screen.getByLabelText('Web page address')).toHaveFocus(),
    );
  });

  it('puts focus on Open file after a file read is cancelled', async () => {
    fetchMock.mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () =>
            reject(new DOMException('Aborted', 'AbortError')),
          );
        }),
    );
    render(<StartSessionForm />);
    await userEvent.click(screen.getByRole('button', { name: 'File' }));
    const input = document.querySelector<HTMLInputElement>('#source-file');
    if (!input) throw new Error('no file input');
    await userEvent.upload(
      input,
      new File(['%PDF-1.4 made-up'], 'Refunds.pdf', {
        type: 'application/pdf',
      }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Open file' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Open file' })).toHaveFocus(),
    );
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

  describe('a file', () => {
    const pdf = (): File =>
      new File(['%PDF-1.4 made-up'], 'Refunds.pdf', {
        type: 'application/pdf',
      });

    function fileInput(): HTMLInputElement {
      const input = document.querySelector<HTMLInputElement>('#source-file');
      if (!input) throw new Error('no file input');
      return input;
    }

    it('sends a chosen PDF as a form and opens the new session', async () => {
      fetchMock.mockReturnValue(reply(201, { slug: 'refunds-abc123' }));
      render(<StartSessionForm />);

      await userEvent.click(screen.getByRole('button', { name: 'File' }));
      const open = screen.getByRole('button', { name: 'Open file' });
      expect(open).toBeDisabled();
      const file = pdf();
      await userEvent.upload(fileInput(), file);
      expect(screen.getByText('Refunds.pdf')).toBeInTheDocument();
      expect(screen.getByText('1 KB')).toBeInTheDocument();
      await userEvent.click(open);

      const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(url).toBe('/api/sessions');
      // The browser sets the form's own type and boundary.
      expect(init.headers).toBeUndefined();
      const form = init.body as FormData;
      expect(form.get('type')).toBe('file');
      expect(form.get('file')).toBe(file);
      expect(push).toHaveBeenCalledWith('/help/refunds-abc123');
    });

    it('opens the File tab with a file dropped anywhere on the form', () => {
      render(<StartSessionForm />);
      const form = screen
        .getByRole('button', { name: 'Open page' })
        .closest('form');
      if (!form) throw new Error('no form');
      const file = pdf();
      const dataTransfer = { files: [file], types: ['Files'] };
      fireEvent.dragEnter(form, { dataTransfer });
      fireEvent.drop(form, { dataTransfer });

      expect(screen.getByRole('button', { name: 'File' })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      expect(screen.getByText('Refunds.pdf')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Open file' })).toBeEnabled();
    });

    it('moves focus to Open file when a drop replaces the focused field', async () => {
      render(<StartSessionForm />);
      const address = screen.getByLabelText('Web page address');
      address.focus();
      const form = address.closest('form');
      if (!form) throw new Error('no form');
      const dataTransfer = { files: [pdf()], types: ['Files'] };
      fireEvent.dragEnter(form, { dataTransfer });
      fireEvent.drop(form, { dataTransfer });

      expect(address).not.toBeInTheDocument();
      await waitFor(() =>
        expect(screen.getByRole('button', { name: 'Open file' })).toHaveFocus(),
      );
    });

    it('moves focus to the file button when a dropped file is refused', async () => {
      render(<StartSessionForm />);
      const address = screen.getByLabelText('Web page address');
      address.focus();
      const form = address.closest('form');
      if (!form) throw new Error('no form');
      const dataTransfer = {
        files: [new File(['hello'], 'notes.txt', { type: 'text/plain' })],
        types: ['Files'],
      };
      fireEvent.drop(form, { dataTransfer });

      expect(screen.getByRole('alert')).toHaveTextContent(
        'Choose a PDF, PNG, JPG or WebP file.',
      );
      await waitFor(() =>
        expect(
          screen.getByRole('button', { name: 'Choose a file' }),
        ).toHaveFocus(),
      );
    });

    it('refuses another type or a file past the limit, and says why', async () => {
      render(<StartSessionForm />);
      await userEvent.click(screen.getByRole('button', { name: 'File' }));
      await userEvent.upload(
        fileInput(),
        new File(['hello'], 'notes.txt', { type: 'text/plain' }),
        { applyAccept: false },
      );
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Choose a PDF, PNG, JPG or WebP file.',
      );
      const big = new File(['x'], 'big.pdf', { type: 'application/pdf' });
      Object.defineProperty(big, 'size', { value: 5 * 1024 * 1024 });
      await userEvent.upload(fileInput(), big);
      expect(screen.getByRole('alert')).toHaveTextContent(
        'That file is 5.0 MB. The limit is 4.0 MB.',
      );
      expect(screen.queryByText('big.pdf')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Open file' })).toBeDisabled();
    });

    it('keeps the attached file when another is refused, and says so', async () => {
      fetchMock.mockReturnValue(reply(201, { slug: 'refunds-abc123' }));
      render(<StartSessionForm />);
      await userEvent.click(screen.getByRole('button', { name: 'File' }));
      const file = pdf();
      await userEvent.upload(fileInput(), file);
      await userEvent.upload(
        fileInput(),
        new File(['hello'], 'song.mp3', { type: 'audio/mpeg' }),
        { applyAccept: false },
      );
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Choose a PDF, PNG, JPG or WebP file. We kept Refunds.pdf.',
      );
      expect(screen.getByText('Refunds.pdf')).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Open file' }));
      const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect((init.body as FormData).get('file')).toBe(file);
    });

    it('removes the file and keeps focus on the picker', async () => {
      render(<StartSessionForm />);
      await userEvent.click(screen.getByRole('button', { name: 'File' }));
      await userEvent.upload(fileInput(), pdf());
      await userEvent.click(
        screen.getByRole('button', { name: 'Remove Refunds.pdf' }),
      );
      expect(screen.queryByText('Refunds.pdf')).not.toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Choose a file' }),
      ).toHaveFocus();
    });

    it('shows the server’s reason when it refuses the file', async () => {
      fetchMock.mockReturnValue(
        reply(422, { error: 'We found no text in that file.' }),
      );
      render(<StartSessionForm />);
      await userEvent.click(screen.getByRole('button', { name: 'File' }));
      await userEvent.upload(fileInput(), pdf());
      await userEvent.click(screen.getByRole('button', { name: 'Open file' }));
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'We found no text in that file.',
      );
      expect(push).not.toHaveBeenCalled();
    });
  });
});
