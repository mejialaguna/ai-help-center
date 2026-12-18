import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { Quiz } from '@/lib/ai/quiz';

import { QuizCard } from './quiz-card';

const quiz: Quiz = {
  questions: [
    {
      type: 'multiple_choice',
      question: 'What comes out of a volcano?',
      choices: ['Hot rock', 'Ice', 'Sand'],
      answer: 0,
      why: 'Melted rock from deep down comes up.',
    },
    {
      type: 'true_false',
      question: 'All volcanoes are on land.',
      choices: ['True', 'False'],
      answer: 1,
      why: 'Many are under the sea.',
    },
  ],
};

describe('QuizCard', () => {
  it('marks each answer at once, explains it, and gives the score at the end', async () => {
    render(<QuizCard quiz={quiz} />);

    expect(screen.getByText('Question 1 of 2')).toBeInTheDocument();
    expect(screen.queryByText(/You got/)).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'A. Hot rock' }));
    expect(screen.getByText('Right.')).toBeInTheDocument();
    expect(
      screen.getByText('Melted rock from deep down comes up.'),
    ).toBeInTheDocument();
    // An answered question takes no second answer.
    expect(
      screen.queryByRole('button', { name: 'B. Ice' }),
    ).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'A. True' }));
    expect(screen.getByText('Not quite.')).toBeInTheDocument();
    expect(screen.getByText('— your answer')).toBeInTheDocument();
    expect(screen.getAllByText('— right answer')).toHaveLength(2);
    expect(screen.getByText('You got 1 of 2 right.')).toBeInTheDocument();
  });

  it('shows quiz text as text, never as HTML', () => {
    render(
      <QuizCard
        quiz={{
          questions: [
            {
              type: 'true_false',
              question: '<img src=x onerror=alert(1)>',
              choices: ['True', 'False'],
              answer: 0,
              why: 'Because.',
            },
          ],
        }}
      />,
    );

    expect(
      screen.getByText('<img src=x onerror=alert(1)>'),
    ).toBeInTheDocument();
    expect(document.querySelector('img')).toBeNull();
  });
});
