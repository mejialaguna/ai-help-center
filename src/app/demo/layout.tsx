import type { ReactNode } from 'react';

import { DemoNotice } from '@/components/demo-notice';

import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: {
    default: 'Fernhill Help Center (demo)',
    template: '%s · Fernhill Help Center (demo)',
  },
  description:
    'A demo help center with AI summaries and cited answers. Fernhill is not a real product.',
};

export default function DemoLayout({
  children,
}: {
  children: ReactNode;
}): ReactNode {
  return (
    <>
      <DemoNotice />
      {children}
    </>
  );
}
