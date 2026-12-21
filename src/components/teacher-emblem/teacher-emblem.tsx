import type { ReactNode } from 'react';

import { Icon } from '@/components/icons';
import type { IconName } from '@/components/icons';
import { TEACHER_NAMES } from '@/lib/ai/teachers';
import type { Teacher } from '@/lib/ai/teachers';

const EMBLEMS: Record<Teacher, { icon: IconName; colors: string }> = {
  general: { icon: 'sparkle', colors: 'bg-[#ffe0ef] text-[#c0005d]' },
  math: { icon: 'geometry', colors: 'bg-[#eae6ff] text-[#6842e7]' },
  science: { icon: 'flask', colors: 'bg-[#d9f5ec] text-[#008064]' },
  reading: { icon: 'book', colors: 'bg-[#fff1bf] text-[#915900]' },
  writing: { icon: 'edit', colors: 'bg-[#f6e4dc] text-[#99482e]' },
  language: { icon: 'web', colors: 'bg-[#dcecfb] text-[#0b5fa5]' },
};

export function TeacherEmblem({
  teacher,
  size = 39,
}: {
  teacher: Teacher;
  size?: number;
}): ReactNode {
  const { icon, colors } = EMBLEMS[teacher];
  return (
    <span
      aria-hidden='true'
      style={{ width: size, height: size }}
      className={`inline-grid flex-none place-items-center rounded-full ${colors}`}
    >
      <Icon name={icon} size={Math.round(size * 0.53)} />
    </span>
  );
}

/** The emblem and the name, as at the top of a lesson and each answer. */
export function Speaker({ teacher }: { teacher: Teacher }): ReactNode {
  return (
    <span className='flex items-center gap-2.5 font-[650] max-[700px]:text-[0.9375rem]'>
      <TeacherEmblem teacher={teacher} />
      {TEACHER_NAMES[teacher]}
    </span>
  );
}
