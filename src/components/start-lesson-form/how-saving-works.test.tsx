import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { HowSavingWorks } from './how-saving-works';

describe('HowSavingWorks', () => {
  it('opens the pop-up outside the paragraph, and Done closes it', async () => {
    const { container } = render(
      <p>
        Saved for a while. <HowSavingWorks what='Sessions' />
      </p>,
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'How saving works' }),
    );
    const dialog = screen.getByRole('dialog', { name: 'How saving works' });
    expect(dialog).toHaveTextContent('Sessions are saved in My sessions');
    // A <dialog> with a heading inside a <p> is not valid HTML.
    expect(container.querySelector('p dialog')).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    // Focus goes back to the button that opened it.
    expect(
      screen.getByRole('button', { name: 'How saving works' }),
    ).toHaveFocus();
  });
});
