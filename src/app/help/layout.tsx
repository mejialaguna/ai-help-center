import type { ReactNode } from 'react';

import type { Metadata } from 'next';

// Visitors bring these pages. Search engines must not index them, so the site
// cannot be used to give someone else's text a home on this domain.
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default function HelpLayout({
  children,
}: {
  children: ReactNode;
}): ReactNode {
  return children;
}
