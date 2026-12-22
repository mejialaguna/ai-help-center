// Shared by the server and the browser form, so this file imports nothing.

/** Bounds the cost of one AI request on a document a visitor brings. */
export const MAX_DOCUMENT_CHARS = 20_000;
/** Less than this is not worth a session. */
export const MIN_DOCUMENT_CHARS = 80;
/**
 * The most text the paste box sends. It is above every person's own limit
 * (`uploadLimitsOf`): the text past that is cut on the server, and the page
 * says so. The browser's own cut, here, would be silent.
 */
export const MAX_PASTE_CHARS = 600_000;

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
/** The whole upload form: the file, the other fields and the form's lines. */
export const MAX_FORM_BYTES = MAX_DIRECT_BYTES + 64 * 1024;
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
  /** The most characters kept of its text, or of a pasted text. */
  maxChars: number;
}

/**
 * The upload cap an admin set for a user or an admin. Null: the default size
 * for their role (`defaultUploadLimits`).
 */
export interface UploadCap {
  /** False: no cap, only the site's safety limits. */
  uploadCapped: boolean;
  uploadMaxBytes: number | null;
  uploadMaxChars: number | null;
}

/** The limits with nothing set: an admin starts at the site's safety limits. */
export function defaultUploadLimits(role: 'user' | 'admin'): UploadLimits {
  return role === 'admin'
    ? { maxBytes: UPLOAD_CEILING_BYTES, maxChars: UPLOAD_CEILING_CHARS }
    : { maxBytes: MAX_FILE_BYTES, maxChars: MAX_DOCUMENT_CHARS };
}

/** The upload limits in force for a user, or for a visitor (null). */
export function uploadLimitsOf(
  user: (UploadCap & { role: 'user' | 'admin' }) | null,
): UploadLimits {
  if (!user) {
    return defaultUploadLimits('user');
  }
  if (!user.uploadCapped) {
    return { maxBytes: UPLOAD_CEILING_BYTES, maxChars: UPLOAD_CEILING_CHARS };
  }
  const { maxBytes, maxChars } = defaultUploadLimits(user.role);
  return {
    maxBytes: user.uploadMaxBytes ?? maxBytes,
    maxChars: user.uploadMaxChars ?? maxChars,
  };
}

/** The longest question about an article or a session's page, by default. */
export const MAX_QUESTION_CHARS = 300;
/**
 * The longest Learn subject, by default. Room for a detailed question, with a
 * bound on cost.
 */
export const MAX_SUBJECT_CHARS = 1000;
/** The longest follow-up question on a Learn lesson, by default. */
export const MAX_FOLLOWUP_CHARS = 1000;
/**
 * What an admin can set for the three above. A lesson with no subject is
 * named for its file, so the smallest is longer than any file name. The most
 * is the same as for a pasted text.
 */
export const TEXT_FLOOR_CHARS = 150;
export const TEXT_CEILING_CHARS = UPLOAD_CEILING_CHARS;
/**
 * The most characters one follow-up sends: the subject, the file, the lesson
 * and the whole chat. About 800,000 tokens, under the million the model
 * takes. Without it, a few very long questions make every later one fail.
 */
export const MAX_CHAT_CHARS = 2_000_000;

/** The longest text a user can type in each place. Null: the default. */
export interface TextCap {
  questionMaxChars: number | null;
  subjectMaxChars: number | null;
  followupMaxChars: number | null;
}

/** The longest text one person can type in each place. */
export interface TextLimits {
  /** A question about a page: /help/<slug>. */
  question: number;
  /** A lesson's subject: /learn. */
  subject: number;
  /** A follow-up question on a lesson: /learn/<slug>. */
  followup: number;
}

/** The text limits in force for a user or an admin, or a visitor (null). */
export function textLimitsOf(user: TextCap | null): TextLimits {
  return {
    question: user?.questionMaxChars ?? MAX_QUESTION_CHARS,
    subject: user?.subjectMaxChars ?? MAX_SUBJECT_CHARS,
    followup: user?.followupMaxChars ?? MAX_FOLLOWUP_CHARS,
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
