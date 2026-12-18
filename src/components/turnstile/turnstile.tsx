'use client';

import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';

interface TurnstileApi {
  render: (
    element: HTMLElement,
    options: { sitekey: string; callback: (token: string) => void },
  ) => string;
  remove: (widgetId: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SCRIPT_SRC =
  'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

function loadScript(): Promise<void> {
  const existing = document.querySelector(`script[src="${SCRIPT_SRC}"]`);
  if (existing) {
    return window.turnstile
      ? Promise.resolve()
      : new Promise((resolve) =>
          existing.addEventListener('load', () => resolve()),
        );
  }
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT_SRC;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Turnstile did not load'));
    document.head.appendChild(script);
  });
}

/** Cloudflare Turnstile bot check. Renders nothing without a site key. */
export function Turnstile({
  siteKey,
  onToken,
}: {
  siteKey: string | undefined;
  onToken: (token: string) => void;
}): ReactNode {
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!siteKey || !container.current) {
      return undefined;
    }
    let widgetId: string | undefined;
    let cancelled = false;
    const element = container.current;
    loadScript()
      .then(() => {
        if (!cancelled && window.turnstile) {
          widgetId = window.turnstile.render(element, {
            sitekey: siteKey,
            callback: onToken,
          });
        }
      })
      .catch(() => {
        // The server refuses the form without a token, with a clear message.
      });
    return () => {
      cancelled = true;
      if (widgetId && window.turnstile) {
        window.turnstile.remove(widgetId);
      }
    };
  }, [siteKey, onToken]);

  return siteKey ? <div ref={container} className='mt-4' /> : null;
}
