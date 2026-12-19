import { render, screen } from '@testing-library/react';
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
  it('shows the five teachers and keeps General AI selected while typing', async () => {
    render(<StartLessonForm />);
    const group = screen.getByRole('group', { name: 'Choose a teacher' });
    expect(group).toHaveAccessibleDescription('General AI answers by default.');
    expect(
      screen.getAllByRole('radio').map((radio) => radio.getAttribute('value')),
    ).toEqual(['general', 'math', 'english', 'science', 'history']);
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

  it('starts at the Teen level', () => {
    render(<StartLessonForm />);
    expect(screen.getByRole('button', { name: 'Teen' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Kid' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });

  it('sends the subject and level, then opens the lesson', async () => {
    fetchMock.mockReturnValue(reply(201, { slug: 'volcanoes-abc123' }));
    render(<StartLessonForm />);

    await userEvent.type(
      screen.getByLabelText('What would you like to learn?'),
      'Volcanoes',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Kid' }));
    await userEvent.click(screen.getByRole('button', { name: 'Start lesson' }));

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/sessions',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          type: 'lesson',
          subject: 'Volcanoes',
          level: 'kid',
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
    const teacher = screen.getByRole('radio', { name: 'History' });
    await userEvent.click(screen.getByRole('button', { name: 'Fractions' }));
    await userEvent.click(teacher);
    await userEvent.click(
      screen.getByRole('button', { name: 'The Silk Road' }),
    );
    expect(teacher).toBeChecked();
    await userEvent.click(screen.getByRole('button', { name: 'Start lesson' }));
    expect(JSON.parse(fetchMock.mock.calls[0][1].body as string)).toMatchObject(
      {
        teacher: 'history',
        subject: 'What was the Silk Road?',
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

    await userEvent.click(screen.getByRole('radio', { name: 'English' }));
    expect(chips()).toEqual(['Metaphors', 'Parts of speech', 'Commas']);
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
      'Why did the Roman Empire fall?',
    );
    expect(general).toBeChecked();
    await userEvent.click(
      screen.getByRole('button', { name: 'Use the History teacher' }),
    );
    expect(screen.getByRole('radio', { name: 'History' })).toBeChecked();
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
      'Arithmetic, algebra, geometry, and calculus',
    );
    expect(
      screen.getByText(
        'A subject teacher stays the same for the whole session. General AI can switch once, after the lesson.',
      ),
    ).toBeInTheDocument();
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
