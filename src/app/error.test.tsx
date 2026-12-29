import { Suspense, use, useState } from 'react';
import type { ReactNode } from 'react';

import { act, render, screen } from '@testing-library/react';

import ErrorPage from './error';

/** Clicks in an awaited act, so a page that suspends in it is waited for. */
async function press(button: HTMLElement): Promise<void> {
  await act(async () => {
    button.focus();
    button.click();
    await Promise.resolve();
  });
}

describe('ErrorPage', () => {
  it('says what to do next, and never shows the error itself', () => {
    render(
      <ErrorPage
        error={new Error('password authentication failed for user "neon"')}
        retry={jest.fn()}
      />,
    );
    expect(
      screen.getByRole('heading', { level: 1, name: 'This page did not load' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Something went wrong on our side. Try again in a moment.',
    );
    expect(
      screen.getByRole('link', { name: 'Go to the home page' }),
    ).toHaveAttribute('href', '/');
    expect(document.body).not.toHaveTextContent('password authentication');
  });

  it('tries once at a time, keeps focus while it tries, then shows the page', async () => {
    const retried = jest.fn();
    let arrive: (text: string) => void = () => undefined;
    // As Next.js does: the new page suspends until the server has answered.
    function Boundary(): ReactNode {
      const [page, setPage] = useState<Promise<string> | null>(null);
      if (page) {
        return <p>{use(page)}</p>;
      }
      return (
        <ErrorPage
          error={new Error('down')}
          retry={() => {
            retried();
            setPage(
              new Promise((resolve) => {
                arrive = resolve;
              }),
            );
          }}
        />
      );
    }
    render(
      <Suspense>
        <Boundary />
      </Suspense>,
    );
    await press(screen.getByRole('button', { name: 'Try again' }));
    const trying = screen.getByRole('button', { name: 'Trying…' });
    expect(trying).toHaveAttribute('aria-disabled', 'true');
    expect(trying).toHaveFocus();
    await press(trying);
    expect(retried).toHaveBeenCalledTimes(1);

    await act(async () => {
      arrive('My sessions');
      await Promise.resolve();
    });
    expect(await screen.findByText('My sessions')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
