import { after } from 'next/server';

/**
 * Runs work after the response is sent. The sign-in and account request
 * forms use it for everything that depends on whether an email has an
 * account: if that work ran first, a slow answer would mean "this email
 * exists" even though the text of every answer is the same.
 *
 * Outside a Next.js request (tests), `after` throws, and the work runs now.
 */
export async function afterResponse(work: () => Promise<void>): Promise<void> {
  const guarded = async (): Promise<void> => {
    try {
      await work();
    } catch (error) {
      // eslint-disable-next-line no-console -- the response is already sent
      console.error('Background work failed', error);
    }
  };
  try {
    after(guarded);
  } catch {
    await guarded();
  }
}
