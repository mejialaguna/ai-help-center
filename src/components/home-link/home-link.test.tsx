import { usePathname } from 'next/navigation';

import { render, screen } from '@testing-library/react';

import { HomeLink } from './home-link';

jest.mock('next/navigation', () => ({ usePathname: jest.fn() }));
const mockedPathname = jest.mocked(usePathname);

describe('HomeLink', () => {
  it('links home from another page', () => {
    mockedPathname.mockReturnValue('/sessions');
    render(<HomeLink />);
    expect(screen.getByRole('link', { name: 'Home' })).toHaveAttribute(
      'href',
      '/',
    );
  });

  it('is hidden on the home page', () => {
    mockedPathname.mockReturnValue('/');
    render(<HomeLink />);
    expect(screen.queryByRole('link', { name: 'Home' })).toBeNull();
  });
});
