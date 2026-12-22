import { useState } from 'react';
import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { FilePicker } from './file-picker';
import { useFileDrop } from './use-file-drop';

const pdf = (name = 'Refunds.pdf'): File =>
  new File(['%PDF-1.4 made-up'], name, { type: 'application/pdf' });

function fileInput(): HTMLInputElement {
  const input = document.querySelector<HTMLInputElement>('#test-file');
  if (!input) throw new Error('no file input');
  return input;
}

/** A picker with its own state and a drop area around it, as a form has. */
function Harness({
  onFile = () => undefined,
  disabled = false,
}: {
  onFile?: (file: File) => void;
  disabled?: boolean;
}): ReactNode {
  const [file, setFile] = useState<File | null>(null);
  const take = (next: File): void => {
    onFile(next);
    setFile(next);
  };
  const drop = useFileDrop(take, disabled);
  return (
    <div
      {...drop.handlers}
      data-dragging={drop.dragging ? 'yes' : 'no'}
      aria-label='Drop area'
      role='region'
    >
      <FilePicker
        id='test-file'
        file={file}
        onFile={take}
        onRemove={() => setFile(null)}
        disabled={disabled}
      />
    </div>
  );
}

describe('FilePicker', () => {
  it('shows a chosen file as a chip, and the button becomes Change file', async () => {
    render(<Harness />);
    await userEvent.upload(fileInput(), pdf());
    expect(screen.getByText('Refunds.pdf')).toBeInTheDocument();
    expect(screen.getByText('1 KB')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Change file' }),
    ).toBeInTheDocument();
  });

  it('opens the file dialog from Choose a file, and from Change file', async () => {
    render(<Harness />);
    const open = jest.spyOn(fileInput(), 'click');
    await userEvent.click(
      screen.getByRole('button', { name: 'Choose a file' }),
    );
    expect(open).toHaveBeenCalledTimes(1);
    await userEvent.upload(fileInput(), pdf());
    open.mockClear();
    await userEvent.click(screen.getByRole('button', { name: 'Change file' }));
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('keeps focus on the picker when the file is removed', async () => {
    render(<Harness />);
    await userEvent.upload(fileInput(), pdf());
    await userEvent.click(
      screen.getByRole('button', { name: 'Remove Refunds.pdf' }),
    );
    expect(screen.queryByText('Refunds.pdf')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Choose a file' })).toHaveFocus();
  });

  it('takes the same file again after a remove', async () => {
    const onFile = jest.fn();
    render(<Harness onFile={onFile} />);
    const file = pdf();
    await userEvent.upload(fileInput(), file);
    await userEvent.click(
      screen.getByRole('button', { name: 'Remove Refunds.pdf' }),
    );
    await userEvent.upload(fileInput(), file);
    expect(onFile).toHaveBeenCalledTimes(2);
    expect(fileInput().value).toBe('');
  });

  it('turns its buttons off while disabled', async () => {
    const { rerender } = render(<Harness />);
    await userEvent.upload(fileInput(), pdf());
    rerender(<Harness disabled />);
    expect(screen.getByRole('button', { name: 'Change file' })).toBeDisabled();
    expect(
      screen.getByRole('button', { name: 'Remove Refunds.pdf' }),
    ).toBeDisabled();
  });
});

describe('useFileDrop', () => {
  it('shows a drag over the area until it leaves the whole area', () => {
    render(<Harness />);
    const area = screen.getByRole('region', { name: 'Drop area' });
    const button = screen.getByRole('button', { name: 'Choose a file' });
    const dataTransfer = { files: [pdf()], types: ['Files'] };

    fireEvent.dragEnter(area, { dataTransfer });
    // Into a child, then out of it: still inside the area.
    fireEvent.dragEnter(button, { dataTransfer });
    fireEvent.dragLeave(button, { dataTransfer });
    expect(area).toHaveAttribute('data-dragging', 'yes');

    fireEvent.dragLeave(area, { dataTransfer });
    expect(area).toHaveAttribute('data-dragging', 'no');
  });

  it('stops the browser opening a dragged file, and leaves text alone', () => {
    const { rerender } = render(<Harness />);
    const area = screen.getByRole('region', { name: 'Drop area' });
    // fireEvent returns false when the handler called preventDefault.
    expect(
      fireEvent.dragOver(area, {
        dataTransfer: { files: [pdf()], types: ['Files'], dropEffect: 'none' },
      }),
    ).toBe(false);
    expect(
      fireEvent.dragOver(area, {
        dataTransfer: { files: [], types: ['text/plain'] },
      }),
    ).toBe(true);
    rerender(<Harness disabled />);
    expect(
      fireEvent.dragOver(area, {
        dataTransfer: { files: [pdf()], types: ['Files'] },
      }),
    ).toBe(true);
  });

  it('takes a dropped file', () => {
    const onFile = jest.fn();
    render(<Harness onFile={onFile} />);
    const area = screen.getByRole('region', { name: 'Drop area' });
    const file = pdf();
    const dataTransfer = { files: [file], types: ['Files'] };
    fireEvent.dragEnter(area, { dataTransfer });
    fireEvent.drop(area, { dataTransfer });
    expect(onFile).toHaveBeenCalledWith(file);
    expect(area).toHaveAttribute('data-dragging', 'no');
    expect(screen.getByText('Refunds.pdf')).toBeInTheDocument();
  });

  it('leaves dragged text alone, so it still drops into a field', () => {
    const onFile = jest.fn();
    render(<Harness onFile={onFile} />);
    const area = screen.getByRole('region', { name: 'Drop area' });
    const dataTransfer = { files: [], types: ['text/plain'] };
    fireEvent.dragEnter(area, { dataTransfer });
    expect(area).toHaveAttribute('data-dragging', 'no');
    fireEvent.drop(area, { dataTransfer });
    expect(onFile).not.toHaveBeenCalled();
  });

  it('takes no file while disabled', () => {
    const onFile = jest.fn();
    render(<Harness onFile={onFile} disabled />);
    const area = screen.getByRole('region', { name: 'Drop area' });
    const dataTransfer = { files: [pdf()], types: ['Files'] };
    fireEvent.dragEnter(area, { dataTransfer });
    fireEvent.drop(area, { dataTransfer });
    expect(onFile).not.toHaveBeenCalled();
  });
});
