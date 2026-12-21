import {
  act,
  createEvent,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { StartLessonForm } from './start-lesson-form';

const push = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

const fetchMock = jest.fn();

function reply(status: number, body: unknown): Promise<Response> {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  } as Response);
}

beforeEach(() => {
  push.mockReset();
  fetchMock.mockReset();
  global.fetch = fetchMock;
});

describe('StartLessonForm', () => {
  it('shows the six teachers and keeps General AI selected while typing', async () => {
    render(<StartLessonForm />);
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
    render(<StartLessonForm />);
    await userEvent.tab();
    expect(screen.getByRole('radio', { name: 'General AI' })).toHaveFocus();
    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByRole('radio', { name: 'Math' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'General AI' })).not.toBeChecked();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  // Every lesson reads the same way, in small words.
  it('has no level to pick', () => {
    render(<StartLessonForm />);
    expect(screen.queryByText('Level')).not.toBeInTheDocument();
    for (const name of ['Kid', 'Teen', 'Adult']) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    }
  });

  it('keeps the Start lesson button in the box of the subject, next after it for the keyboard', async () => {
    render(<StartLessonForm />);
    const field = screen.getByLabelText('What would you like to learn?');
    const button = screen.getByRole('button', { name: 'Start lesson' });
    expect(field.parentElement).toContainElement(button);
    field.focus();
    await userEvent.tab();
    expect(button).toHaveFocus();
  });

  it('sends the subject and the teacher, then opens the lesson', async () => {
    fetchMock.mockReturnValue(reply(201, { slug: 'volcanoes-abc123' }));
    render(<StartLessonForm />);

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
    render(<StartLessonForm />);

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
    render(<StartLessonForm />);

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
    render(<StartLessonForm />);
    expect(
      screen.getByLabelText('What would you like to learn?'),
    ).toHaveAttribute('maxLength', '120');
  });

  it('fills the subject from a topic chip', async () => {
    render(<StartLessonForm />);
    await userEvent.click(screen.getByRole('button', { name: 'Rainbows' }));
    expect(screen.getByLabelText('What would you like to learn?')).toHaveValue(
      'How do rainbows form?',
    );
  });

  it('keeps the selected teacher when the topic changes and sends it with the lesson', async () => {
    fetchMock.mockReturnValue(reply(201, { slug: 'rainbows-abc' }));
    render(<StartLessonForm />);
    const teacher = screen.getByRole('radio', { name: 'Language' });
    await userEvent.click(screen.getByRole('button', { name: 'Fractions' }));
    await userEvent.click(teacher);
    await userEvent.click(screen.getByRole('button', { name: 'French verbs' }));
    expect(teacher).toBeChecked();
    await userEvent.click(screen.getByRole('button', { name: 'Start lesson' }));
    expect(JSON.parse(fetchMock.mock.calls[0][1].body as string)).toMatchObject(
      {
        teacher: 'language',
        subject: 'How do French verbs change?',
      },
    );
  });

  it('shows the topic chips of the teacher picked', async () => {
    render(<StartLessonForm />);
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
    render(<StartLessonForm />);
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

  it('keeps keyboard focus, and says which teacher is picked, after a suggestion is used', async () => {
    render(<StartLessonForm />);
    const field = screen.getByLabelText('What would you like to learn?');
    await userEvent.type(field, 'what is the iron sign in the periodic table');
    screen.getByRole('button', { name: 'Use the Science teacher' }).focus();
    await userEvent.keyboard('{Enter}');
    expect(screen.getByRole('radio', { name: 'Science' })).toBeChecked();
    expect(field).toHaveFocus();
    expect(
      screen.getByText('The Science teacher is picked.'),
    ).toBeInTheDocument();
  });

  it('describes each teacher, and says when the teacher is fixed', () => {
    render(<StartLessonForm />);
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
      render(<StartLessonForm />);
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
      render(<StartLessonForm />);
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
      render(<StartLessonForm />);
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
      render(<StartLessonForm />);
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
      render(<StartLessonForm />);
      infoButton('Reading').focus();
      await userEvent.keyboard('{Enter}');
      expect(box('reading')).toHaveTextContent(
        'Understand a story, a poem, an article, or a textbook page',
      );
      await userEvent.keyboard('{Enter}');
      expect(box('reading')).toBeEmptyDOMElement();
    });

    it('closes when the page scrolls, or a box in it scrolls', async () => {
      render(<StartLessonForm />);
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
        render(<StartLessonForm />);
        await userEvent.hover(infoButton('Math'));
        expect(box('math')).toHaveTextContent(`Math${MATH}`);
        expect(infoButton('Math')).toHaveAttribute('aria-expanded', 'true');
        expect(screen.getByRole('radio', { name: 'Math' })).not.toBeChecked();
      });

      it('closes soon after the mouse leaves the button', async () => {
        render(<StartLessonForm />);
        await userEvent.hover(infoButton('Math'));
        await userEvent.unhover(infoButton('Math'));
        await waitFor(() => expect(box('math')).toBeEmptyDOMElement());
      });

      it('stays open while the mouse is on the box, and closes when it leaves', async () => {
        render(<StartLessonForm />);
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
        render(<StartLessonForm />);
        await userEvent.hover(infoButton('Math'));
        await userEvent.unhover(infoButton('Math'));
        await userEvent.hover(infoButton('Science'));
        await pause();
        expect(box('math')).toBeEmptyDOMElement();
        expect(box('science')).toHaveTextContent('Science');
      });

      it('keeps the box on a click, since pointing already opened it', async () => {
        render(<StartLessonForm />);
        await userEvent.click(infoButton('Math'));
        expect(box('math')).toHaveTextContent(MATH);
        await userEvent.click(infoButton('Math'));
        expect(box('math')).toHaveTextContent(MATH);
        expect(screen.getByRole('radio', { name: 'General AI' })).toBeChecked();
      });

      // A screen reader can send its click as a mouse press with no
      // pointing first. That click must open and close the box.
      it('opens and closes on a mouse click that did not point first', () => {
        render(<StartLessonForm />);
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
        render(<StartLessonForm />);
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
    render(<StartLessonForm />);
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
    render(<StartLessonForm />);
    const box = screen.getByLabelText('What would you like to learn?');
    await userEvent.type(box, 'Volcanoes{Enter}');
    expect(
      screen.getByRole('button', { name: 'Starting…' }),
    ).toBeInTheDocument();
    await userEvent.type(box, '{Enter}');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
