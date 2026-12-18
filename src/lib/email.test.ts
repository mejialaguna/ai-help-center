/** @jest-environment node */
import type { sendEmail as SendEmail } from './email';

const sendMail = jest.fn();
const createTransport = jest.fn(() => ({ sendMail }));

jest.mock('nodemailer', () => ({
  __esModule: true,
  default: { createTransport },
}));

const MESSAGE = { to: 'ana@example.com', subject: 'Hi', text: 'Body' };

/** Loads email.ts (and env.ts) fresh with these settings. */
function load(vars: Record<string, string>): typeof SendEmail {
  const saved = { ...process.env };
  Object.assign(process.env, vars);
  let send: typeof SendEmail | undefined;
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    send = (require('./email') as { sendEmail: typeof SendEmail }).sendEmail;
  });
  process.env = saved;
  if (!send) {
    throw new Error('email.ts did not load');
  }
  return send;
}

const SMTP = {
  SMTP_HOST: 'smtp.example.com',
  SMTP_USER: 'me@example.com',
  SMTP_PASSWORD: 'app password',
};

beforeEach(() => {
  sendMail.mockReset();
  createTransport.mockClear();
  delete (globalThis as { __mailer?: unknown }).__mailer;
});

describe('sendEmail', () => {
  it('sends nothing without SMTP settings', async () => {
    const send = load({});
    expect(await send(MESSAGE)).toEqual({
      sent: false,
      reason: 'not_configured',
    });
    expect(createTransport).not.toHaveBeenCalled();
  });

  it('sends from the mailbox address over TLS on port 465', async () => {
    sendMail.mockResolvedValue({ messageId: '1' });
    const send = load(SMTP);
    expect(await send(MESSAGE)).toEqual({ sent: true });
    expect(createTransport).toHaveBeenCalledWith(
      expect.objectContaining({
        host: 'smtp.example.com',
        port: 465,
        secure: true,
        auth: { user: 'me@example.com', pass: 'app password' },
      }),
    );
    expect(sendMail).toHaveBeenCalledWith({
      from: 'me@example.com',
      ...MESSAGE,
    });
  });

  it('requires STARTTLS on port 587 and uses EMAIL_FROM', async () => {
    sendMail.mockResolvedValue({ messageId: '2' });
    const send = load({
      ...SMTP,
      SMTP_PORT: '587',
      EMAIL_FROM: 'Help <me@example.com>',
    });
    await send(MESSAGE);
    expect(createTransport).toHaveBeenCalledWith(
      expect.objectContaining({ port: 587, secure: false, requireTLS: true }),
    );
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({ from: 'Help <me@example.com>' }),
    );
  });

  it('reports a failed send without throwing', async () => {
    sendMail.mockRejectedValue(new Error('Invalid login'));
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    const send = load(SMTP);
    expect(await send(MESSAGE)).toEqual({ sent: false, reason: 'failed' });
    expect(error).toHaveBeenCalledWith('Email send failed:', 'Invalid login');
    error.mockRestore();
  });
});
