import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { ThemePicker } from './theme-picker';

const media = Object.assign(new EventTarget(), { matches: true });

beforeEach(() => {
  media.matches = true;
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: () => media,
  });
});

afterEach(() => {
  Reflect.deleteProperty(window, 'matchMedia');
  delete document.documentElement.dataset.theme;
  localStorage.removeItem('help-theme');
});

it('overrides a dark device with Light and remembers the choice across visits', async () => {
  const { unmount } = render(<ThemePicker />);
  const picker = screen.getByRole('combobox', { name: 'Theme' });
  expect(picker).toHaveValue('system');
  expect(document.documentElement.dataset.theme).toBe('dark');
  await userEvent.selectOptions(picker, 'light');
  expect(document.documentElement.dataset.theme).toBe('light');
  unmount();
  render(<ThemePicker />);
  expect(screen.getByRole('combobox')).toHaveValue('light');
  expect(document.documentElement.dataset.theme).toBe('light');
});

it('only follows changes to the device appearance in System mode', async () => {
  render(<ThemePicker />);
  const picker = screen.getByRole('combobox');
  await userEvent.selectOptions(picker, 'dark');
  media.matches = false;
  act(() => {
    media.dispatchEvent(new Event('change'));
  });
  expect(document.documentElement.dataset.theme).toBe('dark');
  await userEvent.selectOptions(picker, 'system');
  expect(document.documentElement.dataset.theme).toBe('light');
  media.matches = true;
  act(() => {
    media.dispatchEvent(new Event('change'));
  });
  expect(document.documentElement.dataset.theme).toBe('dark');
});
