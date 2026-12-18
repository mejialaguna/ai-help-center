import { render, screen } from '@testing-library/react';

import { CredentialsBox } from './credentials-box';

const credentials = { username: 'reader42', temporaryPassword: 'tmp-Pass-123' };

describe('CredentialsBox', () => {
  it('shows the username and the temporary password', () => {
    render(<CredentialsBox credentials={credentials} emailed />);
    expect(screen.getByText('reader42')).toBeInTheDocument();
    expect(screen.getByText('tmp-Pass-123')).toBeInTheDocument();
    expect(screen.getByText(/Shown once\./)).toBeInTheDocument();
  });

  it('says the credentials were emailed', () => {
    render(<CredentialsBox credentials={credentials} emailed />);
    expect(screen.getByRole('status')).toHaveTextContent(
      'Done. These were emailed to the person.',
    );
  });

  it('tells the admin to send them when email is not set up', () => {
    render(<CredentialsBox credentials={credentials} emailed={false} />);
    expect(screen.getByRole('status')).toHaveTextContent(
      'Done. Email is not set up: send these to the person yourself.',
    );
  });
});
