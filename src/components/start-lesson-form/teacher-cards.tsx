import type { ReactNode } from 'react';

import { Icon } from '@/components/icons';
import { TeacherEmblem } from '@/components/teacher-emblem';
import { TEACHERS, TEACHER_FOCUS, TEACHER_NAMES } from '@/lib/ai/teachers';
import type { Teacher } from '@/lib/ai/teachers';

export function TeacherCards({
  value,
  onChange,
}: {
  value: Teacher;
  onChange: (teacher: Teacher) => void;
}): ReactNode {
  return (
    <fieldset
      className='mb-8 min-w-0 max-[700px]:mb-6'
      aria-labelledby='teacher-heading'
      aria-describedby='teacher-default'
    >
      <div className='mb-4 flex flex-wrap items-center gap-x-3 gap-y-1'>
        <h2
          id='teacher-heading'
          className='font-display text-[1.625rem] leading-[1.25] font-bold tracking-[-0.035em] max-[700px]:text-[1.375rem]'
        >
          Choose a teacher
        </h2>
        <span className='text-sm text-dim'>Optional</span>
        <p
          id='teacher-default'
          className='ml-auto text-sm text-dim max-[570px]:w-full'
        >
          General AI answers by default.
        </p>
      </div>
      <div className='grid grid-cols-5 gap-2.5 max-[560px]:grid-cols-2 max-[560px]:gap-2'>
        {TEACHERS.map((teacher) => (
          <label
            key={teacher}
            title={TEACHER_FOCUS[teacher]}
            className={`relative flex min-h-[119px] cursor-pointer flex-col items-center justify-center gap-3 rounded-[13px] border border-[#dcdbe5] bg-white px-0.5 text-center text-sm leading-tight font-semibold transition-colors
              hover:border-[#ec99c1] hover:bg-[#fffafd]
              has-checked:border-rose has-checked:bg-[#fff6fa] has-checked:ring-1 has-checked:ring-rose has-checked:ring-inset
              has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-rose
              max-[900px]:min-h-[104px] max-[900px]:gap-2
              max-[560px]:min-h-[94px] max-[560px]:py-2 max-[560px]:text-[0.8125rem]
              max-[560px]:first:col-span-full max-[560px]:first:min-h-[58px] max-[560px]:first:flex-row`}
          >
            <input
              type='radio'
              name='teacher'
              value={teacher}
              checked={value === teacher}
              onChange={() => onChange(teacher)}
              aria-describedby={`teacher-focus-${teacher}`}
              className='sr-only'
            />
            <TeacherEmblem teacher={teacher} size={47} />
            {TEACHER_NAMES[teacher]}
            {/* Hidden, so it stays out of the card's name; the radio still
                reads it as its description. */}
            <span id={`teacher-focus-${teacher}`} hidden>
              {TEACHER_FOCUS[teacher]}
            </span>
            {value === teacher && (
              <span className='absolute top-1.5 right-1.5 grid size-[19px] place-items-center rounded-full bg-rose text-white ring-2 ring-white'>
                <Icon name='check' size={15} />
              </span>
            )}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
