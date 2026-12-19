import type { ReactNode } from 'react';

import { Icon } from '@/components/icons';
import type { IconName } from '@/components/icons';

const CATEGORIES: Record<string, { icon: IconName; tone: string }> = {
  Invoices: { icon: 'invoice', tone: 'bg-[#e9e6ff] text-[#6640c8]' },
  Account: { icon: 'download', tone: 'bg-[#e0eeff] text-[#215ac3]' },
  Payments: { icon: 'card', tone: 'bg-[#d9f6ec] text-[#05765d]' },
  Team: { icon: 'team', tone: 'bg-[#ffecd8] text-[#b34b10]' },
};

const OTHER = { icon: 'text' as IconName, tone: 'bg-[#ffe0ef] text-[#c0005d]' };

/** The section of a help article: a colored icon tile and its name. */
export function CategoryBadge({
  section,
  small = false,
}: {
  section: string;
  /** The smaller tile at the top of an open article. */
  small?: boolean;
}): ReactNode {
  const { icon, tone } = CATEGORIES[section] ?? OTHER;
  // The name takes the tile's strong color.
  const text = tone.split(' ')[1] ?? '';
  return (
    <div
      className={`flex items-center gap-3 text-[0.9375rem] font-semibold max-[700px]:gap-2.5 max-[700px]:text-sm ${text}`}
    >
      <span
        className={`grid flex-none place-items-center ${tone} ${
          small
            ? 'h-[38px] w-[38px] rounded-[10px]'
            : 'h-[46px] w-[46px] rounded-xl max-[700px]:h-[38px] max-[700px]:w-[38px] max-[700px]:rounded-[10px]'
        }`}
      >
        <Icon name={icon} size={small ? 21 : 25} />
      </span>
      {section}
    </div>
  );
}

/** The sections, in the order the category filter lists them. */
export const SECTIONS = Object.keys(CATEGORIES);

/** A round bookmark button; filled while the article is saved. */
export function BookmarkButton({
  title,
  saved,
  onToggle,
}: {
  title: string;
  saved: boolean;
  onToggle: () => void;
}): ReactNode {
  return (
    <button
      type='button'
      aria-pressed={saved}
      aria-label={`Bookmark ${title}`}
      title={saved ? 'Remove bookmark' : 'Save article'}
      onClick={onToggle}
      className='relative z-[1] grid h-[39px] w-[39px] flex-none cursor-pointer place-items-center rounded-full text-[#6a6873] hover:bg-[#fff3f9] aria-pressed:text-[#c90060] [&[aria-pressed=true]_svg]:fill-current'
    >
      <Icon name='bookmark' size={21} />
    </button>
  );
}
