import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { UserSeatControls } from './user-seat-controls';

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

function renderRow(active = true): void {
  render(
    <table>
      <tbody>
        <tr>
          <UserSeatControls userId={USER_ID} username='ana' active={active} />
        </tr>
      </tbody>
    </table>,
  );
}

describe('UserSeatControls', () => {
  it('asks before deactivating, and does nothing on Cancel', async () => {
    renderRow();
    const select = screen.getByLabelText('Seat of ana');
    await userEvent.selectOptions(select, 'deactivated');

    expect(
      screen.getByRole('dialog', { name: 'Deactivate ana?' }),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(fetchMock).not.toHaveBeenCalled();
    expect(select).toHaveValue('active');
  });

  it('deactivates on Yes and shows the new status', async () => {
    fetchMock.mockReturnValue(reply(200, { active: false }));
    renderRow();
    const select = screen.getByLabelText('Seat of ana');
    await userEvent.selectOptions(select, 'deactivated');
    await userEvent.click(
      screen.getByRole('button', { name: 'Yes, deactivate' }),
    );

    expect(fetchMock).toHaveBeenCalledWith(`/api/admin/users/${USER_ID}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ active: false }),
    });
    expect(select).toHaveValue('deactivated');
    expect(refresh).toHaveBeenCalled();
  });

  it('asks before activating a deactivated seat', async () => {
    renderRow(false);
    await userEvent.selectOptions(
      screen.getByLabelText('Seat of ana'),
      'active',
    );
    expect(
      screen.getByRole('dialog', { name: 'Activate ana?' }),
    ).toBeInTheDocument();
  });

  it('deletes on Yes', async () => {
    fetchMock.mockReturnValue(reply(200, { deleted: true }));
    renderRow();
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(
      screen.getByRole('dialog', { name: 'Delete ana?' }),
    ).toHaveTextContent('cannot be undone');
    await userEvent.click(screen.getByRole('button', { name: 'Yes, delete' }));

    expect(fetchMock).toHaveBeenCalledWith(`/api/admin/users/${USER_ID}`, {
      method: 'DELETE',
    });
    expect(refresh).toHaveBeenCalled();
  });

  it('keeps the pop-up open with the error when the server refuses', async () => {
    fetchMock.mockReturnValue(
      reply(409, { error: 'Admin accounts cannot be deactivated or deleted.' }),
    );
    renderRow();
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await userEvent.click(screen.getByRole('button', { name: 'Yes, delete' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Admin accounts cannot be deactivated or deleted.',
    );
    expect(refresh).not.toHaveBeenCalled();
  });
});
