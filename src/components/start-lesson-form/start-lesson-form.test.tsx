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
