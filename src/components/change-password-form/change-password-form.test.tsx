import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { ACCOUNT_CHANGED_EVENT } from '@/components/use-usage';

import { ChangePasswordForm } from './change-password-form';

const fetchMock = jest.fn();

beforeEach(() => {
  fetchMock.mockReset();
  global.fetch = fetchMock;
});

describe('ChangePasswordForm', () => {
  it('tells the header the account changed after a new password', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ ok: true }),
    } as Response);
    const listener = jest.fn();
    window.addEventListener(ACCOUNT_CHANGED_EVENT, listener);
    render(<ChangePasswordForm required />);

    await userEvent.type(screen.getByLabelText('Temporary password'), 'temp');
    await userEvent.type(
      screen.getByLabelText('New password'),
      'a long new password',
    );
    await userEvent.type(
      screen.getByLabelText('New password again'),
      'a long new password',
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Change password' }),
    );

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Your password is changed.',
    );
    expect(listener).toHaveBeenCalledTimes(1);
    window.removeEventListener(ACCOUNT_CHANGED_EVENT, listener);
  });
});
