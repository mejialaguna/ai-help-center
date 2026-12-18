/** @jest-environment node */
import type { env as Env } from './env';

/**
 * Loads env.ts fresh with these variables set in the test environment. An
 * undefined value removes the variable, so a developer's .env (which
 * next/jest loads) cannot change the result.
 */
function load(vars: Record<string, string | undefined>): typeof Env {
  const saved = { ...process.env };
  for (const [key, value] of Object.entries(vars)) {
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
  try {
    let loaded: typeof Env | undefined;
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      loaded = (require('./env') as { env: typeof Env }).env;
    });
    if (!loaded) {
      throw new Error('env.ts did not load');
    }
    return loaded;
  } finally {
    process.env = saved;
  }
}

describe('env', () => {
  it('treats an empty optional value as unset', () => {
    const env = load({ DATABASE_URL: '', SMTP_HOST: '' });
    expect(env.DATABASE_URL).toBeUndefined();
    expect(env.SMTP_HOST).toBeUndefined();
  });

  it('keeps a set optional value', () => {
    const env = load({
      DATABASE_URL: 'postgresql://user:pw@host.example/db?sslmode=require',
    });
    expect(env.DATABASE_URL).toBe(
      'postgresql://user:pw@host.example/db?sslmode=require',
    );
  });

  it('refuses a DATABASE_URL that is not a URL', () => {
    expect(() => load({ DATABASE_URL: 'not a url' })).toThrow(
      /Invalid environment variables[\s\S]*DATABASE_URL/,
    );
  });

  it('turns numbers and lists into their types', () => {
    const env = load({
      SMTP_PORT: '587',
      ADMIN_EMAILS: ' Ana@Example.com, ,bo@example.com ',
    });
    expect(env.SMTP_PORT).toBe(587);
    expect(env.ADMIN_EMAILS).toEqual(['ana@example.com', 'bo@example.com']);
  });

  it('uses the defaults when nothing is set', () => {
    const env = load({
      SMTP_PORT: undefined,
      NEXT_PUBLIC_APP_URL: undefined,
      ADMIN_EMAILS: undefined,
    });
    expect(env.SMTP_PORT).toBe(465);
    expect(env.NEXT_PUBLIC_APP_URL).toBe('http://localhost:3000');
    expect(env.ADMIN_EMAILS).toEqual([]);
  });
});
