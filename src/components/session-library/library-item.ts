import { GENERAL } from '@/lib/ai/teachers';
import type { IconName } from '@/components/icons';
import type { SessionSource } from '@/lib/sources/sessions';

/** One row of My sessions, as the server page hands it to the browser. */
export interface LibraryItem {
  slug: string;
  name: string;
  source: SessionSource;
  /** A lesson's teacher, by name, from the teachers table. */
  teacherName?: string;
  /** Questions asked; a lesson's follow-ups. */
  questions: number;
  /** Saved to the owner's favorites. */
  favorite: boolean;
  /** Milliseconds since 1970, UTC. */
  createdAt: number;
  expiresAt: number;
}

export type Kind = SessionSource['kind'];

interface KindInfo {
  kind: Kind;
  label: string;
  icon: IconName;
}

const KIND_INFO: Record<Kind, KindInfo> = {
  url: { kind: 'url', label: 'Web page', icon: 'web' },
  text: { kind: 'text', label: 'Text', icon: 'text' },
  file: { kind: 'file', label: 'File', icon: 'file' },
  lesson: { kind: 'lesson', label: 'Lesson', icon: 'lesson' },
};

/**
 * In the order the filter and the New session form list them. The form
 * leaves out 'file': an upload starts on /ask.
 */
export const KINDS: KindInfo[] = [
  KIND_INFO.url,
  KIND_INFO.text,
  KIND_INFO.file,
  KIND_INFO.lesson,
];

export function kindOf(kind: Kind): KindInfo {
  return KIND_INFO[kind];
}

export function sessionHref(
  item: Pick<LibraryItem, 'slug' | 'source'>,
): string {
  return item.source.kind === 'lesson'
    ? `/learn/${item.slug}`
    : `/help/${item.slug}`;
}

/** The host name of a web address, without "www.". */
export function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

/** The second line of a row: the domain, "Pasted text" or the teacher. */
export function sourceLabel(
  item: Pick<LibraryItem, 'source' | 'teacherName'>,
): string {
  const { source } = item;
  switch (source.kind) {
    case 'url':
      return domainOf(source.url);
    case 'text':
      return 'Pasted text';
    case 'file':
      return source.name;
    case 'lesson':
      return source.teacher === GENERAL || item.teacherName === undefined
        ? (item.teacherName ?? 'General AI')
        : `${item.teacherName} teacher`;
  }
}

function utc(ms: number, options: Intl.DateTimeFormatOptions): string {
  return new Date(ms).toLocaleString('en-US', { timeZone: 'UTC', ...options });
}

/** "Dec 18" */
export function shortDate(ms: number): string {
  return utc(ms, { month: 'short', day: 'numeric' });
}

export function yearOf(ms: number): number {
  return new Date(ms).getUTCFullYear();
}

/** "4:02 PM" */
export function timeOf(ms: number): string {
  return utc(ms, { hour: 'numeric', minute: '2-digit' });
}

/** "Dec 18, 2026 at 4:02 PM UTC" */
export function fullDate(ms: number): string {
  return `${shortDate(ms)}, ${yearOf(ms)} at ${timeOf(ms)} UTC`;
}

export const ORDERS = [
  'Newest first',
  'Title Z–A',
  'Title A–Z',
  'Most questions',
  'Expiring soon',
] as const;

export type Order = (typeof ORDERS)[number];

const COMPARE: Record<Order, (a: LibraryItem, b: LibraryItem) => number> = {
  'Newest first': (a, b) => b.createdAt - a.createdAt,
  'Title Z–A': (a, b) => b.name.localeCompare(a.name),
  'Title A–Z': (a, b) => a.name.localeCompare(b.name),
  'Most questions': (a, b) =>
    b.questions - a.questions || b.createdAt - a.createdAt,
  'Expiring soon': (a, b) => a.expiresAt - b.expiresAt,
};

/**
 * The rows to show: of the chosen kind, matching the search, in order. A row
 * matches when its name, source or kind holds the search text, or when the
 * server search found it (questions and answers).
 */
export function filterItems(
  items: LibraryItem[],
  options: {
    kind: Kind | 'all';
    query: string;
    order: Order;
    serverMatches: ReadonlySet<string> | null;
    /** Only the owner's favorites. */
    savedOnly?: boolean;
  },
): LibraryItem[] {
  const query = options.query.trim().toLowerCase();
  return items
    .filter((item) => !options.savedOnly || item.favorite)
    .filter(
      (item) => options.kind === 'all' || item.source.kind === options.kind,
    )
    .filter((item) => {
      if (query === '') {
        return true;
      }
      const text = [
        item.name,
        sourceLabel(item),
        item.source.kind === 'url' ? item.source.url : '',
        kindOf(item.source.kind).label,
      ]
        .join(' ')
        .toLowerCase();
      return (
        text.includes(query) || (options.serverMatches?.has(item.slug) ?? false)
      );
    })
    .sort(COMPARE[options.order]);
}
