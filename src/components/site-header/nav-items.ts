import type { Account } from '@/components/use-usage';

interface NavItem {
  href: string;
  label: string;
  /** Who sees the link: everyone or an admin. */
  who: 'all' | 'admin';
}

/** The main links, in the header and in the small-screen menu. */
export const NAV_ITEMS: readonly NavItem[] = [
  { href: '/ask', label: 'Ask a page', who: 'all' },
  { href: '/learn', label: 'Learn', who: 'all' },
  { href: '/demo', label: 'Demo', who: 'all' },
  { href: '/sessions', label: 'My sessions', who: 'all' },
  { href: '/dashboard', label: 'AI Dashboard', who: 'admin' },
  { href: '/admin/requests', label: 'Admin', who: 'admin' },
];

// Learn prompts visitors to sign in. Only verified admins get admin links.
export function navItemsFor(user: Account | null): NavItem[] {
  const isAdmin = user?.role === 'admin' && !user.mustChangePassword;
  return NAV_ITEMS.filter(({ who }) => who === 'all' || isAdmin);
}

/** True when `pathname` is the link's page or a page under it. */
export function isCurrent(pathname: string, href: string): boolean {
  return href === '/'
    ? pathname === '/'
    : pathname === href || pathname.startsWith(`${href}/`);
}
