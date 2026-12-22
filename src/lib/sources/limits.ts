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

const MB = 1024 * 1024;

/**
 * The largest file a visitor can upload: a PDF or an image. An admin can set
 * another size for one user (`uploadLimitsOf`).
 */
export const MAX_FILE_BYTES = 4 * MB;
/**
 * The largest file sent in one request. Vercel refuses a request body over
 * 4.5 MB, so a bigger file goes in pieces of UPLOAD_PART_BYTES.
 */
export const MAX_DIRECT_BYTES = 4 * MB;
export const UPLOAD_PART_BYTES = 3 * MB;
/**
 * The largest image, for everyone. Claude takes an image of up to 10 MB in
 * base64, which is a third bigger than the file.
 */
export const MAX_IMAGE_BYTES = 7 * MB;

/**
 * The site's own safety limits. They hold for a user with no cap too. A file
 * is saved in one query, and Neon takes at most 64 MB in one, base64
 * included. The characters are about 200,000 tokens, sent with each question.
 */
export const UPLOAD_CEILING_BYTES = 25 * MB;
export const UPLOAD_CEILING_CHARS = 500_000;
/** The smallest caps an admin can set. */
export const UPLOAD_FLOOR_BYTES = 100 * 1024;
export const UPLOAD_FLOOR_CHARS = 1_000;

/** What one person may upload. */
export interface UploadLimits {
  /** The largest file. */
  maxBytes: number;
  /** The most characters of its text that are kept. */
  maxChars: number;
}

/** The upload cap an admin set for a user. Null: the default size. */
export interface UploadCap {
  /** False: no cap, only the site's safety limits. */
  uploadCapped: boolean;
  uploadMaxBytes: number | null;
  uploadMaxChars: number | null;
}

/**
 * The upload limits in force for a user, or for a visitor (null). An admin
 * has the default: nobody can change an admin's cap, so one set before the
 * user became an admin no longer counts.
 */
export function uploadLimitsOf(
  user: (UploadCap & { role: 'user' | 'admin' }) | null,
): UploadLimits {
  if (!user || user.role === 'admin') {
    return { maxBytes: MAX_FILE_BYTES, maxChars: MAX_DOCUMENT_CHARS };
  }
  if (!user.uploadCapped) {
    return { maxBytes: UPLOAD_CEILING_BYTES, maxChars: UPLOAD_CEILING_CHARS };
  }
  return {
    maxBytes: user.uploadMaxBytes ?? MAX_FILE_BYTES,
    maxChars: user.uploadMaxChars ?? MAX_DOCUMENT_CHARS,
  };
}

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
/** The same, for a user whose character cap is above the default. */
export const MAX_PDF_PAGES_RAISED = 1_000;

/** "820 KB", "3.4 MB": a file size for people. */
export function fileSizeLabel(bytes: number): string {
  if (bytes < MB) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / MB).toFixed(1)} MB`;
}

/** Why a file of this size is refused, or null when it can go. */
export function sizeProblem(
  size: number,
  isImage: boolean,
  maxBytes: number,
): string | null {
  const limit = isImage ? Math.min(maxBytes, MAX_IMAGE_BYTES) : maxBytes;
  if (size <= limit) {
    return null;
  }
  const what = limit < maxBytes ? 'The limit for an image' : 'The limit';
  return `That file is ${fileSizeLabel(size)}. ${what} is ${fileSizeLabel(limit)}.`;
}

/**
 * Why the browser refuses this file before it is sent, or null when it can
 * go. The server checks again, by the file's bytes.
 */
export function fileProblem(
  file: {
    name: string;
    size: number;
    type: string;
  },
  maxBytes: number = MAX_FILE_BYTES,
): string | null {
  const known =
    (FILE_TYPES as readonly string[]).includes(file.type) ||
    /\.(pdf|png|jpe?g|webp)$/i.test(file.name);
  if (!known) {
    return 'Choose a PDF, PNG, JPG or WebP file.';
  }
  if (file.size === 0) {
    return 'That file is empty.';
  }
  const isImage =
    file.type.startsWith('image/') || /\.(png|jpe?g|webp)$/i.test(file.name);
  return sizeProblem(file.size, isImage, maxBytes);
}
/** The longest follow-up question on a Learn lesson. */
export const MAX_FOLLOWUP_CHARS = 1000;
