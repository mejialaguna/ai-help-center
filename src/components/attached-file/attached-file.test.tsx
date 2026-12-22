import { render, screen } from '@testing-library/react';

import { AttachedFile } from './attached-file';

describe('AttachedFile', () => {
  it('shows the name, type and size, and opens the file in a new tab', () => {
    render(
      <AttachedFile
        slug='refunds-abc123'
        file={{ name: 'Refunds.pdf', type: 'application/pdf', bytes: 2048 }}
      />,
    );
    expect(screen.getByText('Attached file')).toBeInTheDocument();
    expect(screen.getByText('Refunds.pdf')).toBeInTheDocument();
    expect(screen.getByText('PDF · 2 KB')).toBeInTheDocument();
    const open = screen.getByRole('link', {
      name: 'Open Refunds.pdf (opens in a new tab)',
    });
    expect(open).toHaveAttribute('href', '/api/sessions/refunds-abc123/file');
    expect(open).toHaveAttribute('target', '_blank');
    expect(open).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('names an image by its type', () => {
    render(
      <AttachedFile
        slug='invoice-abc123'
        file={{
          name: 'invoice.webp',
          type: 'image/webp',
          bytes: 3 * 1024 * 1024,
        }}
      />,
    );
    expect(screen.getByText('WebP image · 3.0 MB')).toBeInTheDocument();
  });
});
