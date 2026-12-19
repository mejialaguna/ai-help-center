import { render, screen } from '@testing-library/react';

import { SettingsView } from './settings-view';

describe('SettingsView', () => {
  it('gives a user the reset request button', () => {
    render(<SettingsView username='ana' isAdmin={false} />);
    expect(screen.getByText('ana')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Request a password reset' }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/that is you/)).toBeNull();
  });

  it('gives an admin no reset request: it would come back to them', () => {
    render(<SettingsView username='boss' isAdmin />);
    expect(
      screen.queryByRole('button', { name: 'Request a password reset' }),
    ).toBeNull();
    expect(screen.getByText(/that is you/)).toBeInTheDocument();
    // The admin still changes their password here.
    expect(
      screen.getByRole('button', { name: 'Change password' }),
    ).toBeInTheDocument();
  });
});
