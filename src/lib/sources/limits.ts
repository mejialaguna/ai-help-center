// Shared by the server and the browser form, so this file imports nothing.

/** Bounds the cost of one AI request on a document a visitor brings. */
export const MAX_DOCUMENT_CHARS = 20_000;
/** Less than this is not worth a session. */
export const MIN_DOCUMENT_CHARS = 80;
/**
 * The most text the paste box sends. Text past MAX_DOCUMENT_CHARS is cut on
 * the server, and the page says so.
 */
export const MAX_PASTE_CHARS = 200_000;

/**
 * The largest file a visitor can upload: a PDF or an image. Vercel refuses a
 * request body over 4.5 MB, so the form and the server both stop here.
 */
export const MAX_FILE_BYTES = 4 * 1024 * 1024;
/** The file types the upload takes. The server checks the bytes too. */
export const FILE_TYPES = [
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
] as const;
export type FileType = (typeof FILE_TYPES)[number];
/** For the file input's `accept`. */
export const FILE_ACCEPT = `.pdf,.png,.jpg,.jpeg,.webp,${FILE_TYPES.join(',')}`;
/** A file name longer than this is cut. */
export const MAX_FILE_NAME_CHARS = 120;
/** The longest question about an article or a session's page. */
export const MAX_QUESTION_CHARS = 300;
/** Pages read from one PDF. A longer PDF keeps its start. */
export const MAX_PDF_PAGES = 60;

/** "820 KB", "3.4 MB": a file size for people. */
export function fileSizeLabel(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/**
 * Why the browser refuses this file before it is sent, or null when it can
 * go. The server checks again, by the file's bytes.
 */
export function fileProblem(file: {
  name: string;
  size: number;
  type: string;
}): string | null {
  const known =
    (FILE_TYPES as readonly string[]).includes(file.type) ||
    /\.(pdf|png|jpe?g|webp)$/i.test(file.name);
  if (!known) {
    return 'Choose a PDF, PNG, JPG or WebP file.';
  }
  if (file.size === 0) {
    return 'That file is empty.';
  }
  if (file.size > MAX_FILE_BYTES) {
    return `That file is ${fileSizeLabel(file.size)}. The limit is ${fileSizeLabel(MAX_FILE_BYTES)}.`;
  }
  return null;
}
/** The longest follow-up question on a Learn lesson. */
export const MAX_FOLLOWUP_CHARS = 1000;
