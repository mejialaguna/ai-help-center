import { Defuddle } from 'defuddle/node';
import { parseHTML } from 'linkedom';

import { findArticleAudio, hasNarrationControl } from './audio';
import { MAX_DOCUMENT_CHARS } from './limits';

/** A page or a paste, cut into paragraphs the AI can cite. */
export interface ExtractedDocument {
  title: string;
  paragraphs: string[];
  /** The source was longer than the limit, so only its start was kept. */
  truncated: boolean;
  /** Length of the whole text before the limit, joined as the model sees it. */
  totalChars: number;
  /** Who wrote the page, from its metadata. Absent: not found. */
  author?: string;
  /** The day the page was published, as YYYY-MM-DD. Absent: not found. */
  published?: string;
  /** The page's own audio of the article (`findArticleAudio`). Absent: none. */
  audio?: string;
}

const MAX_TITLE_CHARS = 100;
const MAX_AUTHOR_CHARS = 100;

// No figcaption: a photo's caption and credit ("Name / Staff Photographer")
// are not article text, and a credit line with no full stop made a citation
// point at it in place of the paragraph after it.
const BLOCKS = 'p, li, h1, h2, h3, h4, h5, h6, blockquote, pre, td, th, dt, dd';

const MONTHS = [
  'jan',
  'feb',
  'mar',
  'apr',
  'may',
  'jun',
  'jul',
  'aug',
  'sep',
  'oct',
  'nov',
  'dec',
];
const MONTH = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?';

/** "2026-12-18" for a real calendar day. Undefined: no such day. */
function calendarDay(
  year: number,
  month: number,
  date: number,
): string | undefined {
  const parsed = new Date(Date.UTC(year, month - 1, date));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== date
  ) {
    return undefined;
  }
  return parsed.toISOString().slice(0, 10);
}

/**
 * A publish date from page metadata, as the day the page gives. The day,
 * month and year are read from the text itself, never through a time zone,
 * so a late-evening story keeps its date on any server. Reads ISO 8601
 * ("2026-12-18T23:30:00-05:00"), "18 Dec 2026" (as in "Fri, 18 Dec 2026
 * 23:30:00 -0500") and "December 18, 2026". Undefined: none of those.
 */
export function publishedDay(value: string | undefined): string | undefined {
  const text = value?.trim() ?? '';
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (iso) {
    return calendarDay(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  }
  const dayFirst = new RegExp(`\\b(\\d{1,2}) ${MONTH},? (\\d{4})\\b`, 'i').exec(
    text,
  );
  if (dayFirst) {
    const month = MONTHS.indexOf((dayFirst[2] ?? '').toLowerCase()) + 1;
    return calendarDay(Number(dayFirst[3]), month, Number(dayFirst[1]));
  }
  const monthFirst = new RegExp(
    `\\b${MONTH} (\\d{1,2}),? (\\d{4})\\b`,
    'i',
  ).exec(text);
  if (monthFirst) {
    const month = MONTHS.indexOf((monthFirst[1] ?? '').toLowerCase()) + 1;
    return calendarDay(Number(monthFirst[3]), month, Number(monthFirst[2]));
  }
  return undefined;
}

function clean(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** Keeps whole paragraphs until the next one would pass the limit. */
export function limitParagraphs(
  paragraphs: string[],
  maxChars: number = MAX_DOCUMENT_CHARS,
): { paragraphs: string[]; truncated: boolean; totalChars: number } {
  const totalChars = paragraphs.join('\n\n').length;
  const kept: string[] = [];
  let total = 0;
  for (const paragraph of paragraphs) {
    // The model sees paragraphs joined with a blank line between them.
    const cost = paragraph.length + (kept.length > 0 ? 2 : 0);
    if (total + cost > maxChars) {
      if (kept.length === 0) {
        kept.push(paragraph.slice(0, maxChars));
      }
      return { paragraphs: kept, truncated: true, totalChars };
    }
    kept.push(paragraph);
    total += cost;
  }
  return { paragraphs: kept, truncated: false, totalChars };
}

/**
 * The text of each block element, innermost first: a list item that holds a
 * paragraph gives one paragraph, not two.
 */
export function htmlToParagraphs(html: string): string[] {
  const { document } = parseHTML(
    `<!DOCTYPE html><html><body>${html}</body></html>`,
  );
  for (const caption of document.querySelectorAll('figcaption')) {
    caption.remove();
  }
  const paragraphs: string[] = [];
  for (const element of document.querySelectorAll(BLOCKS)) {
    if (element.querySelector(BLOCKS)) {
      continue;
    }
    const text = clean(element.textContent ?? '');
    if (text !== '' && text !== paragraphs.at(-1)) {
      paragraphs.push(text);
    }
  }
  if (paragraphs.length === 0) {
    const text = clean(document.body.textContent ?? '');
    return text === '' ? [] : [text];
  }
  return paragraphs;
}

/** Pulls the main content out of a web page: no menus, ads, or footers. */
export async function extractFromHtml(
  html: string,
  url: string,
): Promise<ExtractedDocument> {
  const { document } = parseHTML(html);
  // The page's own main heading is the best title. Defuddle splits the
  // <title> on "|" and can keep the site name instead of the page name.
  const heading = clean(document.querySelector('h1')?.textContent ?? '');
  // Before Defuddle, which removes an empty <audio> a script would fill in.
  const narrationControl = hasNarrationControl(document);
  const result = await Defuddle(document, url);
  const limited = limitParagraphs(htmlToParagraphs(result.content));
  const audio = findArticleAudio({
    html,
    url,
    content: parseHTML(
      `<!DOCTYPE html><html><body>${result.content}</body></html>`,
    ).document,
    metaTags: result.metaTags ?? [],
    schemaOrgData: result.schemaOrgData as unknown,
    narrationControl,
  });
  const title =
    [heading, clean(result.title ?? '')].find(
      (candidate) => candidate !== '' && candidate.length <= MAX_TITLE_CHARS,
    ) ?? new URL(url).hostname;
  const author = clean(result.author ?? '');
  const published = publishedDay(result.published);
  return {
    title,
    ...limited,
    ...(author !== '' && author.length <= MAX_AUTHOR_CHARS ? { author } : {}),
    ...(published ? { published } : {}),
    ...(audio ? { audio } : {}),
  };
}

/**
 * Splits pasted text into paragraphs. Blank lines separate paragraphs when
 * there are any. With none, each line is a paragraph. A short first line
 * that does not end like a sentence is a heading, and becomes the title. The
 * first `maxChars` characters are kept.
 */
export function extractFromText(
  input: string,
  maxChars: number = MAX_DOCUMENT_CHARS,
): ExtractedDocument {
  const text = input.replace(/\r\n?/g, '\n').trim();
  const blocks = /\n\s*\n/.test(text)
    ? text.split(/\n\s*\n/)
    : text.split('\n');
  const all = blocks.map(clean).filter((block) => block !== '');

  let title = 'Pasted text';
  const [first, ...rest] = all;
  const isHeading =
    first !== undefined &&
    first.length <= MAX_TITLE_CHARS &&
    !/[.!?:;,]$/.test(first);
  if (first !== undefined && isHeading && rest.length > 0) {
    title = first;
    all.shift();
  }
  return { title, ...limitParagraphs(all, maxChars) };
}

export function documentLength(document: ExtractedDocument): number {
  return document.paragraphs.join('\n\n').length;
}
