import { randomUUID } from 'node:crypto';

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { MySessionForm } from './my-session-form';

const push = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

const MB = 1024 * 1024;
const fetchMock = jest.fn<Promise<Response>, [string, RequestInit?]>();

function reply(status: number, body: unknown): Promise<Response> {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  } as Response);
}

beforeAll(() => {
  // Browsers have it on https and localhost; jsdom does not.
  Object.defineProperty(globalThis.crypto, 'randomUUID', {
    value: randomUUID,
    configurable: true,
  });
});

beforeEach(() => {
  push.mockReset();
  fetchMock.mockReset();
  global.fetch = fetchMock as unknown as typeof fetch;
});

async function attachBigFile(): Promise<void> {
  render(<MySessionForm />);
  await userEvent.click(screen.getByRole('button', { name: 'File' }));
  await screen.findByText(
    /PDF up to 10\.0 MB, or PNG, JPG or WebP up to 7\.0 MB\./,
  );
  const input = document.querySelector<HTMLInputElement>('#source-file');
  if (!input) throw new Error('no file input');
  await userEvent.upload(
    input,
    new File([new Uint8Array(5 * MB)], 'Book.pdf', { type: 'application/pdf' }),
  );
  await userEvent.click(screen.getByRole('button', { name: 'Open file' }));
}

describe('MySessionForm', () => {
  it('counts pasted text against this person’s own limit', async () => {
    fetchMock.mockImplementation(() =>
      reply(200, {
        usage: null,
        user: null,
        maxFileBytes: 10 * MB,
        maxTextChars: 50_000,
      }),
    );
    render(<MySessionForm />);
    // Before any tab is picked, the page names this person's limits.
    expect(
      await screen.findByText(
        'Your largest file: 10.0 MB (an image: 7.0 MB). Your longest text: 50,000 characters.',
      ),
    ).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Paste text' }));
    expect(await screen.findByText('0 / 50,000')).toBeVisible();

    await userEvent.click(screen.getByLabelText('Your text'));
    await userEvent.paste('a'.repeat(50_000));
    expect(screen.getByText('50,000 / 50,000')).toBeVisible();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    await userEvent.paste('b');
    expect(screen.getByRole('status')).toHaveTextContent(
      'longer than the 50,000-character limit',
    );
  });

  it('takes a file up to this person’s own limit, and sends it in pieces', async () => {
    fetchMock.mockImplementation((url) => {
      if (url === '/api/usage') {
        return reply(200, { usage: null, user: null, maxFileBytes: 10 * MB });
      }
      return url === '/api/sessions'
        ? reply(201, { slug: 'book-abc123' })
        : reply(200, { ok: true });
    });
    await attachBigFile();
    expect(push).toHaveBeenCalledWith('/help/book-abc123');
    const urls = fetchMock.mock.calls.map(([url]) => url.split('?')[0]);
    expect(urls).toEqual([
      '/api/usage',
      '/api/uploads',
      '/api/uploads',
      '/api/sessions',
    ]);
  });

  it('stops sending the pieces on Cancel, with no error', async () => {
    fetchMock.mockImplementation((url, init) =>
      url === '/api/usage'
        ? reply(200, { usage: null, user: null, maxFileBytes: 10 * MB })
        : // The first piece is slow. Only an abort ends it, as in a browser.
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () =>
              reject(new DOMException('Aborted', 'AbortError')),
            );
          }),
    );
    await attachBigFile();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    const pieces = fetchMock.mock.calls.filter(([url]) => url !== '/api/usage');
    expect(pieces).toHaveLength(1);
    expect(pieces[0]?.[0]).toContain('/api/uploads?');
    expect(pieces[0]?.[1]?.signal?.aborted).toBe(true);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open file' })).toBeEnabled();
    expect(push).not.toHaveBeenCalled();
  });

  it('shows why a piece was refused, and can try again', async () => {
    fetchMock.mockImplementation((url) =>
      url === '/api/usage'
        ? reply(200, { usage: null, user: null, maxFileBytes: 10 * MB })
        : reply(413, { error: 'The limit is 4.0 MB.' }),
    );
    await attachBigFile();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The limit is 4.0 MB.',
    );
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Open file' })).toBeEnabled();
  });
});
