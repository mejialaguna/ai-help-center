import { randomBytes } from 'node:crypto';

import type { Article } from '@/content/articles';
import { ResponseCache } from '@/lib/ai/cache';

import type { ExtractedDocument } from './extract';

export type SessionSource = { kind: 'url'; url: string } | { kind: 'text' };

/** A page or a paste a visitor brought, ready for the AI features. */
export interface HelpSession {
  article: Article;
  source: SessionSource;
  limits: SessionLimits;
  createdAt: number;
}

/** What the limits left out, so the page can warn the reader. */
export interface SessionLimits {
  /** Characters the AI reads. */
  keptChars: number;
  /** Characters in all the text that was read. */
  totalChars: number;
  /** The page was larger than the download limit, so its end was not read. */
  pageCut: boolean;
}

export function isPartial(limits: SessionLimits): boolean {
  return limits.pageCut || limits.keptChars < limits.totalChars;
}

/**
 * Sessions expire, so the site cannot become a long-term host for text that
 * strangers paste. They live in memory in one server process, like the
 * response cache; a shared store with a TTL (Redis, Vercel KV) is the
 * production step.
 */
export const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_SESSIONS = 500;

export const SESSION_SLUG = /^[a-z0-9-]{1,60}$/;

// On globalThis so the API route and the page share one store in dev too.
const holder = globalThis as { __helpSessions?: ResponseCache<HelpSession> };

function store(): ResponseCache<HelpSession> {
  holder.__helpSessions ??= new ResponseCache<HelpSession>(
    MAX_SESSIONS,
    SESSION_TTL_MS,
  );
  return holder.__helpSessions;
}

/** A readable start from the title, and a random end nobody can guess. */
export function makeSlug(title: string): string {
  const base = title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 40)
    .replace(/^-+|-+$/g, '');
  const suffix = randomBytes(6).toString('hex');
  return `${base || 'page'}-${suffix}`;
}

export function createSession(
  document: ExtractedDocument,
  source: SessionSource,
  options: { pageCut?: boolean; now?: number } = {},
): HelpSession {
  const slug = makeSlug(document.title);
  const session: HelpSession = {
    article: {
      slug,
      section:
        source.kind === 'url' ? new URL(source.url).hostname : 'Pasted text',
      title: document.title,
      intro: '',
      paragraphs: document.paragraphs,
    },
    source,
    limits: {
      keptChars: document.paragraphs.join('\n\n').length,
      totalChars: document.totalChars,
      pageCut: options.pageCut ?? false,
    },
    createdAt: options.now ?? Date.now(),
  };
  store().set(slug, session);
  return session;
}

export function getSession(slug: string): HelpSession | undefined {
  return SESSION_SLUG.test(slug) ? store().get(slug) : undefined;
}
