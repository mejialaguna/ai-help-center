import { useRouter } from 'next/navigation';

import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { BUILT_IN_TEACHERS } from '@/lib/ai/built-in-teachers';

import { SessionLibrary } from './session-library';

import type { LibraryItem } from './library-item';

jest.mock('next/navigation', () => ({ useRouter: jest.fn() }));

const push = jest.fn();
const refresh = jest.fn();
const fetchMock = jest.fn();

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2026-12-18T16:02:00Z');

function item(
  name: string,
  source: LibraryItem['source'],
  daysAgo: number,
  questions = 0,
): LibraryItem {
  const createdAt = NOW - daysAgo * DAY_MS;
  return {
    slug: name.toLowerCase().replace(/[^a-z]+/g, '-'),
    name,
    source,
    questions,
    favorite: false,
    createdAt,
    expiresAt: createdAt + 30 * DAY_MS,
  };
}

const ITEMS = [
  item(
    'Tree canopy',
    { kind: 'url', url: 'https://www.example.com/trees' },
    0,
    2,
  ),
  item('Newsletter draft', { kind: 'text' }, 1, 4),
  {
    ...item('Stronger headlines', { kind: 'lesson', teacher: 'writing' }, 2, 3),
    teacherName: 'Writing',
  },
];

function respond(status: number, body: unknown): Response {
  return {
    ok: status < 400,
    status,
    json: () => Promise.resolve(body),
  } as Response;
}

function rows(): string[] {
  return screen
    .getAllByRole('article')
    .map(
      (row) =>
        within(row).getAllByRole('button')[0]?.textContent ?? '(no title)',
    );
}

beforeEach(() => {
  push.mockReset();
  refresh.mockReset();
  fetchMock.mockReset();
  global.fetch = fetchMock;
  // jsdom has no layout, so no scrollIntoView.
  Element.prototype.scrollIntoView = jest.fn();
  jest
    .mocked(useRouter)
    .mockReturnValue({ push, refresh } as unknown as ReturnType<
      typeof useRouter
    >);
});

describe('SessionLibrary', () => {
  it('lists each session with its type, source, questions and dates', () => {
    render(<SessionLibrary items={ITEMS} />);
    expect(rows()).toEqual([
      'Tree canopy',
      'Newsletter draft',
      'Stronger headlines',
    ]);
    const first = screen.getAllByRole('article')[0];
    if (!first) {
      throw new Error('no row');
    }
    expect(within(first).getByText('Web page')).toBeInTheDocument();
    expect(
      within(first).getByRole('link', { name: /example\.com/ }),
    ).toHaveAttribute('href', 'https://www.example.com/trees');
    expect(first).toHaveTextContent('Questions: 2');
    expect(first).toHaveTextContent('Created Dec 18, 2026');
    expect(first).toHaveTextContent('Expires Jan 17, 2027');
    expect(screen.getByText('Pasted text')).toBeInTheDocument();
    // A lesson's second line is its teacher.
    expect(screen.getByText('Writing teacher')).toBeInTheDocument();
    expect(screen.getByText('3 sessions')).toBeInTheDocument();
  });

  it('names General AI on a General AI lesson, with no "teacher" after it', () => {
    render(
      <SessionLibrary
        items={[
          {
            ...item('Tides', { kind: 'lesson', teacher: 'general' }, 1, 1),
            teacherName: 'General AI',
          },
        ]}
      />,
    );
    expect(screen.getByText('General AI')).toBeInTheDocument();
    expect(screen.queryByText('General AI teacher')).not.toBeInTheDocument();
  });

  it('shows an uploaded file as type File, by its name, and filters on it', async () => {
    render(
      <SessionLibrary
        items={[
          ...ITEMS,
          item('Refunds', { kind: 'file', name: 'Refunds.pdf' }, 3),
        ]}
      />,
    );
    const row = screen
      .getAllByRole('article')
      .find((article) => article.textContent?.includes('Refunds.pdf'));
    if (!row) throw new Error('no file row');
    expect(within(row).getByText('File')).toBeInTheDocument();
    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'Filter by type' }),
      'file',
    );
    expect(rows()).toEqual(['Refunds']);
  });

  it('filters by type, searches by name, and clears the filters', async () => {
    render(<SessionLibrary items={ITEMS} />);
    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'Filter by type' }),
      'lesson',
    );
    expect(rows()).toEqual(['Stronger headlines']);
    expect(screen.getByText('1 matching session')).toBeInTheDocument();

    fetchMock.mockResolvedValue(respond(200, { slugs: [] }));
    await userEvent.type(
      screen.getByRole('searchbox', { name: 'Search sessions' }),
      'tree',
    );
    expect(screen.getByText('No matching sessions')).toBeInTheDocument();

    await userEvent.click(
      screen.getByRole('button', { name: 'Clear filters' }),
    );
    expect(rows()).toHaveLength(3);
  });

  it('adds sessions the server search finds in questions and answers', async () => {
    fetchMock.mockResolvedValue(respond(200, { slugs: ['newsletter-draft'] }));
    render(<SessionLibrary items={ITEMS} />);
    await userEvent.type(
      screen.getByRole('searchbox', { name: 'Search sessions' }),
      'subject line',
    );
    await waitFor(() => expect(rows()).toEqual(['Newsletter draft']));
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/sessions?q=subject%20line',
      expect.anything(),
    );
  });

  it('drops the matches of an older search when the query changes', async () => {
    const signals: AbortSignal[] = [];
    fetchMock.mockImplementation((url: string, init: RequestInit) => {
      if (init.signal) {
        signals.push(init.signal);
      }
      return Promise.resolve(
        respond(200, {
          slugs: url.endsWith('subject%20line') ? ['newsletter-draft'] : [],
        }),
      );
    });
    render(<SessionLibrary items={ITEMS} />);
    const box = screen.getByRole('searchbox', { name: 'Search sessions' });
    await userEvent.type(box, 'subject line');
    await waitFor(() => expect(rows()).toEqual(['Newsletter draft']));

    await userEvent.type(box, 's');
    // The first search's request was cancelled, and its matches are gone.
    expect(signals[0]?.aborted).toBe(true);
    await waitFor(() =>
      expect(screen.queryAllByRole('article')).toHaveLength(0),
    );
  });

  it('sorts by title and by questions', async () => {
    // Tree canopy has the most questions, so Most questions differs from
    // Title A–Z and from Newest first.
    const items = [
      item(
        'Tree canopy',
        { kind: 'url', url: 'https://www.example.com/trees' },
        0,
        5,
      ),
      item('Newsletter draft', { kind: 'text' }, 1, 4),
      {
        ...item(
          'Stronger headlines',
          { kind: 'lesson', teacher: 'writing' },
          2,
          3,
        ),
        teacherName: 'Writing',
      },
    ];
    render(<SessionLibrary items={items} />);
    const sort = screen.getByRole('combobox', { name: 'Sort sessions' });
    await userEvent.selectOptions(sort, 'Title A–Z');
    expect(rows()).toEqual([
      'Newsletter draft',
      'Stronger headlines',
      'Tree canopy',
    ]);
    await userEvent.selectOptions(sort, 'Most questions');
    expect(rows()).toEqual([
      'Tree canopy',
      'Newsletter draft',
      'Stronger headlines',
    ]);
  });

  it('shows six sessions a page', async () => {
    const many = Array.from({ length: 8 }, (_, index) =>
      item(
        `Session ${String.fromCharCode(65 + index)}`,
        { kind: 'text' },
        index,
      ),
    );
    render(<SessionLibrary items={many} />);
    expect(rows()).toHaveLength(6);
    expect(screen.getByText('1–6 of 8 sessions')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Page 2' }));
    expect(rows()).toEqual(['Session G', 'Session H']);
    expect(screen.getByRole('button', { name: 'Page 2' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('previews a session’s summary and questions', async () => {
    fetchMock.mockResolvedValue(
      respond(200, {
        overview: { kind: 'summary', text: 'Trees and power lines.' },
        questions: [
          {
            id: 't1',
            question: 'What is the issue?',
            answer: 'Shade and safety.',
            quizQuestions: 0,
          },
        ],
      }),
    );
    render(<SessionLibrary items={ITEMS} />);
    await userEvent.click(screen.getByRole('button', { name: 'Tree canopy' }));
    const dialog = await screen.findByRole('dialog', { name: 'Tree canopy' });
    expect(
      await within(dialog).findByText('Trees and power lines.'),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText('Questions and answers (1)'),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('Shade and safety.')).toBeInTheDocument();
    expect(
      within(dialog).getByRole('link', { name: 'Open session' }),
    ).toHaveAttribute('href', '/help/tree-canopy');
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/sessions/tree-canopy',
      expect.anything(),
    );
  });

  it('saves a session to favorites and shows only saved ones under Saved', async () => {
    fetchMock.mockResolvedValue(respond(200, { ok: true }));
    render(<SessionLibrary items={ITEMS} />);

    await userEvent.click(screen.getByRole('button', { name: /^Saved/ }));
    expect(screen.getByText('No saved sessions yet')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'All sessions' }));

    const save = screen.getByRole('button', { name: 'Save Newsletter draft' });
    await userEvent.click(save);
    expect(fetchMock).toHaveBeenCalledWith('/api/sessions/newsletter-draft', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ favorite: true }),
    });
    expect(save).toHaveAttribute('aria-pressed', 'true');
    expect(refresh).toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: /^Saved/ }));
    expect(rows()).toEqual(['Newsletter draft']);
  });

  it('ignores a second bookmark click while the first request runs', async () => {
    let answer: (response: Response) => void = () => undefined;
    fetchMock.mockReturnValueOnce(
      new Promise<Response>((resolve) => {
        answer = resolve;
      }),
    );
    render(<SessionLibrary items={ITEMS} />);
    const save = screen.getByRole('button', { name: 'Save Newsletter draft' });

    await userEvent.click(save);
    await userEvent.click(save);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(save).toHaveAttribute('aria-pressed', 'true');

    answer(respond(200, { ok: true }));
    expect(await screen.findByText('Saved to favorites')).toBeInTheDocument();

    // Once it ends, a click sends the next change.
    fetchMock.mockResolvedValueOnce(respond(200, { ok: true }));
    await userEvent.click(save);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/sessions/newsletter-draft',
      expect.objectContaining({ body: JSON.stringify({ favorite: false }) }),
    );
  });

  it('opens on the Saved filter, and undoes a save the server refused', async () => {
    fetchMock.mockResolvedValue(respond(503, { error: 'Down' }));
    render(
      <SessionLibrary
        items={[
          { ...ITEMS[0], favorite: true } as LibraryItem,
          ...ITEMS.slice(1),
        ]}
        savedFirst
      />,
    );
    expect(rows()).toEqual(['Tree canopy']);

    const save = screen.getByRole('button', { name: 'Save Tree canopy' });
    await userEvent.click(save);
    expect(save).toHaveAttribute('aria-pressed', 'true');
    expect(
      await screen.findByText('Could not save that change. Try again.'),
    ).toBeInTheDocument();
  });

  it('says so when a session was deleted meanwhile, and reloads the list', async () => {
    fetchMock.mockResolvedValue(respond(404, { error: 'Gone' }));
    render(<SessionLibrary items={ITEMS} />);

    await userEvent.click(
      screen.getByRole('button', { name: 'Save Newsletter draft' }),
    );

    expect(
      await screen.findByText('That session no longer exists.'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Save Newsletter draft' }),
    ).toHaveAttribute('aria-pressed', 'false');
    expect(refresh).toHaveBeenCalled();
  });

  it('renames a session from its menu', async () => {
    fetchMock.mockResolvedValue(respond(200, { ok: true }));
    render(<SessionLibrary items={ITEMS} />);
    await userEvent.click(
      screen.getByRole('button', { name: 'Actions for Stronger headlines' }),
    );
    expect(screen.getByRole('link', { name: 'Open session' })).toHaveAttribute(
      'href',
      '/learn/stronger-headlines',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Rename' }));
    const field = screen.getByRole('textbox', { name: 'Session name' });
    // The name field has focus, not the dialog's Close button.
    expect(field).toHaveFocus();
    await userEvent.clear(field);
    await userEvent.type(field, 'Headlines');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(fetchMock).toHaveBeenCalledWith('/api/sessions/stronger-headlines', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Headlines' }),
    });
    expect(refresh).toHaveBeenCalled();
    expect(await screen.findByText('Session renamed')).toBeInTheDocument();
    // Focus goes back to the row's Actions button.
    expect(
      screen.getByRole('button', { name: 'Actions for Stronger headlines' }),
    ).toHaveFocus();
  });

  it('starts a rename with a name short enough to save', async () => {
    fetchMock.mockResolvedValueOnce(respond(200, {}));
    // An unnamed lesson shows its whole subject.
    const long = {
      ...item('Long lesson', { kind: 'lesson', teacher: 'general' }, 0),
      name: 'x'.repeat(1000),
    };
    render(<SessionLibrary items={[long]} />);
    await userEvent.click(screen.getByRole('button', { name: /^Actions for/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Rename' }));
    expect(screen.getByRole('textbox', { name: 'Session name' })).toHaveValue(
      'x'.repeat(80),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/sessions/long-lesson',
      expect.objectContaining({
        body: JSON.stringify({ name: 'x'.repeat(80) }),
      }),
    );
    expect(await screen.findByText('Session renamed')).toBeInTheDocument();
  });

  it('deletes a session after a yes, and shows a refusal', async () => {
    fetchMock.mockResolvedValueOnce(
      respond(503, { error: 'The service is not available right now.' }),
    );
    render(<SessionLibrary items={ITEMS} />);
    await userEvent.click(
      screen.getByRole('button', { name: 'Actions for Newsletter draft' }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    const dialog = screen.getByRole('dialog', { name: 'Delete session?' });
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Delete session' }),
    );
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'The service is not available right now.',
    );
    expect(refresh).not.toHaveBeenCalled();

    fetchMock.mockResolvedValueOnce(respond(200, { ok: true }));
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Delete session' }),
    );
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/sessions/newsletter-draft',
      { method: 'DELETE' },
    );
    expect(await screen.findByText('Session deleted')).toBeInTheDocument();
    expect(refresh).toHaveBeenCalled();
    // The row goes away: focus goes to the search field, not to <body>.
    expect(
      screen.getByRole('searchbox', { name: 'Search sessions' }),
    ).toHaveFocus();
  });

  it('offers a lesson only to a signed-in account', async () => {
    render(<SessionLibrary items={ITEMS} />);
    await userEvent.click(screen.getByRole('button', { name: 'New session' }));
    const dialog = screen.getByRole('dialog', { name: 'New session' });
    const kinds = within(
      within(dialog).getByRole('combobox', { name: 'Source type' }),
    )
      .getAllByRole('option')
      .map((option) => option.getAttribute('value'));
    expect(kinds).toEqual(['url', 'text']);
    expect(
      within(dialog).queryByText(/learn a subject/),
    ).not.toBeInTheDocument();
  });

  it('suggests a subject teacher for the lesson, and sends the one picked', async () => {
    fetchMock.mockResolvedValueOnce(respond(201, { slug: 'tides-abc' }));
    render(
      <SessionLibrary items={ITEMS} canLearn teachers={BUILT_IN_TEACHERS} />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'New session' }));
    const dialog = screen.getByRole('dialog', { name: 'New session' });
    await userEvent.selectOptions(
      within(dialog).getByRole('combobox', { name: 'Source type' }),
      'lesson',
    );
    const teacher = within(dialog).getByRole('combobox', { name: 'Teacher' });
    expect(
      within(teacher)
        .getAllByRole('option')
        .map((option) => option.getAttribute('value')),
    ).toEqual(['general', 'math', 'science', 'reading', 'writing', 'language']);
    expect(teacher).toHaveValue('general');
    // The same limit as the topic box on /learn.
    expect(
      within(dialog).getByRole('textbox', { name: 'Subject' }),
    ).toHaveAttribute('maxLength', '1000');
    // Every lesson reads the same way: there is no level to pick.
    expect(
      within(dialog).queryByRole('combobox', { name: 'Level' }),
    ).not.toBeInTheDocument();

    await userEvent.type(
      within(dialog).getByRole('textbox', { name: 'Subject' }),
      'How does long division work?',
    );
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Use the Math teacher' }),
    );
    expect(teacher).toHaveValue('math');
    // The used button is gone: focus moves to the select that now shows it.
    expect(teacher).toHaveFocus();
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Create session' }),
    );
    await waitFor(() => expect(push).toHaveBeenCalledWith('/learn/tides-abc'));
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({
      body: JSON.stringify({
        type: 'lesson',
        subject: 'How does long division work?',
        teacher: 'math',
      }),
    });
  });

  it('starts a named lesson and opens it', async () => {
    fetchMock
      .mockResolvedValueOnce(respond(201, { slug: 'tides-abc' }))
      .mockResolvedValueOnce(respond(200, { ok: true }));
    render(
      <SessionLibrary items={ITEMS} canLearn teachers={BUILT_IN_TEACHERS} />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'New session' }));
    const dialog = screen.getByRole('dialog', { name: 'New session' });
    await userEvent.type(
      within(dialog).getByRole('textbox', { name: /Session name/ }),
      'Ocean',
    );
    await userEvent.selectOptions(
      within(dialog).getByRole('combobox', { name: 'Source type' }),
      'lesson',
    );
    await userEvent.type(
      within(dialog).getByRole('textbox', { name: 'Subject' }),
      'Why are there tides?',
    );
    await userEvent.selectOptions(
      within(dialog).getByRole('combobox', { name: 'Teacher' }),
      'general',
    );
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Create session' }),
    );

    await waitFor(() => expect(push).toHaveBeenCalledWith('/learn/tides-abc'));
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({
      method: 'POST',
      body: JSON.stringify({
        type: 'lesson',
        subject: 'Why are there tides?',
        teacher: 'general',
      }),
    });
    expect(fetchMock.mock.calls[1]?.[0]).toBe('/api/sessions/tides-abc');
    // The typed name is the name sent.
    expect(fetchMock.mock.calls[1]?.[1]).toMatchObject({
      method: 'PATCH',
      body: JSON.stringify({ name: 'Ocean' }),
    });
  });

  it('sends no rename for a session started with no name', async () => {
    fetchMock.mockResolvedValueOnce(respond(201, { slug: 'tides-abc' }));
    render(
      <SessionLibrary items={ITEMS} canLearn teachers={BUILT_IN_TEACHERS} />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'New session' }));
    const dialog = screen.getByRole('dialog', { name: 'New session' });
    await userEvent.selectOptions(
      within(dialog).getByRole('combobox', { name: 'Source type' }),
      'lesson',
    );
    await userEvent.type(
      within(dialog).getByRole('textbox', { name: 'Subject' }),
      'Why are there tides?',
    );
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Create session' }),
    );
    await waitFor(() => expect(push).toHaveBeenCalledWith('/learn/tides-abc'));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('shows the server’s error when a page cannot be read', async () => {
    fetchMock.mockResolvedValueOnce(
      respond(422, { error: 'That link is not a web page.' }),
    );
    render(<SessionLibrary items={[]} />);
    expect(screen.getByText('No saved sessions')).toBeInTheDocument();
    await userEvent.click(
      screen.getAllByRole('button', { name: 'New session' })[0] as HTMLElement,
    );
    const dialog = screen.getByRole('dialog', { name: 'New session' });
    await userEvent.type(
      within(dialog).getByRole('textbox', { name: 'Web address' }),
      'https://example.com/file.pdf',
    );
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Create session' }),
    );
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'That link is not a web page.',
    );
    expect(push).not.toHaveBeenCalled();
  });
});
