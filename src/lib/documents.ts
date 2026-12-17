import { getArticle } from '@/content/articles';
import type { Article } from '@/content/articles';
import { getSession } from '@/lib/sources/sessions';

/** A Fernhill demo article, or a page a visitor brought in a session. */
export function findArticle(slug: string): Article | undefined {
  return getArticle(slug) ?? getSession(slug)?.article;
}
