import { parseQuiz } from './quiz';

const choice = {
  type: 'multiple_choice',
  question: 'What pulls the sea?',
  choices: ['The moon', 'The wind', 'Fish'],
  answer: 0,
  why: 'The moon pulls the water toward it.',
};
const trueFalse = {
  type: 'true_false',
  question: 'There are two high tides a day.',
  choices: ['true', 'FALSE'],
  answer: 1,
  why: 'Most coasts get two.',
};

describe('parseQuiz', () => {
  it('accepts multiple choice and true/false, and writes True and False the same way', () => {
    expect(parseQuiz({ questions: [choice, trueFalse] })).toEqual({
      questions: [choice, { ...trueFalse, choices: ['True', 'False'] }],
    });
  });

  it('keeps the first 5 questions that fit, and drops a broken one', () => {
    const broken = { ...choice, answer: 9 };
    const parsed = parseQuiz({
      questions: [broken, ...Array<typeof choice>(6).fill(choice)],
    });
    expect(parsed?.questions).toHaveLength(5);
    expect(parsed?.questions.every((question) => question.answer === 0)).toBe(
      true,
    );
  });

  it.each([
    ['no questions', { questions: [] }],
    ['an answer past the choices', { questions: [{ ...choice, answer: 3 }] }],
    ['a negative answer', { questions: [{ ...choice, answer: -1 }] }],
    [
      'two choices for multiple choice',
      { questions: [{ ...choice, choices: ['A', 'B'] }] },
    ],
    [
      'true/false with other choices',
      { questions: [{ ...trueFalse, choices: ['Yes', 'No'] }] },
    ],
    ['an empty question', { questions: [{ ...choice, question: ' ' }] }],
    ['an unknown type', { questions: [{ ...choice, type: 'essay' }] }],
    ['not an object', 'quiz'],
  ])('refuses %s', (_name, input) => {
    expect(parseQuiz(input)).toBeNull();
  });
});
