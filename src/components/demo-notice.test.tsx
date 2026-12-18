import { act, render, screen } from '@testing-library/react';

import { DEMO_NOTICE_MS, DemoNotice } from './demo-notice';

describe('DemoNotice', () => {
  beforeEach(() => {
    jest.useFakeTimers();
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

    act(() => {
      jest.advanceTimersByTime(DEMO_NOTICE_MS - 1);
    });
    expect(
      screen.getByRole('link', { name: 'Fernhill Help Center' }),
    ).toBeInTheDocument();

    act(() => {
      jest.advanceTimersByTime(1);
    });
    expect(container).toBeEmptyDOMElement();
  });
});
