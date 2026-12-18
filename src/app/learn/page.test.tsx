import { render, screen } from '@testing-library/react';

import LearnPage from './page';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn() }),
}));

describe('Learn page', () => {
  it('shows the title and the lesson form', () => {
    render(<LearnPage />);
    expect(screen.getByRole('heading', { name: 'Learn' })).toBeInTheDocument();
    expect(screen.getByLabelText('Subject')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Start the lesson' }),
    ).toBeInTheDocument();
  });

  it('says lessons have no sources to check', () => {
    render(<LearnPage />);
    expect(screen.getByText(/no sources to check/)).toBeInTheDocument();
  });

  it('never names the AI vendor or model', () => {
    const { container } = render(<LearnPage />);
    expect(container.textContent).not.toMatch(
      /claude|haiku|sonnet|opus|anthropic/i,
    );
  });
});
