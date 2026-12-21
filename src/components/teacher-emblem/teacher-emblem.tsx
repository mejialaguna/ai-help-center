import type { ReactNode } from 'react';

import { Icon } from '@/components/icons';
import type { TeacherCard, TeacherTone } from '@/lib/ai/teachers';

/** Whole class names, so Tailwind finds them. */
const TONES: Record<TeacherTone, string> = {
  rose: 'bg-[#ffe0ef] text-[#c0005d]',
  violet: 'bg-[#eae6ff] text-[#6842e7]',
  green: 'bg-[#d9f5ec] text-[#008064]',
  amber: 'bg-[#fff1bf] text-[#915900]',
  clay: 'bg-[#f6e4dc] text-[#99482e]',
  blue: 'bg-[#dcecfb] text-[#0b5fa5]',
  teal: 'bg-[#d5f3f6] text-[#00707a]',
  slate: 'bg-[#e6e8ee] text-[#3f4a5e]',
  plum: 'bg-[#f3e2f7] text-[#7d2f94]',
  olive: 'bg-[#e9f2d4] text-[#4c6b00]',
};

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
      style={{ width: size, height: size }}
      className={`inline-grid flex-none place-items-center rounded-full ${TONES[teacher.tone]}`}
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
