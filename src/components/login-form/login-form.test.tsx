import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { LoginForm } from './login-form';

const fetchMock = jest.fn();

beforeEach(() => {
  fetchMock.mockReset();
  global.fetch = fetchMock;
});

describe('LoginForm', () => {
  it('signs in with a username and password', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 401,
      json: () => Promise.resolve({ error: 'Wrong username or password.' }),
    } as Response);
    render(<LoginForm />);

    await userEvent.type(screen.getByLabelText('Username'), 'ana');
    await userEvent.type(screen.getByLabelText('Password'), 'secret words');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth/login',
      expect.objectContaining({
        body: JSON.stringify({ username: 'ana', password: 'secret words' }),
      }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Wrong username or password.',
    );
  });

  it('opens the reset request dialog for a forgotten password', async () => {
    render(<LoginForm />);
    await userEvent.click(
      screen.getByRole('button', {
        name: 'Forgot your password? Request a reset',
      }),
    );
    expect(
      screen.getByRole('dialog', { name: 'Forgot your password?' }),
    ).toBeInTheDocument();
  });

  it('opens the seat request dialog instead of a sign-up page', async () => {
    render(<LoginForm />);
    await userEvent.click(
      screen.getByRole('button', { name: 'Request a seat' }),
    );
    expect(
      screen.getByRole('dialog', { name: 'Request a seat' }),
    ).toBeInTheDocument();
  });
});
