/** @jest-environment node */
import { eq } from 'drizzle-orm';

import { BUILT_IN_TEACHERS } from '@/lib/ai/built-in-teachers';
import { getDb } from '@/lib/db/client';
import { teachers, teacherVersions } from '@/lib/db/schema';
import { makeUser } from '@/test/server';

import {
  createTeacher,
  findActiveTeacher,
  getTeacherProfile,
  lessonCards,
  listActiveCards,
  listTeacherRecords,
  listTeacherVersions,
  resetBuiltInsForTests,
  slugFor,
  teacherNames,
  updateTeacher,
} from './store';

import type { TeacherFields } from './validate';

const MUSIC: TeacherFields = {
  name: 'Music',
  focus: 'Notes, rhythm, and instruments',
  role: 'You are a music teacher. You know notes and rhythm. Your job is to help the student understand music.',
  steps: [
    'First, find the stuck point.',
    'Second, give a simple picture.',
    'Last, check the student. End with one small question for the student.',
  ],
  rules: ['Name each note the same way every time.'],
  example:
    'Student: "What is a beat?"\n\nReply:\n\nA beat is the steady pulse of a song.\n\nYour turn: clap a beat.',
  starters: [{ label: 'Beats', subject: 'What is a beat?' }],
  keywords: ['piano', 'rhythm'],
  icon: 'lesson',
  tone: 'teal',
};

describe('the teachers table', () => {
  it('starts with the six built-in teachers, each with a first version', async () => {
    const db = await getDb();
    const records = await listTeacherRecords(db);
    expect(records.map((record) => record.slug)).toEqual(
      BUILT_IN_TEACHERS.map((teacher) => teacher.slug),
    );
    expect(records.every((record) => record.origin === 'built_in')).toBe(true);
    const math = records.find((record) => record.slug === 'math');
    expect(math).toMatchObject({
      name: 'Math',
      status: 'active',
      version: 1,
      steps: BUILT_IN_TEACHERS[1]?.steps,
    });
    expect(await listTeacherVersions(db, math?.id ?? '')).toHaveLength(1);
    // Adding them again (a second server, or a restart) adds nothing: the
    // insert runs a second time and skips the teachers that are there.
    resetBuiltInsForTests();
    expect(await listTeacherRecords(db)).toHaveLength(6);
    expect(await listTeacherVersions(db, math?.id ?? '')).toHaveLength(1);
  });

  it('adds a new teacher last, with a slug from its name, never a retired one', async () => {
    const db = await getDb();
    const music = await createTeacher(db, MUSIC, {
      origin: 'ai',
      status: 'active',
    });
    expect(music.slug).toBe('music');
    const again = await createTeacher(db, MUSIC, {
      origin: 'ai',
      status: 'active',
    });
    expect(again.slug).toBe('music-2');
    const history = await createTeacher(
      db,
      { ...MUSIC, name: 'History' },
      { origin: 'ai', status: 'disabled' },
    );
    // Old History lessons read 'history' as General AI.
    expect(history.slug).toBe('history-2');
    const cards = await listActiveCards(db);
    expect(cards.at(-1)).toMatchObject({ slug: 'music-2', name: 'Music' });
    // A teacher that is off is not offered.
    expect(cards.some((card) => card.slug === 'history-2')).toBe(false);
    expect(await findActiveTeacher(db, 'history-2')).toBeUndefined();
    expect(await findActiveTeacher(db, 'music')).toMatchObject({
      slug: 'music',
    });
  });

  it('still teaches old lessons with a teacher that is off, and General AI for an unknown one', async () => {
    const db = await getDb();
    await createTeacher(
      db,
      { ...MUSIC, name: 'Old Art' },
      { origin: 'admin', status: 'disabled' },
    );
    expect(await getTeacherProfile(db, 'old-art')).toMatchObject({
      slug: 'old-art',
      name: 'Old Art',
    });
    expect(await getTeacherProfile(db, 'no-such-teacher')).toMatchObject({
      slug: 'general',
    });
    expect(await getTeacherProfile(db, 'english')).toMatchObject({
      slug: 'writing',
    });
    expect(await getTeacherProfile(db, null)).toMatchObject({
      slug: 'general',
    });
  });

  it("saves an admin's edit as a new version, and keeps General AI on", async () => {
    const db = await getDb();
    const { user: admin } = await makeUser(db, 'editor@example.com', 'admin');
    const [science] = await db
      .select()
      .from(teachers)
      .where(eq(teachers.slug, 'science'));
    const edited = await updateTeacher(
      db,
      science?.id ?? '',
      { ...MUSIC, name: 'Science' },
      'disabled',
      admin.id,
    );
    expect(edited).toMatchObject({ version: 2, focus: MUSIC.focus });
    const versions = await listTeacherVersions(db, science?.id ?? '');
    expect(versions.map((version) => version.version)).toEqual([2, 1]);
    expect(versions[0]).toMatchObject({
      createdByName: 'editor',
      fields: { status: 'disabled', focus: MUSIC.focus },
    });
    expect(await findActiveTeacher(db, 'science')).toBeUndefined();

    const [general] = await db
      .select()
      .from(teachers)
      .where(eq(teachers.slug, 'general'));
    await updateTeacher(
      db,
      general?.id ?? '',
      { ...MUSIC, name: 'General AI' },
      'disabled',
      admin.id,
    );
    expect(await findActiveTeacher(db, 'general')).toMatchObject({
      name: 'General AI',
    });
    expect(
      await updateTeacher(
        db,
        '00000000-0000-4000-8000-000000000000',
        MUSIC,
        'active',
        admin.id,
      ),
    ).toBeUndefined();
    const rows = await db.select().from(teacherVersions);
    expect(rows.length).toBeGreaterThan(6);
  });

  it.each([
    ['World History', 'world-history'],
    ['  Cooking & Baking!  ', 'cooking-baking'],
    ['Música', 'musica'],
    ['???', 'teacher'],
  ])('makes the slug of %s', (name, slug) => {
    expect(slugFor(name)).toBe(slug);
  });

  it("keeps a turned-off teacher's name and emblem for its old lessons", async () => {
    const db = await getDb();
    const { user: admin } = await makeUser(db, 'names@example.com', 'admin');
    const music = await createTeacher(
      db,
      { ...MUSIC, name: 'Old Music' },
      { origin: 'admin', status: 'active' },
    );
    const [row] = await db
      .select()
      .from(teachers)
      .where(eq(teachers.slug, music.slug));
    await updateTeacher(
      db,
      row?.id ?? '',
      { ...MUSIC, name: 'Old Music' },
      'disabled',
      admin.id,
    );

    const own = await getTeacherProfile(db, music.slug);
    const cards = await lessonCards(db, own);
    expect(cards.at(-1)).toMatchObject({
      slug: music.slug,
      name: 'Old Music',
      tone: 'teal',
    });
    // An active teacher is not added twice.
    const math = await getTeacherProfile(db, 'math');
    expect(
      (await lessonCards(db, math)).filter((card) => card.slug === 'math'),
    ).toHaveLength(1);

    expect(teacherNames(await listTeacherRecords(db)).get(music.slug)).toBe(
      'Old Music',
    );
  });
});
