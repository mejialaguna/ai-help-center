import { randomBytes } from 'node:crypto';

import {
  and,
  count,
  desc,
  eq,
  gt,
  ilike,
  inArray,
  isNull,
  or,
  sql,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

import type { Article } from '@/content/articles';
import type { Quiz } from '@/lib/ai/quiz';
import { GENERAL, lessonSuggestion, toTeacher } from '@/lib/ai/teachers';
import type { Teacher } from '@/lib/ai/teachers';
import type { Db } from '@/lib/db/client';
import {
  helpSessionFiles,
  helpSessions,
  helpSessionTurns,
} from '@/lib/db/schema';
import type { Owner } from '@/lib/owner';
import { shortText } from '@/lib/short-text';
import { listActiveCards } from '@/lib/teachers/store';

import { TEXT_CEILING_CHARS } from './limits';

import type { ExtractedDocument } from './extract';
import type { UploadedFile } from './file';
import type { FileType } from './limits';

export type SessionSource =
  | { kind: 'url'; url: string }
  | { kind: 'text' }
  /** A PDF or an image the owner uploaded, by its file name. */
  | { kind: 'file'; name: string }
  | { kind: 'lesson'; teacher: Teacher };

/**
 * A page or a paste someone brought, ready for the AI features, or a Learn
 * lesson. A lesson's article has its subject as the title and no paragraphs.
 */
export interface HelpSession {
  id: string;
  article: Article;
  /** The owner's own name for it. Null: the document title is shown. */
  name: string | null;
  source: SessionSource;
  /**
   * A General AI lesson's one switch, saved when it was made: the teacher
   * that fits its subject, or GENERAL for none. Absent: none saved (an older
   * lesson), so the keywords decide (`lessonSuggestion`).
   */
  suggestedTeacher?: Teacher;
  limits: SessionLimits;
  /** The owner saved it to their favorites. */
  favorite: boolean;
  createdAt: Date;
  expiresAt: Date;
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

/** One summary, lesson or question in a session, and its answer. */
export interface SessionTurn {
  id: string;
  kind: 'summary' | 'ask' | 'lesson';
  question: string | null;
  answer: string;
  citedParagraphs: number[];
  status: string;
  /** No AI model wrote it: the answer is quoted from the document. */
  fallback: boolean;
  /** A Learn follow-up answered with a quiz. Null for other turns. */
  quiz: Quiz | null;
  createdAt: Date;
}

/** One row of the My sessions list. */
export interface SessionSummary {
  slug: string;
  name: string;
  source: SessionSource;
  turns: number;
  /** Questions asked: 'ask' turns. A lesson's follow-ups. */
  questions: number;
  favorite: boolean;
  createdAt: Date;
  expiresAt: Date;
}

export function isPartial(limits: SessionLimits): boolean {
  return limits.pageCut || limits.keptChars < limits.totalChars;
}

/** How much of the source's text was kept, 0 to 1. 0: not known. */
export function keptShare(limits: SessionLimits): number {
  // A page whose end was not read: its whole length is not known.
  if (limits.pageCut || limits.totalChars === 0) {
    return 0;
  }
  return Math.min(1, limits.keptChars / limits.totalChars);
}

const HOUR_MS = 60 * 60 * 1000;

/**
 * How long a session is kept, from when it was made. Sessions expire, so the
 * site does not become a long-term host for text that strangers paste.
 */
export const SESSION_TTL_MS: Record<Owner['kind'], number> = {
  user: 30 * 24 * HOUR_MS,
  visitor: 24 * HOUR_MS,
};

/** The most sessions one owner keeps. A new one past this drops the oldest. */
export const MAX_SESSIONS: Record<Owner['kind'], number> = {
  user: 50,
  visitor: 10,
};

/**
 * New sessions the whole site saves per UTC day. The per-owner cap does not
 * bound the total: a client that drops its visitor cookie is a new owner
 * each time. This one does.
 */
export const MAX_NEW_SESSIONS_PER_DAY = 2000;

export const MAX_NAME_CHARS = 80;

export const SESSION_SLUG = /^[a-z0-9-]{1,60}$/;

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

function ownedBy(owner: Owner): ReturnType<typeof and> {
  return owner.kind === 'user'
    ? eq(helpSessions.userId, owner.userId)
    : and(
        eq(helpSessions.visitorId, owner.visitorId),
        isNull(helpSessions.userId),
      );
}

type SessionRow = typeof helpSessions.$inferSelect;

/**
 * The section of a lesson row. A lesson made before 2026-12-21 holds its
 * level here ('kid', 'teen' or 'adult'); nothing reads that now.
 */
const LESSON_SECTION = 'Lesson';

function toSource(
  row: Pick<SessionRow, 'sourceKind' | 'sourceUrl' | 'teacher' | 'section'>,
): SessionSource {
  if (row.sourceKind === 'lesson') {
    return { kind: 'lesson', teacher: toTeacher(row.teacher) };
  }
  // A file session keeps the file name in its section.
  if (row.sourceKind === 'file') {
    return { kind: 'file', name: row.section };
  }
  return row.sourceKind === 'url' && row.sourceUrl
    ? { kind: 'url', url: row.sourceUrl }
    : { kind: 'text' };
}

function toSession(row: SessionRow): HelpSession {
  return {
    id: row.id,
    article: {
      slug: row.slug,
      section: row.section,
      title: row.title,
      intro: '',
      paragraphs: row.paragraphs,
      ...(row.author ? { author: row.author } : {}),
      ...(row.publishedOn ? { published: row.publishedOn } : {}),
      ...(row.audioUrl ? { audio: row.audioUrl } : {}),
    },
    name: row.name,
    source: toSource(row),
    ...(row.suggestedTeacher !== null
      ? { suggestedTeacher: toTeacher(row.suggestedTeacher) }
      : {}),
    limits: {
      keptChars: row.keptChars,
      totalChars: row.totalChars,
      pageCut: row.pageCut,
    },
    favorite: row.favoritedAt !== null,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
  };
}

export async function createSession(
  db: Db,
  owner: Owner,
  document: ExtractedDocument,
  source: SessionSource,
  options: { pageCut?: boolean; now?: Date } = {},
): Promise<HelpSession> {
  const now = options.now ?? new Date();
  const [row] = await db
    .insert(helpSessions)
    .values({
      slug: makeSlug(document.title),
      userId: owner.kind === 'user' ? owner.userId : null,
      visitorId: owner.kind === 'visitor' ? owner.visitorId : null,
      title: document.title,
      section:
        source.kind === 'url'
          ? new URL(source.url).hostname
          : source.kind === 'file'
            ? source.name
            : 'Pasted text',
      sourceKind: source.kind,
      sourceUrl: source.kind === 'url' ? source.url : null,
      author: document.author ?? null,
      publishedOn: document.published ?? null,
      audioUrl: document.audio ?? null,
      paragraphs: document.paragraphs,
      keptChars: document.paragraphs.join('\n\n').length,
      totalChars: document.totalChars,
      pageCut: options.pageCut ?? false,
      createdAt: now,
      expiresAt: new Date(now.getTime() + SESSION_TTL_MS[owner.kind]),
    })
    .returning();
  if (!row) {
    throw new Error('Session not created');
  }
  await dropOldest(db, owner);
  return toSession(row);
}

/**
 * A Learn lesson, saved like a session so it shows in My sessions. The
 * lesson text comes later, as its first turn.
 */
export async function createLesson(
  db: Db,
  owner: Owner,
  subject: string,
  options: {
    now?: Date;
    teacher?: Teacher;
    /** For a General AI lesson: the teacher its one switch goes to. */
    suggestedTeacher?: Teacher;
    /** The text of a file the learner attached: the lesson explains it. */
    material?: ExtractedDocument;
    /** The file was too long to read to its end (`pageCut` of the read). */
    materialCut?: boolean;
  } = {},
): Promise<HelpSession> {
  const now = options.now ?? new Date();
  // One line, so "black  holes" and "black holes" are the same lesson (and
  // share a cache entry). Case is kept. The route has checked the learner's
  // own limit; this is only the most the site ever keeps.
  const title = subject
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, TEXT_CEILING_CHARS);
  const [row] = await db
    .insert(helpSessions)
    .values({
      slug: makeSlug(title),
      userId: owner.kind === 'user' ? owner.userId : null,
      visitorId: owner.kind === 'visitor' ? owner.visitorId : null,
      title,
      section: LESSON_SECTION,
      // No pick means General AI. It may switch once, after the lesson.
      teacher: options.teacher ?? GENERAL,
      // Only General AI switches, so only its lesson keeps a suggestion.
      suggestedTeacher:
        (options.teacher ?? GENERAL) === GENERAL
          ? (options.suggestedTeacher ?? null)
          : null,
      sourceKind: 'lesson',
      sourceUrl: null,
      // A lesson has no paragraphs of its own. An attached file's text is
      // kept here, and every request of the lesson sends it.
      paragraphs: options.material?.paragraphs ?? [],
      keptChars: options.material?.paragraphs.join('\n\n').length ?? 0,
      totalChars: options.material?.totalChars ?? 0,
      pageCut: options.materialCut ?? false,
      createdAt: now,
      expiresAt: new Date(now.getTime() + SESSION_TTL_MS[owner.kind]),
    })
    .returning();
  if (!row) {
    throw new Error('Lesson not created');
  }
  await dropOldest(db, owner);
  return toSession(row);
}

/** Keeps the newest MAX_SESSIONS of an owner's sessions. */
async function dropOldest(db: Db, owner: Owner): Promise<void> {
  const extra = await db
    .select({ id: helpSessions.id })
    .from(helpSessions)
    .where(ownedBy(owner))
    .orderBy(desc(helpSessions.createdAt))
    .offset(MAX_SESSIONS[owner.kind]);
  if (extra.length > 0) {
    await db.delete(helpSessions).where(
      inArray(
        helpSessions.id,
        extra.map((row) => row.id),
      ),
    );
  }
}

/** The owner's session for this slug, if it has not expired. */
export async function getSession(
  db: Db,
  slug: string,
  owner: Owner | null,
): Promise<HelpSession | undefined> {
  if (!owner || !SESSION_SLUG.test(slug)) {
    return undefined;
  }
  const [row] = await db
    .select()
    .from(helpSessions)
    .where(
      and(
        eq(helpSessions.slug, slug),
        ownedBy(owner),
        gt(helpSessions.expiresAt, new Date()),
      ),
    );
  return row ? toSession(row) : undefined;
}

/** What a page shows about a session's file. The bytes stay on the server. */
export interface SessionFileInfo {
  name: string;
  type: FileType;
  bytes: number;
}

/** Keeps the file a session was made from, for its owner to open again. */
export async function saveSessionFile(
  db: Db,
  sessionId: string,
  file: UploadedFile,
): Promise<void> {
  await db.insert(helpSessionFiles).values({
    sessionId,
    name: file.name,
    type: file.type,
    bytes: file.bytes.length,
    data: Buffer.from(file.bytes).toString('base64'),
  });
}

/** The name, type and size of a session's file. Undefined: it has none. */
export async function sessionFileInfo(
  db: Db,
  sessionId: string,
): Promise<SessionFileInfo | undefined> {
  const [row] = await db
    .select({
      name: helpSessionFiles.name,
      type: helpSessionFiles.type,
      bytes: helpSessionFiles.bytes,
    })
    .from(helpSessionFiles)
    .where(eq(helpSessionFiles.sessionId, sessionId));
  return row;
}

/**
 * The owner's file for this session slug, with its bytes. Undefined: no such
 * session, not theirs, expired, or no file.
 */
export async function getSessionFile(
  db: Db,
  slug: string,
  owner: Owner | null,
): Promise<(SessionFileInfo & { data: Buffer }) | undefined> {
  if (!owner || !SESSION_SLUG.test(slug)) {
    return undefined;
  }
  const [row] = await db
    .select({
      name: helpSessionFiles.name,
      type: helpSessionFiles.type,
      bytes: helpSessionFiles.bytes,
      data: helpSessionFiles.data,
    })
    .from(helpSessionFiles)
    .innerJoin(helpSessions, eq(helpSessions.id, helpSessionFiles.sessionId))
    .where(
      and(
        eq(helpSessions.slug, slug),
        ownedBy(owner),
        gt(helpSessions.expiresAt, new Date()),
      ),
    );
  return row ? { ...row, data: Buffer.from(row.data, 'base64') } : undefined;
}

/** Deletes a session by its id, for a session whose file could not be saved. */
export async function removeSession(db: Db, sessionId: string): Promise<void> {
  await db.delete(helpSessions).where(eq(helpSessions.id, sessionId));
}

/**
 * The most of a title that a list or a browser tab shows. A lesson's title is
 * its subject, which can be a very long pasted text.
 */
export const SHORT_TITLE_CHARS = 200;

/** The owner's sessions that have not expired, newest first. */
export async function listSessions(
  db: Db,
  owner: Owner | null,
): Promise<SessionSummary[]> {
  if (!owner) {
    return [];
  }
  const rows = await db
    .select({
      slug: helpSessions.slug,
      title: sql<string>`left(${helpSessions.title}, ${SHORT_TITLE_CHARS})`,
      name: helpSessions.name,
      sourceKind: helpSessions.sourceKind,
      sourceUrl: helpSessions.sourceUrl,
      section: helpSessions.section,
      teacher: helpSessions.teacher,
      createdAt: helpSessions.createdAt,
      expiresAt: helpSessions.expiresAt,
      favoritedAt: helpSessions.favoritedAt,
      turns: count(helpSessionTurns.id),
      // A rewritten lesson has two 'lesson' turns, so count questions apart.
      questions: sql<number>`count(*) filter (where ${helpSessionTurns.kind} = 'ask')`,
    })
    .from(helpSessions)
    .leftJoin(helpSessionTurns, eq(helpSessionTurns.sessionId, helpSessions.id))
    .where(and(ownedBy(owner), gt(helpSessions.expiresAt, new Date())))
    .groupBy(helpSessions.id)
    .orderBy(desc(helpSessions.createdAt));
  return rows.map((row) => ({
    slug: row.slug,
    name: row.name ?? row.title,
    source: toSource(row),
    turns: Number(row.turns),
    questions: Number(row.questions),
    favorite: row.favoritedAt !== null,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
  }));
}

/** The longest search the My sessions page sends. */
export const MAX_SEARCH_CHARS = 100;

/** `%` and `_` match anything in LIKE; a backslash escapes them. */
function likePattern(text: string): string {
  return `%${text.replace(/[\\%_]/g, (match) => `\\${match}`)}%`;
}

/**
 * Slugs of the owner's sessions whose name, title, web address, questions or
 * answers contain the text, case ignored.
 */
export async function searchSessions(
  db: Db,
  owner: Owner | null,
  query: string,
): Promise<string[]> {
  const text = query.trim().slice(0, MAX_SEARCH_CHARS);
  if (!owner || text === '') {
    return [];
  }
  const pattern = likePattern(text);
  const rows = await db
    .selectDistinct({ slug: helpSessions.slug })
    .from(helpSessions)
    .leftJoin(helpSessionTurns, eq(helpSessionTurns.sessionId, helpSessions.id))
    .where(
      and(
        ownedBy(owner),
        gt(helpSessions.expiresAt, new Date()),
        or(
          ilike(helpSessions.name, pattern),
          ilike(helpSessions.title, pattern),
          ilike(helpSessions.sourceUrl, pattern),
          ilike(helpSessionTurns.question, pattern),
          ilike(helpSessionTurns.answer, pattern),
        ),
      ),
    );
  return rows.map((row) => row.slug);
}

/** Gives a session the owner's own name. Null or blank goes back to the title. */
export async function renameSession(
  db: Db,
  slug: string,
  owner: Owner,
  name: string | null,
): Promise<boolean> {
  const trimmed = name?.trim() ?? '';
  const rows = await db
    .update(helpSessions)
    .set({ name: trimmed === '' ? null : trimmed.slice(0, MAX_NAME_CHARS) })
    .where(and(eq(helpSessions.slug, slug), ownedBy(owner)))
    .returning({ id: helpSessions.id });
  return rows.length > 0;
}

/** Saves a session to the owner's favorites, or takes it out. */
export async function favoriteSession(
  db: Db,
  slug: string,
  owner: Owner,
  favorite: boolean,
): Promise<boolean> {
  const rows = await db
    .update(helpSessions)
    .set({ favoritedAt: favorite ? new Date() : null })
    .where(
      and(
        eq(helpSessions.slug, slug),
        ownedBy(owner),
        gt(helpSessions.expiresAt, new Date()),
      ),
    )
    .returning({ id: helpSessions.id });
  return rows.length > 0;
}

/**
 * The rows a raw `db.execute` returned. Both drivers (Neon over HTTP and
 * PGlite) give `{ rows: [...] }`; the shared `Db` type cannot say so.
 */
function rowCount(result: unknown): number {
  if (
    typeof result === 'object' &&
    result !== null &&
    'rows' in result &&
    Array.isArray(result.rows)
  ) {
    return result.rows.length;
  }
  return 0;
}

/**
 * The one teacher switch a General AI lesson gets: to the teacher that fits
 * its subject, after the lesson and before the first follow-up. The lesson
 * General AI wrote is removed, so the new teacher writes it again and the
 * chat has one teacher. A subject teacher, or a lesson with a follow-up, is
 * locked. The caller checks the caps first (the new lesson must be possible).
 */
export async function switchLessonTeacher(
  db: Db,
  slug: string,
  owner: Owner,
  teacher: Teacher,
): Promise<'switched' | 'locked' | 'not_suggested' | 'not_found'> {
  const [session] = await db
    .select({
      id: helpSessions.id,
      title: helpSessions.title,
      teacher: helpSessions.teacher,
      suggestedTeacher: helpSessions.suggestedTeacher,
    })
    .from(helpSessions)
    .where(
      and(
        eq(helpSessions.slug, slug),
        ownedBy(owner),
        gt(helpSessions.expiresAt, new Date()),
        eq(helpSessions.sourceKind, 'lesson'),
      ),
    );
  if (!session) {
    return 'not_found';
  }
  if (toTeacher(session.teacher) !== GENERAL) {
    return 'locked';
  }
  // The page offers only the teacher that fits the subject, among the ones
  // a learner can pick now; so does the server. A subject with no fitting
  // teacher stays with General AI.
  const suggested = lessonSuggestion(
    session.title,
    session.suggestedTeacher === null
      ? undefined
      : toTeacher(session.suggestedTeacher),
    await listActiveCards(db),
  );
  if (suggested === GENERAL || suggested !== teacher) {
    return 'not_suggested';
  }
  // One statement checks, sets the teacher and removes the General AI turns,
  // so two tabs cannot both switch, and a failure cannot leave the new
  // teacher with the old lesson. (The database driver has no multi-statement
  // transactions; a data-modifying CTE is one statement.) A follow-up still
  // streaming is saved later by addTurn, which drops it once the teacher
  // has changed. One saved while this statement ran is invisible to it, so
  // dropQuestionsWithoutLesson removes it after the switch.
  const result = await db.execute(sql`
    with switched as (
      update ${helpSessions} set "teacher" = ${teacher}
      where ${and(
        eq(helpSessions.slug, slug),
        ownedBy(owner),
        gt(helpSessions.expiresAt, new Date()),
        eq(helpSessions.sourceKind, 'lesson'),
        // Still General AI: no name, its own name, or a History lesson
        // from before that teacher was removed (toTeacher reads it so).
        or(
          isNull(helpSessions.teacher),
          eq(helpSessions.teacher, 'general'),
          sql`${helpSessions.teacher} = 'history'`,
        ),
        // After the lesson, before the first follow-up.
        sql`exists (select 1 from ${helpSessionTurns} where ${helpSessionTurns.sessionId} = ${helpSessions.id} and ${helpSessionTurns.kind} = 'lesson')`,
        sql`not exists (select 1 from ${helpSessionTurns} where ${helpSessionTurns.sessionId} = ${helpSessions.id} and ${helpSessionTurns.kind} = 'ask')`,
      )}
      returning ${helpSessions.id}
    ), removed as (
      delete from ${helpSessionTurns}
      where ${helpSessionTurns.sessionId} in (select "id" from switched)
    )
    select "id" from switched`);
  if (rowCount(result) === 0) {
    return 'locked';
  }
  await dropQuestionsWithoutLesson(db, session.id);
  return 'switched';
}

const earlier = alias(helpSessionTurns, 'earlier');

/**
 * Removes a session's questions that no lesson comes before. A question is
 * asked about a lesson, so one with none is left over from the teacher before
 * a switch.
 *
 * The switch needs this because of one race. A General AI follow-up can be
 * saved while the switch statement runs. The switch cannot see that question
 * (it reads the turns as they were when it started), and addTurn's check ran
 * before the switch was saved, so it keeps the question too. This runs after
 * the switch is saved, so it sees every question saved before that. A
 * question saved later is dropped by addTurn, which then sees the new
 * teacher.
 */
export async function dropQuestionsWithoutLesson(
  db: Db,
  sessionId: string,
): Promise<void> {
  await db
    .delete(helpSessionTurns)
    .where(
      and(
        eq(helpSessionTurns.sessionId, sessionId),
        eq(helpSessionTurns.kind, 'ask'),
        sql`not exists (select 1 from ${helpSessionTurns} ${earlier} where ${earlier.sessionId} = ${helpSessionTurns.sessionId} and ${earlier.kind} = 'lesson' and ${earlier.createdAt} <= ${helpSessionTurns.createdAt})`,
      ),
    );
}

/** Deletes a session and its questions and answers. */
export async function deleteSession(
  db: Db,
  slug: string,
  owner: Owner,
): Promise<boolean> {
  const rows = await db
    .delete(helpSessions)
    .where(and(eq(helpSessions.slug, slug), ownedBy(owner)))
    .returning({ id: helpSessions.id });
  return rows.length > 0;
}

/** A session's questions and answers, oldest first. */
export async function listTurns(
  db: Db,
  sessionId: string,
): Promise<SessionTurn[]> {
  return db
    .select({
      id: helpSessionTurns.id,
      kind: helpSessionTurns.kind,
      question: helpSessionTurns.question,
      answer: helpSessionTurns.answer,
      citedParagraphs: helpSessionTurns.citedParagraphs,
      status: helpSessionTurns.status,
      fallback: helpSessionTurns.fallback,
      quiz: helpSessionTurns.quiz,
      createdAt: helpSessionTurns.createdAt,
    })
    .from(helpSessionTurns)
    .where(eq(helpSessionTurns.sessionId, sessionId))
    .orderBy(helpSessionTurns.createdAt);
}

/** What the My sessions page shows when someone opens a session there. */
export interface SessionPreview {
  /** The newest summary, or a lesson's newest text. Null: none yet. */
  overview: { kind: 'summary' | 'lesson'; text: string } | null;
  questions: {
    id: string;
    question: string;
    answer: string;
    quizQuestions: number;
  }[];
}

/** The most of a question that the preview shows. */
const PREVIEW_QUESTION_CHARS = 300;

export function toPreview(turns: SessionTurn[]): SessionPreview {
  let overview: SessionPreview['overview'] = null;
  const questions: SessionPreview['questions'] = [];
  for (const turn of turns) {
    if (turn.kind === 'ask') {
      questions.push({
        id: turn.id,
        // The start is enough here: the session itself shows it all.
        question: shortText(turn.question ?? '', PREVIEW_QUESTION_CHARS),
        answer: turn.answer,
        quizQuestions: turn.quiz?.questions.length ?? 0,
      });
    } else if (turn.answer.trim() !== '') {
      // Oldest first, so the last one is the newest.
      overview = { kind: turn.kind, text: turn.answer };
    }
  }
  return { overview, questions };
}

/**
 * Saves one turn. For a lesson, pass the teacher that wrote it: if the
 * session's teacher changed while the answer streamed (a switch from another
 * tab), the turn is removed again, so one chat never holds two teachers.
 * The check runs after the insert. A switch saved before the check is seen
 * here. A switch that starts after the insert is saved sees the question and
 * refuses (`switchLessonTeacher`), or removes a saved lesson itself. A switch
 * that runs between the two is not seen by either side: the switch removes
 * that question afterwards (`dropQuestionsWithoutLesson`).
 */
export async function addTurn(
  db: Db,
  sessionId: string,
  turn: Pick<
    SessionTurn,
    'kind' | 'question' | 'answer' | 'citedParagraphs' | 'status' | 'fallback'
  > &
    Partial<Pick<SessionTurn, 'quiz'>>,
  options: { teacher?: Teacher } = {},
): Promise<'saved' | 'dropped'> {
  const [saved] = await db
    .insert(helpSessionTurns)
    .values({ sessionId, ...turn })
    .returning({ id: helpSessionTurns.id });
  if (options.teacher === undefined || !saved) {
    return 'saved';
  }
  const [session] = await db
    .select({ teacher: helpSessions.teacher })
    .from(helpSessions)
    .where(eq(helpSessions.id, sessionId));
  if (session && toTeacher(session.teacher) === options.teacher) {
    return 'saved';
  }
  await db.delete(helpSessionTurns).where(eq(helpSessionTurns.id, saved.id));
  return 'dropped';
}

/**
 * When a visitor signs in, their browser's sessions become theirs, kept as
 * long as a user's (from when each was made).
 */
export async function claimVisitorSessions(
  db: Db,
  visitorId: string,
  userId: string,
): Promise<void> {
  await db
    .update(helpSessions)
    .set({
      userId,
      visitorId: null,
      expiresAt: sql`${helpSessions.createdAt} + ${`${SESSION_TTL_MS.user / 1000} seconds`}::interval`,
    })
    .where(
      and(
        eq(helpSessions.visitorId, visitorId),
        isNull(helpSessions.userId),
        // An expired session stays gone: sign-in must not bring it back.
        gt(helpSessions.expiresAt, new Date()),
      ),
    );
  await dropOldest(db, { kind: 'user', userId });
}
