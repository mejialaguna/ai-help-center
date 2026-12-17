import { Defuddle } from 'defuddle/node';
import { parseHTML } from 'linkedom';

import { MAX_DOCUMENT_CHARS } from './limits';

/** A page or a paste, cut into paragraphs the AI can cite. */
export interface ExtractedDocument {
  title: string;
  paragraphs: string[];
  /** The source was longer than the limit, so only its start was kept. */
  truncated: boolean;
  /** Length of the whole text before the limit, joined as the model sees it. */
  totalChars: number;
}

const MAX_TITLE_CHARS = 100;

const BLOCKS =
  'p, li, h1, h2, h3, h4, h5, h6, blockquote, pre, td, th, dt, dd, figcaption';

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
  const result = await Defuddle(document, url);
  const limited = limitParagraphs(htmlToParagraphs(result.content));
  const title =
    [heading, clean(result.title ?? '')].find(
      (candidate) => candidate !== '' && candidate.length <= MAX_TITLE_CHARS,
    ) ?? new URL(url).hostname;
  return { title, ...limited };
}

/**
 * Splits pasted text into paragraphs. Blank lines separate paragraphs when
 * there are any. With none, each line is a paragraph. A short first line
 * that does not end like a sentence is a heading, and becomes the title.
 */
export function extractFromText(input: string): ExtractedDocument {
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
  return { title, ...limitParagraphs(all) };
}

export function documentLength(document: ExtractedDocument): number {
  return document.paragraphs.join('\n\n').length;
}
