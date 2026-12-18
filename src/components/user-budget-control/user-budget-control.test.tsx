import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { UserBudgetControl } from './user-budget-control';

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
  fetchMock.mockReset();
  refresh.mockReset();
  global.fetch = fetchMock;
});

const USER_ID = '3f1e2d4c-5b6a-4789-9abc-def012345678';

function renderRow(custom = false, budgetUsd = 2): void {
  render(
    <table>
      <tbody>
        <tr>
          <UserBudgetControl
            userId={USER_ID}
            username='ana'
            budgetUsd={budgetUsd}
            spentUsd={0.4}
            custom={custom}
            defaultUsd={2}
          />
        </tr>
      </tbody>
    </table>,
  );
}

describe('UserBudgetControl', () => {
  it('shows today’s spend against the allowance', () => {
    renderRow();
    expect(screen.getByText(/Used \$0\.40 of \$2\.00 today/)).toHaveTextContent(
      '(default)',
    );
  });

  it('saves a new allowance and reloads the table', async () => {
    fetchMock.mockReturnValueOnce(reply(200, { dailyBudgetUsd: 5 }));
    renderRow();

    const field = screen.getByLabelText(
      'Daily AI allowance for ana, in dollars',
    );
    await userEvent.clear(field);
    await userEvent.type(field, '5');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(fetchMock).toHaveBeenCalledWith(`/api/admin/users/${USER_ID}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dailyBudgetUsd: 5 }),
    });
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Saved. It applies from their next request.',
    );
    expect(refresh).toHaveBeenCalled();
  });

  it('does not save $0 from an empty field', async () => {
    renderRow();
    const field = screen.getByLabelText(
      'Daily AI allowance for ana, in dollars',
    );
    await userEvent.clear(field);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect((field as HTMLInputElement).checkValidity()).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('goes back to the default allowance', async () => {
    fetchMock.mockReturnValueOnce(reply(200, { dailyBudgetUsd: null }));
    renderRow(true, 5);

    await userEvent.click(
      screen.getByRole('button', { name: 'Use the default ($2.00)' }),
    );

    expect(fetchMock).toHaveBeenCalledWith(
      `/api/admin/users/${USER_ID}`,
      expect.objectContaining({
        body: JSON.stringify({ dailyBudgetUsd: null }),
      }),
    );
  });

  it('shows the server error and sends nothing for an amount out of range', async () => {
    renderRow();
    const field = screen.getByLabelText(
      'Daily AI allowance for ana, in dollars',
    );
    await userEvent.clear(field);
    await userEvent.type(field, '5000');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    // The browser's own check (max 1000) stops the form before it sends.
    expect((field as HTMLInputElement).checkValidity()).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();

    fetchMock.mockReturnValueOnce(reply(403, { error: 'Admins only.' }));
    await userEvent.clear(field);
    await userEvent.type(field, '3');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Admins only.');
  });
});
