/** @jest-environment node */
import { MAX_DIRECT_BYTES, UPLOAD_PART_BYTES } from '@/lib/sources/limits';

import { UploadError, uploadForm } from './upload-form';

const fetchMock = jest.fn<Promise<Response>, [string, RequestInit]>();

beforeEach(() => {
  fetchMock.mockReset();
  global.fetch = fetchMock as unknown as typeof fetch;
});

function fileOf(size: number): File {
  return new File([new Uint8Array(size)], 'Big book.pdf', {
    type: 'application/pdf',
  });
}

describe('uploadForm', () => {
  it('puts a file of up to 4 MB in the form, with no other request', async () => {
    const file = fileOf(MAX_DIRECT_BYTES);
    const form = await uploadForm({ type: 'file' }, file);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(form.get('type')).toBe('file');
    expect((form.get('file') as File).size).toBe(MAX_DIRECT_BYTES);
  });

  it('sends a bigger file in pieces, in order, and names the upload', async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(Response.json({ ok: true })),
    );
    const size = 2 * UPLOAD_PART_BYTES + 5;
    const controller = new AbortController();
    const form = await uploadForm(
      { type: 'lesson', subject: 'Chess' },
      fileOf(size),
      controller.signal,
    );
    const id = form.get('upload') as string;
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(
      [0, 1, 2].map(
        (part) => `/api/uploads?id=${id}&size=${size}&part=${part}`,
      ),
    );
    expect(
      fetchMock.mock.calls.map(([, init]) => (init.body as Blob).size),
    ).toEqual([UPLOAD_PART_BYTES, UPLOAD_PART_BYTES, 5]);
    expect(fetchMock.mock.calls[0]?.[1].signal).toBe(controller.signal);
    expect([...form.keys()]).toEqual([
      'type',
      'subject',
      'upload',
      'name',
      'size',
    ]);
    expect(form.get('name')).toBe('Big book.pdf');
    expect(form.get('size')).toBe(String(size));
  });

  it('sends a file in pieces when a long subject makes the form too big', async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(Response.json({ ok: true })),
    );
    // Two bytes a character: it is the bytes that count.
    const subject = 'é'.repeat(40_000);
    const form = await uploadForm(
      { type: 'lesson', subject },
      fileOf(MAX_DIRECT_BYTES),
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(form.get('file')).toBeNull();
    expect(form.get('upload')).not.toBeNull();
    expect(form.get('subject')).toBe(subject);
  });

  it('stops at a refused piece, with the server’s reason', async () => {
    fetchMock.mockResolvedValue(
      Response.json({ error: 'The limit is 4.0 MB.' }, { status: 413 }),
    );
    await expect(
      uploadForm({ type: 'file' }, fileOf(2 * UPLOAD_PART_BYTES)),
    ).rejects.toEqual(new UploadError('The limit is 4.0 MB.'));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
