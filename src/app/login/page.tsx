import type { ReactNode } from 'react';

import { LoginForm } from '@/components/login-form';
import { env } from '@/env';

import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Sign in' };

export default function LoginPage(): ReactNode {
  return (
    <main className='mx-auto max-w-5xl px-4 py-10'>
      <h1 className='font-serif text-3xl font-bold'>Sign in</h1>
      <p className='mt-3 max-w-xl text-stone-700'>
        Use the username and password the admin sent you. A first password is
        temporary: you choose your own right after you sign in.
      </p>
      <LoginForm turnstileSiteKey={env.NEXT_PUBLIC_TURNSTILE_SITE_KEY} />
    </main>
  );
}
