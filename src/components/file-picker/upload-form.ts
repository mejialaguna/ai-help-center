import {
  MAX_DIRECT_BYTES,
  MAX_FORM_BYTES,
  UPLOAD_PART_BYTES,
} from '@/lib/sources/limits';

/** Room for the form's own lines: its boundaries, names and types. */
const FORM_LINES_BYTES = 4 * 1024;

/** A piece of the file was refused. The message is for the reader. */
export class UploadError extends Error {}

/**
 * The form to POST to /api/sessions for a file, with the other fields. The
 * browser sets its type and its boundary.
 *
 * A file over MAX_DIRECT_BYTES is too big for one request, and so is a
 * smaller one with a very long subject. Its pieces go to /api/uploads first,
 * one after the other, and the form names the upload.
 * Throws UploadError when the server refuses a piece.
 */
export async function uploadForm(
  fields: Record<string, string>,
  file: File,
  signal?: AbortSignal,
): Promise<FormData> {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    form.append(key, value);
  }
  const textBytes = new Blob(Object.values(fields)).size;
  if (
    file.size <= MAX_DIRECT_BYTES &&
    file.size + textBytes <= MAX_FORM_BYTES - FORM_LINES_BYTES
  ) {
    form.append('file', file);
    return form;
  }
  const id = crypto.randomUUID();
  const parts = Math.ceil(file.size / UPLOAD_PART_BYTES);
  for (let part = 0; part < parts; part += 1) {
    const start = part * UPLOAD_PART_BYTES;
    const response = await fetch(
      `/api/uploads?id=${id}&size=${file.size}&part=${part}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: file.slice(start, start + UPLOAD_PART_BYTES),
        ...(signal ? { signal } : {}),
      },
    );
    if (!response.ok) {
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
      } | null;
      throw new UploadError(
        payload?.error ?? 'Something went wrong. Try again.',
      );
    }
  }
  form.append('upload', id);
  form.append('name', file.name);
  form.append('size', String(file.size));
  return form;
}
