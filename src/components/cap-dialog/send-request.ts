export type RequestKind = 'seat' | 'reset';

/** The server's code when the email does not fit the request kind. */
const SWITCH_ON: Record<string, RequestKind> = {
  account_exists: 'reset',
  no_account: 'seat',
};

export type RequestResult =
  | { ok: true; message: string }
  | { ok: false; error: string; switchTo: RequestKind | null };

/**
 * Sends a seat request or a password reset request to the admin. On a
 * refusal, `switchTo` names the other kind when the email fits it.
 */
export async function sendAccountRequest(body: {
  email: string;
  kind: RequestKind;
  website: string;
  turnstileToken: string | undefined;
}): Promise<RequestResult> {
  try {
    const response = await fetch('/api/account-requests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const payload = (await response.json().catch(() => null)) as {
      message?: string;
      error?: string;
      code?: string;
    } | null;
    if (!response.ok) {
      return {
        ok: false,
        error: payload?.error ?? 'The request failed. Try again.',
        switchTo: SWITCH_ON[payload?.code ?? ''] ?? null,
      };
    }
    return { ok: true, message: payload?.message ?? 'Request sent.' };
  } catch {
    return {
      ok: false,
      error: 'The request failed. Check your connection and try again.',
      switchTo: null,
    };
  }
}
