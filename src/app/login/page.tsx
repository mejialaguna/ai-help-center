import type { ReactNode } from 'react';

import { LoginForm } from '@/components/login-form';
import { env } from '@/env';

import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Sign in' };

export default function LoginPage(): ReactNode {
  return (
    <main className='pt-10 pb-4'>
      <h1 className='page-title'>Sign in</h1>
      <p className='mt-4 max-w-[40rem] text-[1.1875rem] leading-relaxed'>
        Use the username and password the admin sent you. A first password is
        temporary: you choose your own right after you sign in.
      </p>
      <LoginForm turnstileSiteKey={env.NEXT_PUBLIC_TURNSTILE_SITE_KEY} />
    </main>
  );
}
