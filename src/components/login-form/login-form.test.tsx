import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { afterSignIn, LoginForm } from './login-form';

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
  global.fetch = fetchMock;
});

describe('LoginForm', () => {
  it('signs in with a username and password', async () => {
    fetchMock.mockReturnValue(
      reply(401, { error: 'Wrong username or password.' }),
    );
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
    // A wrong password is cleared; the username stays.
    expect(screen.getByLabelText('Password')).toHaveValue('');
    expect(screen.getByLabelText('Username')).toHaveValue('ana');
  });

  it('shows and hides the password', async () => {
    render(<LoginForm />);
    const field = screen.getByLabelText('Password');
    expect(field).toHaveAttribute('type', 'password');
    await userEvent.click(
      screen.getByRole('button', { name: 'Show password' }),
    );
    expect(field).toHaveAttribute('type', 'text');
    await userEvent.click(
      screen.getByRole('button', { name: 'Hide password' }),
    );
    expect(field).toHaveAttribute('type', 'password');
  });

  it('asks the admin for a reset in the same box, and goes back', async () => {
    fetchMock.mockReturnValue(
      reply(201, { message: 'Your request is with the admin.' }),
    );
    render(<LoginForm />);
    await userEvent.click(
      screen.getByRole('button', { name: 'Forgot password?' }),
    );
    expect(
      screen.getByRole('heading', { name: 'Request a reset' }),
    ).toHaveFocus();

    await userEvent.type(
      screen.getByLabelText('Email address'),
      'ana@example.com',
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Request password reset' }),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/account-requests',
      expect.objectContaining({
        body: expect.stringContaining('"kind":"reset"') as unknown,
      }),
    );
    expect(
      await screen.findByText('Your request is with the admin.'),
    ).toBeInTheDocument();

    await userEvent.click(
      screen.getByRole('button', { name: 'Back to sign in' }),
    );
    expect(screen.getByRole('heading', { name: 'Sign in' })).toHaveFocus();
  });

  it('offers a seat request when the email has no account', async () => {
    fetchMock.mockReturnValue(
      reply(409, { error: 'No account uses this email.', code: 'no_account' }),
    );
    render(<LoginForm />);
    await userEvent.click(
      screen.getByRole('button', { name: 'Forgot password?' }),
    );
    await userEvent.type(
      screen.getByLabelText('Email address'),
      'new@example.com',
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Request password reset' }),
    );
    await userEvent.click(
      await screen.findByRole('button', { name: 'Request a seat instead' }),
    );
    expect(
      screen.getByRole('heading', { name: 'Request a seat' }),
    ).toBeInTheDocument();
    // The email the person typed stays.
    expect(screen.getByLabelText('Email address')).toHaveValue(
      'new@example.com',
    );
  });

  it('brings the send button back when the email changes after the offer', async () => {
    fetchMock.mockReturnValue(
      reply(409, { error: 'No account uses this email.', code: 'no_account' }),
    );
    render(<LoginForm />);
    await userEvent.click(
      screen.getByRole('button', { name: 'Forgot password?' }),
    );
    await userEvent.type(
      screen.getByLabelText('Email address'),
      'new@example.com',
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Request password reset' }),
    );
    await screen.findByRole('button', { name: 'Request a seat instead' });
    expect(
      screen.queryByRole('button', { name: 'Request password reset' }),
    ).toBeNull();

    await userEvent.type(screen.getByLabelText('Email address'), 'x');
    expect(
      screen.getByRole('button', { name: 'Request password reset' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Request a seat instead' }),
    ).toBeNull();
  });

  it('opens the seat request instead of a sign-up page', async () => {
    render(<LoginForm />);
    await userEvent.click(
      screen.getByRole('button', { name: 'Request a seat' }),
    );
    expect(
      screen.getByRole('heading', { name: 'Request a seat' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Request a seat' }),
    ).toHaveAttribute('type', 'submit');
  });
});

describe('afterSignIn', () => {
  it('opens the page the person came from', () => {
    expect(afterSignIn({ role: 'user' }, '/learn')).toBe('/learn');
    expect(afterSignIn({ role: 'admin' }, '/dashboard')).toBe('/dashboard');
  });

  it('sends a temporary password to choose its own first, even with a next page', () => {
    expect(
      afterSignIn({ role: 'user', mustChangePassword: true }, '/learn'),
    ).toBe('/account/password');
  });

  it('opens the requests for an admin and the home page for a user by default', () => {
    expect(afterSignIn({ role: 'admin' }, undefined)).toBe('/admin/requests');
    expect(afterSignIn({ role: 'user' }, undefined)).toBe('/');
  });
});
