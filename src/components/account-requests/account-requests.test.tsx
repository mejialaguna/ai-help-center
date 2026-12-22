import { useRouter } from 'next/navigation';

import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { AccountRequests } from './account-requests';

import type { RequestItem, UserItem } from './admin-items';

jest.mock('next/navigation', () => ({ useRouter: jest.fn() }));

const refresh = jest.fn();
const fetchMock = jest.fn();

const ASKED = Date.parse('2026-12-18T15:26:00Z');

const REQUESTS: RequestItem[] = [
  {
    id: 'r1',
    email: 'maya.chen@example.com',
    kind: 'seat',
    status: 'pending',
    createdAt: ASKED,
    decidedAt: null,
  },
  {
    id: 'r2',
    email: 'noah.lee@example.com',
    kind: 'reset',
    status: 'pending',
    createdAt: ASKED - 3600_000,
    decidedAt: null,
  },
  {
    id: 'r3',
    email: 'old@example.com',
    kind: 'seat',
    status: 'approved',
    createdAt: ASKED - 86400_000,
    decidedAt: ASKED - 86000_000,
  },
];

function user(overrides: Partial<UserItem>): UserItem {
  return {
    id: 'u1',
    username: 'noah.lee',
    email: 'noah.lee@example.com',
    role: 'user',
    mustChangePassword: false,
    active: true,
    dailyBudgetUsd: 2,
    customBudget: false,
    spentTodayUsd: 0.85,
    self: false,
    pendingResetId: null,
    uploadCapped: true,
    uploadMaxBytes: null,
    uploadMaxChars: null,
    questionMaxChars: null,
    subjectMaxChars: null,
    followupMaxChars: null,
    ...overrides,
  };
}

const USERS: UserItem[] = [
  user({}),
  user({
    id: 'a1',
    username: 'boss',
    email: 'boss@example.com',
    role: 'admin',
    self: true,
  }),
  user({
    id: 'a2',
    username: 'other.admin',
    email: 'other@example.com',
    role: 'admin',
  }),
];

function respond(status: number, body: unknown): Response {
  return {
    ok: status < 400,
    status,
    json: () => Promise.resolve(body),
  } as Response;
}

function renderPage(
  requests: RequestItem[] = REQUESTS,
  users: UserItem[] = USERS,
): void {
  render(
    <AccountRequests
      requests={requests}
      users={users}
      defaultUsd={2}
      dailyLimit={100}
    />,
  );
}

function dialog(name: string | RegExp): HTMLElement {
  return screen.getByRole('dialog', { name });
}

beforeEach(() => {
  refresh.mockReset();
  fetchMock.mockReset();
  global.fetch = fetchMock;
  jest
    .mocked(useRouter)
    .mockReturnValue({ refresh } as unknown as ReturnType<typeof useRouter>);
});

describe('AccountRequests: requests', () => {
  it('lists requests with type, time and status, and filters by status', async () => {
    renderPage();
    expect(
      screen.getByRole('button', {
        name: 'Review request for maya.chen@example.com',
      }),
    ).toBeVisible();
    expect(
      screen.getByRole('button', {
        name: 'Request details for old@example.com',
      }),
    ).toBeVisible();
    expect(screen.getAllByText('Dec 18, 2026')).toHaveLength(2);
    expect(screen.getByText('2:26 PM UTC')).toBeInTheDocument();
    expect(screen.getByText('Dec 17, 2026')).toBeInTheDocument();
    expect(screen.getByText('2 pending requests')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Approved' }));
    expect(screen.queryByText('maya.chen@example.com')).not.toBeInTheDocument();
    expect(screen.getByText('old@example.com')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Declined' }));
    expect(screen.getByText('No declined requests')).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', { name: 'Show all requests' }),
    );
    expect(screen.getByText('maya.chen@example.com')).toBeInTheDocument();
  });

  it('approves a seat and shows the credentials once', async () => {
    fetchMock.mockResolvedValue(
      respond(200, {
        status: 'approved',
        emailed: false,
        credentials: { username: 'maya.chen', temporaryPassword: 'tmp-Pass-1' },
      }),
    );
    renderPage();
    await userEvent.click(
      screen.getByRole('button', {
        name: 'Review request for maya.chen@example.com',
      }),
    );
    const review = dialog('Review request');
    expect(
      within(review).getByText(/\$2\.00 daily AI allowance/),
    ).toBeVisible();
    await userEvent.click(
      within(review).getByRole('button', { name: 'Approve seat' }),
    );

    expect(fetchMock).toHaveBeenCalledWith('/api/admin/requests/r1', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'approve' }),
    });
    const done = await screen.findByRole('dialog', { name: 'Approved' });
    expect(within(done).getByText('tmp-Pass-1')).toBeInTheDocument();
    expect(within(done).getByRole('status')).toHaveTextContent(
      'send these to the person yourself',
    );
    expect(refresh).not.toHaveBeenCalled();
    await userEvent.click(within(done).getByRole('button', { name: 'Done' }));
    expect(refresh).toHaveBeenCalled();
  });

  it('declines only after a yes, and says whether they were told', async () => {
    fetchMock.mockResolvedValue(
      respond(200, { status: 'denied', emailed: true }),
    );
    renderPage();
    await userEvent.click(
      screen.getByRole('button', {
        name: 'Review request for noah.lee@example.com',
      }),
    );
    await userEvent.click(
      within(dialog('Review request')).getByRole('button', { name: 'Decline' }),
    );
    expect(fetchMock).not.toHaveBeenCalled();
    await userEvent.click(
      within(dialog('Decline request?')).getByRole('button', {
        name: 'Decline request',
      }),
    );
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({
      body: JSON.stringify({ action: 'deny' }),
    });
    expect(
      await screen.findByText('Declined. We emailed them.'),
    ).toBeInTheDocument();
  });

  it('shows the server’s refusal and keeps the request open', async () => {
    fetchMock.mockResolvedValue(
      respond(409, { error: 'Someone already decided this request.' }),
    );
    renderPage();
    await userEvent.click(
      screen.getByRole('button', {
        name: 'Review request for noah.lee@example.com',
      }),
    );
    const review = dialog('Review request');
    await userEvent.click(
      within(review).getByRole('button', { name: 'Approve reset' }),
    );
    expect(await within(review).findByRole('alert')).toHaveTextContent(
      'Someone already decided this request.',
    );
  });

  it('shows when a decided request was approved', async () => {
    renderPage();
    await userEvent.click(
      screen.getByRole('button', {
        name: 'Request details for old@example.com',
      }),
    );
    const details = dialog('Request details');
    expect(
      within(details).getByText('Approved', { selector: 'strong' }),
    ).toBeVisible();
    expect(
      within(details).queryByRole('button', { name: /Approve/ }),
    ).not.toBeInTheDocument();
  });
});

describe('AccountRequests: users', () => {
  it('lists users with role, password, allowance and seat, and searches them', async () => {
    renderPage();
    expect(screen.getByRole('heading', { name: /Users/ })).toHaveTextContent(
      '3',
    );
    expect(screen.getByText('$0.85 of $2.00')).toBeInTheDocument();
    expect(screen.getAllByText('No cap')).toHaveLength(2);

    await userEvent.type(
      screen.getByRole('searchbox', { name: 'Search users by name or email' }),
      'boss',
    );
    expect(screen.getByRole('button', { name: 'Manage boss' })).toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'Manage noah.lee' }),
    ).not.toBeInTheDocument();
    await userEvent.type(
      screen.getByRole('searchbox', { name: 'Search users by name or email' }),
      'zzz',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(
      screen.getByRole('button', { name: 'Manage noah.lee' }),
    ).toBeVisible();
  });

  it('saves a seat change and a new allowance, one request each', async () => {
    fetchMock.mockResolvedValue(respond(200, { ok: true }));
    renderPage();
    await userEvent.click(
      screen.getByRole('button', { name: 'Manage noah.lee' }),
    );
    const manage = dialog('Manage user');
    await userEvent.selectOptions(
      within(manage).getByRole('combobox', { name: 'Seat' }),
      'inactive',
    );
    expect(
      within(manage).getByText(/signed out on every device/),
    ).toBeVisible();
    const limit = within(manage).getByRole('spinbutton', {
      name: 'Daily limit ($)',
    });
    await userEvent.clear(limit);
    await userEvent.type(limit, '3.5');
    await userEvent.click(
      within(manage).getByRole('button', { name: 'Save changes' }),
    );

    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(fetchMock.mock.calls.map((call) => call[1]?.body)).toEqual([
      JSON.stringify({ active: false }),
      JSON.stringify({ dailyBudgetUsd: 3.5 }),
    ]);
    expect(await screen.findByText('User settings saved')).toBeInTheDocument();
  });

  it('refuses an empty or negative allowance without a request', async () => {
    renderPage();
    await userEvent.click(
      screen.getByRole('button', { name: 'Manage noah.lee' }),
    );
    const manage = dialog('Manage user');
    const limit = within(manage).getByRole('spinbutton', {
      name: 'Daily limit ($)',
    });
    await userEvent.clear(limit);
    await userEvent.click(
      within(manage).getByRole('button', { name: 'Save changes' }),
    );
    expect(within(manage).getByRole('alert')).toHaveTextContent(
      'Enter an amount from $0 to $1000.00.',
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sets a custom allowance back to the default', async () => {
    fetchMock.mockResolvedValue(respond(200, { ok: true }));
    renderPage(REQUESTS, [user({ dailyBudgetUsd: 5, customBudget: true })]);
    await userEvent.click(
      screen.getByRole('button', { name: 'Manage noah.lee' }),
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Use the default ($2.00)' }),
    );
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({
      method: 'PATCH',
      body: JSON.stringify({ dailyBudgetUsd: null }),
    });
  });

  describe('the file upload cap', () => {
    const MB = 1024 * 1024;

    async function openManage(
      overrides: Partial<UserItem> = {},
    ): Promise<ReturnType<typeof within>> {
      fetchMock.mockResolvedValue(respond(200, { ok: true }));
      renderPage(REQUESTS, [user(overrides)]);
      await userEvent.click(
        screen.getByRole('button', { name: 'Manage noah.lee' }),
      );
      return within(dialog('Manage user'));
    }

    function bodies(): unknown[] {
      return fetchMock.mock.calls.map(
        (call: [string, RequestInit]) =>
          JSON.parse(call[1].body as string) as unknown,
      );
    }

    async function fill(field: HTMLElement, value: string): Promise<void> {
      await userEvent.clear(field);
      if (value) await userEvent.type(field, value);
    }

    it('starts at the default, and saves a new size and character count', async () => {
      const manage = await openManage();
      expect(
        manage.getByRole('switch', { name: 'File upload cap' }),
      ).toBeChecked();
      const size = manage.getByRole('spinbutton', {
        name: 'Max file size (MB)',
      });
      const chars = manage.getByRole('spinbutton', { name: 'Max characters' });
      expect(size).toHaveValue(4);
      expect(chars).toHaveValue(20_000);

      await fill(size, '10.5');
      await fill(chars, '50000');
      await userEvent.click(
        manage.getByRole('button', { name: 'Save changes' }),
      );
      await waitFor(() => expect(refresh).toHaveBeenCalled());
      expect(bodies()).toEqual([
        {
          uploadCap: {
            uploadCapped: true,
            uploadMaxBytes: 10.5 * MB,
            uploadMaxChars: 50_000,
          },
        },
      ]);
    });

    it('turns the cap off, and keeps the sizes set before', async () => {
      const manage = await openManage({ uploadMaxBytes: 2 * MB });
      const toggle = manage.getByRole('switch', { name: 'File upload cap' });
      await userEvent.click(toggle);
      expect(toggle).not.toBeChecked();
      expect(manage.getByText('Off: no cap for this user')).toBeVisible();
      expect(
        manage.queryByRole('spinbutton', { name: 'Max characters' }),
      ).not.toBeInTheDocument();
      expect(fetchMock).not.toHaveBeenCalled();

      await userEvent.click(
        manage.getByRole('button', { name: 'Save changes' }),
      );
      await waitFor(() => expect(refresh).toHaveBeenCalled());
      expect(bodies()).toEqual([
        {
          uploadCap: {
            uploadCapped: false,
            uploadMaxBytes: 2 * MB,
            uploadMaxChars: null,
          },
        },
      ]);
    });

    it('turns the cap on again with the sizes set before', async () => {
      const manage = await openManage({
        uploadCapped: false,
        uploadMaxBytes: 2 * MB,
      });
      const toggle = manage.getByRole('switch', { name: 'File upload cap' });
      expect(toggle).not.toBeChecked();
      await userEvent.click(toggle);
      expect(
        manage.getByRole('spinbutton', { name: 'Max file size (MB)' }),
      ).toHaveValue(2);
    });

    it('goes back to the default, and keeps focus in the pop-up', async () => {
      const manage = await openManage({
        uploadMaxBytes: 2 * MB,
        uploadMaxChars: 5000,
      });
      await userEvent.click(
        manage.getByRole('button', { name: 'Fill in the default cap' }),
      );
      const size = manage.getByRole('spinbutton', {
        name: 'Max file size (MB)',
      });
      expect(size).toHaveValue(4);
      expect(size).toHaveFocus();
      await userEvent.click(
        manage.getByRole('button', { name: 'Save changes' }),
      );
      await waitFor(() => expect(refresh).toHaveBeenCalled());
      expect(bodies()).toEqual([
        {
          uploadCap: {
            uploadCapped: true,
            uploadMaxBytes: null,
            uploadMaxChars: null,
          },
        },
      ]);
    });

    it('refuses an empty field or one past the safety limit, with no request', async () => {
      const manage = await openManage();
      const size = manage.getByRole('spinbutton', {
        name: 'Max file size (MB)',
      });
      const save = manage.getByRole('button', { name: 'Save changes' });
      for (const bad of ['', '26']) {
        await fill(size, bad);
        await userEvent.click(save);
        expect(manage.getByRole('alert')).toHaveTextContent(
          'Enter a file size from 0.1 to 25 MB.',
        );
        expect(size).toHaveFocus();
        expect(size).toBeInvalid();
        expect(size).toHaveAccessibleDescription(
          /^Enter a file size from 0\.1 to 25 MB\./,
        );
      }
      // An edit takes the error away.
      await fill(size, '4');
      expect(manage.queryByRole('alert')).not.toBeInTheDocument();
      expect(size).toBeValid();
      const chars = manage.getByRole('spinbutton', { name: 'Max characters' });
      for (const bad of ['', '999', '500001']) {
        await fill(chars, bad);
        await userEvent.click(save);
        expect(manage.getByRole('alert')).toHaveTextContent(
          'Enter a whole number of characters from 1,000 to 500,000.',
        );
        expect(chars).toHaveFocus();
        expect(chars).toBeInvalid();
        expect(chars).toHaveAccessibleDescription(
          /^Enter a whole number of characters/,
        );
        expect(size).toBeValid();
      }
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('shows an admin at the safety limits, and saves only their cap', async () => {
      const manage = await openManage({
        role: 'admin',
        self: true,
        // Not a whole cent: the allowance must not be sent for an admin.
        dailyBudgetUsd: 2.005,
      });
      const toggle = manage.getByRole('switch', { name: 'File upload cap' });
      expect(toggle).toBeChecked();
      const size = manage.getByRole('spinbutton', {
        name: 'Max file size (MB)',
      });
      const chars = manage.getByRole('spinbutton', { name: 'Max characters' });
      expect(size).toHaveValue(25);
      expect(chars).toHaveValue(500_000);
      expect(
        manage.queryByRole('button', { name: 'Fill in the default cap' }),
      ).not.toBeInTheDocument();

      const save = manage.getByRole('button', { name: 'Save changes' });
      await fill(size, '26');
      await userEvent.click(save);
      expect(manage.getByRole('alert')).toHaveTextContent(
        'Enter a file size from 0.1 to 25 MB.',
      );
      expect(size).toHaveFocus();
      expect(fetchMock).not.toHaveBeenCalled();

      // 4 MB is a user's default, so for an admin it is saved as a size.
      await fill(size, '4');
      await userEvent.click(save);
      await waitFor(() => expect(refresh).toHaveBeenCalled());
      expect(bodies()).toEqual([
        {
          uploadCap: {
            uploadCapped: true,
            uploadMaxBytes: 4 * MB,
            uploadMaxChars: null,
          },
        },
      ]);
    });

    it('turns an admin’s cap off', async () => {
      const manage = await openManage({ role: 'admin', self: true });
      await userEvent.click(
        manage.getByRole('switch', { name: 'File upload cap' }),
      );
      await userEvent.click(
        manage.getByRole('button', { name: 'Save changes' }),
      );
      await waitFor(() => expect(refresh).toHaveBeenCalled());
      expect(bodies()).toEqual([
        {
          uploadCap: {
            uploadCapped: false,
            uploadMaxBytes: null,
            uploadMaxChars: null,
          },
        },
      ]);
    });

    it('sends nothing when nothing changed', async () => {
      const manage = await openManage({ uploadMaxBytes: 2 * MB });
      await userEvent.click(
        manage.getByRole('button', { name: 'Save changes' }),
      );
      await waitFor(() => expect(refresh).toHaveBeenCalled());
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe('the text limits', () => {
    async function openManage(
      overrides: Partial<UserItem> = {},
    ): Promise<ReturnType<typeof within>> {
      fetchMock.mockResolvedValue(respond(200, { ok: true }));
      renderPage(REQUESTS, [user(overrides)]);
      await userEvent.click(
        screen.getByRole('button', { name: 'Manage noah.lee' }),
      );
      return within(dialog('Manage user'));
    }
    const field = (
      manage: ReturnType<typeof within>,
      name: RegExp,
    ): HTMLElement => manage.getByRole('spinbutton', { name });

    it.each(['user', 'admin'] as const)(
      'shows each one for a %s, and saves the changed ones',
      async (role) => {
        const manage = await openManage({ role, subjectMaxChars: 2000 });
        const question = field(manage, /Question about a page/);
        const subject = field(manage, /Lesson subject/);
        const followup = field(manage, /Question in a lesson/);
        expect(question).toHaveValue(300);
        expect(subject).toHaveValue(2000);
        expect(followup).toHaveValue(1000);

        await userEvent.clear(question);
        await userEvent.type(question, '750');
        // Empty is the default again.
        await userEvent.clear(subject);
        await userEvent.click(
          manage.getByRole('button', { name: 'Save changes' }),
        );
        await waitFor(() => expect(refresh).toHaveBeenCalled());
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({
          method: 'PATCH',
          body: JSON.stringify({
            textCap: {
              questionMaxChars: 750,
              subjectMaxChars: null,
              followupMaxChars: null,
            },
          }),
        });
      },
    );

    it('refuses a number out of range, with no request', async () => {
      const manage = await openManage();
      const followup = field(manage, /Question in a lesson/);
      for (const bad of ['149', '500001']) {
        await userEvent.clear(followup);
        await userEvent.type(followup, bad);
        await userEvent.click(
          manage.getByRole('button', { name: 'Save changes' }),
        );
        expect(manage.getByRole('alert')).toHaveTextContent(
          'Enter a whole number of characters from 150 to 500,000.',
        );
        expect(followup).toHaveFocus();
        expect(followup).toBeInvalid();
        expect(field(manage, /Lesson subject/)).toBeValid();
      }
      await userEvent.type(followup, '{Backspace}');
      expect(manage.queryByRole('alert')).not.toBeInTheDocument();
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  it('resets a password after a yes and shows the new one', async () => {
    fetchMock.mockResolvedValue(
      respond(200, {
        emailed: true,
        credentials: { username: 'noah.lee', temporaryPassword: 'new-Pass-9' },
      }),
    );
    renderPage();
    await userEvent.click(
      screen.getByRole('button', { name: 'Manage noah.lee' }),
    );
    await userEvent.click(
      within(dialog('Manage user')).getByRole('button', {
        name: 'Reset password',
      }),
    );
    await userEvent.click(
      within(dialog('Reset password?')).getByRole('button', {
        name: 'Reset password',
      }),
    );
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/users/u1/reset', {
      method: 'POST',
    });
    expect(await screen.findByText('new-Pass-9')).toBeInTheDocument();
  });

  it('opens a pending reset request instead of resetting twice', async () => {
    renderPage(REQUESTS, [user({ pendingResetId: 'r2' })]);
    await userEvent.click(
      screen.getByRole('button', { name: 'Manage noah.lee' }),
    );
    await userEvent.click(
      within(dialog('Manage user')).getByRole('button', {
        name: 'Reset password',
      }),
    );
    expect(
      within(dialog('Review request')).getByRole('button', {
        name: 'Approve reset',
      }),
    ).toBeVisible();
  });

  it('deletes a user after a yes', async () => {
    fetchMock.mockResolvedValue(respond(200, { ok: true }));
    renderPage();
    await userEvent.click(
      screen.getByRole('button', { name: 'Manage noah.lee' }),
    );
    await userEvent.click(
      within(dialog('Manage user')).getByRole('button', {
        name: 'Delete user',
      }),
    );
    await userEvent.click(
      within(dialog('Delete noah.lee?')).getByRole('button', {
        name: 'Delete user',
      }),
    );
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/users/u1', {
      method: 'DELETE',
    });
    expect(await screen.findByText('noah.lee deleted')).toBeInTheDocument();
  });

  it('keeps admins protected, and lets the signed-in admin change their password', async () => {
    fetchMock.mockResolvedValue(respond(200, { ok: true }));
    renderPage();
    await userEvent.click(
      screen.getByRole('button', { name: 'Manage other.admin' }),
    );
    let manage = dialog('Manage user');
    expect(within(manage).getByText('Always active')).toBeVisible();
    expect(within(manage).getByText('npm run admin:create')).toBeVisible();
    expect(
      within(manage).queryByRole('button', { name: /Delete/ }),
    ).not.toBeInTheDocument();
    await userEvent.click(
      within(manage).getByRole('button', { name: 'Cancel' }),
    );

    await userEvent.click(screen.getByRole('button', { name: 'Manage boss' }));
    manage = dialog('Manage user');
    await userEvent.click(
      within(manage).getByRole('button', { name: 'Change password' }),
    );
    const change = dialog('Change password');
    await userEvent.type(
      within(change).getByLabelText('Current password'),
      'old-password-1',
    );
    await userEvent.type(
      within(change).getByLabelText('New password'),
      'a-much-longer-one',
    );
    await userEvent.click(
      within(change).getByRole('button', { name: 'Change password' }),
    );
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        currentPassword: 'old-password-1',
        newPassword: 'a-much-longer-one',
      }),
    });
    expect(await screen.findByText('Password changed')).toBeInTheDocument();
  });
});

describe('AccountRequests: errors and work in progress', () => {
  it('keeps the review open while approving, so the one-time password is not lost', async () => {
    let answer: (response: Response) => void = () => undefined;
    fetchMock.mockReturnValue(
      new Promise<Response>((resolve) => {
        answer = resolve;
      }),
    );
    renderPage();
    await userEvent.click(
      screen.getByRole('button', {
        name: 'Review request for maya.chen@example.com',
      }),
    );
    const review = dialog('Review request');
    await userEvent.click(
      within(review).getByRole('button', { name: 'Approve seat' }),
    );
    // While it works, Cancel and × cannot close it.
    expect(
      within(review).getByRole('button', { name: 'Cancel' }),
    ).toBeDisabled();
    expect(
      within(review).getByRole('button', { name: 'Close' }),
    ).toBeDisabled();

    answer(
      respond(200, {
        status: 'approved',
        emailed: false,
        credentials: { username: 'maya.chen', temporaryPassword: 'tmp-Pass-1' },
      }),
    );
    expect(await screen.findByText('tmp-Pass-1')).toBeInTheDocument();
  });

  it('says when a declined person was not told', async () => {
    fetchMock.mockResolvedValue(
      respond(200, { status: 'denied', emailed: false }),
    );
    renderPage();
    await userEvent.click(
      screen.getByRole('button', {
        name: 'Review request for noah.lee@example.com',
      }),
    );
    await userEvent.click(
      within(dialog('Review request')).getByRole('button', { name: 'Decline' }),
    );
    await userEvent.click(
      within(dialog('Decline request?')).getByRole('button', {
        name: 'Decline request',
      }),
    );
    expect(
      await screen.findByText(
        'Declined. The email did not go out, so they were not told.',
      ),
    ).toBeInTheDocument();
  });

  it('shows a refused seat change and keeps the dialog open', async () => {
    fetchMock.mockResolvedValue(
      respond(409, { error: 'Admins cannot be changed here.' }),
    );
    renderPage();
    await userEvent.click(
      screen.getByRole('button', { name: 'Manage noah.lee' }),
    );
    const manage = dialog('Manage user');
    await userEvent.selectOptions(
      within(manage).getByRole('combobox', { name: 'Seat' }),
      'inactive',
    );
    await userEvent.click(
      within(manage).getByRole('button', { name: 'Save changes' }),
    );
    expect(await within(manage).findByRole('alert')).toHaveTextContent(
      'Admins cannot be changed here.',
    );
    expect(dialog('Manage user')).toBeInTheDocument();
    expect(screen.queryByText('User settings saved')).toBeNull();
  });

  it('shows an error and no password when a reset gives none or fails', async () => {
    renderPage();
    await userEvent.click(
      screen.getByRole('button', { name: 'Manage noah.lee' }),
    );
    await userEvent.click(
      within(dialog('Manage user')).getByRole('button', {
        name: 'Reset password',
      }),
    );
    const confirm = dialog('Reset password?');

    // A 200 with no credentials.
    fetchMock.mockResolvedValueOnce(respond(200, { emailed: false }));
    await userEvent.click(
      within(confirm).getByRole('button', { name: 'Reset password' }),
    );
    expect(await within(confirm).findByRole('alert')).toHaveTextContent(
      'It failed. Try again.',
    );

    // The network fails.
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    await userEvent.click(
      within(confirm).getByRole('button', { name: 'Reset password' }),
    );
    expect(await within(confirm).findByRole('alert')).toHaveTextContent(
      'The request failed. Check your connection and try again.',
    );
    expect(screen.queryByRole('dialog', { name: 'Password reset' })).toBeNull();
  });

  it('keeps the own password form open with the server error', async () => {
    fetchMock.mockResolvedValue(
      respond(400, { error: 'The current password is wrong.' }),
    );
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'Manage boss' }));
    await userEvent.click(
      within(dialog('Manage user')).getByRole('button', {
        name: 'Change password',
      }),
    );
    const change = dialog('Change password');
    await userEvent.type(
      within(change).getByLabelText('Current password'),
      'wrong-password',
    );
    await userEvent.type(
      within(change).getByLabelText('New password'),
      'a-much-longer-one',
    );
    await userEvent.click(
      within(change).getByRole('button', { name: 'Change password' }),
    );
    expect(await within(change).findByRole('alert')).toHaveTextContent(
      'The current password is wrong.',
    );
    expect(screen.queryByText('Password changed')).toBeNull();
  });
});
