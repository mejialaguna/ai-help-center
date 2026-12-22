'use client';

import type { ReactNode } from 'react';

import { useUsage } from '@/components/use-usage';

import { StartSessionForm } from './start-session-form';

/**
 * The form with this person's own file limit. The pages that show it are the
 * same for everyone, so the limit comes from the browser's usage request,
 * which the site header sends too. Until it is here, the default holds.
 */
export function MySessionForm(): ReactNode {
  const { maxFileBytes } = useUsage();
  return <StartSessionForm maxFileBytes={maxFileBytes ?? undefined} />;
}
