import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { BUILT_IN_TEACHERS } from '@/lib/ai/built-in-teachers';

import { AgentList } from './agent-list';
import { TeacherRequestList } from './teacher-request-list';

import type { AgentItem } from './agent-list';
import type { TeacherRequestItem } from './teacher-request-list';

const refresh = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));

const fetchMock = jest.fn();

function reply(status: number, body: unknown): Promise<Response> {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  } as Response);
}

beforeEach(() => {
  refresh.mockReset();
  fetchMock.mockReset();
  global.fetch = fetchMock;
});

const agents: AgentItem[] = BUILT_IN_TEACHERS.slice(0, 2).map(
  (teacher, index) => ({
    ...teacher,
    id: `id-${index}`,
    status: 'active',
    origin: 'built_in',
    updatedAt: Date.UTC(2026, 11, 21),
    updatedByName: null,
  }),
);

const waiting: TeacherRequestItem = {
  id: 'req-1',
  type: 'History',
  details: 'The Civil War',
  status: 'needs_approval',
  review: {
    decision: 'new',
    needsApproval: true,
    reason: 'A delicate subject.',
    spec: { name: 'History', focus: 'The past', notes: 'Show both sides.' },
  },
  teacherSlug: null,
  teacherName: null,
  error: null,
  requester: { username: 'sam', email: 'sam@example.com' },
  decidedByKind: null,
  decidedByName: null,
  decidedAt: null,
  costUsd: 0.0012,
  createdAt: Date.UTC(2026, 11, 21, 15),
  stuck: false,
};

describe('Agents tab', () => {
  it('lists every teacher, and saves an edit of all its fields', async () => {
    fetchMock.mockReturnValue(reply(200, { version: 2 }));
    render(<AgentList agents={agents} />);
    expect(screen.getByText('General AI')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Update Math' }));
    const dialog = screen.getByRole('dialog', { name: 'Update Math' });
    const focus = within(dialog).getByLabelText('Focus (one line on the card)');
    await userEvent.clear(focus);
    await userEvent.type(focus, 'Numbers only');
    await userEvent.selectOptions(
      within(dialog).getByLabelText('Status'),
      'disabled',
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/admin/teachers/id-1',
      expect.objectContaining({ method: 'PATCH' }),
    );
    const sent = JSON.parse(
      String((fetchMock.mock.lastCall?.[1] as RequestInit).body),
    ) as Record<string, unknown>;
    expect(sent).toMatchObject({
      name: 'Math',
      focus: 'Numbers only',
      status: 'disabled',
      steps: BUILT_IN_TEACHERS[1]?.steps,
      starters: BUILT_IN_TEACHERS[1]?.starters,
    });
    expect(await screen.findByText('Math saved.')).toBeInTheDocument();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('says so, and keeps focus, when there are no old versions', async () => {
    fetchMock.mockReturnValue(reply(200, { versions: [] }));
    render(<AgentList agents={agents} />);
    await userEvent.click(screen.getByRole('button', { name: 'Update Math' }));
    await userEvent.click(
      screen.getByRole('button', { name: 'Show old versions' }),
    );
    const dialog = screen.getByRole('dialog', { name: 'Update Math' });
    const status = await within(dialog).findByRole('status');
    expect(status).toHaveTextContent('No old versions.');
    expect(status).toHaveFocus();
  });

  it('keeps General AI on', async () => {
    render(<AgentList agents={agents} />);
    await userEvent.click(
      screen.getByRole('button', { name: 'Update General AI' }),
    );
    expect(screen.getByLabelText('Status')).toBeDisabled();
  });

  it('loads an old version into the form', async () => {
    fetchMock.mockReturnValue(
      reply(200, {
        versions: [
          {
            version: 1,
            fields: { ...BUILT_IN_TEACHERS[1], focus: 'Old focus' },
            createdAt: 0,
            createdByName: null,
          },
        ],
      }),
    );
    render(<AgentList agents={agents} />);
    await userEvent.click(screen.getByRole('button', { name: 'Update Math' }));
    await userEvent.click(
      screen.getByRole('button', { name: 'Show old versions' }),
    );
    const list = await screen.findByLabelText('Old version');
    // The button is gone: focus moved to the list that took its place.
    expect(list).toHaveFocus();
    await userEvent.selectOptions(list, '1');
    await userEvent.click(screen.getByRole('button', { name: 'Load it' }));
    expect(screen.getByLabelText('Focus (one line on the card)')).toHaveValue(
      'Old focus',
    );
  });
});

describe('Teacher requests tab', () => {
  it('shows who asked, what the AI decided, and approves a request that waits', async () => {
    fetchMock.mockReturnValue(reply(200, { ok: true, status: 'building' }));
    render(<TeacherRequestList requests={[waiting]} />);
    expect(screen.getByText(/sam/)).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', { name: 'Review History' }),
    );
    const dialog = screen.getByRole('dialog', { name: 'History' });
    expect(dialog).toHaveTextContent('sam (sam@example.com)');
    expect(dialog).toHaveTextContent('A delicate subject.');
    expect(dialog).toHaveTextContent('Show both sides.');
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Approve and build' }),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/admin/teacher-requests/req-1',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ action: 'approve' }),
      }),
    );
    expect(await within(dialog).findByRole('status')).toHaveTextContent(
      'Approved.',
    );
    // The pressed button is gone: focus is on the title, not lost.
    expect(
      within(dialog).getByRole('heading', { name: 'History' }),
    ).toHaveFocus();
  });

  it('denies a request that waits', async () => {
    fetchMock.mockReturnValue(reply(200, { ok: true, status: 'denied' }));
    render(<TeacherRequestList requests={[waiting]} />);
    await userEvent.click(
      screen.getByRole('button', { name: 'Review History' }),
    );
    const dialog = screen.getByRole('dialog', { name: 'History' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Deny' }));
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/admin/teacher-requests/req-1',
      expect.objectContaining({ body: JSON.stringify({ action: 'deny' }) }),
    );
    expect(await within(dialog).findByRole('status')).toHaveTextContent(
      'Denied.',
    );
  });

  it('shows the server refusal, and keeps the buttons', async () => {
    fetchMock.mockReturnValue(
      reply(409, { error: 'That request changed. Reload the page.' }),
    );
    render(<TeacherRequestList requests={[waiting]} />);
    await userEvent.click(
      screen.getByRole('button', { name: 'Review History' }),
    );
    const dialog = screen.getByRole('dialog', { name: 'History' });
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Approve and build' }),
    );
    expect(
      await within(dialog).findByText('That request changed. Reload the page.'),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole('button', { name: 'Approve and build' }),
    ).toBeInTheDocument();
  });

  it('names each request on its Review button', () => {
    render(
      <TeacherRequestList
        requests={[waiting, { ...waiting, id: 'req-3', type: 'Music' }]}
      />,
    );
    expect(
      screen.getByRole('button', { name: 'Review History' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Review Music' }),
    ).toBeInTheDocument();
  });

  it('offers to build again a request a restart left in building', async () => {
    render(
      <TeacherRequestList
        requests={[
          { ...waiting, status: 'building', stuck: true },
          { ...waiting, id: 'req-4', type: 'Music', status: 'building' },
        ]}
      />,
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Review History' }),
    );
    expect(
      screen.getByRole('button', { name: 'Build it again' }),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    await userEvent.click(screen.getByRole('button', { name: 'Review Music' }));
    expect(
      screen.queryByRole('button', { name: 'Build it again' }),
    ).not.toBeInTheDocument();
  });

  it('says who decided, and offers no button on a request that is done', async () => {
    render(
      <TeacherRequestList
        requests={[
          {
            ...waiting,
            id: 'req-2',
            status: 'live',
            decidedByKind: 'ai',
            decidedAt: waiting.createdAt,
            teacherSlug: 'music',
            teacherName: 'Music',
          },
        ]}
      />,
    );
    expect(screen.getByText('Decided by AI')).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', { name: 'Review History' }),
    );
    expect(
      screen.queryByRole('button', { name: /Approve|Deny|Build/ }),
    ).not.toBeInTheDocument();
  });
});
