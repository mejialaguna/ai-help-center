import { StrictMode } from 'react';

import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { requestAi } from '@/lib/ai/client';
import { DEMO_QUIZ } from '@/lib/ai/mock-provider';
import {
  MAX_ADMIN_LESSON_QUESTIONS,
  MAX_LESSON_FOLLOWUPS,
  MAX_LESSON_QUESTIONS,
  QUIZ_ME_MESSAGE,
} from '@/lib/ai/prompts';
import { BUILT_IN_TEACHERS } from '@/lib/ai/built-in-teachers';
import { OTHER_SUBJECT_REPLY } from '@/lib/ai/teachers';
import type { AiOutcome, AiStreamEvent } from '@/lib/ai/types';

import { LessonReader } from './lesson-reader';

import type { LessonTurn } from './lesson-reader';

jest.mock('@/lib/ai/client');
const mockedRequestAi = jest.mocked(requestAi);

const outcome: AiOutcome = {
  text: 'A volcano is a mountain.\n\nHot rock comes out of it.',
  citations: [],
  usage: {
    inputTokens: 300,
    outputTokens: 120,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
  },
  model: 'claude-opus-5-5',
  status: 'ok',
  provider: 'anthropic',
  answered: true,
  cached: false,
  degraded: false,
  costUsd: 0.0036,
  ms: 2100,
  ttftMs: 500,
};

const lessonTurn: LessonTurn = {
  kind: 'lesson',
  question: null,
  answer: 'A volcano is a mountain.\n\nHot rock comes out of it.',
  refused: false,
  fallback: false,
};

function respondWith(events: AiStreamEvent[]): void {
  mockedRequestAi.mockImplementation(async (_body, onEvent) => {
    events.forEach(onEvent);
  });
}

beforeEach(() => {
  mockedRequestAi.mockReset();
  // No usage unless a test gives one: useUsage() treats this as offline.
  global.fetch = jest.fn().mockRejectedValue(new Error('offline'));
});

describe('LessonReader', () => {
  it.each([
    ['large', 120, 'text-[clamp(2rem,4vw,3rem)]'],
    ['smaller', 121, 'text-xl'],
  ])('shows a %s heading for a subject of %i characters', (_, length, size) => {
    const subject = 'x'.repeat(length);
    render(
      <LessonReader
        slug='long-abc'
        subject={subject}
        teacher='general'
        teachers={BUILT_IN_TEACHERS}
        history={[lessonTurn]}
      />,
    );
    expect(
      screen.getByRole('heading', { level: 1, name: subject }),
    ).toHaveClass(size);
  });

  it('folds a very long subject and question, and shows all on request', async () => {
    const subject = 's'.repeat(5000);
    const question = 'q'.repeat(3000);
    render(
      <LessonReader
        slug='pasted-abc'
        subject={subject}
        teacher='general'
        teachers={BUILT_IN_TEACHERS}
        history={[lessonTurn, { ...lessonTurn, kind: 'ask', question }]}
      />,
    );
    const heading = screen.getByRole('heading', { level: 1 });
    expect(heading).not.toHaveTextContent(subject);
    expect(screen.queryByText(new RegExp(question))).not.toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', {
        name: 'Show all 5,000 characters of the subject',
      }),
    );
    expect(heading).toHaveTextContent(subject);
    await userEvent.click(
      screen.getByRole('button', {
        name: 'Show all 3,000 characters of question 1',
      }),
    );
    expect(screen.getByText(new RegExp(question))).toBeInTheDocument();
    // Two are open: each name says which text it folds.
    expect(
      screen.getByRole('button', { name: 'Show less of question 1' }),
    ).toBeInTheDocument();
    const less = screen.getByRole('button', {
      name: 'Show less of the subject',
    });
    expect(less).toHaveAttribute('aria-expanded', 'true');
    await userEvent.click(less);
    expect(heading).not.toHaveTextContent(subject);
  });

  it('limits the follow-up length', () => {
    render(
      <LessonReader
        slug='volcanoes-abc'
        subject='Volcanoes'
        teacher='general'
        teachers={BUILT_IN_TEACHERS}
        history={[lessonTurn]}
      />,
    );
    expect(screen.getByLabelText('Ask a follow-up question')).toHaveAttribute(
      'maxLength',
      '1000',
    );
  });

  it('counts a follow-up against this learner’s own limit', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({
          usage: null,
          user: null,
          textLimits: { question: 1, subject: 2, followup: 2500 },
        }),
    });
    render(
      <LessonReader
        slug='volcanoes-abc'
        subject='Volcanoes'
        teacher='general'
        teachers={BUILT_IN_TEACHERS}
        history={[lessonTurn]}
      />,
    );
    expect(
      await screen.findByText('2,500 characters left'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Ask a follow-up question')).toHaveAttribute(
      'maxLength',
      '2500',
    );
  });

  it('says the AI teaches from the file, for a lesson made from one', () => {
    const { rerender } = render(
      <LessonReader
        slug='homework-abc'
        subject='Homework'
        teacher='general'
        teachers={BUILT_IN_TEACHERS}
        history={[lessonTurn]}
        fromFile
      />,
    );
    expect(
      screen.getByText(/The AI teaches from your file and what it knows\./),
    ).toBeInTheDocument();
    expect(screen.queryByText(/no sources to check/)).not.toBeInTheDocument();

    rerender(
      <LessonReader
        slug='homework-abc'
        subject='Homework'
        teacher='general'
        teachers={BUILT_IN_TEACHERS}
        history={[lessonTurn]}
      />,
    );
    expect(screen.getByText(/no sources to check/)).toBeInTheDocument();
  });

  it('counts the characters left in the follow-up', async () => {
    render(
      <LessonReader
        slug='volcanoes-abc'
        subject='Volcanoes'
        teacher='general'
        teachers={BUILT_IN_TEACHERS}
        history={[lessonTurn]}
      />,
    );
    const box = screen.getByLabelText('Ask a follow-up question');
    expect(screen.getByText('1,000 characters left')).toBeInTheDocument();
    await userEvent.type(box, 'Why?');
    expect(screen.getByText('996 characters left')).toBeInTheDocument();
    expect(box).toHaveAccessibleDescription('996 characters left');
  });

  it('shows the count in red when 50 or fewer characters are left', () => {
    render(
      <LessonReader
        slug='volcanoes-abc'
        subject='Volcanoes'
        teacher='general'
        teachers={BUILT_IN_TEACHERS}
        history={[lessonTurn]}
      />,
    );
    fireEvent.change(screen.getByLabelText('Ask a follow-up question'), {
      target: { value: 'x'.repeat(950) },
    });
    expect(screen.getByText('50 characters left')).toHaveClass(
      'text-[#992b33]',
    );
  });

  it('asks for a quiz, shows it, and keeps a half-typed question', async () => {
    respondWith([
      { type: 'text', text: 'Here you go.' },
      {
        type: 'done',
        outcome: { ...outcome, text: 'Here you go.', quiz: DEMO_QUIZ },
      },
    ]);
    render(
      <LessonReader
        slug='volcanoes-abc'
        subject='Volcanoes'
        teacher='general'
        teachers={BUILT_IN_TEACHERS}
        history={[lessonTurn]}
      />,
    );

    await userEvent.type(
      screen.getByLabelText('Ask a follow-up question'),
      'Half a quest',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Quiz me' }));

    expect(await screen.findByRole('region', { name: 'Quiz' })).toBeVisible();
    expect(screen.getByText(QUIZ_ME_MESSAGE)).toBeInTheDocument();
    expect(mockedRequestAi).toHaveBeenCalledWith(
      {
        kind: 'followup',
        slug: 'volcanoes-abc',
        question: QUIZ_ME_MESSAGE,
        teacher: 'general',
      },
      expect.any(Function),
      expect.any(AbortSignal),
    );
    expect(screen.getByLabelText('Ask a follow-up question')).toHaveValue(
      'Half a quest',
    );
  });

  it('shows a saved quiz, and counts the questions left', () => {
    render(
      <LessonReader
        slug='volcanoes-abc'
        subject='Volcanoes'
        teacher='general'
        teachers={BUILT_IN_TEACHERS}
        history={[
          lessonTurn,
          {
            kind: 'ask',
            question: QUIZ_ME_MESSAGE,
            answer: '',
            refused: false,
            fallback: false,
            quiz: DEMO_QUIZ,
          },
        ]}
      />,
    );

    expect(screen.getByRole('region', { name: 'Quiz' })).toBeVisible();
    expect(
      screen.getByText(
        new RegExp(
          `${MAX_LESSON_QUESTIONS - 2} of ${MAX_LESSON_QUESTIONS} questions left`,
        ),
      ),
    ).toBeInTheDocument();
  });

  it('marks a saved answer that was cut short, such as a quiz cut off with no text', () => {
    render(
      <LessonReader
        slug='volcanoes-abc'
        subject='Volcanoes'
        teacher='general'
        teachers={BUILT_IN_TEACHERS}
        history={[
          lessonTurn,
          {
            kind: 'ask',
            question: QUIZ_ME_MESSAGE,
            answer: '',
            refused: false,
            truncated: true,
            fallback: false,
          },
        ]}
      />,
    );

    expect(
      screen.getByText('This answer was cut short. Ask again.'),
    ).toBeInTheDocument();
  });

  it('offers a new lesson when the server says the questions are used up', async () => {
    respondWith([
      {
        type: 'error',
        code: 'lesson_full',
        message: 'This lesson has had all 30 of its questions.',
      },
    ]);
    render(
      <LessonReader
        slug='volcanoes-abc'
        subject='Volcanoes'
        teacher='general'
        teachers={BUILT_IN_TEACHERS}
        history={[lessonTurn]}
      />,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Quiz me' }));

    expect(
      await screen.findByRole('link', { name: 'Start a new lesson' }),
    ).toHaveAttribute('href', '/learn');
    expect(
      screen.queryByLabelText('Ask a follow-up question'),
    ).not.toBeInTheDocument();
  });

  it('sends a one-tap follow-up and keeps a half-typed question', async () => {
    respondWith([
      { type: 'text', text: 'Lava is hot rock.' },
      { type: 'done', outcome: { ...outcome, text: 'Lava is hot rock.' } },
    ]);
    render(
      <LessonReader
        slug='volcanoes-abc'
        subject='Volcanoes'
        teacher='general'
        teachers={BUILT_IN_TEACHERS}
        history={[lessonTurn]}
      />,
    );
    await userEvent.type(
      screen.getByLabelText('Ask a follow-up question'),
      'What is ash',
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Explain it more simply' }),
    );

    expect(await screen.findByText('Lava is hot rock.')).toBeInTheDocument();
    expect(mockedRequestAi.mock.calls[0]?.[0]).toEqual({
      kind: 'followup',
      slug: 'volcanoes-abc',
      question: 'Explain it more simply.',
      teacher: 'general',
    });
    expect(screen.getByLabelText('Ask a follow-up question')).toHaveValue(
      'What is ash',
    );
  });

  it('ignores Enter while an answer is still coming in', async () => {
    // The first answer never finishes: it is still streaming.
    mockedRequestAi.mockImplementation(async (_body, onEvent) => {
      onEvent({ type: 'text', text: 'Lava is' });
      await new Promise(() => undefined);
    });
    render(
      <LessonReader
        slug='volcanoes-abc'
        subject='Volcanoes'
        teacher='general'
        teachers={BUILT_IN_TEACHERS}
        history={[lessonTurn]}
      />,
    );
    const box = screen.getByLabelText('Ask a follow-up question');
    await userEvent.type(box, 'What is lava?{Enter}');
    expect(await screen.findByText('Lava is')).toBeInTheDocument();

    await userEvent.type(box, 'And ash?{Enter}');
    // One request: the paid answer still streaming is not cancelled.
    expect(mockedRequestAi).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Lava is')).toBeInTheDocument();
  });

  it('keeps a long question open, with its focus, when its answer is done', async () => {
    let finish: () => void = () => undefined;
    mockedRequestAi.mockImplementation(async (_body, onEvent) => {
      onEvent({ type: 'text', text: 'Some of it' });
      await new Promise<void>((resolve) => {
        finish = () => {
          onEvent({
            type: 'done',
            outcome: { ...outcome, text: 'All of it.' },
          });
          resolve();
        };
      });
    });
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({
          usage: null,
          user: null,
          textLimits: { question: 1, subject: 2, followup: 5000 },
        }),
    });
    render(
      <LessonReader
        slug='volcanoes-abc'
        subject='Volcanoes'
        teacher='general'
        teachers={BUILT_IN_TEACHERS}
        history={[lessonTurn]}
      />,
    );
    await screen.findByText('5,000 characters left');
    fireEvent.change(screen.getByLabelText('Ask a follow-up question'), {
      target: { value: 'q'.repeat(3000) },
    });
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    const toggle = await screen.findByRole('button', {
      name: 'Show all 3,000 characters of question 1',
    });
    await userEvent.click(toggle);
    expect(toggle).toHaveAccessibleName('Show less of question 1');

    await act(async () => finish());
    expect(await screen.findByText('All of it.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Show less/ })).toBe(toggle);
    expect(toggle).toHaveFocus();
  });

  it.each<[string, AiStreamEvent | null, 'box' | 'lesson']>([
    ['the request fails', null, 'box'],
    ['the server fails', { type: 'error', message: 'No.' }, 'box'],
    [
      'the daily limit is reached',
      { type: 'error', message: 'No.', code: 'cap_reached' },
      'box',
    ],
    [
      'the lesson is full',
      { type: 'error', message: 'No.', code: 'lesson_full' },
      'lesson',
    ],
    [
      'another tab switched the teacher',
      { type: 'error', message: 'No.', code: 'teacher_changed' },
      'lesson',
    ],
    [
      'the teacher changed while it streamed',
      { type: 'done', outcome, teacherChanged: true },
      'lesson',
    ],
  ])('keeps the focus on the page when %s', async (_why, event, place) => {
    let fail: () => void = () => undefined;
    mockedRequestAi.mockImplementation(async (_body, onEvent) => {
      onEvent({ type: 'text', text: 'Some of it' });
      await new Promise<void>((resolve, reject) => {
        fail = () => {
          if (event) {
            onEvent(event);
            resolve();
          } else {
            reject(new Error('offline'));
          }
        };
      });
    });
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({
          usage: null,
          user: null,
          textLimits: { question: 1, subject: 2, followup: 5000 },
        }),
    });
    render(
      <LessonReader
        slug='volcanoes-abc'
        subject='Volcanoes'
        teacher='general'
        teachers={BUILT_IN_TEACHERS}
        history={[lessonTurn]}
      />,
    );
    await screen.findByText('5,000 characters left');
    fireEvent.change(screen.getByLabelText('Ask a follow-up question'), {
      target: { value: 'q'.repeat(3000) },
    });
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    await userEvent.click(
      await screen.findByRole('button', { name: /^Show all 3,000/ }),
    );
    await act(async () => fail());
    expect(screen.queryByRole('button', { name: /^Show less/ })).toBeNull();
    expect(
      place === 'box'
        ? screen.getByLabelText('Ask a follow-up question')
        : screen.getByRole('region', { name: 'Lesson' }),
    ).toHaveFocus();
  });

  it('keeps text typed while the answer streamed', async () => {
    let finish: () => void = () => undefined;
    mockedRequestAi.mockImplementation(async (_body, onEvent) => {
      onEvent({ type: 'text', text: 'Lava is' });
      await new Promise<void>((resolve) => {
        finish = () => {
          onEvent({ type: 'done', outcome: { ...outcome, text: 'Hot.' } });
          resolve();
        };
      });
    });
    render(
      <LessonReader
        slug='volcanoes-abc'
        subject='Volcanoes'
        teacher='general'
        teachers={BUILT_IN_TEACHERS}
        history={[lessonTurn]}
      />,
    );
    const box = screen.getByLabelText('Ask a follow-up question');
    await userEvent.type(box, 'What is lava?{Enter}');
    expect(await screen.findByText('Lava is')).toBeInTheDocument();
    await userEvent.type(box, ' And ash?');

    await act(async () => finish());
    expect(await screen.findByText('Hot.')).toBeInTheDocument();
    expect(box).toHaveValue('What is lava? And ash?');
  });

  it('moves focus to the question box when a one-tap follow-up is used', async () => {
    respondWith([{ type: 'done', outcome: { ...outcome, text: 'Yes.' } }]);
    render(
      <LessonReader
        slug='volcanoes-abc'
        subject='Volcanoes'
        teacher='general'
        teachers={BUILT_IN_TEACHERS}
        history={[lessonTurn]}
      />,
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Explain it more simply' }),
    );
    expect(screen.getByLabelText('Ask a follow-up question')).toHaveFocus();
  });

  it('sends the question with Enter', async () => {
    respondWith([{ type: 'done', outcome: { ...outcome, text: 'Yes.' } }]);
    render(
      <LessonReader
        slug='volcanoes-abc'
        subject='Volcanoes'
        teacher='general'
        teachers={BUILT_IN_TEACHERS}
        history={[lessonTurn]}
      />,
    );
    await userEvent.type(
      screen.getByLabelText('Ask a follow-up question'),
      'Is lava hot?{Enter}',
    );
    expect(await screen.findByText('Yes.')).toBeInTheDocument();
    expect(screen.getByLabelText('Ask a follow-up question')).toHaveValue('');
  });

  it('takes no more questions once the lesson has had all of them', () => {
    const asked: LessonTurn[] = Array.from(
      { length: MAX_LESSON_FOLLOWUPS },
      (_, index) => ({
        kind: 'ask',
        question: `Question ${index}?`,
        answer: 'An answer.',
        refused: false,
        fallback: false,
      }),
    );
    render(
      <LessonReader
        slug='volcanoes-abc'
        subject='Volcanoes'
        teacher='general'
        teachers={BUILT_IN_TEACHERS}
        history={[lessonTurn, ...asked]}
      />,
    );

    expect(
      screen.queryByLabelText('Ask a follow-up question'),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Start a new lesson' }),
    ).toHaveAttribute('href', '/learn');
  });

  it('takes the admin limit from the page when the usage never loads', () => {
    // beforeEach makes /api/usage fail, as when offline.
    const asked: LessonTurn[] = Array.from(
      { length: MAX_LESSON_FOLLOWUPS },
      (_, index) => ({
        kind: 'ask',
        question: `Question ${index}?`,
        answer: 'An answer.',
        refused: false,
        fallback: false,
      }),
    );
    render(
      <LessonReader
        slug='volcanoes-abc'
        subject='Volcanoes'
        teacher='general'
        teachers={BUILT_IN_TEACHERS}
        history={[lessonTurn, ...asked]}
        isAdmin
      />,
    );
    expect(
      screen.getByText(
        new RegExp(
          `^${MAX_ADMIN_LESSON_QUESTIONS - 1 - MAX_LESSON_FOLLOWUPS} of ${MAX_ADMIN_LESSON_QUESTIONS} questions left`,
        ),
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText('Ask a follow-up question'),
    ).toBeInTheDocument();
  });

  it(`gives an admin ${MAX_ADMIN_LESSON_QUESTIONS} questions a lesson`, async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({
          usage: {
            kind: 'admin',
            limit: null,
            used: 0,
            remaining: null,
            budgetUsd: null,
            spentUsd: 0,
            budgetRemainingUsd: null,
          },
          user: { username: 'boss', role: 'admin', mustChangePassword: false },
        }),
    } as unknown as Response);
    const asked: LessonTurn[] = Array.from(
      { length: MAX_LESSON_FOLLOWUPS },
      (_, index) => ({
        kind: 'ask',
        question: `Question ${index}?`,
        answer: 'An answer.',
        refused: false,
        fallback: false,
      }),
    );
    render(
      <LessonReader
        slug='volcanoes-abc'
        subject='Volcanoes'
        teacher='general'
        teachers={BUILT_IN_TEACHERS}
        history={[lessonTurn, ...asked]}
      />,
    );

    // The lesson and 29 follow-ups are used: 70 of 100 are left.
    expect(
      await screen.findByText(
        new RegExp(
          `^${MAX_ADMIN_LESSON_QUESTIONS - 1 - MAX_LESSON_FOLLOWUPS} of ${MAX_ADMIN_LESSON_QUESTIONS} questions left`,
        ),
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText('Ask a follow-up question'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'No daily AI limits for admins: no requests cap, no allowance.',
      ),
    ).toBeInTheDocument();
  });

  it('asks for the lesson once when there is none, and shows it', async () => {
    respondWith([
      { type: 'text', text: 'A volcano is a mountain.' },
      { type: 'text', text: '\n\nHot rock comes out of it.' },
      { type: 'done', outcome },
    ]);
    // Strict mode mounts twice, as the dev server does. One request, and
    // the unmount between the two must not cancel it.
    render(
      <StrictMode>
        <LessonReader
          slug='volcanoes-abc'
          subject='Volcanoes'
          teacher='general'
          teachers={BUILT_IN_TEACHERS}
        />
      </StrictMode>,
    );

    expect(
      await screen.findByText(/Hot rock comes out of it\./),
    ).toBeInTheDocument();
    expect(screen.getByText(/A volcano is a mountain\./)).toBeInTheDocument();
    expect(screen.getByText('Lesson')).toBeInTheDocument();
    expect(screen.queryByText(/level/i)).not.toBeInTheDocument();
    expect(
      screen.getByText('Written by AI in 2100 ms for $0.0036.'),
    ).toBeInTheDocument();
    expect(mockedRequestAi).toHaveBeenCalledTimes(1);
    expect(mockedRequestAi).toHaveBeenCalledWith(
      { kind: 'lesson', slug: 'volcanoes-abc', teacher: 'general' },
      expect.any(Function),
      expect.any(AbortSignal),
    );
    const signal = mockedRequestAi.mock.calls[0]?.[2];
    expect(signal?.aborted).toBe(false);
  });

  it('preserves line breaks, case and indentation in a reply', () => {
    const answer = 'Run this.\n\n  cat "My  File.ts"\n\nE_NOFILE';
    render(
      <LessonReader
        slug='files-abc'
        subject='Files'
        teacher='general'
        teachers={BUILT_IN_TEACHERS}
        history={[{ ...lessonTurn, answer }]}
      />,
    );
    const reply = screen.getByText(/E_NOFILE/);
    expect(reply.textContent).toBe(answer);
    expect(reply).toHaveClass('whitespace-pre-wrap');
  });

  it('shows the saved teacher in the header and beside the answer', () => {
    render(
      <LessonReader
        slug='volcanoes-abc'
        subject='Volcanoes'
        teacher='writing'
        teachers={BUILT_IN_TEACHERS}
        history={[lessonTurn]}
      />,
    );
    expect(screen.getAllByText('Writing')).toHaveLength(2);
    expect(screen.queryByText('Science')).not.toBeInTheDocument();
  });

  it('shows a saved lesson without asking again', () => {
    render(
      <LessonReader
        slug='volcanoes-abc'
        subject='Volcanoes'
        teacher='general'
        teachers={BUILT_IN_TEACHERS}
        history={[lessonTurn]}
      />,
    );
    expect(screen.getByText(/Hot rock comes out of it\./)).toBeInTheDocument();
    expect(mockedRequestAi).not.toHaveBeenCalled();
    // The lesson itself is one of the 30.
    expect(
      screen.getByText(/^29 of 30 questions left for this lesson/),
    ).toBeInTheDocument();
  });

  it('sends a follow-up question and shows the answer', async () => {
    respondWith([
      { type: 'text', text: 'Yes, some are under the sea.' },
      {
        type: 'done',
        outcome: { ...outcome, text: 'Yes, some are under the sea.' },
      },
    ]);
    render(
      <LessonReader
        slug='volcanoes-abc'
        subject='Volcanoes'
        teacher='general'
        teachers={BUILT_IN_TEACHERS}
        history={[lessonTurn]}
      />,
    );

    await userEvent.type(
      screen.getByLabelText('Ask a follow-up question'),
      'Are there volcanoes under the sea?',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(
      await screen.findByText('Yes, some are under the sea.'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Are there volcanoes under the sea?'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Answered by AI in 2100 ms for $0.0036.'),
    ).toBeInTheDocument();
    expect(mockedRequestAi).toHaveBeenCalledWith(
      {
        kind: 'followup',
        slug: 'volcanoes-abc',
        question: 'Are there volcanoes under the sea?',
        // The page's teacher, so the server can spot a stale page.
        teacher: 'general',
      },
      expect.any(Function),
      expect.any(AbortSignal),
    );
  });

  it('offers to rewrite a lesson that was cut short, and hides follow-ups', () => {
    render(
      <LessonReader
        slug='volcanoes-abc'
        subject='Volcanoes'
        teacher='general'
        teachers={BUILT_IN_TEACHERS}
        history={[{ ...lessonTurn, answer: 'A volcano is', truncated: true }]}
      />,
    );

    expect(screen.getByText('This lesson was cut short.')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Write the lesson again' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByLabelText('Ask a follow-up question'),
    ).not.toBeInTheDocument();
  });

  it('offers to write a demo-mode lesson again, and hides follow-ups', async () => {
    respondWith([{ type: 'done', outcome }]);
    render(
      <LessonReader
        slug='volcanoes-abc'
        subject='Volcanoes'
        teacher='general'
        teachers={BUILT_IN_TEACHERS}
        history={[{ ...lessonTurn, answer: 'Placeholder.', fallback: true }]}
      />,
    );

    expect(
      screen.getByText('Demo mode wrote this: the AI was not available.'),
    ).toBeInTheDocument();
    expect(
      screen.queryByLabelText('Ask a follow-up question'),
    ).not.toBeInTheDocument();

    await userEvent.click(
      screen.getByRole('button', { name: 'Write the lesson again' }),
    );
    expect(mockedRequestAi).toHaveBeenCalledWith(
      { kind: 'lesson', slug: 'volcanoes-abc', teacher: 'general' },
      expect.any(Function),
      expect.any(AbortSignal),
    );
    expect(
      await screen.findByText(/Hot rock comes out of it\./),
    ).toBeInTheDocument();
  });

  it('shows the error the server sends', async () => {
    respondWith([
      { type: 'error', message: 'The AI service is not available right now.' },
    ]);
    render(
      <LessonReader
        slug='volcanoes-abc'
        subject='Volcanoes'
        teacher='general'
        teachers={BUILT_IN_TEACHERS}
      />,
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The AI service is not available right now.',
    );
  });

  it('offers to try again when the first lesson request fails', async () => {
    respondWith([{ type: 'error', message: 'Too many requests.' }]);
    render(
      <LessonReader
        slug='volcanoes-abc'
        subject='Volcanoes'
        teacher='general'
        teachers={BUILT_IN_TEACHERS}
      />,
    );
    const retry = await screen.findByRole('button', { name: 'Try again' });

    respondWith([
      { type: 'text', text: 'A volcano is a mountain.' },
      { type: 'done', outcome },
    ]);
    await userEvent.click(retry);

    expect(
      await screen.findByText(/Hot rock comes out of it\./),
    ).toBeInTheDocument();
    expect(mockedRequestAi).toHaveBeenCalledTimes(2);
    expect(
      screen.queryByRole('button', { name: 'Try again' }),
    ).not.toBeInTheDocument();
  });

  it('says so when the request fails', async () => {
    mockedRequestAi.mockRejectedValueOnce(new Error('offline'));
    render(
      <LessonReader
        slug='volcanoes-abc'
        subject='Volcanoes'
        teacher='general'
        teachers={BUILT_IN_TEACHERS}
      />,
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The request failed. Check your connection and try again.',
    );
  });

  it('opens the cap dialog when the daily cap is used up', async () => {
    respondWith([
      {
        type: 'error',
        message: 'You have used all 10 of today’s AI requests.',
        code: 'cap_reached',
        usage: {
          kind: 'visitor',
          limit: 10,
          used: 10,
          remaining: 0,
          budgetUsd: 1,
          spentUsd: 0.4,
          budgetRemainingUsd: 0.6,
          reached: 'requests',
        },
      },
    ]);
    render(
      <LessonReader
        slug='volcanoes-abc'
        subject='Volcanoes'
        teacher='general'
        teachers={BUILT_IN_TEACHERS}
      />,
    );

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('says when the AI declined the subject', () => {
    render(
      <LessonReader
        slug='x-abc'
        subject='Something'
        teacher='general'
        teachers={BUILT_IN_TEACHERS}
        history={[{ ...lessonTurn, refused: true }]}
      />,
    );
    expect(
      screen.getByText(
        'The AI declined to teach this subject. Try another one.',
      ),
    ).toBeInTheDocument();
  });

  it('never shows the name of the AI vendor or model', async () => {
    respondWith([
      { type: 'text', text: 'A volcano is a mountain.' },
      { type: 'done', outcome: { ...outcome, model: 'claude-opus-5-5' } },
    ]);
    const { container } = render(
      <LessonReader
        slug='volcanoes-abc'
        subject='Volcanoes'
        teacher='general'
        teachers={BUILT_IN_TEACHERS}
      />,
    );
    await screen.findByText('Written by AI in 2100 ms for $0.0036.');
    expect(container.textContent).not.toMatch(
      /claude|opus|sonnet|haiku|anthropic/i,
    );
  });

  describe('one teacher a session', () => {
    function answerWith(text: string): void {
      respondWith([{ type: 'done', outcome: { ...outcome, text } }]);
    }

    it('lets General AI switch once after the lesson, and writes the lesson again', async () => {
      const fetchMock = jest.fn((url: string) =>
        url === '/api/sessions/tides-abc'
          ? Promise.resolve({ ok: true, status: 200 } as Response)
          : Promise.reject(new Error('offline')),
      );
      global.fetch = fetchMock as unknown as typeof fetch;
      answerWith('Science lesson.');
      render(
        <LessonReader
          slug='tides-abc'
          subject='How do tides work?'
          teacher='general'
          teachers={BUILT_IN_TEACHERS}
          history={[lessonTurn]}
        />,
      );
      expect(screen.getByText(/teacher fits this subject/)).toHaveTextContent(
        'The Science teacher fits this subject.',
      );
      // No pick was saved: the keyword rules chose, so no AI badge.
      expect(screen.queryByText('AI suggestion')).not.toBeInTheDocument();

      await userEvent.click(
        screen.getByRole('button', { name: 'Switch to the Science teacher' }),
      );

      expect(fetchMock).toHaveBeenCalledWith('/api/sessions/tides-abc', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ teacher: 'science' }),
      });
      expect(mockedRequestAi).toHaveBeenCalledWith(
        { kind: 'lesson', slug: 'tides-abc', teacher: 'science' },
        expect.any(Function),
        expect.any(AbortSignal),
      );
      // The switch box went away: keyboard focus moved to the lesson.
      expect(screen.getByRole('region', { name: 'Lesson' })).toHaveFocus();
      expect(await screen.findByText('Science lesson.')).toBeInTheDocument();
      // Switched once: now fixed.
      expect(
        screen.queryByRole('button', { name: /^Switch to the/ }),
      ).not.toBeInTheDocument();
      expect(
        screen.getByText(/Your teacher is fixed for this session\./),
      ).toBeInTheDocument();
    });

    it('offers the teacher saved with the lesson, over the keywords', () => {
      const { unmount } = render(
        <LessonReader
          slug='tides-abc'
          subject='How do tides work?'
          teacher='general'
          suggestedTeacher='language'
          teachers={BUILT_IN_TEACHERS}
          history={[lessonTurn]}
        />,
      );
      expect(
        screen.getByRole('button', { name: 'Switch to the Language teacher' }),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Switch to the Science teacher' }),
      ).not.toBeInTheDocument();
      // The AI chose it when the lesson was made.
      expect(screen.getByText('AI suggestion')).toBeInTheDocument();
      unmount();

      // Demo mode: the demo router chose, and the page says no AI.
      const demo = render(
        <LessonReader
          slug='tides-abc'
          subject='How do tides work?'
          teacher='general'
          suggestedTeacher='language'
          teachers={BUILT_IN_TEACHERS}
          history={[lessonTurn]}
          demoMode
        />,
      );
      expect(
        screen.getByRole('button', { name: 'Switch to the Language teacher' }),
      ).toBeInTheDocument();
      expect(screen.queryByText('AI suggestion')).not.toBeInTheDocument();
      demo.unmount();

      // Saved: no teacher fits. The keywords' Science is not offered.
      render(
        <LessonReader
          slug='tides-abc'
          subject='How do tides work?'
          teacher='general'
          suggestedTeacher='general'
          teachers={BUILT_IN_TEACHERS}
          history={[lessonTurn]}
        />,
      );
      expect(
        screen.queryByRole('button', { name: /^Switch to the/ }),
      ).not.toBeInTheDocument();
    });

    it('offers no switch to a subject teacher, or after a follow-up', () => {
      const { unmount } = render(
        <LessonReader
          slug='tides-abc'
          subject='How do tides work?'
          teacher='science'
          teachers={BUILT_IN_TEACHERS}
          history={[lessonTurn]}
        />,
      );
      expect(
        screen.queryByRole('button', { name: /^Switch to the/ }),
      ).not.toBeInTheDocument();
      expect(
        screen.getByText(/Your teacher is fixed for this session\./),
      ).toBeInTheDocument();
      unmount();

      render(
        <LessonReader
          slug='tides-abc'
          subject='How do tides work?'
          teacher='general'
          teachers={BUILT_IN_TEACHERS}
          history={[
            lessonTurn,
            {
              kind: 'ask',
              question: 'Why twice a day?',
              answer: 'Two bulges.',
              refused: false,
              fallback: false,
            },
          ]}
        />,
      );
      expect(
        screen.queryByRole('button', { name: /^Switch to the/ }),
      ).not.toBeInTheDocument();
    });

    function renderGeneralTides(): void {
      render(
        <LessonReader
          slug='tides-abc'
          subject='How do tides work?'
          teacher='general'
          teachers={BUILT_IN_TEACHERS}
          history={[lessonTurn]}
        />,
      );
    }

    it('sends no follow-up while a switch is in flight', async () => {
      // The PATCH never answers.
      global.fetch = jest.fn(
        () => new Promise<Response>(() => undefined),
      ) as unknown as typeof fetch;
      renderGeneralTides();
      await userEvent.click(
        screen.getByRole('button', { name: 'Switch to the Science teacher' }),
      );
      expect(screen.getByRole('button', { name: 'Switching…' })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
      expect(
        screen.queryByRole('button', { name: 'Quiz me' }),
      ).not.toBeInTheDocument();

      await userEvent.type(
        screen.getByLabelText('Ask a follow-up question'),
        'Why twice a day?{Enter}',
      );
      expect(mockedRequestAi).not.toHaveBeenCalled();
    });

    function refuseSwitch(code: string): void {
      // jsdom has no Response: a plain object with the parts the page reads.
      global.fetch = jest.fn(() =>
        Promise.resolve({
          ok: false,
          status: 409,
          json: () => Promise.resolve({ code }),
        }),
      ) as unknown as typeof fetch;
    }

    it('keeps the lesson when no new lesson can be written today', async () => {
      refuseSwitch('switch_unavailable');
      renderGeneralTides();
      await userEvent.click(
        screen.getByRole('button', { name: 'Switch to the Science teacher' }),
      );
      expect(await screen.findByRole('status')).toHaveTextContent(
        'The AI cannot write a new lesson right now, so your lesson stays.',
      );
      expect(
        screen.getByText('A volcano is a mountain.', { exact: false }),
      ).toBeInTheDocument();
      expect(mockedRequestAi).not.toHaveBeenCalled();
    });

    it('shows a plain error, and keeps the questions, for any other refusal', async () => {
      refuseSwitch('teacher_not_suggested');
      renderGeneralTides();
      await userEvent.click(
        screen.getByRole('button', { name: 'Switch to the Science teacher' }),
      );
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Could not switch the teacher. Reload the page and try again.',
      );
      expect(
        screen.queryByText(/changed in another tab/),
      ).not.toBeInTheDocument();
      expect(
        screen.getByLabelText('Ask a follow-up question'),
      ).toBeInTheDocument();
    });

    it('drops an answer the server did not keep because another tab switched', async () => {
      respondWith([
        { type: 'text', text: 'Two bulges.' },
        {
          type: 'done',
          outcome: { ...outcome, text: 'Two bulges.' },
          teacherChanged: true,
        },
      ]);
      renderGeneralTides();
      await userEvent.type(
        screen.getByLabelText('Ask a follow-up question'),
        'Why twice a day?{Enter}',
      );
      const note = await screen.findByRole('status');
      expect(note).toHaveTextContent(
        'This session changed in another tab or window',
      );
      expect(
        within(note).getByRole('button', { name: 'Reload the page' }),
      ).toBeInTheDocument();
      // The answer is not shown as a saved turn, and no more questions.
      expect(screen.queryByText('Two bulges.')).not.toBeInTheDocument();
      expect(
        screen.queryByLabelText('Ask a follow-up question'),
      ).not.toBeInTheDocument();
    });

    it('asks for a reload when a question finds the teacher changed in another tab', async () => {
      respondWith([
        {
          type: 'error',
          message: 'This session changed in another tab or window.',
          code: 'teacher_changed',
        },
      ]);
      renderGeneralTides();
      await userEvent.type(
        screen.getByLabelText('Ask a follow-up question'),
        'Why twice a day?{Enter}',
      );
      const note = await screen.findByRole('status');
      expect(note).toHaveTextContent(
        'This session changed in another tab or window',
      );
      expect(
        within(note).getByRole('button', { name: 'Reload the page' }),
      ).toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: /^Switch to the/ }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByLabelText('Ask a follow-up question'),
      ).not.toBeInTheDocument();
    });

    it('asks for a reload, and offers no switch or question, after another tab switched', async () => {
      refuseSwitch('teacher_locked');
      renderGeneralTides();
      await userEvent.click(
        screen.getByRole('button', { name: 'Switch to the Science teacher' }),
      );
      const note = await screen.findByRole('status');
      expect(note).toHaveTextContent(
        'This session changed in another tab or window',
      );
      expect(
        within(note).getByRole('button', { name: 'Reload the page' }),
      ).toBeInTheDocument();
      // The page is out of date: the server removed this lesson.
      expect(
        screen.queryByRole('button', { name: /^Switch to the/ }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByLabelText('Ask a follow-up question'),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Quiz me' }),
      ).not.toBeInTheDocument();
      expect(mockedRequestAi).not.toHaveBeenCalled();
    });

    it('keeps the lesson and lets the learner try again when the switch fails', async () => {
      global.fetch = jest
        .fn()
        .mockRejectedValue(new Error('offline')) as unknown as typeof fetch;
      renderGeneralTides();
      await userEvent.click(
        screen.getByRole('button', { name: 'Switch to the Science teacher' }),
      );
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Could not switch the teacher. Try again.',
      );
      expect(
        screen.getByText('A volcano is a mountain.', { exact: false }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Switch to the Science teacher' }),
      ).toBeEnabled();
      expect(mockedRequestAi).not.toHaveBeenCalled();
    });

    it('points General AI to the switch when asked for another teacher', async () => {
      renderGeneralTides();
      await userEvent.type(
        screen.getByLabelText('Ask a follow-up question'),
        'Can you switch to the science teacher?{Enter}',
      );
      expect(mockedRequestAi).not.toHaveBeenCalled();
      expect(screen.getByRole('status')).toHaveTextContent(
        'You can switch once, before your first question.',
      );
      expect(
        screen.getByRole('button', { name: 'Switch to the Science teacher' }),
      ).toBeInTheDocument();
    });

    it('offers General AI no switch when no teacher fits the subject', () => {
      render(
        <LessonReader
          slug='dns-abc'
          subject='How does DNS work?'
          teacher='general'
          teachers={BUILT_IN_TEACHERS}
          history={[lessonTurn]}
        />,
      );
      expect(
        screen.queryByRole('button', { name: /^Switch to the/ }),
      ).not.toBeInTheDocument();
      expect(screen.queryByText(/teacher fits this subject/)).toBeNull();
    });

    it('answers a request for another teacher itself, with no AI request', async () => {
      render(
        <LessonReader
          slug='tides-abc'
          subject='How do tides work?'
          teacher='science'
          teachers={BUILT_IN_TEACHERS}
          history={[lessonTurn]}
        />,
      );
      await userEvent.type(
        screen.getByLabelText('Ask a follow-up question'),
        'Can you switch to the history teacher?{Enter}',
      );
      expect(mockedRequestAi).not.toHaveBeenCalled();
      expect(screen.getByRole('status')).toHaveTextContent(
        'Your teacher stays the same for this whole session',
      );
      expect(
        screen.getByRole('link', { name: 'Start a new session' }),
      ).toHaveAttribute('href', '/learn');
    });

    it('shows the other-subject reply with a link to a new session', () => {
      render(
        <LessonReader
          slug='tides-abc'
          subject='How do tides work?'
          teacher='science'
          teachers={BUILT_IN_TEACHERS}
          history={[
            lessonTurn,
            {
              kind: 'ask',
              question: 'Why did Rome fall?',
              answer: OTHER_SUBJECT_REPLY,
              refused: false,
              fallback: false,
            },
          ]}
        />,
      );
      // The link is in the answer itself, not only in the lock note above.
      const answer = screen.getByText(
        /That question is about a different subject\./,
      );
      expect(
        within(answer).getByRole('link', { name: 'Start a new session' }),
      ).toHaveAttribute('href', '/learn');
    });
  });
});
