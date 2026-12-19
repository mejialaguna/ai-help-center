'use client';

import { useState } from 'react';
import type { ReactNode, Ref } from 'react';

import Image from 'next/image';

import { Icon } from '@/components/icons';
import type { IconName } from '@/components/icons';

/*
 * The sign-in look (the user's sign-in mockup): one white box in the middle
 * of the page, with the title, a key drawing, and fields with an icon.
 */

export const AUTH_PRIMARY =
  'mt-[22px] inline-flex min-h-[50px] w-full cursor-pointer items-center justify-center rounded-[9px] border border-night bg-night px-[19px] text-base font-semibold text-white hover:bg-[#36343f] disabled:cursor-not-allowed disabled:opacity-60';

/** A small magenta text button, such as "Forgot password?". */
export const AUTH_LINK =
  'cursor-pointer text-sm font-semibold text-[#ad0054] hover:underline hover:underline-offset-4 max-[385px]:text-[0.8125rem]';

/** "Back to sign in" under a form. */
export const AUTH_BACK =
  'mx-auto mt-[21px] flex cursor-pointer items-center justify-center text-[0.9375rem] font-semibold underline underline-offset-4';

/**
 * The page and the box. `compact` is for every screen but the sign-in one:
 * a smaller title and drawing.
 */
export function AuthBox({
  title,
  intro,
  compact = false,
  titleRef,
  children,
}: {
  title: string;
  intro: ReactNode;
  compact?: boolean;
  /** For moving focus to the title when the screen changes. */
  titleRef?: Ref<HTMLHeadingElement>;
  children: ReactNode;
}): ReactNode {
  return (
    <main className='mx-auto w-full max-w-[532px] pt-[clamp(30px,6vh,68px)] pb-[42px] font-ui text-night max-[640px]:pt-6 max-[540px]:max-w-[450px]'>
      <section
        aria-labelledby='auth-title'
        className='rounded-[19px] border border-[#e1e0e6] bg-white px-[39px] pt-[26px] pb-[30px] shadow-[0_6px_28px_#20152a09] max-[540px]:border-0 max-[540px]:p-0 max-[540px]:shadow-none'
      >
        <div className='flex items-center justify-between gap-2.5'>
          <h1
            id='auth-title'
            ref={titleRef}
            tabIndex={-1}
            className={`m-0 font-display leading-[1.06] font-bold tracking-[-0.052em] text-balance text-[#131216] outline-none ${
              compact
                ? 'text-[2.5rem] max-[540px]:text-[2.15rem] max-[385px]:text-[1.95rem]'
                : 'text-[3.25rem] max-[540px]:text-[2.9rem]'
            }`}
          >
            {title}
          </h1>
          <Image
            src='/signin-key.svg'
            alt=''
            width={196}
            height={116}
            priority
            className={`-mr-[7px] h-auto flex-none max-[540px]:mr-0 max-[540px]:max-w-[130px] ${
              compact ? 'w-[27%]' : 'w-[33%]'
            }`}
          />
        </div>
        <div className='mt-[11px] mb-6 text-base leading-[1.56] tracking-[-0.005em] text-[#53515c] max-[540px]:mt-3'>
          {intro}
        </div>
        {children}
      </section>
    </main>
  );
}

/**
 * A labelled field with an icon. A password field gets a button that shows
 * or hides what was typed. `extra` sits at the right of the label, for a
 * link such as "Forgot password?".
 */
export function AuthField({
  id,
  label,
  icon,
  type = 'text',
  value,
  onChange,
  autoComplete,
  placeholder,
  extra,
  hint,
  required = true,
  minLength,
  maxLength,
  className = '',
}: {
  id: string;
  label: string;
  icon: IconName;
  type?: 'text' | 'password' | 'email';
  value: string;
  onChange: (value: string) => void;
  autoComplete?: string;
  placeholder?: string;
  extra?: ReactNode;
  /**
   * A line under the field, linked with aria-describedby and read out when
   * it changes (a live check, such as "Passwords match.").
   */
  hint?: ReactNode;
  required?: boolean;
  minLength?: number;
  maxLength?: number;
  className?: string;
}): ReactNode {
  const [shown, setShown] = useState(false);
  const isPassword = type === 'password';
  return (
    <div className={className}>
      <div className='mb-2 flex flex-wrap items-center justify-between gap-x-2.5 gap-y-1'>
        <label
          htmlFor={id}
          className='text-[0.9375rem] font-semibold max-[385px]:text-sm'
        >
          {label}
        </label>
        {extra}
      </div>
      <div className='flex h-[51px] items-center gap-3 rounded-[10px] border border-[#cccbd3] bg-white px-3.5 text-[#75727d] focus-within:border-[#ca0063] focus-within:shadow-[0_0_0_3px_#dc006e11] max-[385px]:gap-2'>
        <Icon name={icon} size={19} />
        <input
          id={id}
          type={isPassword && shown ? 'text' : type}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          autoComplete={autoComplete}
          autoCapitalize='none'
          spellCheck={false}
          placeholder={placeholder}
          required={required}
          minLength={minLength}
          maxLength={maxLength}
          aria-describedby={hint !== undefined ? `${id}-hint` : undefined}
          className='h-full min-w-0 flex-1 border-0 bg-transparent p-0 text-base text-night outline-none placeholder:text-[#777480]'
        />
        {isPassword && (
          <button
            type='button'
            onClick={() => setShown((value) => !value)}
            aria-label={shown ? 'Hide password' : 'Show password'}
            aria-controls={id}
            className='-mr-[9px] flex h-10 w-10 flex-none cursor-pointer items-center justify-center rounded-lg hover:bg-[#f6f5f9]'
          >
            <Icon name={shown ? 'hidePassword' : 'showPassword'} />
          </button>
        )}
      </div>
      {hint !== undefined && (
        <div
          id={`${id}-hint`}
          aria-live='polite'
          className='mt-1.5 text-sm leading-[1.45] text-[#5c5965] empty:mt-0'
        >
          {hint}
        </div>
      )}
    </div>
  );
}

/** A grey note with an icon, under the fields. */
export function AuthNote({
  icon,
  children,
}: {
  icon: IconName;
  children: ReactNode;
}): ReactNode {
  return (
    <div className='mt-[18px] flex items-start gap-2.5 text-sm leading-[1.5] text-[#5c5965]'>
      <Icon name={icon} size={18} className='mt-px text-[#676471]' />
      <span>{children}</span>
    </div>
  );
}

/** A form error: a red bar at the left, under the fields. */
export function AuthError({ children }: { children: ReactNode }): ReactNode {
  return (
    <div
      role='alert'
      className='mt-3.5 border-l-[3px] border-[#b12935] bg-[#fff5f5] px-2.5 py-[7px] text-sm leading-[1.45] text-[#b02630]'
    >
      {children}
    </div>
  );
}

/** A green tick and a short line, for a request that went through. */
export function AuthDone({ children }: { children: ReactNode }): ReactNode {
  return (
    <span className='my-[15px] flex items-center gap-2 font-semibold text-[#08604d]'>
      <Icon
        name='check'
        size={24}
        className='rounded-full bg-[#dcf6ed] p-1 text-[#05644c]'
      />
      {children}
    </span>
  );
}
