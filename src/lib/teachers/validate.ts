import { z } from 'zod';

import {
  TEACHER_FOCUS_MAX_CHARS,
  TEACHER_NAME_MAX_CHARS,
} from '@/lib/ai/teacher-request-prompts';
import { TEACHER_ICONS, TEACHER_TONES } from '@/lib/ai/teachers';

/*
 * The limits on a teacher's fields. A teacher from the AI build and an
 * admin's edit both pass through them before they are saved: the fields go
 * into the system prompt of every lesson with that teacher.
 */

/** A link has no place in a teacher: the model would show it to children. */
const LINK = /\b(?:https?:\/\/|www\.)/i;

/** A Markdown heading or list line. The lesson page shows plain text. */
const MARKDOWN_LINE = /^\s*(?:#{1,6}\s|[-*\u2022]\s|\d+[.)]\s)/m;

const line = (min: number, max: number): z.ZodString =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    .refine((text) => !LINK.test(text), 'No links.');

const block = (min: number, max: number): z.ZodString =>
  line(min, max).refine(
    (text) => !MARKDOWN_LINE.test(text) && !text.includes('**'),
    'Plain text only: no headings, lists or bold.',
  );

export const teacherFieldsSchema = z.object({
  name: line(1, TEACHER_NAME_MAX_CHARS).refine(
    (text) => !/[\n<>]/.test(text),
    'One line, with no < or >.',
  ),
  focus: line(1, TEACHER_FOCUS_MAX_CHARS).refine(
    (text) => !text.includes('\n'),
    'One line.',
  ),
  role: block(20, 800),
  steps: z.array(line(5, 400)).min(3).max(8),
  rules: z.array(line(5, 400)).min(1).max(8),
  example: block(20, 2000),
  starters: z
    .array(
      z.object({
        label: line(1, 30).refine((text) => !text.includes('\n'), 'One line.'),
        subject: line(2, 120).refine(
          (text) => !text.includes('\n'),
          'One line.',
        ),
      }),
    )
    .min(1)
    .max(4),
  keywords: z
    .array(
      z
        .string()
        .trim()
        .toLowerCase()
        .min(2)
        .max(40)
        .regex(/^[\p{L}\p{N}][\p{L}\p{N} '-]*$/u, 'Letters, digits, spaces.'),
    )
    .max(15),
  icon: z.enum(TEACHER_ICONS),
  tone: z.enum(TEACHER_TONES),
});

export type TeacherFields = z.infer<typeof teacherFieldsSchema>;

/** The first problem with the fields, in words an admin can act on. */
export function fieldProblem(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) {
    return 'Check the fields and try again.';
  }
  const where = issue.path.join(' ');
  return where === '' ? issue.message : `${where}: ${issue.message}`;
}
