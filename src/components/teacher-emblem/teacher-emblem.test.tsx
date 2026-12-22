import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { render } from '@testing-library/react';

import { TEACHER_TONES } from '@/lib/ai/teachers';

import { EMBLEM_COLORS, TeacherEmblem } from './teacher-emblem';

/** WCAG relative luminance of a #rrggbb colour. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const c = parseInt(hex.slice(at, at + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
}

describe('TeacherEmblem colours', () => {
  it.each(
    TEACHER_TONES.flatMap((tone) => [
      [tone, 'light'] as const,
      [tone, 'dark'] as const,
    ]),
  )('gives the %s tone a readable icon in the %s theme', (tone, theme) => {
    const { bg, ink } = EMBLEM_COLORS[tone][theme];
    // An icon is a graphic, not text: WCAG 1.4.11 asks for 3:1.
    expect(contrast(bg, ink)).toBeGreaterThanOrEqual(3);
  });

  it.each(TEACHER_TONES)(
    'gives the %s tone a dark circle in the dark theme',
    (tone) => {
      // The dark page is near black: a pale circle on it is the bug this guards.
      expect(luminance(EMBLEM_COLORS[tone].dark.bg)).toBeLessThan(0.1);
    },
  );

  it('sets the light and the dark colours of its tone on the circle', () => {
    const { container } = render(
      <TeacherEmblem teacher={{ icon: 'coin', tone: 'teal' }} />,
    );
    const circle = container.querySelector('.teacher-emblem');
    expect(circle).toHaveStyle({
      '--emblem-bg': '#d5f3f6',
      '--emblem-ink': '#00707a',
      '--emblem-bg-dark': '#133d42',
      '--emblem-ink-dark': '#6fdde8',
    });
  });

  it('has a dark-theme rule in globals.css that uses the dark colours', () => {
    const css = readFileSync(
      join(process.cwd(), 'src/app/globals.css'),
      'utf8',
    );
    expect(css).toMatch(
      /\[data-theme='dark'\]\)\s*\.teacher-emblem\s*\{[^}]*var\(--emblem-bg-dark\)[^}]*var\(--emblem-ink-dark\)/,
    );
  });
});
