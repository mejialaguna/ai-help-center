'use client';

import { useState } from 'react';
import type { ReactNode } from 'react';

import { useRouter } from 'next/navigation';

import { Icon } from '@/components/icons';
import { SECONDARY, useToast } from '@/components/modal';

/**
 * Saves the session to the owner's favorites, or takes it out. The Saved
 * filter on My sessions and the account menu's Saved sessions show them.
 */
export function SaveSessionButton({
  slug,
  favorite,
  className = '',
}: {
  slug: string;
  favorite: boolean;
  className?: string;
}): ReactNode {
  const router = useRouter();
  const [saved, setSaved] = useState(favorite);
  const [busy, setBusy] = useState(false);
  const [toast, showToast] = useToast();

  async function toggle(): Promise<void> {
    const next = !saved;
    setBusy(true);
    setSaved(next);
    const response = await fetch(`/api/sessions/${slug}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ favorite: next }),
    }).catch(() => null);
    setBusy(false);
    if (response?.ok) {
      showToast(next ? 'Saved to favorites' : 'Removed from favorites');
      router.refresh();
    } else if (response?.status === 404) {
      // Deleted in another tab, or expired: the page shows it is gone.
      setSaved(false);
      showToast('This session no longer exists.');
      router.refresh();
    } else {
      setSaved(!next);
      showToast('Could not save that change. Try again.');
    }
  }

  return (
    <>
      <button
        type='button'
        aria-pressed={saved}
        disabled={busy}
        onClick={() => void toggle()}
        className={`${SECONDARY} min-h-10! aria-pressed:border-[#db006c] aria-pressed:bg-[#fff4f9] aria-pressed:text-[#ac0555] [&[aria-pressed=true]_svg]:fill-current ${className}`}
      >
        <Icon name='bookmark' size={17} />
        {saved ? 'Saved' : 'Save'}
      </button>
      {toast}
    </>
  );
}
