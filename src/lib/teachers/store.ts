import { and, asc, desc, eq, sql } from 'drizzle-orm';

import { BUILT_IN_TEACHERS, GENERAL_PROFILE } from '@/lib/ai/built-in-teachers';
import {
  GENERAL,
  RETIRED_TEACHER_SLUGS,
  TEACHER_ICONS,
  TEACHER_TONES,
  toTeacher,
} from '@/lib/ai/teachers';
import type { TeacherCard, TeacherProfile } from '@/lib/ai/teachers';
import type { Db } from '@/lib/db/client';
import { teachers, teacherVersions, users } from '@/lib/db/schema';

import type { TeacherFields } from './validate';

type TeacherRow = typeof teachers.$inferSelect;

export type TeacherStatus = TeacherRow['status'];
export type TeacherOrigin = TeacherRow['origin'];

/** A teacher as the admin page shows it. */
export interface TeacherRecord extends TeacherProfile {
  id: string;
  status: TeacherStatus;
  origin: TeacherOrigin;
  createdAt: Date;
  updatedAt: Date;
  /** The admin who made the last edit. Null: the code or the AI. */
  updatedByName: string | null;
}

function toProfile(row: TeacherRow): TeacherProfile {
  return {
    slug: row.slug,
    name: row.name,
    focus: row.focus,
    role: row.role,
    steps: row.steps,
    rules: row.rules,
    example: row.example,
    starters: row.starters,
    keywords: row.keywords,
    // A value from an older version of the lists draws the default.
    icon: TEACHER_ICONS.find((icon) => icon === row.icon) ?? 'lesson',
    tone: TEACHER_TONES.find((tone) => tone === row.tone) ?? 'slate',
    version: row.version,
  };
}

/** The card of a profile: what a page needs, without the prompt. */
export function toCard(profile: TeacherProfile): TeacherCard {
  const { slug, name, focus, icon, tone, starters, keywords } = profile;
  return { slug, name, focus, icon, tone, starters, keywords };
}

/** The fields an admin edits and a version keeps. */
function fieldsOf(
  profile: Omit<TeacherProfile, 'slug' | 'version'>,
  status: TeacherStatus,
): Record<string, unknown> {
  const {
    name,
    focus,
    role,
    steps,
    rules,
    example,
    starters,
    keywords,
    icon,
    tone,
  } = profile;
  return {
    name,
    focus,
    role,
    steps,
    rules,
    example,
    starters,
    keywords,
    icon,
    tone,
    status,
  };
}

// Per process: the inserts are idempotent, so a second process doing them
// again is harmless.
let builtInsReady: Promise<void> | null = null;

/**
 * Adds any of the six built-in teachers that the table lacks, with their
 * first version. One that exists is left alone: an admin may have edited or
 * disabled it.
 */
export function ensureBuiltInTeachers(db: Db): Promise<void> {
  builtInsReady ??= (async () => {
    const added = await db
      .insert(teachers)
      .values(
        BUILT_IN_TEACHERS.map((teacher, position) => ({
          slug: teacher.slug,
          name: teacher.name,
          focus: teacher.focus,
          role: teacher.role,
          steps: teacher.steps,
          rules: teacher.rules,
          example: teacher.example,
          starters: teacher.starters,
          keywords: teacher.keywords,
          icon: teacher.icon,
          tone: teacher.tone,
          origin: 'built_in' as const,
          position,
        })),
      )
      .onConflictDoNothing({ target: teachers.slug })
      .returning({ id: teachers.id, slug: teachers.slug });
    if (added.length > 0) {
      await db
        .insert(teacherVersions)
        .values(
          added.map((row) => {
            const teacher =
              BUILT_IN_TEACHERS.find((t) => t.slug === row.slug) ??
              GENERAL_PROFILE;
            return {
              teacherId: row.id,
              version: 1,
              fields: fieldsOf(teacher, 'active'),
            };
          }),
        )
        .onConflictDoNothing();
    }
  })().catch((error: unknown) => {
    // Try again on the next call.
    builtInsReady = null;
    throw error;
  });
  return builtInsReady;
}

/** For tests: forget that the built-ins were added (a new database). */
export function resetBuiltInsForTests(): void {
  builtInsReady = null;
}

/** Every teacher, in card order. Admins see the disabled ones too. */
export async function listTeacherRecords(db: Db): Promise<TeacherRecord[]> {
  await ensureBuiltInTeachers(db);
  const rows = await db
    .select({ teacher: teachers, updatedByName: users.username })
    .from(teachers)
    .leftJoin(users, eq(users.id, teachers.updatedBy))
    .orderBy(asc(teachers.position), asc(teachers.createdAt))
    .limit(500);
  return rows.map(({ teacher, updatedByName }) => ({
    ...toProfile(teacher),
    id: teacher.id,
    status: teacher.status,
    origin: teacher.origin,
    createdAt: teacher.createdAt,
    updatedAt: teacher.updatedAt,
    updatedByName: updatedByName ?? null,
  }));
}

/** The teachers a learner can pick now, in card order. */
export async function listActiveTeachers(db: Db): Promise<TeacherProfile[]> {
  await ensureBuiltInTeachers(db);
  const rows = await db
    .select()
    .from(teachers)
    .where(eq(teachers.status, 'active'))
    .orderBy(asc(teachers.position), asc(teachers.createdAt))
    .limit(500);
  return rows.map(toProfile);
}

/** The cards of the teachers a learner can pick now. */
export async function listActiveCards(db: Db): Promise<TeacherCard[]> {
  return (await listActiveTeachers(db)).map(toCard);
}

/**
 * The cards a lesson page shows: the active teachers, and the lesson's own
 * teacher even if an admin turned it off since, so an old lesson keeps its
 * teacher's name and emblem.
 */
export async function lessonCards(
  db: Db,
  own: TeacherProfile,
): Promise<TeacherCard[]> {
  const active = await listActiveCards(db);
  return active.some((card) => card.slug === own.slug)
    ? active
    : [...active, toCard(own)];
}

/**
 * Every teacher's name by slug, the turned-off ones too, so an old lesson
 * keeps its teacher's name. `records`: from listTeacherRecords.
 */
export function teacherNames(records: TeacherRecord[]): Map<string, string> {
  return new Map(records.map((teacher) => [teacher.slug, teacher.name]));
}

/**
 * The teacher of a lesson, from the stored name. A disabled teacher still
 * teaches its old lessons. A name the table lacks is General AI.
 */
export async function getTeacherProfile(
  db: Db,
  stored: string | null | undefined,
): Promise<TeacherProfile> {
  const slug = toTeacher(stored);
  await ensureBuiltInTeachers(db);
  const [row] = await db.select().from(teachers).where(eq(teachers.slug, slug));
  if (row) {
    return toProfile(row);
  }
  if (slug === GENERAL) {
    return GENERAL_PROFILE;
  }
  return getTeacherProfile(db, GENERAL);
}

/** A teacher a learner can pick now, or undefined. */
export async function findActiveTeacher(
  db: Db,
  slug: string,
): Promise<TeacherProfile | undefined> {
  await ensureBuiltInTeachers(db);
  const [row] = await db
    .select()
    .from(teachers)
    .where(and(eq(teachers.slug, slug), eq(teachers.status, 'active')));
  return row ? toProfile(row) : undefined;
}

/** A slug from a name: "World History" → 'world-history'. */
export function slugFor(name: string): string {
  const base = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 30)
    .replace(/-+$/g, '');
  return base === '' ? 'teacher' : base;
}

/**
 * The AI build's teacher: a new one, or, when the request already made one
 * that is still turned off (`slug`, from an earlier build whose test lesson
 * failed), that same teacher one version higher. A rebuild never leaves a
 * second, turned-off copy behind, and never writes over a teacher that is
 * on: an admin may have fixed it and turned it on since.
 */
export async function saveBuiltTeacher(
  db: Db,
  slug: string | null,
  fields: TeacherFields,
  options: { status: TeacherStatus; by: string | null },
): Promise<TeacherProfile> {
  if (slug !== null) {
    const [existing] = await db
      .select({ id: teachers.id })
      .from(teachers)
      .where(
        and(
          eq(teachers.slug, slug),
          eq(teachers.origin, 'ai'),
          eq(teachers.status, 'disabled'),
        ),
      );
    if (existing) {
      const updated = await updateTeacher(
        db,
        existing.id,
        fields,
        options.status,
        options.by,
      );
      if (updated) {
        return updated;
      }
    }
  }
  return createTeacher(db, fields, {
    origin: 'ai',
    status: options.status,
    ...(options.by ? { by: options.by } : {}),
  });
}

/**
 * Saves a new teacher, active or disabled, with its first version. Its slug
 * comes from its name: a slug in use or retired gets a number.
 */
export async function createTeacher(
  db: Db,
  fields: TeacherFields,
  options: { origin: 'ai' | 'admin'; status: TeacherStatus; by?: string },
): Promise<TeacherProfile> {
  await ensureBuiltInTeachers(db);
  const base = slugFor(fields.name);
  for (let attempt = 1; attempt <= 20; attempt += 1) {
    const slug = attempt === 1 ? base : `${base}-${attempt}`;
    if (RETIRED_TEACHER_SLUGS.includes(slug)) {
      continue;
    }
    // A new card goes last. The unique slug decides a race for one slug.
    const [row] = await db
      .insert(teachers)
      .values({
        ...fields,
        slug,
        origin: options.origin,
        status: options.status,
        position: sql`(select coalesce(max(${teachers.position}), 0) + 1 from ${teachers})`,
        updatedBy: options.by ?? null,
      })
      .onConflictDoNothing({ target: teachers.slug })
      .returning();
    if (row) {
      await db.insert(teacherVersions).values({
        teacherId: row.id,
        version: 1,
        fields: fieldsOf(fields, options.status),
        createdBy: options.by ?? null,
      });
      return toProfile(row);
    }
  }
  throw new Error('No free slug for the new teacher.');
}

/**
 * An admin's edit: new fields and status, one version higher, and the
 * version kept. Undefined: no such teacher. `adminId`: who made it (null:
 * the AI build).
 */
export async function updateTeacher(
  db: Db,
  id: string,
  fields: TeacherFields,
  status: TeacherStatus,
  adminId: string | null,
): Promise<TeacherProfile | undefined> {
  // General AI is the teacher of every lesson with none: it stays on.
  const [row] = await db
    .update(teachers)
    .set({
      ...fields,
      status: sql`case when ${teachers.slug} = ${GENERAL} then 'active' else ${status} end`,
      version: sql`${teachers.version} + 1`,
      updatedAt: new Date(),
      updatedBy: adminId,
    })
    .where(eq(teachers.id, id))
    .returning();
  if (!row) {
    return undefined;
  }
  await db
    .insert(teacherVersions)
    .values({
      teacherId: row.id,
      version: row.version,
      fields: fieldsOf(fields, row.status),
      createdBy: adminId,
    })
    .onConflictDoNothing();
  return toProfile(row);
}

export interface TeacherVersion {
  version: number;
  fields: Record<string, unknown>;
  createdAt: Date;
  /** The admin who made it. Null: the code or the AI. */
  createdByName: string | null;
}

/** A teacher's versions, newest first. */
export async function listTeacherVersions(
  db: Db,
  id: string,
): Promise<TeacherVersion[]> {
  const rows = await db
    .select({
      version: teacherVersions.version,
      fields: teacherVersions.fields,
      createdAt: teacherVersions.createdAt,
      createdByName: users.username,
    })
    .from(teacherVersions)
    .leftJoin(users, eq(users.id, teacherVersions.createdBy))
    .where(eq(teacherVersions.teacherId, id))
    .orderBy(desc(teacherVersions.version))
    .limit(100);
  return rows.map((row) => ({
    ...row,
    createdByName: row.createdByName ?? null,
  }));
}
