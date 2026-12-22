/**
 * The start of a long text, with "…" when some of it was cut. An emoji is two
 * units in a string: a cut between them leaves half of one, which the server
 * and the browser write differently, so the page would not match.
 */
export function shortText(text: string, maxChars: number): string {
  if (text.length <= maxChars) {
    return text;
  }
  const start = text.slice(0, maxChars).replace(/[\uD800-\uDBFF]$/, '');
  return `${start.trimEnd()}…`;
}
