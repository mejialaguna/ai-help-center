import type { CSSProperties, ReactNode } from 'react';

import { Icon } from '@/components/icons';
import type { TeacherCard, TeacherTone } from '@/lib/ai/teachers';

/** The circle's colour and the icon's colour. */
export interface EmblemColors {
  bg: string;
  ink: string;
}

/**
 * The colours of each tone, in the light and the dark theme. The
 * `.teacher-emblem` rule in globals.css picks the pair for the theme. Each
 * tone needs both pairs, so a new tone (and every teacher the AI makes with
 * it) also looks right in dark mode. teacher-emblem.test.tsx checks the
 * contrast of every pair.
 */
export const EMBLEM_COLORS: Record<
  TeacherTone,
  { light: EmblemColors; dark: EmblemColors }
> = {
  rose: {
    light: { bg: '#ffe0ef', ink: '#c0005d' },
    dark: { bg: '#462439', ink: '#ff94c7' },
  },
  violet: {
    light: { bg: '#eae6ff', ink: '#6842e7' },
    dark: { bg: '#2f2a52', ink: '#b9a8ff' },
  },
  green: {
    light: { bg: '#d9f5ec', ink: '#008064' },
    dark: { bg: '#173d34', ink: '#6fe0bf' },
  },
  amber: {
    light: { bg: '#fff1bf', ink: '#915900' },
    dark: { bg: '#43340f', ink: '#ffd66b' },
  },
  clay: {
    light: { bg: '#f6e4dc', ink: '#99482e' },
    dark: { bg: '#42261d', ink: '#f5a98c' },
  },
  blue: {
    light: { bg: '#dcecfb', ink: '#0b5fa5' },
    dark: { bg: '#1b3249', ink: '#8cc4f5' },
  },
  teal: {
    light: { bg: '#d5f3f6', ink: '#00707a' },
    dark: { bg: '#133d42', ink: '#6fdde8' },
  },
  slate: {
    light: { bg: '#e6e8ee', ink: '#3f4a5e' },
    dark: { bg: '#2d3240', ink: '#c3cad9' },
  },
  plum: {
    light: { bg: '#f3e2f7', ink: '#7d2f94' },
    dark: { bg: '#3c2245', ink: '#e2a6f2' },
  },
  olive: {
    light: { bg: '#e9f2d4', ink: '#4c6b00' },
    dark: { bg: '#2e3a17', ink: '#bcdc7a' },
  },
};

function toneStyle(tone: TeacherTone, size: number): CSSProperties {
  const { light, dark } = EMBLEM_COLORS[tone];
  return {
    width: size,
    height: size,
    '--emblem-bg': light.bg,
    '--emblem-ink': light.ink,
    '--emblem-bg-dark': dark.bg,
    '--emblem-ink-dark': dark.ink,
  } as CSSProperties;
}

export function TeacherEmblem({
  teacher,
  size = 39,
}: {
  teacher: Pick<TeacherCard, 'icon' | 'tone'>;
  size?: number;
}): ReactNode {
  return (
    <span
      aria-hidden='true'
      style={toneStyle(teacher.tone, size)}
      className='teacher-emblem inline-grid flex-none place-items-center rounded-full'
    >
      <Icon name={teacher.icon} size={Math.round(size * 0.53)} />
    </span>
  );
}

/** The emblem and the name, as at the top of a lesson and each answer. */
export function Speaker({
  teacher,
}: {
  teacher: Pick<TeacherCard, 'icon' | 'tone' | 'name'>;
}): ReactNode {
  return (
    <span className='flex items-center gap-2.5 font-[650] max-[700px]:text-[0.9375rem]'>
      <TeacherEmblem teacher={teacher} />
      {teacher.name}
    </span>
  );
}
