import { Suspense, use, useState } from 'react';
import type { ReactNode } from 'react';

import { randomUUID } from 'node:crypto';

import {
  act,
  createEvent,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { BUILT_IN_TEACHERS } from '@/lib/ai/built-in-teachers';

import { StartLessonForm } from './start-lesson-form';
import { SUGGEST_DEBOUNCE_MS } from './teacher-suggestion';

import type { MyTeacherRequest } from './request-teacher';

const push = jest.fn();
const refresh = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push, refresh }),
}));

const fetchMock = jest.fn();

function reply(status: number, body: unknown): Promise<Response> {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  } as Response);
}

/** The calls that start a lesson, apart from teacher suggestions. */
function sessionCalls(): [string, RequestInit][] {
  return (fetchMock.mock.calls as [string, RequestInit][]).filter(
    ([url]) => url === '/api/sessions',
  );
}

beforeEach(() => {
  push.mockReset();
  refresh.mockReset();
  fetchMock.mockReset();
  window.localStorage.clear();
  global.fetch = fetchMock;
});

describe('StartLessonForm', () => {
  it('shows the six teachers and keeps General AI selected while typing', async () => {
    render(<StartLessonForm teachers={BUILT_IN_TEACHERS} />);
    const group = screen.getByRole('group', { name: 'Choose a teacher' });
    expect(group).toHaveAccessibleDescription('General AI answers by default.');
    expect(
      screen.getAllByRole('radio').map((radio) => radio.getAttribute('value')),
    ).toEqual(['general', 'math', 'science', 'reading', 'writing', 'language']);
    const general = screen.getByRole('radio', { name: 'General AI' });
    expect(general).toBeChecked();
    await userEvent.type(
      screen.getByLabelText('What would you like to learn?'),
      'The Civil War',
    );
    expect(general).toBeChecked();
  });

  it('lets the learner change the teacher with the keyboard', async () => {
    render(<StartLessonForm teachers={BUILT_IN_TEACHERS} />);
    await userEvent.tab();
    expect(screen.getByRole('radio', { name: 'General AI' })).toHaveFocus();
    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByRole('radio', { name: 'Math' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'General AI' })).not.toBeChecked();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  // Every lesson reads the same way, in small words.
  it('has no level to pick', () => {
    render(<StartLessonForm teachers={BUILT_IN_TEACHERS} />);
    expect(screen.queryByText('Level')).not.toBeInTheDocument();
    for (const name of ['Kid', 'Teen', 'Adult']) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    }
  });

  it('keeps the Start lesson button in the box of the subject, next after it for the keyboard', async () => {
    render(<StartLessonForm teachers={BUILT_IN_TEACHERS} />);
    const field = screen.getByLabelText('What would you like to learn?');
    const button = screen.getByRole('button', { name: 'Start lesson' });
    expect(field.parentElement).toContainElement(button);
    field.focus();
    await userEvent.tab();
    expect(button).toHaveFocus();
  });

  it('sends the subject and the teacher, then opens the lesson', async () => {
    fetchMock.mockReturnValue(reply(201, { slug: 'volcanoes-abc123' }));
    render(<StartLessonForm teachers={BUILT_IN_TEACHERS} />);

    await userEvent.type(
      screen.getByLabelText('What would you like to learn?'),
      'Volcanoes',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Start lesson' }));

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/sessions',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          type: 'lesson',
          subject: 'Volcanoes',
          teacher: 'general',
        }),
      }),
    );
    expect(push).toHaveBeenCalledWith('/learn/volcanoes-abc123');
  });

  it('shows the server error and stays on the page', async () => {
    fetchMock.mockReturnValue(
      reply(429, { error: 'Too many new sessions. Try again in a minute.' }),
    );
    render(<StartLessonForm teachers={BUILT_IN_TEACHERS} />);

    await userEvent.type(
      screen.getByLabelText('What would you like to learn?'),
      'Tides',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Start lesson' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Too many new sessions. Try again in a minute.',
    );
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Start lesson' })).toBeEnabled();
  });

  it('says so when the request fails', async () => {
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    render(<StartLessonForm teachers={BUILT_IN_TEACHERS} />);

    await userEvent.type(
      screen.getByLabelText('What would you like to learn?'),
      'Tides',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Start lesson' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The request failed. Check your connection and try again.',
    );
  });

  it('limits the subject length', () => {
    render(<StartLessonForm teachers={BUILT_IN_TEACHERS} />);
    expect(
      screen.getByLabelText('What would you like to learn?'),
    ).toHaveAttribute('maxLength', '1000');
  });

  it('fills the subject from a topic chip', async () => {
    render(<StartLessonForm teachers={BUILT_IN_TEACHERS} />);
    await userEvent.click(screen.getByRole('button', { name: 'Rainbows' }));
    expect(screen.getByLabelText('What would you like to learn?')).toHaveValue(
      'How do rainbows form?',
    );
  });

  it('keeps the selected teacher when the topic changes and sends it with the lesson', async () => {
    fetchMock.mockReturnValue(reply(201, { slug: 'rainbows-abc' }));
    render(<StartLessonForm teachers={BUILT_IN_TEACHERS} />);
    const teacher = screen.getByRole('radio', { name: 'Language' });
    await userEvent.click(screen.getByRole('button', { name: 'Fractions' }));
    await userEvent.click(teacher);
    await userEvent.click(screen.getByRole('button', { name: 'French verbs' }));
    expect(teacher).toBeChecked();
    await userEvent.click(screen.getByRole('button', { name: 'Start lesson' }));
    // Only the lesson call: a slow run may also send a teacher suggestion.
    const [lesson] = sessionCalls();
    expect(JSON.parse(lesson?.[1].body as string)).toMatchObject({
      teacher: 'language',
      subject: 'How do French verbs change?',
    });
  });

  it('shows the topic chips of the teacher picked', async () => {
    render(<StartLessonForm teachers={BUILT_IN_TEACHERS} />);
    const chips = (): string[] =>
      Array.from(
        screen
          .getByText('Try a topic')
          .nextElementSibling?.querySelectorAll('button') ?? [],
      ).map((chip) => chip.textContent ?? '');
    expect(chips()).toEqual(['Rainbows', 'Fractions', 'Photosynthesis']);

    await userEvent.click(screen.getByRole('radio', { name: 'Writing' }));
    expect(chips()).toEqual(['Essays', 'Parts of speech', 'Commas']);
    // A subject already typed stays when the teacher changes.
    await userEvent.type(
      screen.getByLabelText('What would you like to learn?'),
      'Haiku',
    );
    await userEvent.click(screen.getByRole('radio', { name: 'Science' }));
    expect(chips()).toEqual(['Photosynthesis', 'Gravity', 'Rainbows']);
    expect(screen.getByLabelText('What would you like to learn?')).toHaveValue(
      'Haiku',
    );
  });

  it('suggests a teacher for the subject typed, and changes nothing until asked', async () => {
    render(<StartLessonForm teachers={BUILT_IN_TEACHERS} />);
    const general = screen.getByRole('radio', { name: 'General AI' });
    await userEvent.type(
      screen.getByLabelText('What would you like to learn?'),
      'How do I say hello in Spanish?',
    );
    expect(general).toBeChecked();
    await userEvent.click(
      screen.getByRole('button', { name: 'Use the Language teacher' }),
    );
    expect(screen.getByRole('radio', { name: 'Language' })).toBeChecked();
    // A subject teacher is picked: no more suggestion.
    expect(
      screen.queryByRole('button', { name: /^Use the/ }),
    ).not.toBeInTheDocument();
  });

  describe('the suggestion from the server (Jev)', () => {
    const SUGGEST = '/api/teacher-suggestion';

    /**
     * Answers the suggestion calls with `teacher`, or with `status`. `ai`:
     * the AI chose (true), or the keyword rules did (false).
     */
    function serverSays(teacher: string, status = 200, ai = true): void {
      fetchMock.mockImplementation((url: string) =>
        url === SUGGEST ? reply(status, { teacher, ai }) : reply(500, {}),
      );
    }

    function suggestCalls(): unknown[] {
      return fetchMock.mock.calls
        .filter(([url]) => url === SUGGEST)
        .map(([, init]) => JSON.parse((init as RequestInit).body as string));
    }

    async function wait(ms: number): Promise<void> {
      await act(async () => {
        jest.advanceTimersByTime(ms);
        await Promise.resolve();
      });
    }

    beforeEach(() => {
      jest.useFakeTimers();
    });
    afterEach(() => {
      jest.useRealTimers();
    });

    function setup(): ReturnType<typeof userEvent.setup> {
      return userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    }

    it('asks once the learner stops typing, and its teacher wins', async () => {
      serverSays('reading');
      const user = setup();
      render(<StartLessonForm teachers={BUILT_IN_TEACHERS} />);
      await user.type(
        screen.getByLabelText('What would you like to learn?'),
        'Why do leaves fall?',
      );
      // No call while the learner types, and none before the wait ends.
      expect(suggestCalls()).toEqual([]);
      await wait(SUGGEST_DEBOUNCE_MS - 1);
      expect(suggestCalls()).toEqual([]);
      await wait(1);
      expect(suggestCalls()).toEqual([{ subject: 'Why do leaves fall?' }]);
      expect(
        await screen.findByRole('button', { name: 'Use the Reading teacher' }),
      ).toBeInTheDocument();
      expect(screen.getByRole('radio', { name: 'General AI' })).toBeChecked();
    });

    it('sends only the start of a very long subject', async () => {
      serverSays('general');
      render(
        <StartLessonForm
          teachers={BUILT_IN_TEACHERS}
          maxSubjectChars={500_000}
        />,
      );
      fireEvent.change(screen.getByLabelText('What would you like to learn?'), {
        target: { value: 'x'.repeat(500_000) },
      });
      await wait(SUGGEST_DEBOUNCE_MS);
      expect(suggestCalls()).toEqual([{ subject: 'x'.repeat(1000) }]);
    });

    it('asks nothing new, and keeps the answer, when only a space is added', async () => {
      serverSays('reading');
      const user = setup();
      render(<StartLessonForm teachers={BUILT_IN_TEACHERS} />);
      const field = screen.getByLabelText('What would you like to learn?');
      await user.type(field, 'Why do leaves fall?');
      await wait(SUGGEST_DEBOUNCE_MS);
      expect(suggestCalls()).toHaveLength(1);
      await user.type(field, ' ');
      await wait(SUGGEST_DEBOUNCE_MS);
      expect(suggestCalls()).toHaveLength(1);
      expect(
        screen.getByRole('button', { name: 'Use the Reading teacher' }),
      ).toBeInTheDocument();
      // A real change is asked again.
      await user.type(field, 'And why in autumn?');
      await wait(SUGGEST_DEBOUNCE_MS);
      expect(suggestCalls()).toHaveLength(2);
    });

    it('asks nothing new for text past the part the server reads', async () => {
      serverSays('general');
      render(
        <StartLessonForm
          teachers={BUILT_IN_TEACHERS}
          maxSubjectChars={500_000}
        />,
      );
      const field = screen.getByLabelText('What would you like to learn?');
      fireEvent.change(field, { target: { value: 'x'.repeat(1000) } });
      await wait(SUGGEST_DEBOUNCE_MS);
      fireEvent.change(field, { target: { value: 'x'.repeat(1200) } });
      await wait(SUGGEST_DEBOUNCE_MS);
      expect(suggestCalls()).toHaveLength(1);
    });

    it("marks only the AI's suggestion with the AI badge", async () => {
      serverSays('language');
      const user = setup();
      render(<StartLessonForm teachers={BUILT_IN_TEACHERS} />);
      await user.type(
        screen.getByLabelText('What would you like to learn?'),
        'How do I say hello in Spanish?',
      );
      // The keywords' suggestion, at once: no badge.
      expect(
        screen.getByRole('button', { name: 'Use the Language teacher' }),
      ).toBeInTheDocument();
      expect(screen.queryByText('AI suggestion')).not.toBeInTheDocument();
      const before = screen.getByText(/teacher fits this subject/).closest('p');
      await wait(SUGGEST_DEBOUNCE_MS);
      const badge = await screen.findByText('AI suggestion');
      // The same teacher, in a new line: the live region reads it whole,
      // with the teacher's name, and not the badge alone.
      const line = badge.closest('p');
      expect(line).not.toBe(before);
      expect(line).toHaveTextContent(
        'AI suggestionThe Language teacher fits this subject.',
      );
    });

    it('adds the AI badge under keyboard focus only once focus leaves', async () => {
      serverSays('language');
      const user = setup();
      render(<StartLessonForm teachers={BUILT_IN_TEACHERS} />);
      await user.type(
        screen.getByLabelText('What would you like to learn?'),
        'How do I say hello in Spanish?',
      );
      const button = screen.getByRole('button', {
        name: 'Use the Language teacher',
      });
      act(() => {
        button.focus();
      });
      await wait(SUGGEST_DEBOUNCE_MS);
      await waitFor(() => {
        expect(suggestCalls()).toHaveLength(1);
      });
      await act(async () => {
        await Promise.resolve();
      });
      // Nothing moves under the learner's focus: no badge, same button.
      expect(button).toHaveFocus();
      expect(screen.queryByText('AI suggestion')).not.toBeInTheDocument();
      await user.tab();
      expect(await screen.findByText('AI suggestion')).toBeInTheDocument();
    });

    it('shows no AI badge when the keyword rules chose on the server', async () => {
      serverSays('language', 200, false);
      const user = setup();
      render(<StartLessonForm teachers={BUILT_IN_TEACHERS} />);
      await user.type(
        screen.getByLabelText('What would you like to learn?'),
        'How do I say hello in Spanish?',
      );
      await wait(SUGGEST_DEBOUNCE_MS);
      await waitFor(() => {
        expect(suggestCalls()).toHaveLength(1);
      });
      await act(async () => {
        await Promise.resolve();
      });
      expect(
        screen.getByRole('button', { name: 'Use the Language teacher' }),
      ).toBeInTheDocument();
      expect(screen.queryByText('AI suggestion')).not.toBeInTheDocument();
    });

    it('takes away the keyword suggestion when the server finds no teacher', async () => {
      serverSays('general');
      const user = setup();
      render(<StartLessonForm teachers={BUILT_IN_TEACHERS} />);
      await user.type(
        screen.getByLabelText('What would you like to learn?'),
        'How do I say hello in Spanish?',
      );
      // The keywords answer at once.
      expect(
        screen.getByRole('button', { name: 'Use the Language teacher' }),
      ).toBeInTheDocument();
      await wait(SUGGEST_DEBOUNCE_MS);
      await waitFor(() => {
        expect(
          screen.queryByRole('button', { name: /^Use the/ }),
        ).not.toBeInTheDocument();
      });
    });

    it('suggests the teacher of the subject when another subject teacher is picked', async () => {
      serverSays('language');
      const user = setup();
      render(<StartLessonForm teachers={BUILT_IN_TEACHERS} />);
      await user.click(screen.getByRole('radio', { name: 'Math' }));
      await user.type(
        screen.getByLabelText('What would you like to learn?'),
        'How do I say hello in Spanish?',
      );
      await wait(SUGGEST_DEBOUNCE_MS);
      await user.click(
        await screen.findByRole('button', { name: 'Use the Language teacher' }),
      );
      expect(screen.getByRole('radio', { name: 'Language' })).toBeChecked();
    });

    it('suggests nothing when the subject fits the teacher picked', async () => {
      serverSays('math');
      const user = setup();
      render(<StartLessonForm teachers={BUILT_IN_TEACHERS} />);
      await user.click(screen.getByRole('radio', { name: 'Math' }));
      await user.type(
        screen.getByLabelText('What would you like to learn?'),
        'How do I add fractions?',
      );
      await wait(SUGGEST_DEBOUNCE_MS);
      await waitFor(() => {
        expect(suggestCalls()).toHaveLength(1);
      });
      expect(
        screen.queryByRole('button', { name: /^Use the/ }),
      ).not.toBeInTheDocument();
    });

    it('keeps the keyword suggestion when the server fails', async () => {
      serverSays('general', 503);
      const user = setup();
      render(<StartLessonForm teachers={BUILT_IN_TEACHERS} />);
      await user.type(
        screen.getByLabelText('What would you like to learn?'),
        'How do I say hello in Spanish?',
      );
      await wait(SUGGEST_DEBOUNCE_MS);
      await waitFor(() => {
        expect(suggestCalls()).toHaveLength(1);
      });
      expect(
        screen.getByRole('button', { name: 'Use the Language teacher' }),
      ).toBeInTheDocument();
    });

    it('keeps the button, and its teacher, under keyboard focus when the answer comes late', async () => {
      serverSays('general');
      const user = setup();
      render(<StartLessonForm teachers={BUILT_IN_TEACHERS} />);
      await user.type(
        screen.getByLabelText('What would you like to learn?'),
        'How do I say hello in Spanish?',
      );
      const button = screen.getByRole('button', {
        name: 'Use the Language teacher',
      });
      act(() => {
        button.focus();
      });
      await wait(SUGGEST_DEBOUNCE_MS);
      await waitFor(() => {
        expect(suggestCalls()).toHaveLength(1);
      });
      // The server found no teacher, but the focused button stays as it was.
      expect(button).toHaveFocus();
      expect(button).toHaveAccessibleName('Use the Language teacher');
      // Once focus leaves, the server's answer applies.
      await user.tab();
      expect(
        screen.queryByRole('button', { name: /^Use the/ }),
      ).not.toBeInTheDocument();
    });

    it('ignores a teacher the page does not have', async () => {
      serverSays('ghost');
      const user = setup();
      render(<StartLessonForm teachers={BUILT_IN_TEACHERS} />);
      await user.type(
        screen.getByLabelText('What would you like to learn?'),
        'How do I say hello in Spanish?',
      );
      await wait(SUGGEST_DEBOUNCE_MS);
      await waitFor(() => {
        expect(suggestCalls()).toHaveLength(1);
      });
      expect(
        screen.getByRole('button', { name: 'Use the Language teacher' }),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: /ghost/ }),
      ).not.toBeInTheDocument();
    });

    it('asks nothing for a subject under 2 characters', async () => {
      serverSays('math');
      const user = setup();
      render(<StartLessonForm teachers={BUILT_IN_TEACHERS} />);
      await user.type(
        screen.getByLabelText('What would you like to learn?'),
        ' a ',
      );
      await wait(SUGGEST_DEBOUNCE_MS * 2);
      expect(suggestCalls()).toEqual([]);
    });

    it('uses no answer for a subject the learner has since changed', async () => {
      let answerFirst: (response: Response) => void = () => {};
      fetchMock.mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            answerFirst = resolve;
          }),
      );
      const user = setup();
      render(<StartLessonForm teachers={BUILT_IN_TEACHERS} />);
      const field = screen.getByLabelText('What would you like to learn?');
      await user.type(field, 'Why do leaves fall?');
      await wait(SUGGEST_DEBOUNCE_MS);
      expect(suggestCalls()).toHaveLength(1);
      // The learner types on; then the old answer arrives.
      serverSays('general');
      await user.type(field, ' in Spanish');
      await act(async () => {
        answerFirst(await reply(200, { teacher: 'reading' }));
      });
      expect(
        screen.queryByRole('button', { name: 'Use the Reading teacher' }),
      ).not.toBeInTheDocument();
    });
  });

  it('keeps keyboard focus, and says which teacher is picked, after a suggestion is used', async () => {
    render(<StartLessonForm teachers={BUILT_IN_TEACHERS} />);
    const field = screen.getByLabelText('What would you like to learn?');
    await userEvent.type(field, 'what is the iron sign in the periodic table');
    act(() => {
      screen.getByRole('button', { name: 'Use the Science teacher' }).focus();
    });
    await userEvent.keyboard('{Enter}');
    expect(screen.getByRole('radio', { name: 'Science' })).toBeChecked();
    expect(field).toHaveFocus();
    expect(
      screen.getByText('The Science teacher is picked.'),
    ).toBeInTheDocument();
  });

  it('describes each teacher, and says when the teacher is fixed', () => {
    render(<StartLessonForm teachers={BUILT_IN_TEACHERS} />);
    expect(
      screen.getByRole('radio', { name: 'Math' }),
    ).toHaveAccessibleDescription(
      'Numbers, fractions, algebra, geometry, calculus, and statistics',
    );
    expect(
      screen.getByText(
        'A subject teacher stays the same for the whole session. General AI can switch once, after the lesson.',
      ),
    ).toBeInTheDocument();
  });

  describe('the info button on a teacher card', () => {
    const MATH =
      'Numbers, fractions, algebra, geometry, calculus, and statistics';
    const infoButton = (name: string): HTMLElement =>
      screen.getByRole('button', { name: `What the ${name} teacher covers` });
    // The box of one teacher: always in the page, and empty while closed.
    const box = (teacher: string): HTMLElement => {
      const found = document.getElementById(`teacher-info-${teacher}`);
      if (!found) {
        throw new Error(`no info box for ${teacher}`);
      }
      return found;
    };

    // A finger, as on a phone or a tablet: it presses, and cannot point.
    const tap = async (target: Element): Promise<void> => {
      await userEvent.pointer({ keys: '[TouchA]', target });
    };

    it('gives every teacher one, closed at the start', () => {
      render(<StartLessonForm teachers={BUILT_IN_TEACHERS} />);
      for (const name of [
        'General AI',
        'Math',
        'Science',
        'Reading',
        'Writing',
        'Language',
      ]) {
        expect(infoButton(name)).toHaveAttribute('aria-expanded', 'false');
      }
      expect(box('math')).toBeEmptyDOMElement();
    });

    it('shows what the teacher covers on a press, and does not pick the teacher', async () => {
      render(<StartLessonForm teachers={BUILT_IN_TEACHERS} />);
      await tap(infoButton('Math'));
      expect(infoButton('Math')).toHaveAttribute('aria-expanded', 'true');
      expect(infoButton('Math')).toHaveAttribute(
        'aria-controls',
        'teacher-info-math',
      );
      // A status region: a screen reader says the text when it appears.
      expect(box('math')).toHaveAttribute('role', 'status');
      expect(box('math')).toHaveTextContent(`Math${MATH}`);
      expect(screen.getByRole('radio', { name: 'General AI' })).toBeChecked();
      expect(screen.getByRole('radio', { name: 'Math' })).not.toBeChecked();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('closes on a second press, on Escape, and on a press elsewhere', async () => {
      render(<StartLessonForm teachers={BUILT_IN_TEACHERS} />);
      await tap(infoButton('Math'));
      await tap(infoButton('Math'));
      expect(box('math')).toBeEmptyDOMElement();
      expect(infoButton('Math')).toHaveAttribute('aria-expanded', 'false');

      await tap(infoButton('Math'));
      await userEvent.keyboard('{Escape}');
      expect(box('math')).toBeEmptyDOMElement();
      // Escape leaves the keyboard on the button.
      expect(infoButton('Math')).toHaveFocus();

      await tap(infoButton('Math'));
      // A press on the open box keeps it: the text can be selected.
      await userEvent.click(screen.getByText(MATH, { selector: 'p' }));
      expect(box('math')).not.toBeEmptyDOMElement();
      await userEvent.click(
        screen.getByLabelText('What would you like to learn?'),
      );
      expect(box('math')).toBeEmptyDOMElement();
    });

    it('shows one box at a time, and closes it when a teacher is picked', async () => {
      render(<StartLessonForm teachers={BUILT_IN_TEACHERS} />);
      await tap(infoButton('Math'));
      await tap(infoButton('Language'));
      expect(box('math')).toBeEmptyDOMElement();
      expect(box('language')).toHaveTextContent(
        'Learn English, Spanish, French, or another language',
      );

      await userEvent.click(screen.getByRole('radio', { name: 'Science' }));
      expect(box('language')).toBeEmptyDOMElement();
      expect(screen.getByRole('radio', { name: 'Science' })).toBeChecked();
    });

    it('opens and closes with the keyboard', async () => {
      render(<StartLessonForm teachers={BUILT_IN_TEACHERS} />);
      infoButton('Reading').focus();
      await userEvent.keyboard('{Enter}');
      expect(box('reading')).toHaveTextContent(
        'Understand a story, a poem, an article, or a textbook page',
      );
      await userEvent.keyboard('{Enter}');
      expect(box('reading')).toBeEmptyDOMElement();
    });

    it('closes when the page scrolls, or a box in it scrolls', async () => {
      render(<StartLessonForm teachers={BUILT_IN_TEACHERS} />);
      await tap(infoButton('Math'));
      fireEvent.scroll(window);
      expect(box('math')).toBeEmptyDOMElement();
      expect(infoButton('Math')).toHaveAttribute('aria-expanded', 'false');

      // A scroll does not bubble: one inside the page must close it too.
      await tap(infoButton('Math'));
      expect(box('math')).not.toBeEmptyDOMElement();
      fireEvent.scroll(document.body);
      expect(box('math')).toBeEmptyDOMElement();
    });

    describe('with a mouse', () => {
      // Longer than the moment a box stays after the mouse leaves.
      const pause = (): Promise<void> =>
        act(
          () =>
            new Promise<void>((resolve) => {
              setTimeout(resolve, 400);
            }),
        );

      it('opens when the mouse points at the button, with no click', async () => {
        render(<StartLessonForm teachers={BUILT_IN_TEACHERS} />);
        await userEvent.hover(infoButton('Math'));
        expect(box('math')).toHaveTextContent(`Math${MATH}`);
        expect(infoButton('Math')).toHaveAttribute('aria-expanded', 'true');
        expect(screen.getByRole('radio', { name: 'Math' })).not.toBeChecked();
      });

      it('closes soon after the mouse leaves the button', async () => {
        render(<StartLessonForm teachers={BUILT_IN_TEACHERS} />);
        await userEvent.hover(infoButton('Math'));
        await userEvent.unhover(infoButton('Math'));
        await waitFor(() => expect(box('math')).toBeEmptyDOMElement());
      });

      it('stays open while the mouse is on the box, and closes when it leaves', async () => {
        render(<StartLessonForm teachers={BUILT_IN_TEACHERS} />);
        await userEvent.hover(infoButton('Math'));
        await userEvent.unhover(infoButton('Math'));
        const text = screen.getByText(MATH, { selector: 'p' });
        await userEvent.hover(text);
        await pause();
        expect(box('math')).toHaveTextContent(MATH);
        await userEvent.unhover(text);
        await waitFor(() => expect(box('math')).toBeEmptyDOMElement());
      });

      it('moves to the teacher the mouse points at next', async () => {
        render(<StartLessonForm teachers={BUILT_IN_TEACHERS} />);
        await userEvent.hover(infoButton('Math'));
        await userEvent.unhover(infoButton('Math'));
        await userEvent.hover(infoButton('Science'));
        await pause();
        expect(box('math')).toBeEmptyDOMElement();
        expect(box('science')).toHaveTextContent('Science');
      });

      it('keeps the box on a click, since pointing already opened it', async () => {
        render(<StartLessonForm teachers={BUILT_IN_TEACHERS} />);
        await userEvent.click(infoButton('Math'));
        expect(box('math')).toHaveTextContent(MATH);
        await userEvent.click(infoButton('Math'));
        expect(box('math')).toHaveTextContent(MATH);
        expect(screen.getByRole('radio', { name: 'General AI' })).toBeChecked();
      });

      // A screen reader can send its click as a mouse press with no
      // pointing first. That click must open and close the box.
      it('opens and closes on a mouse click that did not point first', () => {
        render(<StartLessonForm teachers={BUILT_IN_TEACHERS} />);
        const click = (): void => {
          // jsdom has no PointerEvent, so the pointer type is set by hand.
          const press = createEvent.pointerDown(infoButton('Math'));
          Object.defineProperty(press, 'pointerType', { value: 'mouse' });
          fireEvent(infoButton('Math'), press);
          fireEvent.click(infoButton('Math'));
        };
        click();
        expect(box('math')).toHaveTextContent(MATH);
        click();
        expect(box('math')).toBeEmptyDOMElement();
      });

      it('closes on a scroll, and on Escape', async () => {
        render(<StartLessonForm teachers={BUILT_IN_TEACHERS} />);
        await userEvent.hover(infoButton('Math'));
        fireEvent.scroll(window);
        expect(box('math')).toBeEmptyDOMElement();

        await userEvent.unhover(infoButton('Math'));
        await userEvent.hover(infoButton('Math'));
        expect(box('math')).not.toBeEmptyDOMElement();
        await userEvent.keyboard('{Escape}');
        expect(box('math')).toBeEmptyDOMElement();
      });
    });
  });

  it('starts the lesson with Enter', async () => {
    fetchMock.mockReturnValue(reply(201, { slug: 'tides-abc' }));
    render(<StartLessonForm teachers={BUILT_IN_TEACHERS} />);
    await userEvent.type(
      screen.getByLabelText('What would you like to learn?'),
      'Tides{Enter}',
    );
    expect(push).toHaveBeenCalledWith('/learn/tides-abc');
  });
});

describe('StartLessonForm while starting', () => {
  it('starts one lesson when Enter is pressed again during Starting…', async () => {
    // The first request never finishes.
    fetchMock.mockReturnValue(new Promise(() => undefined));
    render(<StartLessonForm teachers={BUILT_IN_TEACHERS} />);
    const box = screen.getByLabelText('What would you like to learn?');
    await userEvent.type(box, 'Volcanoes{Enter}');
    expect(
      screen.getByRole('button', { name: 'Starting…' }),
    ).toBeInTheDocument();
    await userEvent.type(box, '{Enter}');
    expect(sessionCalls()).toHaveLength(1);
  });
});

describe('Request a teacher', () => {
  it('shows no AI badge when the answer names no teacher to use', async () => {
    fetchMock.mockReturnValue(
      reply(201, { status: 'building', message: 'We are making it.' }),
    );
    render(<StartLessonForm teachers={BUILT_IN_TEACHERS} />);
    await userEvent.click(
      screen.getByRole('button', { name: 'Request a teacher' }),
    );
    const dialog = screen.getByRole('dialog', { name: 'Request a teacher' });
    await userEvent.type(
      screen.getByLabelText('Teacher or subject'),
      'Pottery',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Send request' }));
    expect(
      await within(dialog).findByText('We are making it.'),
    ).toBeInTheDocument();
    expect(within(dialog).queryByText('AI suggestion')).not.toBeInTheDocument();
  });

  it('shows no AI badge in demo mode, where the demo review chose', async () => {
    fetchMock.mockReturnValue(
      reply(201, {
        status: 'redirected',
        message: 'We have reviewed your request.',
        teacher: { slug: 'math', name: 'Math' },
      }),
    );
    render(<StartLessonForm teachers={BUILT_IN_TEACHERS} demoMode />);
    await userEvent.click(
      screen.getByRole('button', { name: 'Request a teacher' }),
    );
    const dialog = screen.getByRole('dialog', { name: 'Request a teacher' });
    await userEvent.type(
      screen.getByLabelText('Teacher or subject'),
      'Algebra',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Send request' }));
    expect(
      await within(dialog).findByText('We have reviewed your request.'),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole('button', { name: 'Use the Math teacher' }),
    ).toBeInTheDocument();
    expect(within(dialog).queryByText('AI suggestion')).not.toBeInTheDocument();
  });

  it('asks for a subject, shows the answer, and picks a teacher that fits', async () => {
    fetchMock.mockReturnValue(
      reply(201, {
        status: 'redirected',
        message: 'We have reviewed your request.',
        teacher: { slug: 'math', name: 'Math' },
      }),
    );
    render(<StartLessonForm teachers={BUILT_IN_TEACHERS} />);
    await userEvent.click(
      screen.getByRole('button', { name: 'Request a teacher' }),
    );
    const dialog = screen.getByRole('dialog', { name: 'Request a teacher' });
    // The lesson form is not around the pop-up's own form.
    expect(dialog.closest('form')).toBeNull();
    expect(screen.getByLabelText('Teacher or subject')).toHaveFocus();
    await userEvent.type(
      screen.getByLabelText('Teacher or subject'),
      'Algebra',
    );
    await userEvent.type(
      screen.getByLabelText(/What do you want to learn/),
      'Solve for x',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Send request' }));
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/teacher-requests',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ type: 'Algebra', details: 'Solve for x' }),
      }),
    );
    expect(
      await within(dialog).findByText('We have reviewed your request.'),
    ).toHaveAttribute('role', 'status');
    // The AI review chose the teacher.
    expect(within(dialog).getByText('AI suggestion')).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', { name: 'Use the Math teacher' }),
    );
    expect(screen.getByRole('radio', { name: 'Math' })).toBeChecked();
    expect(
      screen.queryByRole('dialog', { name: 'Request a teacher' }),
    ).not.toBeInTheDocument();
    // Focus lands in the subject field, not back on 'Request a teacher'.
    expect(
      screen.getByLabelText('What would you like to learn?'),
    ).toHaveFocus();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("shows the server's refusal in the pop-up", async () => {
    fetchMock.mockReturnValue(
      reply(429, { error: 'You can ask for 3 teachers a day.' }),
    );
    render(<StartLessonForm teachers={BUILT_IN_TEACHERS} />);
    await userEvent.click(
      screen.getByRole('button', { name: 'Request a teacher' }),
    );
    await userEvent.type(screen.getByLabelText('Teacher or subject'), 'Music');
    await userEvent.click(screen.getByRole('button', { name: 'Send request' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'You can ask for 3 teachers a day.',
    );
  });

  it("lists the learner's requests, and picks a teacher that is ready", async () => {
    const teachers = [
      ...BUILT_IN_TEACHERS,
      {
        ...BUILT_IN_TEACHERS[0],
        slug: 'music',
        name: 'Music',
        focus: 'Notes and rhythm',
        icon: 'lesson' as const,
        tone: 'teal' as const,
        starters: [],
        keywords: ['piano'],
      },
    ];
    render(
      <StartLessonForm
        teachers={teachers}
        requests={[
          {
            id: 'r1',
            type: 'Music',
            status: 'live',
            teacherSlug: 'music',
            createdAt: 0,
          },
          {
            id: 'r2',
            type: 'Pottery',
            status: 'building',
            teacherSlug: null,
            createdAt: 0,
          },
          {
            id: 'r3',
            type: 'History',
            status: 'needs_approval',
            teacherSlug: null,
            createdAt: 0,
          },
        ]}
      />,
    );
    const list = screen.getByRole('region', { name: 'Your teacher requests' });
    expect(list).toHaveTextContent('Music:The Music teacher is ready.');
    expect(list).toHaveTextContent('Pottery:Your teacher is being made.');
    expect(list).toHaveTextContent('History:A person is reviewing it.');
    await userEvent.click(
      screen.getByRole('button', { name: 'Use the Music teacher' }),
    );
    expect(screen.getByRole('radio', { name: 'Music' })).toBeChecked();
    await userEvent.click(screen.getByRole('button', { name: 'Check again' }));
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('checks once at a time, and keeps focus on the button while it checks', async () => {
    const waitingFor: MyTeacherRequest[] = [
      {
        id: 'r1',
        type: 'Music',
        status: 'building',
        teacherSlug: null,
        createdAt: 0,
      },
    ];
    // As the router does: the refreshed page suspends until it has arrived.
    let arrive: (requests: MyTeacherRequest[]) => void = () => undefined;
    function Page(): ReactNode {
      const [next, setNext] = useState<Promise<MyTeacherRequest[]> | null>(
        null,
      );
      refresh.mockImplementation(() => {
        setNext(
          new Promise((resolve) => {
            arrive = resolve;
          }),
        );
      });
      return (
        <StartLessonForm
          teachers={BUILT_IN_TEACHERS}
          requests={next ? use(next) : waitingFor}
        />
      );
    }
    render(
      <Suspense>
        <Page />
      </Suspense>,
    );
    // An awaited act, which userEvent does not use: the page suspends in it.
    async function press(button: HTMLElement): Promise<void> {
      await act(async () => {
        button.focus();
        button.click();
        await Promise.resolve();
      });
    }
    await press(screen.getByRole('button', { name: 'Check again' }));
    const checking = screen.getByRole('button', { name: 'Checking…' });
    expect(checking).toHaveAttribute('aria-disabled', 'true');
    expect(checking).toHaveFocus();
    await press(checking);
    expect(refresh).toHaveBeenCalledTimes(1);

    // Still being made: the learner can check again.
    await act(async () => {
      arrive(waitingFor);
      await Promise.resolve();
    });
    await press(await screen.findByRole('button', { name: 'Check again' }));
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('keeps focus, and announces the news, when a teacher is ready after Check again', async () => {
    const music = {
      ...BUILT_IN_TEACHERS[0],
      slug: 'music',
      name: 'Music',
      focus: 'Notes and rhythm',
      icon: 'lesson' as const,
      tone: 'teal' as const,
      starters: [],
      keywords: ['piano'],
    };
    const request = {
      id: 'r1',
      type: 'Music',
      teacherSlug: null,
      createdAt: 0,
    };
    const { rerender } = render(
      <StartLessonForm
        teachers={BUILT_IN_TEACHERS}
        requests={[{ ...request, status: 'building' }]}
      />,
    );
    const list = screen.getByRole('region', { name: 'Your teacher requests' });
    expect(within(list).getByRole('list')).toHaveAttribute(
      'aria-live',
      'polite',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Check again' }));
    // The refreshed page: the teacher is ready, and 'Check again' is gone.
    rerender(
      <StartLessonForm
        teachers={[...BUILT_IN_TEACHERS, music]}
        requests={[{ ...request, status: 'live', teacherSlug: 'music' }]}
      />,
    );
    expect(
      screen.queryByRole('button', { name: 'Check again' }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Use the Music teacher' }),
    ).toHaveFocus();
  });

  describe('news of a request', () => {
    const music = {
      ...BUILT_IN_TEACHERS[0],
      slug: 'music',
      name: 'Music',
      focus: 'Notes and rhythm',
      icon: 'lesson' as const,
      tone: 'teal' as const,
      starters: [],
      keywords: ['piano'],
    };
    const teachers = [...BUILT_IN_TEACHERS, music];
    const requests = [
      {
        id: 'ready',
        type: 'Music',
        status: 'live' as const,
        teacherSlug: 'music',
        createdAt: 0,
      },
      {
        id: 'fits',
        type: 'Fractions',
        status: 'redirected' as const,
        teacherSlug: 'math',
        createdAt: 0,
      },
      {
        id: 'waits',
        type: 'History',
        status: 'needs_approval' as const,
        teacherSlug: null,
        createdAt: 0,
      },
    ];

    beforeEach(() => {
      jest.useFakeTimers();
    });
    afterEach(() => {
      jest.useRealTimers();
    });

    it('marks the AI review\'s "can already help" line with the AI badge, but not in demo mode', () => {
      const { unmount } = render(
        <StartLessonForm teachers={teachers} requests={requests} />,
      );
      const items = within(
        screen.getByRole('region', { name: 'Your teacher requests' }),
      ).getAllByRole('listitem');
      const fits = items.find((item) => /Fractions/.test(item.textContent));
      const ready = items.find((item) => /Music/.test(item.textContent));
      // Only a 'redirected' request: the AI review chose that teacher. A
      // new teacher that is 'live' may have been approved by a person.
      expect(fits).toHaveTextContent('AI suggestion');
      expect(ready).not.toHaveTextContent('AI suggestion');
      unmount();

      render(
        <StartLessonForm teachers={teachers} requests={requests} demoMode />,
      );
      expect(
        screen.getByRole('region', { name: 'Your teacher requests' }),
      ).not.toHaveTextContent('AI suggestion');
    });

    it('shows "ready" and "can already help" once, for 5 seconds', () => {
      const { unmount } = render(
        <StartLessonForm teachers={teachers} requests={requests} />,
      );
      const list = screen.getByRole('region', {
        name: 'Your teacher requests',
      });
      expect(list).toHaveTextContent('The Music teacher is ready.');
      expect(list).toHaveTextContent('The Math teacher can already help.');
      act(() => {
        jest.advanceTimersByTime(4900);
      });
      expect(list).toHaveTextContent('The Music teacher is ready.');
      act(() => {
        jest.advanceTimersByTime(200);
      });
      expect(list).not.toHaveTextContent('is ready');
      expect(list).not.toHaveTextContent('can already help');
      // A request that still waits stays.
      expect(list).toHaveTextContent('History:A person is reviewing it.');

      // Seen once: a new visit does not show it again.
      unmount();
      render(<StartLessonForm teachers={teachers} requests={requests} />);
      expect(screen.queryByText(/is ready/)).not.toBeInTheDocument();
      expect(screen.queryByText(/can already help/)).not.toBeInTheDocument();
    });

    it('goes away at once when the learner uses the teacher', () => {
      render(<StartLessonForm teachers={teachers} requests={requests} />);
      fireEvent.click(
        screen.getByRole('button', { name: 'Use the Music teacher' }),
      );
      expect(screen.getByRole('radio', { name: 'Music' })).toBeChecked();
      expect(
        screen.queryByRole('button', { name: 'Use the Music teacher' }),
      ).not.toBeInTheDocument();
      // The other line keeps its own 5 seconds.
      expect(
        screen.getByRole('button', { name: 'Use the Math teacher' }),
      ).toBeInTheDocument();
    });

    it('waits while focus is on the line', () => {
      render(<StartLessonForm teachers={teachers} requests={requests} />);
      const use = screen.getByRole('button', { name: 'Use the Math teacher' });
      act(() => {
        use.focus();
        jest.advanceTimersByTime(6000);
      });
      expect(use).toBeInTheDocument();
      // The 5 seconds start again only when focus leaves.
      act(() => {
        use.blur();
        jest.advanceTimersByTime(4900);
      });
      expect(use).toBeInTheDocument();
      act(() => {
        jest.advanceTimersByTime(200);
      });
      expect(use).not.toBeInTheDocument();
    });

    it('waits while the mouse is on the line', () => {
      render(<StartLessonForm teachers={teachers} requests={requests} />);
      const use = screen.getByRole('button', { name: 'Use the Math teacher' });
      const line = use.closest('li');
      act(() => {
        jest.advanceTimersByTime(3000);
      });
      act(() => {
        if (line) {
          fireEvent.mouseEnter(line);
        }
        jest.advanceTimersByTime(10_000);
      });
      expect(use).toBeInTheDocument();
      // 2 of the 5 seconds were left.
      act(() => {
        if (line) {
          fireEvent.mouseLeave(line);
        }
        jest.advanceTimersByTime(1900);
      });
      expect(use).toBeInTheDocument();
      act(() => {
        jest.advanceTimersByTime(200);
      });
      expect(use).not.toBeInTheDocument();
    });

    it('waits while the tab is in the background', () => {
      let hidden = true;
      const spy = jest
        .spyOn(document, 'hidden', 'get')
        .mockImplementation(() => hidden);
      try {
        render(<StartLessonForm teachers={teachers} requests={requests} />);
        act(() => {
          jest.advanceTimersByTime(60_000);
        });
        expect(screen.getByText(/is ready/)).toBeInTheDocument();
        act(() => {
          hidden = false;
          document.dispatchEvent(new Event('visibilitychange'));
          jest.advanceTimersByTime(5100);
        });
        expect(screen.queryByText(/is ready/)).not.toBeInTheDocument();
      } finally {
        spy.mockRestore();
      }
    });

    it('goes away even when the browser cannot save that it was seen', () => {
      const spy = jest
        .spyOn(Storage.prototype, 'setItem')
        .mockImplementation(() => {
          throw new Error('quota');
        });
      try {
        render(<StartLessonForm teachers={teachers} requests={requests} />);
        act(() => {
          jest.advanceTimersByTime(5100);
        });
        expect(screen.queryByText(/is ready/)).not.toBeInTheDocument();
      } finally {
        spy.mockRestore();
      }
    });

    it('hides the list when only seen news is left', () => {
      window.localStorage.setItem(
        'teacher-requests-seen',
        JSON.stringify(['ready', 'fits']),
      );
      render(
        <StartLessonForm teachers={teachers} requests={requests.slice(0, 2)} />,
      );
      expect(
        screen.queryByRole('region', { name: 'Your teacher requests' }),
      ).not.toBeInTheDocument();
    });
  });
});

describe('StartLessonForm: the counter and a file', () => {
  it('counts the characters left in the subject', async () => {
    render(<StartLessonForm teachers={BUILT_IN_TEACHERS} />);
    const field = screen.getByLabelText('What would you like to learn?');
    expect(screen.getByText('1,000 characters left')).toBeInTheDocument();
    await userEvent.type(field, 'Volcanoes');
    expect(screen.getByText('991 characters left')).toBeInTheDocument();
    expect(field).toHaveAccessibleDescription(
      expect.stringContaining('991 characters left') as unknown as string,
    );
  });

  describe('an attached file', () => {
    const pdf = (): File =>
      new File(['%PDF-1.4 made-up'], 'Homework.pdf', {
        type: 'application/pdf',
      });

    it('starts a lesson on the file with no subject, as a form', async () => {
      fetchMock.mockReturnValue(reply(201, { slug: 'homework-abc123' }));
      render(<StartLessonForm teachers={BUILT_IN_TEACHERS} />);
      const field = screen.getByLabelText('What would you like to learn?');
      expect(field).toBeRequired();

      const input = document.querySelector<HTMLInputElement>('#lesson-file');
      if (!input) throw new Error('no file input');
      const file = pdf();
      await userEvent.upload(input, file);
      expect(screen.getByText('Homework.pdf')).toBeInTheDocument();
      // With a file, the subject may stay empty.
      expect(field).not.toBeRequired();
      await userEvent.click(
        screen.getByRole('button', { name: 'Start lesson' }),
      );

      const init = sessionCalls()[0]?.[1];
      const form = init?.body as FormData;
      expect(form.get('type')).toBe('lesson');
      expect(form.get('subject')).toBe('');
      expect(form.get('teacher')).toBe('general');
      expect(form.get('file')).toBe(file);
      expect(push).toHaveBeenCalledWith('/learn/homework-abc123');
    });

    describe('over 4 MB, for a learner with a raised cap', () => {
      const MB = 1024 * 1024;

      beforeAll(() => {
        // Browsers have it on https and localhost; jsdom does not.
        Object.defineProperty(globalThis.crypto, 'randomUUID', {
          value: randomUUID,
          configurable: true,
        });
      });

      async function startWithBigFile(): Promise<void> {
        render(
          <StartLessonForm
            teachers={BUILT_IN_TEACHERS}
            maxFileBytes={10 * MB}
          />,
        );
        const input = document.querySelector<HTMLInputElement>('#lesson-file');
        if (!input) throw new Error('no file input');
        await userEvent.upload(
          input,
          new File([new Uint8Array(5 * MB)], 'Book.pdf', {
            type: 'application/pdf',
          }),
        );
        await userEvent.click(
          screen.getByRole('button', { name: 'Start lesson' }),
        );
      }

      function paths(): (string | undefined)[] {
        return (fetchMock.mock.calls as [string][]).map(
          ([url]) => url.split('?')[0],
        );
      }

      it('is sent in pieces, then starts the lesson', async () => {
        fetchMock.mockImplementation((url: string) =>
          url === '/api/sessions'
            ? reply(201, { slug: 'book-abc123' })
            : reply(200, { ok: true }),
        );
        await startWithBigFile();
        expect(push).toHaveBeenCalledWith('/learn/book-abc123');
        expect(paths()).toEqual([
          '/api/uploads',
          '/api/uploads',
          '/api/sessions',
        ]);
        const form = sessionCalls()[0]?.[1].body as FormData;
        expect(form.get('type')).toBe('lesson');
        expect(form.get('teacher')).toBe('general');
        expect(form.get('name')).toBe('Book.pdf');
      });

      it('shows why a piece was refused, and starts no lesson', async () => {
        fetchMock.mockImplementation(() =>
          reply(413, { error: 'The limit is 4.0 MB.' }),
        );
        await startWithBigFile();
        expect(await screen.findByRole('alert')).toHaveTextContent(
          'The limit is 4.0 MB.',
        );
        expect(paths()).toEqual(['/api/uploads']);
        expect(push).not.toHaveBeenCalled();
        expect(
          screen.getByRole('button', { name: 'Start lesson' }),
        ).toBeEnabled();
      });
    });

    it('refuses another type, keeps the attached file, and says so', async () => {
      render(<StartLessonForm teachers={BUILT_IN_TEACHERS} />);
      const input = document.querySelector<HTMLInputElement>('#lesson-file');
      if (!input) throw new Error('no file input');
      await userEvent.upload(
        input,
        new File(['hello'], 'song.mp3', { type: 'audio/mpeg' }),
        { applyAccept: false },
      );
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Choose a PDF, PNG, JPG or WebP file.',
      );
      expect(screen.getByRole('alert')).not.toHaveTextContent('We kept');

      await userEvent.upload(input, pdf());
      await userEvent.upload(
        input,
        new File(['hello'], 'song.mp3', { type: 'audio/mpeg' }),
        { applyAccept: false },
      );
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Choose a PDF, PNG, JPG or WebP file. We kept Homework.pdf.',
      );
      expect(screen.getByText('Homework.pdf')).toBeInTheDocument();
    });

    it('lets the learner remove a wrong file, or change it, before the lesson starts', async () => {
      fetchMock.mockReturnValue(reply(201, { slug: 'homework-abc123' }));
      render(<StartLessonForm teachers={BUILT_IN_TEACHERS} />);
      const input = document.querySelector<HTMLInputElement>('#lesson-file');
      if (!input) throw new Error('no file input');
      const wrong = new File(['%PDF-1.4 wrong'], 'Wrong.pdf', {
        type: 'application/pdf',
      });
      const other = new File(['%PDF-1.4 other'], 'Other.pdf', {
        type: 'application/pdf',
      });
      const right = pdf();

      await userEvent.upload(input, wrong);
      await userEvent.click(
        screen.getByRole('button', { name: 'Remove Wrong.pdf' }),
      );
      expect(screen.queryByText('Wrong.pdf')).not.toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Attach a file' }),
      ).toHaveFocus();
      expect(fetchMock).not.toHaveBeenCalled();

      // Change file: the new one takes the old one's place.
      await userEvent.upload(input, other);
      expect(
        screen.getByRole('button', { name: 'Change file' }),
      ).toBeInTheDocument();
      await userEvent.upload(input, right);
      expect(screen.queryByText('Other.pdf')).not.toBeInTheDocument();
      expect(screen.getByText('Homework.pdf')).toBeInTheDocument();

      await userEvent.click(
        screen.getByRole('button', { name: 'Start lesson' }),
      );
      const init = sessionCalls()[0]?.[1];
      expect((init?.body as FormData).get('file')).toBe(right);
    });

    it('attaches a file dropped on the subject box', () => {
      render(<StartLessonForm teachers={BUILT_IN_TEACHERS} />);
      const box = screen.getByLabelText(
        'What would you like to learn?',
      ).parentElement;
      if (!box) throw new Error('no box');
      const dataTransfer = { files: [pdf()], types: ['Files'] };
      fireEvent.dragEnter(box, { dataTransfer });
      fireEvent.drop(box, { dataTransfer });
      expect(screen.getByText('Homework.pdf')).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Remove Homework.pdf' }),
      ).toBeInTheDocument();
    });

    it('leaves text dragged into the field alone', () => {
      render(<StartLessonForm teachers={BUILT_IN_TEACHERS} />);
      const field = screen.getByLabelText('What would you like to learn?');
      const dataTransfer = { files: [], types: ['text/plain'] };
      const drop = createEvent.drop(field, { dataTransfer });
      fireEvent(field, drop);
      expect(drop.defaultPrevented).toBe(false);
    });
  });
});
