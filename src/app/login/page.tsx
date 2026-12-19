import type { ReactNode } from 'react';

import { LoginForm } from '@/components/login-form';
import { env } from '@/env';
import { safeNextPath } from '@/lib/next-path';

import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Sign in' };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}): Promise<ReactNode> {
  const { next } = await searchParams;
  return (
    <LoginForm
      turnstileSiteKey={env.NEXT_PUBLIC_TURNSTILE_SITE_KEY}
      next={safeNextPath(next)}
    />
  );
}
