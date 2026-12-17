/** @jest-environment node */
import { createLoginToken } from '@/lib/auth';
import { getDb } from '@/lib/db/client';

import { POST } from './route';

function verify(token: string, origin = 'http://localhost'): Promise<Response> {
  return POST(
    new Request('http://localhost/api/auth/verify', {
      method: 'POST',
      headers: { origin },
      body: new URLSearchParams({ token }),
    }),
  );
}

describe('POST /api/auth/verify', () => {
  it('signs in with a link once and sets a safe cookie', async () => {
    const db = await getDb();
    const token = await createLoginToken(db, 'v@example.com', 'invite');

    const first = await verify(token);
    expect(first.status).toBe(303);
    expect(first.headers.get('location')).toBe('http://localhost/');
    const cookie = first.headers.get('set-cookie') ?? '';
    expect(cookie).toMatch(/^ahc_session=[A-Za-z0-9_-]{43};/);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');

    const second = await verify(token);
    expect(second.headers.get('location')).toBe(
      'http://localhost/login?error=link',
    );
    expect(second.headers.get('set-cookie')).toBeNull();
  });

  it('refuses a post from another site', async () => {
    const db = await getDb();
    const token = await createLoginToken(db, 'w@example.com', 'invite');
    const response = await verify(token, 'https://evil.example');
    expect(response.headers.get('location')).toBe(
      'http://localhost/login?error=link',
    );
  });

  it('refuses a token that is not well formed', async () => {
    const response = await verify("abc' OR 1=1 --");
    expect(response.headers.get('location')).toBe(
      'http://localhost/login?error=link',
    );
  });
});
