import type { ReactNode } from 'react';

import { Icon } from '@/components/icons';

/**
 * Marks a teacher pick the AI made, so the learner knows it is a
 * suggestion and not a rule. Shown only when the AI chose: a pick from the
 * keyword rules has no badge. The text is visible, so a screen reader reads
 * it too; the robot is decoration.
 */
export function AiSuggestionBadge({
  className,
}: {
  className?: string;
}): ReactNode {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-xs font-semibold text-[#a60053] ring-1 ring-[#f3c6da] ${className ?? ''}`}
    >
      <Icon name='robot' size={14} />
      AI suggestion
    </span>
  );
}
