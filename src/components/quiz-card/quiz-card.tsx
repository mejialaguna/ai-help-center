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
    <li className='border-t border-line py-4 first:border-t-0 first:pt-0'>
      <p className='text-sm font-semibold text-dim'>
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
                  className='w-full cursor-pointer rounded-[9px] border border-[#d6d5db] bg-white px-3.5 py-2.5 text-left font-[550] hover:border-[#eda3c9] hover:bg-[#fff6fb] hover:text-[#ad0058]'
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
              className={`rounded-[9px] border px-3.5 py-2.5 font-[550] ${
                isAnswer
                  ? 'border-[#8fd3b6] bg-[#e0f6ed] text-[#106650]'
                  : isPicked
                    ? 'border-[#f0b4b8] bg-[#fdeeee] text-danger'
                    : 'border-line text-dim'
              }`}
            >
              {label}
              {isAnswer && (
                <span className='ml-2 font-semibold'>— right answer</span>
              )}
              {isPicked && !isAnswer && (
                <span className='ml-2 font-semibold'>— your answer</span>
              )}
            </li>
          );
        })}
      </ul>
      {answered && (
        <p className='mt-3' role='status'>
          <strong className={right ? 'text-[#106650]' : 'text-danger'}>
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
      className='mt-4 rounded-xl border border-line bg-[#fbfafc] p-4 text-[0.9375rem]'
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
        <p className='mt-2 border-t border-line pt-3 font-semibold'>
          You got {right} of {total} right.
        </p>
      )}
    </section>
  );
}
