import { getArticle } from '@/content/articles';
import type { Article } from '@/content/articles';
import type { Db } from '@/lib/db/client';
import type { Owner } from '@/lib/owner';
import { getSession } from '@/lib/sources/sessions';
import type { HelpSession } from '@/lib/sources/sessions';

export type FoundDocument =
  | { kind: 'demo'; article: Article }
  | { kind: 'session'; article: Article; session: HelpSession };

/**
 * A Fernhill demo article, or a page someone brought in a session. A session
 * is found only for its owner.
 */
export async function findDocument(
  db: Db,
  slug: string,
  owner: Owner | null,
): Promise<FoundDocument | undefined> {
  const article = getArticle(slug);
  if (article) {
    return { kind: 'demo', article };
  }
  const session = await getSession(db, slug, owner);
  return session
    ? { kind: 'session', article: session.article, session }
    : undefined;
}
