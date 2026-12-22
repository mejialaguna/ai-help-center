/**
 * Finds the audio a web page offers for its article, such as a narration,
 * from the HTML the server already fetched. No page script runs, and nothing
 * else is fetched: the reader's browser loads the audio only when they press
 * play.
 *
 * Signals, strongest first:
 * 1. An `<audio>` with a file in the article text (Defuddle keeps those).
 * 2. `og:audio` in the page's meta tags.
 * 3. A schema.org `AudioObject` in the page's structured data.
 * 4. Only when the page shows a narration player ("Listen to article", or an
 *    empty `<audio>` its script fills in): an audio link in the raw page on
 *    the same site as the article. A podcast or an ad on another site is
 *    left out, and a link that names an article or a narration wins.
 * None of them: no audio. A wrong guess would play the wrong thing.
 */

/** Audio files and HLS playlists. */
const AUDIO_PATH = /\.(mp3|m4a|aac|ogg|oga|opus|wav|m3u8)$/i;
const MAX_URL_CHARS = 1000;
/** Words of a narration control: a button, a link, or its label. */
const NARRATION =
  /listen to (this |the )?(article|story)|read aloud|play (this )?(article|story)|audio version|listen now/i;
/** A link whose path says it is the article's audio. */
const NARRATION_PATH = /article|narrat|listen|speech|tts|read-?aloud/i;
const MAX_SCHEMA_NODES = 500;

/** A meta tag as Defuddle returns it. */
export interface MetaTag {
  name?: string | null;
  property?: string | null;
  content: string | null;
}

/** An `https` address, absolute, with no user name. Undefined: not one. */
export function safeAudioUrl(value: unknown, base: string): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const text = value.trim();
  if (text === '' || text.length > MAX_URL_CHARS) {
    return undefined;
  }
  try {
    const url = new URL(text, base);
    if (url.protocol !== 'https:' || url.username || url.password) {
      return undefined;
    }
    return url.href;
  } catch {
    return undefined;
  }
}

/** A playlist the browser streams in parts (HLS), not one file. */
export function isHls(url: string): boolean {
  return new URL(url).pathname.toLowerCase().endsWith('.m3u8');
}

/**
 * The site a host belongs to: `media.inquirer.com` → `inquirer.com`, and
 * `news.bbc.co.uk` → `bbc.co.uk`.
 */
export function siteOf(host: string): string {
  const labels = host.toLowerCase().split('.');
  const country = labels.at(-1)?.length === 2;
  const second = labels.at(-2) ?? '';
  const keep =
    labels.length >= 3 &&
    country &&
    ['co', 'com', 'org', 'net', 'gov', 'ac', 'edu'].includes(second)
      ? 3
      : 2;
  return labels.slice(-keep).join('.');
}

/** How a recording differs from the article's paragraphs. */
export interface Narration {
  /** What the voice reads before the first paragraph, piece by piece. */
  intro: string[];
  /** The first paragraph is the page's subheader, which it does not read. */
  skipsFirst: boolean;
}

/** "HARRISBURG, Pa. — ": how a story's own first paragraph can start. */
const DATELINE = /^[A-Z][A-Z .'’-]*[A-Z]\b[^—]{0,30} — /;

/**
 * What is known about a site's recordings. The Inquirer's computer voice
 * reads the headline and a line with the writer's name, then the story
 * without its subheader (heard on 7 stories, 2026-12-22). The subheader is
 * the first paragraph, unless Defuddle left it out: then a dateline can show
 * that the story starts there. Another site: the paragraphs and no more.
 */
export function narrationOf(
  audioUrl: string,
  article: { title: string; author?: string; paragraphs: readonly string[] },
): Narration {
  if (siteOf(new URL(audioUrl).hostname) !== 'inquirer.com') {
    return { intro: [], skipsFirst: false };
  }
  return {
    intro: [
      article.title,
      ...(article.author !== undefined
        ? [
            `This article is by ${article.author} and read by an automated voice.`,
          ]
        : []),
    ],
    skipsFirst: !DATELINE.test(article.paragraphs[0] ?? ''),
  };
}

/** True when the page shows a player for its own article. */
export function hasNarrationControl(document: Document): boolean {
  for (const audio of document.querySelectorAll('audio')) {
    if (!audio.getAttribute('src') && !audio.querySelector('source[src]')) {
      return true;
    }
  }
  for (const control of document.querySelectorAll(
    'button, a, [role="button"], [aria-label]',
  )) {
    const label = control.getAttribute('aria-label') ?? '';
    const text = control.textContent ?? '';
    if (NARRATION.test(label) || NARRATION.test(text.slice(0, 200))) {
      return true;
    }
  }
  return false;
}

function fromContent(document: Document, base: string): string | undefined {
  for (const audio of document.querySelectorAll('audio')) {
    const sources = [
      audio.getAttribute('src'),
      ...[...audio.querySelectorAll('source')].map((source) =>
        source.getAttribute('src'),
      ),
    ];
    for (const source of sources) {
      const url = safeAudioUrl(source, base);
      if (url) {
        return url;
      }
    }
  }
  return undefined;
}

function fromMetaTags(tags: MetaTag[], base: string): string | undefined {
  for (const tag of tags) {
    const key = (tag.property ?? tag.name ?? '').toLowerCase();
    if (['og:audio', 'og:audio:url', 'og:audio:secure_url'].includes(key)) {
      const url = safeAudioUrl(tag.content, base);
      if (url) {
        return url;
      }
    }
  }
  return undefined;
}

function isAudioObject(node: Record<string, unknown>): boolean {
  const type = node['@type'];
  return Array.isArray(type)
    ? type.includes('AudioObject')
    : type === 'AudioObject';
}

function fromSchema(data: unknown, base: string): string | undefined {
  const queue: unknown[] = [data];
  let seen = 0;
  while (queue.length > 0 && seen < MAX_SCHEMA_NODES) {
    const node = queue.shift();
    seen += 1;
    if (Array.isArray(node)) {
      queue.push(...node);
    } else if (node !== null && typeof node === 'object') {
      const record = node as Record<string, unknown>;
      if (isAudioObject(record)) {
        const url =
          safeAudioUrl(record.contentUrl, base) ??
          safeAudioUrl(record.url, base);
        if (url) {
          return url;
        }
      }
      queue.push(...Object.values(record));
    }
  }
  return undefined;
}

/** Audio links in the raw page, scripts included, on the article's site. */
function fromRawPage(html: string, base: string): string | undefined {
  const site = siteOf(new URL(base).hostname);
  // Script data often escapes the slashes: "https:\/\/…" or "\u002F".
  const text = html.replace(/\\u002[fF]/g, '/').replace(/\\\//g, '/');
  let best: { url: string; score: number } | undefined;
  for (const match of text.matchAll(/https:\/\/[^\s"'<>\\()]+/g)) {
    const url = safeAudioUrl(match[0], base);
    if (!url) {
      continue;
    }
    const parsed = new URL(url);
    if (!AUDIO_PATH.test(parsed.pathname) || siteOf(parsed.hostname) !== site) {
      continue;
    }
    const score = NARRATION_PATH.test(parsed.pathname) ? 1 : 0;
    if (!best || score > best.score) {
      best = { url, score };
    }
  }
  return best?.url;
}

/** The page's audio for its article, or undefined. */
export function findArticleAudio(input: {
  /** The page as fetched. */
  html: string;
  /** The page's address, for relative links and the site check. */
  url: string;
  /** Defuddle's article HTML. */
  content: Document;
  metaTags: MetaTag[];
  schemaOrgData: unknown;
  /** From `hasNarrationControl`, on the page before Defuddle changed it. */
  narrationControl: boolean;
}): string | undefined {
  return (
    fromContent(input.content, input.url) ??
    fromMetaTags(input.metaTags, input.url) ??
    fromSchema(input.schemaOrgData, input.url) ??
    (input.narrationControl ? fromRawPage(input.html, input.url) : undefined)
  );
}
