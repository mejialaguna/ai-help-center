import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { SessionControls } from './session-controls';

const refresh = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));

const fetchMock = jest.fn();

beforeEach(() => {
  fetchMock.mockReset();
  refresh.mockReset();
  global.fetch = fetchMock;
  fetchMock.mockResolvedValue({
    ok: true,
    status: 200,
    json: () => Promise.resolve({ ok: true }),
  } as Response);
});

describe('SessionControls', () => {
  it('sends a rename and refreshes the list', async () => {
    render(<SessionControls slug='refunds-abc123' name='Refund rules' />);
    await userEvent.click(screen.getByRole('button', { name: 'Rename' }));
    const input = screen.getByLabelText('New name');
    await userEvent.clear(input);
    await userEvent.type(input, 'Mine');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/sessions/refunds-abc123',
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({ name: 'Mine' }),
      }),
    );
    expect(refresh).toHaveBeenCalled();
  });

  it('opens Rename with the name shown now, after a blank save', async () => {
    const { rerender } = render(
      <SessionControls slug='refunds-abc123' name='Refund rules' />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Rename' }));
    await userEvent.clear(screen.getByLabelText('New name'));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    // The server put the title back; the list passes it in again.
    rerender(<SessionControls slug='refunds-abc123' name='Refund rules' />);

    await userEvent.click(screen.getByRole('button', { name: 'Rename' }));
    expect(screen.getByLabelText('New name')).toHaveValue('Refund rules');
  });
});
