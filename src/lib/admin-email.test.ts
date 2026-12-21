/** @jest-environment node */
import { getDb } from '@/lib/db/client';
import { sendEmail } from '@/lib/email';
import { peek, utcDay } from '@/lib/usage';

import { emailAdmins } from './admin-email';

jest.mock('@/env', () => {
  const actual = jest.requireActual<{ env: Record<string, unknown> }>('@/env');
  return {
    env: {
      ...actual.env,
      ADMIN_EMAILS: ['one@example.com', 'two@example.com'],
      ADMIN_EMAILS_PER_DAY: 3,
    },
  };
});
jest.mock('@/lib/email', () => ({
  sendEmail: jest.fn(() =>
    Promise.resolve({ sent: false, reason: 'not_configured' }),
  ),
}));
const sendEmailMock = jest.mocked(sendEmail);

describe('notices to the admins', () => {
  it('sends each notice to every admin, up to the cap a day, then none', async () => {
    const db = await getDb();
    const notice = { subject: 'New seat request', text: 'Someone asked.' };
    for (let i = 0; i < 3; i += 1) {
      expect(await emailAdmins(db, notice)).toBe(true);
    }
    expect(sendEmailMock).toHaveBeenCalledTimes(6);
    expect(sendEmailMock).toHaveBeenCalledWith({
      to: 'two@example.com',
      ...notice,
    });

    // The fourth notice of the day: no email at all.
    expect(await emailAdmins(db, notice)).toBe(false);
    expect(sendEmailMock).toHaveBeenCalledTimes(6);
    expect(await peek(db, 'admin-emails', utcDay())).toBe(4);
  });
});
