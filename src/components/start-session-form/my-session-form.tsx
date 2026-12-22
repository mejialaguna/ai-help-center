'use client';

import type { ReactNode } from 'react';

import { useUsage } from '@/components/use-usage';
import {
  fileSizeLabel,
  MAX_DOCUMENT_CHARS,
  MAX_FILE_BYTES,
  MAX_IMAGE_BYTES,
} from '@/lib/sources/limits';

import { StartSessionForm } from './start-session-form';

/**
 * The form with this person's own limits, and a line that names them. The
 * pages that show it are the same for everyone, so the limits come from the
 * browser's usage request, which the site header sends too. Until they are
 * here, the defaults hold.
 */
export function MySessionForm(): ReactNode {
  const { maxFileBytes, maxTextChars } = useUsage();
  const fileBytes = maxFileBytes ?? MAX_FILE_BYTES;
  const textChars = maxTextChars ?? MAX_DOCUMENT_CHARS;
  return (
    <>
      <StartSessionForm maxFileBytes={fileBytes} maxTextChars={textChars} />
      <p className='mx-0.5 mt-[15px] text-sm leading-[1.55] text-dim max-[380px]:text-[0.8125rem]'>
        Your largest file: {fileSizeLabel(fileBytes)}
        {fileBytes > MAX_IMAGE_BYTES &&
          ` (an image: ${fileSizeLabel(MAX_IMAGE_BYTES)})`}
        . Your longest text: {textChars.toLocaleString('en-US')} characters.
      </p>
    </>
  );
}
