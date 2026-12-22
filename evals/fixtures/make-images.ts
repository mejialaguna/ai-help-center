/**
 * Draws the eval images (`evals/fixtures/<id>.png`) from the `lines` of each
 * image case: black Helvetica on a white page, 640 x 400 pixels. Run it after
 * changing an image case's lines. It uses `sips`, so it runs on macOS only;
 * the images it made are kept in the repo, so the evals need no macOS.
 *
 *   npx tsx evals/fixtures/make-images.ts
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { imageCases } from '../cases';

const WIDTH = 640;
const HEIGHT = 400;
const FONT_SIZE = 26;

/** A one-page PDF with these lines, top to bottom, on a white page. */
function pagePdf(lines: string[]): string {
  const escape = (text: string): string =>
    text.replace(/[\\()]/g, (char) => `\\${char}`);
  const body = [
    '1 g',
    `0 0 ${WIDTH} ${HEIGHT} re f`,
    '0 g',
    'BT',
    `/F1 ${FONT_SIZE} Tf`,
    `${FONT_SIZE + 10} TL`,
    `40 ${HEIGHT - 60} Td`,
    ...lines.map((line) => `(${escape(line)}) Tj T*`),
    'ET',
  ].join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [4 0 R] /Count 1 >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${WIDTH} ${HEIGHT}] /Resources << /Font << /F1 3 0 R >> >> /Contents 5 0 R >>`,
    `<< /Length ${body.length} >>\nstream\n${body}\nendstream`,
  ];
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((object, index) => {
    offsets.push(out.length);
    out += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  out += offsets
    .map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`)
    .join('');
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return out;
}

const work = mkdtempSync(path.join(tmpdir(), 'eval-images-'));
try {
  for (const imageCase of imageCases) {
    const pdf = path.join(work, `${imageCase.id}.pdf`);
    const jpeg = path.join(work, `${imageCase.id}.jpg`);
    const png = path.join(import.meta.dirname, `${imageCase.id}.png`);
    writeFileSync(pdf, pagePdf(imageCase.lines));
    // PDF to PNG, then through JPEG and back: a PNG with no transparency.
    execFileSync('sips', ['-s', 'format', 'png', pdf, '--out', png]);
    execFileSync('sips', ['-s', 'format', 'jpeg', png, '--out', jpeg]);
    execFileSync('sips', ['-s', 'format', 'png', jpeg, '--out', png]);
    process.stdout.write(`${path.relative(process.cwd(), png)}\n`);
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
