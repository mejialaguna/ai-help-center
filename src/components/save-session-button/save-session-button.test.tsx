import { useRouter } from 'next/navigation';

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { SaveSessionButton } from './save-session-button';

jest.mock('next/navigation', () => ({ useRouter: jest.fn() }));

const refresh = jest.fn();
const fetchMock = jest.fn();

beforeEach(() => {
  refresh.mockReset();
  fetchMock.mockReset();
  global.fetch = fetchMock;
  jest
    .mocked(useRouter)
    .mockReturnValue({ refresh } as unknown as ReturnType<typeof useRouter>);
});

describe('SaveSessionButton', () => {
  it('saves the session, then takes it out again', async () => {
    fetchMock.mockResolvedValue({ ok: true } as Response);
    render(<SaveSessionButton slug='refunds-abc' favorite={false} />);

    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(fetchMock).toHaveBeenLastCalledWith('/api/sessions/refunds-abc', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ favorite: true }),
    });
    expect(screen.getByRole('button', { name: 'Saved' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    await userEvent.click(screen.getByRole('button', { name: 'Saved' }));
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/sessions/refunds-abc',
      expect.objectContaining({ body: JSON.stringify({ favorite: false }) }),
    );
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('goes back when the server refuses', async () => {
    fetchMock.mockResolvedValue({ ok: false } as Response);
    render(<SaveSessionButton slug='refunds-abc' favorite={false} />);

    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(
      await screen.findByText('Could not save that change. Try again.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });

  it('says so when the session was deleted meanwhile, and reloads the page', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 404 } as Response);
    render(<SaveSessionButton slug='refunds-abc' favorite={false} />);

    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(
      await screen.findByText('This session no longer exists.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(refresh).toHaveBeenCalled();
  });
});
