import type { ReactNode } from 'react';

/** Line icons, 24 × 24, drawn with the text color. */
const PATHS = {
  home: <path d='m3 10 9-8 9 8v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z' />,
  down: <path d='m6 9 6 6 6-6' />,
  search: (
    <>
      <circle cx='10.5' cy='10.5' r='7.5' />
      <path d='m16 16 5 5' />
    </>
  ),
  filter: (
    <>
      <path d='M3 7h3m5 0h10M3 17h10m5 0h3' />
      <circle cx='8.5' cy='7' r='2.5' />
      <circle cx='15.5' cy='17' r='2.5' />
    </>
  ),
  sort: <path d='M4 6h16M4 12h11M4 18h6' />,
  plus: <path d='M5 12h14M12 5v14' />,
  web: (
    <>
      <circle cx='12' cy='12' r='9.25' />
      <ellipse cx='12' cy='12' rx='4.2' ry='9.25' />
      <path d='M3 12h18' />
    </>
  ),
  text: (
    <>
      <path d='M6 2.5h8l5.5 5.6v11.4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-15a2 2 0 0 1 2-2Z' />
      <path d='M14 3v5.5h5M8 12h8M8 16h6' />
    </>
  ),
  // A paperclip: a file the reader uploaded.
  file: (
    <path d='m20 11.5-8.2 8.2a5.2 5.2 0 0 1-7.4-7.4l8.7-8.7a3.5 3.5 0 0 1 4.9 4.9l-8.6 8.6a1.7 1.7 0 0 1-2.5-2.5l7.9-7.9' />
  ),
  lesson: (
    <path d='M12 6c-3-2-7-2-10-1v14c3-1 7-1 10 1 3-2 7-2 10-1V5c-3-1-7-1-10 1Zm0 0v14' />
  ),
  question: (
    <path d='M6 3.5h12a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H9L3 21V6.5a3 3 0 0 1 3-3Z' />
  ),
  dots: (
    <g fill='currentColor' stroke='none'>
      <circle cx='4.5' cy='12' r='1.8' />
      <circle cx='12' cy='12' r='1.8' />
      <circle cx='19.5' cy='12' r='1.8' />
    </g>
  ),
  edit: <path d='m4 16 12-12q2-2 4 0t0 4L8 20l-5 1ZM14 6l4 4' />,
  delete: <path d='M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7' />,
  close: <path d='m6 6 12 12M6 18 18 6' />,
  link: <path d='M14 4h6v6M20 4 10 14M9 5H4v15h15v-5' />,
  dashboard: (
    <>
      <rect x='3' y='3' width='7' height='7' rx='1' />
      <rect x='14' y='3' width='7' height='7' rx='1' />
      <rect x='3' y='14' width='7' height='7' rx='1' />
      <rect x='14' y='14' width='7' height='7' rx='1' />
    </>
  ),
  settings: (
    <>
      <circle cx='12' cy='12' r='3' />
      <path d='M12 2v3m0 14v3M2 12h3m14 0h3M4.9 4.9 7 7m10 10 2.1 2.1M4.9 19.1 7 17m10-10 2.1-2.1' />
    </>
  ),
  signOut: (
    <path d='M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 8l-4 4 4 4M6 12h11' />
  ),
  menu: <path d='M4 7h16M4 12h16M4 17h16' />,
  info: (
    <>
      <circle cx='12' cy='12' r='9.3' />
      <path d='M12 11v5m0-9v.3' />
    </>
  ),
  addUser: (
    <>
      <circle cx='9' cy='7' r='4' />
      <path d='M2 21v-2a7 5 0 0 1 14 0v2M19 7v6m-3-3h6' />
    </>
  ),
  key: (
    <>
      <path d='M9.6 12.4a6 6 0 1 1 3.9 3.2L11 18H8v3H3v-4l6.6-6' />
      <circle cx='17' cy='7.5' r='1' />
    </>
  ),
  clock: (
    <>
      <circle cx='12' cy='12' r='9.5' />
      <path d='M12 6v6l4 2' />
    </>
  ),
  check: <path strokeWidth={2.4} d='m5 12 4.5 4.5L19 7' />,
  person: (
    <>
      <circle cx='12' cy='7' r='4' />
      <path d='M4 21v-1a8 6 0 0 1 16 0v1' />
    </>
  ),
  layers: <path d='m2 7 10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5' />,
  server: (
    <>
      <rect x='3' y='3' width='18' height='7' rx='2' />
      <rect x='3' y='14' width='18' height='7' rx='2' />
      <path d='M7 6.5h1M7 17.5h1M13 6.5h5M13 17.5h5' />
    </>
  ),
  download: <path d='M12 3v12M7 10l5 5 5-5M3 15v4q0 2 2 2h14q2 0 2-2v-4' />,
  pulse: <path d='M2 12h5l3-9 4 18 3-9h5' />,
  coin: (
    <>
      <circle cx='12' cy='12' r='9.5' />
      <path d='M15 8.5c-1-1.7-6-1.5-6 1 0 3.5 6 1.5 6 5 0 2.5-5 2.7-6 1M12 6v12' />
    </>
  ),
  warn: (
    <path d='M10.4 4a1.8 1.8 0 0 1 3.2 0L22 18.5a1.7 1.7 0 0 1-1.5 2.5h-17A1.7 1.7 0 0 1 2 18.5ZM12 9v5m0 3v.2' />
  ),
  signIn: <path d='M13 3h6q2 0 2 2v14q0 2-2 2h-6M3 12h12m-5-5 5 5-5 5' />,
  bookmark: <path d='M6 3h12a1 1 0 0 1 1 1v17l-7-5-7 5V4a1 1 0 0 1 1-1Z' />,
  invoice: (
    <path d='M5 2.5h13a1 1 0 0 1 1 1V21l-3.5-2-3.5 2-3.5-2L5 21V2.5ZM9 7h6m-6 4h6m-6 4h3' />
  ),
  card: (
    <>
      <rect x='2' y='4' width='20' height='16' rx='3' />
      <path d='M2 9h20M6 15h4' />
    </>
  ),
  team: (
    <>
      <circle cx='9' cy='8' r='4' />
      <path d='M2 21v-2q0-5 7-5t7 5v2M16 4q6 1 2 7m0 4q4 1 4 6' />
    </>
  ),
  summary: (
    <path d='M4 5h16M4 10h16M4 15h8M4 20h5m9-7q0 4 4 4-4 0-4 5 0-5-4-5 4 0 4-4Z' />
  ),
  sparkle: (
    <path
      fill='currentColor'
      stroke='none'
      d='M9 2Q10 11 18 12Q10 13 9 22Q8 13 0 12Q8 11 9 2ZM19 0Q19 5 24 6Q19 7 19 12Q18 7 14 6Q18 5 19 0ZM19 15Q19 18 22 19Q19 20 19 23Q18 20 15 19Q18 18 19 15Z'
    />
  ),
  // A robot's head: marks a pick the AI made (AiSuggestionBadge).
  robot: (
    <>
      <rect x='4' y='8' width='16' height='12' rx='3' />
      <circle cx='12' cy='3.5' r='1.5' />
      <path d='M12 5v3M9 13v1M15 13v1M9.5 17h5M1.5 13v3M22.5 13v3' />
    </>
  ),
  geometry: <path d='M2 2v20h20L2 2Zm5 10v5h5l-5-5Zm3-9h12l-5 5m2 2 3 3' />,
  integral: (
    <path d='M15 3c-2.3-2.5-5.2-1-5.8 2.2L6.8 19c-.5 3.2-3 4-5 2.4M13 9c3.5-3 4.4 9.6 8 6M13 15c2.5 2 5-8 8-6' />
  ),
  calculator: (
    <>
      <rect x='4' y='1.5' width='16' height='21' rx='3' />
      <rect x='7.5' y='5' width='9' height='3.5' rx='.6' />
      <path d='M8 12h.1m3.9 0h.1m3.9 0h.1M8 15.5h.1m3.9 0h.1m3.9 0V19M8 19h.1m3.9 0h.1' />
    </>
  ),
  book: (
    <path d='M12 6Q7 2.5 1.5 4.5V20Q7 18 12 21q5-3 10.5-1V4.5Q17 2.5 12 6Zm0 0v15M5 9q2-.4 4 .6M5 13q2-.4 4 .6M19 9q-2-.4-4 .6M19 13q-2-.4-4 .6' />
  ),
  flask: (
    <path d='M8.5 2h7M10 2v7l-6.3 10a2 2 0 0 0 1.7 3h13.2a2 2 0 0 0 1.7-3L14 9V2M7 14q2.5-1.6 5 0t5 0M10 17h.1m4.9 1h.1' />
  ),
  landmark: (
    <path d='m2 7 10-5 10 5v1H2V7Zm3 4v6m4.7-6v6m4.6-6v6m4.7-6v6M3 19h18M1.5 22h21M12 5.5h.1' />
  ),
  chain: (
    <path d='M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2m3 6a5 5 0 0 0-7 0l-3 3a5 5 0 1 0 7 7l2-2' />
  ),
  branch: (
    <>
      <circle cx='6' cy='5' r='2.5' />
      <circle cx='6' cy='19' r='2.5' />
      <circle cx='18' cy='5' r='2.5' />
      <path d='M6 8v8m12-8q0 6-6 6t-6 3' />
    </>
  ),
  lock: (
    <>
      <rect x='5' y='10' width='14' height='11' rx='2' />
      <path d='M8 10V7a4 4 0 0 1 8 0v3m-4 5v2' />
    </>
  ),
  cache: (
    <>
      <ellipse cx='12' cy='5' rx='9' ry='3.3' />
      <path d='M3 5v14c0 4.3 18 4.3 18 0V5M3 12c0 4.3 18 4.3 18 0' />
    </>
  ),
  showPassword: (
    <>
      <path d='M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z' />
      <circle cx='12' cy='12' r='3' />
    </>
  ),
  hidePassword: (
    <path d='M3 3l18 18M10 5q7-1 12 7l-3 4M6 7q-3 2-4 5 9 12 17 5M10 10q-3 6 4 4' />
  ),
  mail: (
    <>
      <rect x='2' y='4' width='20' height='16' rx='3' />
      <path d='M3 6l9 7 9-7' />
    </>
  ),
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({
  name,
  size = 20,
  className,
}: {
  name: IconName;
  size?: number;
  className?: string;
}): ReactNode {
  return (
    <svg
      aria-hidden='true'
      viewBox='0 0 24 24'
      width={size}
      height={size}
      fill='none'
      stroke='currentColor'
      strokeWidth={1.8}
      strokeLinecap='round'
      strokeLinejoin='round'
      className={`flex-none ${className ?? ''}`}
    >
      {PATHS[name]}
    </svg>
  );
}
