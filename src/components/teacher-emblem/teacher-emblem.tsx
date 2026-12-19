import type { ReactNode } from 'react';

/** The round mark of the AI that teaches a lesson. */
export function TeacherEmblem({ size = 39 }: { size?: number }): ReactNode {
  return (
    <span
      aria-hidden='true'
      style={{ width: size, height: size }}
      className='inline-grid flex-none place-items-center rounded-full bg-[#ffe0ef] text-[#c0005d]'
    >
      <svg viewBox='0 0 24 24' className='h-[57%] w-[57%]'>
        <path
          fill='currentColor'
          d='M9 2Q10 11 18 12Q10 13 9 22Q8 13 0 12Q8 11 9 2ZM19 0Q19 5 24 6Q19 7 19 12Q18 7 14 6Q18 5 19 0ZM19 15Q19 18 22 19Q19 20 19 23Q18 20 15 19Q18 18 19 15Z'
        />
      </svg>
    </span>
  );
}

/** The emblem and the name, as at the top of a lesson and each answer. */
export function Speaker(): ReactNode {
  return (
    <span className='flex items-center gap-2.5 font-[650] max-[700px]:text-[0.9375rem]'>
      <TeacherEmblem />
      General AI
    </span>
  );
}
