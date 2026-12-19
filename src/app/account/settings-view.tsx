import type { ReactNode } from 'react';

import Image from 'next/image';

import { initials } from '@/components/account-nav';
import { ChangePasswordForm } from '@/components/change-password-form';
import { RequestResetButton } from '@/components/request-reset-button';

// The heading style with no size: the card's heading sets its own size,
// and two size classes on one element do not override by their order.
const H2_BASE = 'font-display leading-[1.23] font-bold';
const H2 = `${H2_BASE} text-[1.875rem] tracking-[-0.036em] max-[760px]:text-[1.625rem]`;

/** The Settings page body: change password, and the reset request. */
export function SettingsView({
  username,
  isAdmin,
}: {
  username: string | null;
  isAdmin: boolean;
}): ReactNode {
  return (
    <main className='mx-auto max-w-[1040px] pb-[60px] font-ui text-base text-night max-[760px]:max-w-[565px]'>
      <div className='border-b border-line pt-[42px] pb-[30px] max-[940px]:pt-[34px] max-[760px]:pt-7 max-[760px]:pb-5'>
        <h1 className='mb-3.5 font-display text-[clamp(3rem,5vw,4rem)] leading-[1.1] font-bold tracking-[-0.052em] text-[#131216] max-[760px]:text-[2.85rem]'>
          Settings
        </h1>
        <p className='flex items-center gap-[11px] text-base [overflow-wrap:anywhere] text-[#5d5b66] max-[760px]:text-[0.9375rem]'>
          <span
            aria-hidden='true'
            className='grid h-8 w-8 flex-none place-items-center rounded-full bg-[#ffe1ed] text-[0.8125rem] font-bold text-[#8e1049]'
          >
            {initials(username, isAdmin)}
          </span>
          <span>
            Signed in as{' '}
            <strong className='font-[650] text-night'>{username}</strong>
          </span>
        </p>
      </div>

      <div className='mt-[35px] grid grid-cols-[minmax(0,1fr)_minmax(315px,37%)] items-start gap-[clamp(50px,7.2vw,106px)] max-[940px]:grid-cols-[minmax(0,1fr)_minmax(288px,38%)] max-[940px]:gap-[38px] max-[760px]:mt-[25px] max-[760px]:grid-cols-1 max-[760px]:gap-8'>
        <section aria-labelledby='change-title' className='min-w-0'>
          <h2 id='change-title' className={`${H2} mb-6 max-[760px]:mb-[21px]`}>
            Change password
          </h2>
          <ChangePasswordForm required={false} />
        </section>

        <aside
          aria-labelledby='reset-title'
          className='relative rounded-[17px] border border-[#eadfe6] bg-[linear-gradient(165deg,#fff6fa_0%,#fffcfd_60%)] px-7 pt-6 pb-7 max-[940px]:p-5 max-[760px]:p-[23px] max-[480px]:p-5'
        >
          <div className='mb-[17px] flex justify-center max-[760px]:absolute max-[760px]:top-[17px] max-[760px]:right-[19px] max-[760px]:m-0 max-[760px]:w-[107px] max-[480px]:top-[19px] max-[480px]:right-4 max-[480px]:w-24 max-[380px]:top-6 max-[380px]:right-3.5 max-[380px]:w-[76px]'>
            <Image
              src='/signin-key.svg'
              alt=''
              width={196}
              height={116}
              className='h-auto w-[185px] max-w-[75%] max-[760px]:w-full max-[760px]:max-w-full'
            />
          </div>
          <h2
            id='reset-title'
            className={`${H2_BASE} mb-[13px] text-[1.625rem] tracking-[-0.033em] max-[940px]:text-2xl max-[760px]:mb-3 max-[760px]:flex max-[760px]:min-h-[55px] max-[760px]:items-center max-[760px]:pr-[110px] max-[760px]:text-2xl max-[480px]:pr-[92px] max-[380px]:pr-[70px] max-[380px]:text-[1.375rem]`}
          >
            Forgot your password?
          </h2>
          <div className='flex flex-col gap-[15px] text-[0.96875rem] leading-[1.57] text-[#56515f] max-[760px]:gap-2.5'>
            {isAdmin ? (
              <p>
                Reset requests go to the admin, and that is you. Change your
                password here while you still know the current one.
              </p>
            ) : (
              <>
                <p>Ask the admin for a temporary password.</p>
                <p>
                  Once approved, you’re signed out everywhere. Use the temporary
                  password to sign in, then choose a new one.
                </p>
                <RequestResetButton />
              </>
            )}
          </div>
        </aside>
      </div>
    </main>
  );
}
