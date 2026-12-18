import { usePathname } from 'next/navigation';

import { act, render, screen } from '@testing-library/react';

import { DEMO_NOTICE_MS, DemoNotice } from './demo-notice';

jest.mock('next/navigation', () => ({ usePathname: jest.fn() }));

const pathname = jest.mocked(usePathname);

function wait(ms: number): void {
  act(() => {
    jest.advanceTimersByTime(ms);
  });
}

describe('DemoNotice', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    pathname.mockReturnValue('/demo');
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('says the articles are made up for testing', () => {
    render(<DemoNotice />);

    expect(screen.getByText(/made up for testing/)).toBeInTheDocument();
  });

  it('hides the whole banner after five seconds', () => {
    const { container } = render(<DemoNotice />);

    wait(DEMO_NOTICE_MS - 1);
    expect(
      screen.getByRole('link', { name: 'Fernhill Help Center' }),
    ).toBeInTheDocument();

    wait(1);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows again for five seconds on each new page', () => {
    const { container, rerender } = render(<DemoNotice />);
    wait(DEMO_NOTICE_MS);
    expect(container).toBeEmptyDOMElement();

    pathname.mockReturnValue('/demo/articles/payment-reminders');
    rerender(<DemoNotice />);
    expect(screen.getByText(/made up for testing/)).toBeInTheDocument();

    wait(DEMO_NOTICE_MS);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows again on a page the reader saw before', () => {
    const { container, rerender } = render(<DemoNotice />);
    wait(DEMO_NOTICE_MS);

    pathname.mockReturnValue('/demo/articles/payment-reminders');
    rerender(<DemoNotice />);
    wait(1000);

    // Back to /demo before the article's timer ends.
    pathname.mockReturnValue('/demo');
    rerender(<DemoNotice />);
    expect(screen.getByText(/made up for testing/)).toBeInTheDocument();

    wait(DEMO_NOTICE_MS);
    expect(container).toBeEmptyDOMElement();
  });
});
