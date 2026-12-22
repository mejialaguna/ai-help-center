import { useState } from 'react';
import type { ReactNode } from 'react';

import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { Modal, useToast } from './modal';

function Opener({ busy = false }: { busy?: boolean }): ReactNode {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState('one');
  return (
    <>
      <button type='button' onClick={() => setOpen(true)}>
        Open
      </button>
      {open && (
        <Modal
          title='Example'
          onClose={() => setOpen(false)}
          busy={busy}
          view={step}
        >
          {step === 'one' && (
            <button type='button' onClick={() => setStep('two')}>
              Next step
            </button>
          )}
          <button type='button' onClick={() => setOpen(false)}>
            Done
          </button>
        </Modal>
      )}
    </>
  );
}

describe('Modal', () => {
  it('keeps a long title small, so the content stays in view', () => {
    const { rerender } = render(
      <Modal title={'x'.repeat(120)} onClose={jest.fn()}>
        Content
      </Modal>,
    );
    expect(screen.getByRole('heading')).not.toHaveClass('line-clamp-4');

    rerender(
      <Modal title={'x'.repeat(121)} onClose={jest.fn()}>
        Content
      </Modal>,
    );
    expect(screen.getByRole('heading')).toHaveClass('line-clamp-4', 'text-lg');
  });

  it('gives focus back to the button that opened it', async () => {
    render(<Opener />);
    await userEvent.click(screen.getByRole('button', { name: 'Open' }));
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'Open' })).toHaveFocus();
  });

  it('moves focus to the title when the step changes', async () => {
    render(<Opener />);
    await userEvent.click(screen.getByRole('button', { name: 'Open' }));
    await userEvent.click(screen.getByRole('button', { name: 'Next step' }));
    expect(screen.getByRole('heading', { name: 'Example' })).toHaveFocus();
  });

  it('does not close while busy', async () => {
    render(<Opener busy />);
    await userEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(screen.getByRole('button', { name: 'Close' })).toBeDisabled();
    await userEvent.keyboard('{Escape}');
    expect(screen.getByRole('dialog', { name: 'Example' })).toBeInTheDocument();
  });
});

function Toaster(): ReactNode {
  const [toast, showToast] = useToast();
  return (
    <>
      <button type='button' onClick={() => showToast('Saved')}>
        Save
      </button>
      {toast}
    </>
  );
}

describe('useToast', () => {
  it('shows the same message again as a new announcement', async () => {
    jest.useFakeTimers();
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    render(<Toaster />);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    const first = screen.getByText('Saved');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    const second = screen.getByText('Saved');
    // A new node in the live region is a change a screen reader reads out.
    expect(second).not.toBe(first);
    expect(screen.getByRole('status')).toHaveTextContent('Saved');
    act(() => {
      jest.advanceTimersByTime(2900);
    });
    expect(screen.queryByText('Saved')).toBeNull();
    jest.useRealTimers();
  });
});
