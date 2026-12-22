import { getDocumentProxy } from 'unpdf';

import { limitParagraphs } from './extract';
import {
  MAX_DOCUMENT_CHARS,
  MAX_FILE_NAME_CHARS,
  MAX_PDF_PAGES,
  MAX_PDF_PAGES_RAISED,
} from './limits';

import type { ExtractedDocument } from './extract';
import type { FileType } from './limits';

export { MAX_PDF_PAGES };

/** A file a visitor uploaded, checked by its bytes. */
export interface UploadedFile {
  /** The visitor's own name for it, cleaned (`cleanFileName`). */
  name: string;
  type: FileType;
  bytes: Uint8Array;
}

/** Where reading a PDF stops, for everyone whose own cap is not higher. */
const PDF_READ_CHARS = 200_000;
const PDF_TIMEOUT_MS = 15_000;
/** For a user whose character cap is above the default. */
const PDF_TIMEOUT_RAISED_MS = 60_000;

function startsWith(bytes: Uint8Array, prefix: number[], at = 0): boolean {
  return prefix.every((byte, index) => bytes[at + index] === byte);
}

const ascii = (text: string): number[] =>
  [...text].map((char) => char.charCodeAt(0));

/**
 * The file's real type, from its first bytes. The name and the browser's
 * type can say anything, so neither is trusted. Null: not a type we take.
 */
export function sniffFileType(bytes: Uint8Array): FileType | null {
  if (startsWith(bytes, ascii('%PDF-'))) {
    return 'application/pdf';
  }
  if (startsWith(bytes, [0x89, ...ascii('PNG\r\n'), 0x1a, 0x0a])) {
    return 'image/png';
  }
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) {
    return 'image/jpeg';
  }
  if (startsWith(bytes, ascii('RIFF')) && startsWith(bytes, ascii('WEBP'), 8)) {
    return 'image/webp';
  }
  return null;
}

/**
 * A file name safe to store and show: no folder part, no control
 * characters, one line, at most MAX_FILE_NAME_CHARS. Empty: 'Uploaded file'.
 */
export function cleanFileName(name: string): string {
  const base = name.split(/[/\\]/).pop() ?? '';
  // Control characters, and the marks that turn text right to left.
  const cleaned = base
    .replace(/[\p{Cc}\p{Cf}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  return [...cleaned].slice(0, MAX_FILE_NAME_CHARS).join('') || 'Uploaded file';
}

/** The name without its extension, for a title: "Invoice 12.pdf" → "Invoice 12". */
export function fileTitle(name: string): string {
  return name.replace(/\.[a-z0-9]{1,5}$/i, '').trim() || name;
}

/**
 * The text the AI wrote down from an image, as a document named for the
 * file. Every block is kept: a first short line is part of the image (an
 * invoice number, a heading), not a title to take out.
 */
export function imageTextToDocument(
  text: string,
  name: string,
  maxChars: number = MAX_DOCUMENT_CHARS,
): ExtractedDocument {
  const paragraphs = text
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .map((block) => block.replace(/\s+/g, ' ').trim())
    .filter((block) => block !== '');
  return { title: fileTitle(name), ...limitParagraphs(paragraphs, maxChars) };
}

const SENTENCE_END = /[.!?:;"”’)\]]$/;

/**
 * A PDF has lines, not paragraphs. A paragraph ends at a blank line, or at a
 * line that ends a sentence and is clearly shorter than the page's usual
 * line (the last line of a paragraph). A short line with no full stop that
 * starts a block is a heading, and stands alone. A word broken with a hyphen
 * at the end of a line is joined again.
 */
export function linesToParagraphs(lines: string[]): string[] {
  const trimmed = lines.map((line) => line.replace(/\s+/g, ' ').trim());
  const lengths = trimmed
    .filter((line) => line !== '')
    .map((line) => line.length)
    .sort((a, b) => a - b);
  const usual = lengths[Math.floor(lengths.length * 0.75)] ?? 0;
  const paragraphs: string[] = [];
  let current = '';
  const finish = (): void => {
    if (current !== '') {
      paragraphs.push(current);
      current = '';
    }
  };
  trimmed.forEach((line, index) => {
    if (line === '') {
      finish();
      return;
    }
    const next = trimmed[index + 1] ?? '';
    const short = line.length < usual * 0.8;
    const heading =
      current === '' &&
      short &&
      !SENTENCE_END.test(line) &&
      next !== '' &&
      line.length <= 100;
    if (current === '') {
      current = line;
    } else if (/\p{L}-$/u.test(current)) {
      current = `${current.slice(0, -1)}${line}`;
    } else {
      current = `${current} ${line}`;
    }
    if (heading || (short && SENTENCE_END.test(line))) {
      finish();
    }
  });
  finish();
  return paragraphs;
}

interface TextItemLike {
  str?: unknown;
  hasEOL?: unknown;
}

/** The lines of one page, from pdf.js text items. */
function pageLines(items: TextItemLike[]): string[] {
  const lines: string[] = [];
  let line = '';
  for (const item of items) {
    if (typeof item.str === 'string') {
      line += item.str;
    }
    if (item.hasEOL === true) {
      lines.push(line);
      line = '';
    }
  }
  lines.push(line);
  return lines;
}

export class FileReadError extends Error {
  constructor(readonly code: 'unreadable' | 'timeout') {
    super(code);
  }
}

/**
 * The text of a PDF, cut into paragraphs, of which the first `maxChars`
 * characters are kept. Reads at most MAX_PDF_PAGES pages and stops at
 * PDF_READ_CHARS, so a huge file costs bounded time. For a user with a
 * character cap above the default, all three bounds are higher, or the page
 * limit would end the text before their cap does. Only the text is read:
 * nothing is drawn, and the pdf.js build in unpdf has no code path that runs
 * a font as code. A scanned PDF has no text layer and gives no paragraphs.
 */
export async function extractFromPdf(
  bytes: Uint8Array,
  name: string,
  maxChars: number = MAX_DOCUMENT_CHARS,
): Promise<ExtractedDocument & { pageCut: boolean }> {
  const raised = maxChars > MAX_DOCUMENT_CHARS;
  const maxPages = raised ? MAX_PDF_PAGES_RAISED : MAX_PDF_PAGES;
  const stopAtChars = Math.max(PDF_READ_CHARS, maxChars);
  // When the time is up, the open document is closed at once, so a slow PDF
  // does not keep the server busy after the reader got their answer: pdf.js
  // then drops the page it is reading, and the loop stops.
  let timedOut = false;
  let stop: (() => Promise<void>) | undefined;
  const work = async (): Promise<ExtractedDocument & { pageCut: boolean }> => {
    // pdf.js takes the buffer over, so it gets a copy.
    const pdf = await getDocumentProxy(new Uint8Array(bytes));
    // Closed once, by the timeout or at the end, whichever comes first.
    let closed: Promise<void> | undefined;
    const close = (): Promise<void> => (closed ??= pdf.loadingTask.destroy());
    stop = close;
    try {
      // The time ran out while the file was still opening.
      if (timedOut) {
        throw new FileReadError('timeout');
      }
      const pages = Math.min(pdf.numPages, maxPages);
      const lines: string[] = [];
      let chars = 0;
      let stoppedEarly = pdf.numPages > pages;
      for (let number = 1; number <= pages; number += 1) {
        if (timedOut) {
          throw new FileReadError('timeout');
        }
        const page = await pdf.getPage(number);
        const content = await page.getTextContent();
        const found = pageLines(content.items as TextItemLike[]);
        // A blank line between pages: a paragraph never runs across one.
        lines.push(...found, '');
        chars += found.join('\n').length;
        if (chars > stopAtChars) {
          stoppedEarly = number < pdf.numPages;
          break;
        }
      }
      const paragraphs = linesToParagraphs(lines);
      return {
        title: fileTitle(name),
        ...limitParagraphs(paragraphs, maxChars),
        pageCut: stoppedEarly,
      };
    } finally {
      await close();
    }
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => {
            timedOut = true;
            void stop?.().catch(() => undefined);
            reject(new FileReadError('timeout'));
          },
          raised ? PDF_TIMEOUT_RAISED_MS : PDF_TIMEOUT_MS,
        );
      }),
    ]);
  } catch (caught) {
    if (caught instanceof FileReadError) {
      throw caught;
    }
    throw new FileReadError('unreadable');
  } finally {
    clearTimeout(timer);
  }
}
