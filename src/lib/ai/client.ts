import type { Teacher } from './teachers';
import type { AiErrorCode, AiStreamEvent, UsageInfo } from './types';

export type AiRequest =
  | { kind: 'summary'; slug: string }
  | { kind: 'ask'; slug: string; question: string }
  /** `teacher`: the one the page shows, so the server can spot a stale page. */
  | { kind: 'lesson'; slug: string; teacher: Teacher }
  | { kind: 'followup'; slug: string; question: string; teacher: Teacher };

export type ArticleRequest = Extract<AiRequest, { kind: 'summary' | 'ask' }>;
export type LessonRequest = Extract<AiRequest, { kind: 'lesson' | 'followup' }>;

/**
 * Browser side of POST /api/ai. Calls `onEvent` for each line of the stream.
 * A failure of any kind arrives as an `error` event, so callers have one
 * path for errors.
 */
export async function requestAi(
  body: AiRequest,
  onEvent: (event: AiStreamEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const response = await fetch('/api/ai', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });

  if (!response.ok || !response.body) {
    const payload = (await response.json().catch(() => null)) as {
      error?: string;
      code?: AiErrorCode;
      usage?: UsageInfo;
    } | null;
    onEvent({
      type: 'error',
      message: payload?.error ?? 'The request failed. Try again.',
      ...(payload?.code ? { code: payload.code } : {}),
      ...(payload?.usage ? { usage: payload.usage } : {}),
    });
    return;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let finished = false;
  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      if (line.length > 0) {
        const event = JSON.parse(line) as AiStreamEvent;
        finished ||= event.type !== 'text';
        onEvent(event);
      }
    }
  }

  if (!finished) {
    // The stream closed with no `done` line: the server stopped mid-answer.
    onEvent({
      type: 'error',
      message: 'The answer was cut off. Try again.',
    });
  }
}
