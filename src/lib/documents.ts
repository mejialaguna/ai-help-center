import { getArticle } from '@/content/articles';
import type { Article } from '@/content/articles';
import type { Teacher } from '@/lib/ai/teachers';
import type { LessonLevel } from '@/lib/ai/types';
import type { Db } from '@/lib/db/client';
import type { Owner } from '@/lib/owner';
import { getSession } from '@/lib/sources/sessions';
import type { HelpSession } from '@/lib/sources/sessions';

export type FoundDocument =
  | { kind: 'demo'; article: Article }
  | { kind: 'session'; article: Article; session: HelpSession }
  | {
      kind: 'lesson';
      session: HelpSession;
      level: LessonLevel;
      teacher: Teacher;
    };

/**
 * A Fernhill demo article, a page someone brought in a session, or a Learn
 * lesson. A session or a lesson is found only for its owner.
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
  if (!session) {
    return undefined;
  }
  return session.source.kind === 'lesson'
    ? {
        kind: 'lesson',
        session,
        level: session.source.level,
        teacher: session.source.teacher,
      }
    : { kind: 'session', article: session.article, session };
}
