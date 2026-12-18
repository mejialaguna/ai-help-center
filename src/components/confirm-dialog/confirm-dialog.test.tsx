import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { ConfirmDialog } from './confirm-dialog';

function renderDialog(
  props: Partial<Parameters<typeof ConfirmDialog>[0]> = {},
): {
  onConfirm: jest.Mock;
  onCancel: jest.Mock;
  rerender: (open: boolean) => void;
} {
  const onConfirm = jest.fn();
  const onCancel = jest.fn();
  const view = (open: boolean): React.JSX.Element => (
    <ConfirmDialog
      open={open}
      title='Delete this user?'
      confirmLabel='Delete'
      onConfirm={onConfirm}
      onCancel={onCancel}
      {...props}
    >
      This cannot be undone.
    </ConfirmDialog>
  );
  const { rerender } = render(view(props.open ?? true));
  return { onConfirm, onCancel, rerender: (open) => rerender(view(open)) };
}

function dialogElement(): HTMLDialogElement {
  return screen.getByRole('dialog', { hidden: true }) as HTMLDialogElement;
}

describe('ConfirmDialog', () => {
  it('opens with the title and the message', () => {
    renderDialog();
    expect(dialogElement().open).toBe(true);
    expect(
      screen.getByRole('heading', { name: 'Delete this user?' }),
    ).toBeInTheDocument();
    expect(screen.getByText('This cannot be undone.')).toBeInTheDocument();
  });

  it('calls onConfirm and onCancel from its buttons', async () => {
    const { onConfirm, onCancel } = renderDialog();
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('treats Escape as Cancel and leaves closing to the parent', () => {
    const { onCancel } = renderDialog();
    const event = new Event('cancel', { cancelable: true });
    fireEvent(dialogElement(), event);
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
    expect(dialogElement().open).toBe(true);
  });

  it('closes when open turns false and opens again when it turns true', () => {
    const { rerender } = renderDialog();
    rerender(false);
    expect(dialogElement().open).toBe(false);
    rerender(true);
    expect(dialogElement().open).toBe(true);
  });

  it('starts closed when open is false', () => {
    renderDialog({ open: false });
    expect(dialogElement().open).toBe(false);
  });

  it('disables the confirm button while busy', () => {
    renderDialog({ busy: true });
    expect(screen.getByRole('button', { name: 'Working…' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
  });

  it('shows an error as an alert', () => {
    renderDialog({ error: 'The delete failed. Try again.' });
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The delete failed. Try again.',
    );
  });
});
