'use client';

import { useState } from 'react';
import type { ReactNode } from 'react';

import type { Quiz, QuizQuestion } from '@/lib/ai/quiz';

const LETTERS = ['A', 'B', 'C', 'D'];

/** One question: choice buttons, then the result and why. */
function Question({
  question,
  number,
  total,
  picked,
  onPick,
}: {
  question: QuizQuestion;
  number: number;
  total: number;
  picked: number | undefined;
  onPick: (choice: number) => void;
}): ReactNode {
  const answered = picked !== undefined;
  const right = picked === question.answer;
  return (
    <li className='border-t border-ink py-4 first:border-t-0 first:pt-0'>
      <p className='font-label text-sm font-semibold text-muted'>
        Question {number} of {total}
      </p>
      <p className='mt-1 font-semibold'>{question.question}</p>
      <ul className='mt-3 space-y-2'>
        {question.choices.map((choice, index) => {
          const label = `${LETTERS[index] ?? index + 1}. ${choice}`;
          if (!answered) {
            return (
              // Choices of one question never reorder.
              // eslint-disable-next-line react/no-array-index-key
              <li key={index}>
                <button
                  type='button'
                  onClick={() => onPick(index)}
                  className='w-full border-2 border-ink px-3 py-2 text-left font-label hover:bg-ink hover:text-sheet'
                >
                  {label}
                </button>
              </li>
            );
          }
          const isAnswer = index === question.answer;
          const isPicked = index === picked;
          return (
            <li
              // eslint-disable-next-line react/no-array-index-key
              key={index}
              className={`border-2 px-3 py-2 font-label ${
                isAnswer
                  ? 'border-cyan-ink'
                  : isPicked
                    ? 'border-error'
                    : 'border-cyan-rule text-muted'
              }`}
            >
              {label}
              {isAnswer && (
                <span className='ml-2 font-semibold text-cyan-ink'>
                  — right answer
                </span>
              )}
              {isPicked && !isAnswer && (
                <span className='ml-2 font-semibold text-error'>
                  — your answer
                </span>
              )}
            </li>
          );
        })}
      </ul>
      {answered && (
        <p className='mt-3' role='status'>
          <strong className={right ? 'text-cyan-ink' : 'text-error'}>
            {right ? 'Right.' : 'Not quite.'}
          </strong>{' '}
          {question.why}
        </p>
      )}
    </li>
  );
}

/**
 * A quiz from the AI. Each question is marked as soon as it is answered.
 * Answers live only on this page: a reload shows the quiz fresh.
 */
export function QuizCard({ quiz }: { quiz: Quiz }): ReactNode {
  const [picked, setPicked] = useState<(number | undefined)[]>([]);
  const total = quiz.questions.length;
  const answered = picked.filter((choice) => choice !== undefined).length;
  const right = quiz.questions.filter(
    (question, index) => picked[index] === question.answer,
  ).length;

  return (
    <section
      aria-label='Quiz'
      className='mt-3 border-2 border-ink p-4 text-[1.0625rem]'
    >
      <ol>
        {quiz.questions.map((question, index) => (
          <Question
            // Questions of one quiz never reorder.
            // eslint-disable-next-line react/no-array-index-key
            key={index}
            question={question}
            number={index + 1}
            total={total}
            picked={picked[index]}
            onPick={(choice) =>
              setPicked((previous) => {
                const next = [...previous];
                next[index] = choice;
                return next;
              })
            }
          />
        ))}
      </ol>
      {answered === total && (
        <p className='mt-2 border-t-2 border-ink pt-3 font-label font-bold'>
          You got {right} of {total} right.
        </p>
      )}
    </section>
  );
}
