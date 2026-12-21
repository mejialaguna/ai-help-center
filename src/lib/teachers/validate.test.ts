import { BUILT_IN_TEACHERS } from '@/lib/ai/built-in-teachers';

import { fieldProblem, teacherFieldsSchema } from './validate';

function fieldsOf(index: number): Record<string, unknown> {
  const teacher = BUILT_IN_TEACHERS[index];
  if (!teacher) {
    throw new Error('no teacher');
  }
  const { slug: _slug, version: _version, ...fields } = teacher;
  return fields;
}

describe('teacher field limits', () => {
  it.each(BUILT_IN_TEACHERS.map((teacher, index) => [teacher.slug, index]))(
    'accept the built-in %s teacher',
    (_slug, index) => {
      expect(
        teacherFieldsSchema.safeParse(fieldsOf(Number(index))).success,
      ).toBe(true);
    },
  );

  it.each([
    ['a link', { role: 'You teach. See https://example.com for more.' }],
    ['a link without a scheme', { rules: ['Read www.example.com first.'] }],
    ['Markdown in the example', { example: '# Lesson\n\nThe idea is simple.' }],
    ['bold text', { example: 'This is **very** important for you.' }],
    ['an icon the page cannot draw', { icon: 'rocket' }],
    ['a colour the page has not', { tone: 'neon' }],
    ['too few steps', { steps: ['First, read.', 'Then think.'] }],
    ['a name on two lines', { name: 'Music\nTeacher' }],
    ['a keyword with symbols', { keywords: ['<script>'] }],
    ['a role that is too long', { role: 'a'.repeat(801) }],
    ['an example that is too long', { example: 'a'.repeat(2001) }],
    ['too many steps', { steps: Array(9).fill('Say it plainly.') }],
    ['too many rules', { rules: Array(9).fill('Say it plainly.') }],
    [
      'too many keywords',
      { keywords: Array.from({ length: 16 }, (_, i) => `word ${i}`) },
    ],
    ['no example', { example: undefined }],
    ['a role that is not text', { role: 42 }],
  ])('refuse %s', (_what, change) => {
    const result = teacherFieldsSchema.safeParse({ ...fieldsOf(1), ...change });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(fieldProblem(result.error)).not.toBe('');
    }
  });

  it('keeps keywords in lowercase', () => {
    const result = teacherFieldsSchema.parse({
      ...fieldsOf(1),
      keywords: ['Music Theory'],
    });
    expect(result.keywords).toEqual(['music theory']);
  });
});
