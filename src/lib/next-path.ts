// Any origin works here: it only tells a path on this site from one that
// leaves it.
const BASE = 'http://next-path.invalid';

/**
 * The page to open after signing in, from `/login?next=…`. Only a path on
 * this site passes: '/learn' does, while 'https://other.example',
 * '//other.example', '/\other.example' and '/<tab>/other.example' do not,
 * so the sign-in page cannot send anyone to another site.
 *
 * Control characters are refused first: browsers drop a tab or a newline
 * from a URL, which can turn '/<tab>/x' into '//x'. Then the value is parsed
 * the way the browser will parse it, and kept only when it stays on the
 * same origin.
 */
export function safeNextPath(
  value: string | string[] | undefined,
): string | undefined {
  if (typeof value !== 'string' || value.length > 200) {
    return undefined;
  }
  // Control characters, and a backslash, which browsers read as a slash.
  if (!value.startsWith('/') || /[\u0000-\u001f\u007f\\]/.test(value)) {
    return undefined;
  }
  let url: URL;
  try {
    url = new URL(value, BASE);
  } catch {
    return undefined;
  }
  // The parser drops dot segments, so '/.//x' and '/..//x' keep this origin
  // but come out as '//x', which a browser reads as another site.
  if (url.origin !== BASE || url.pathname.startsWith('//')) {
    return undefined;
  }
  return `${url.pathname}${url.search}${url.hash}`;
}

/** The sign-in page, with the page to come back to. */
export function loginPath(next: string): string {
  return `/login?next=${encodeURIComponent(next)}`;
}
