import type { Article } from '@/content/articles';

/**
 * Maps a quote back to the paragraph it came from, so the UI can highlight
 * it. Text match first: the quote is verbatim article text. The character
 * offset is the fallback for a quote that spans a paragraph break.
 */
export function locateParagraph(
  article: Article,
  citedText: string,
  startChar?: number,
): number {
  const quote = citedText.trim();
  if (quote.length > 0) {
    const byText = article.paragraphs.findIndex((p) => p.includes(quote));
    if (byText !== -1) {
      return byText;
    }
  }

  if (startChar === undefined) {
    return -1;
  }
  // Paragraphs are joined with '\n\n' in articleText().
  let offset = 0;
  for (const [index, paragraph] of article.paragraphs.entries()) {
    const end = offset + paragraph.length + 2;
    if (startChar < end) {
      return index;
    }
    offset = end;
  }
  return -1;
}
