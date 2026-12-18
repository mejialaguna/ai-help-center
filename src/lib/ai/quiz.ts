import { z } from 'zod';

/**
 * A Learn quiz: a few questions about the lesson, each with the right answer
 * and why. The model writes it through the `quiz` tool. The page shows it as
 * buttons and plain text, never as HTML.
 */

export const QUIZ_TOOL_NAME = 'quiz';
export const MAX_QUIZ_QUESTIONS = 5;
export const QUIZ_TYPES = ['multiple_choice', 'true_false'] as const;
export const TRUE_FALSE = ['True', 'False'];

export interface QuizQuestion {
  type: (typeof QUIZ_TYPES)[number];
  question: string;
  choices: string[];
  /** Index into `choices` of the right one. */
  answer: number;
  /** Why the right answer is right, in one or two sentences. */
  why: string;
}

export interface Quiz {
  questions: QuizQuestion[];
}

const text = (max: number): z.ZodString => z.string().trim().min(1).max(max);

const questionSchema = z
  .object({
    type: z.enum(QUIZ_TYPES),
    question: text(300),
    choices: z.array(text(150)).min(2).max(4),
    answer: z.number().int().min(0),
    why: text(500),
  })
  .transform((question) =>
    // The tool asks for exactly "True" and "False"; accept any case.
    question.type === 'true_false' &&
    question.choices.length === 2 &&
    question.choices.every(
      (choice, index) =>
        choice.toLowerCase() === TRUE_FALSE[index]?.toLowerCase(),
    )
      ? { ...question, choices: [...TRUE_FALSE] }
      : question,
  )
  .refine((question) => question.answer < question.choices.length)
  .refine((question) =>
    question.type === 'true_false'
      ? question.choices.join('|') === TRUE_FALSE.join('|')
      : question.choices.length >= 3,
  );

const quizSchema = z.object({
  questions: z.array(questionSchema).min(1).max(MAX_QUIZ_QUESTIONS),
});

/**
 * The quiz in a tool call or a saved turn, or null when it does not fit the
 * rules. The strict tool schema checks the shape; the counts, the answer
 * index and the true/false choices are checked here.
 */
export function parseQuiz(input: unknown): Quiz | null {
  const parsed = quizSchema.safeParse(input);
  return parsed.success ? parsed.data : null;
}
