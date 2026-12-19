import type { Account } from '@/components/use-usage';

interface NavItem {
  href: string;
  label: string;
  /** Who sees the link: everyone, a signed-in person, or an admin. */
  who: 'all' | 'user' | 'admin';
}

/** The main links, in the header and in the small-screen menu. */
export const NAV_ITEMS: readonly NavItem[] = [
  { href: '/ask', label: 'Ask a page', who: 'all' },
  { href: '/learn', label: 'Learn', who: 'user' },
  { href: '/demo', label: 'Demo', who: 'all' },
  { href: '/sessions', label: 'My sessions', who: 'all' },
  { href: '/dashboard', label: 'AI dashboard', who: 'admin' },
];

/**
 * The links this person may open: Learn needs a signed-in account, and the
 * AI dashboard an admin. An account still on its temporary password counts
 * as signed out, as it does on the server.
 */
export function navItemsFor(user: Account | null): NavItem[] {
  const signedIn = user !== null && !user.mustChangePassword;
  const isAdmin = signedIn && user.role === 'admin';
  return NAV_ITEMS.filter(
    ({ who }) =>
      who === 'all' ||
      (who === 'user' && signedIn) ||
      (who === 'admin' && isAdmin),
  );
}

/** True when `pathname` is the link's page or a page under it. */
export function isCurrent(pathname: string, href: string): boolean {
  return href === '/'
    ? pathname === '/'
    : pathname === href || pathname.startsWith(`${href}/`);
}
