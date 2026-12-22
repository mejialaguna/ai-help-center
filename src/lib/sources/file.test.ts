/** @jest-environment node */
import { getDocumentProxy } from 'unpdf';

import { makePdf, PNG_BYTES } from '@/test/pdf';

import {
  cleanFileName,
  extractFromPdf,
  FileReadError,
  fileTitle,
  imageTextToDocument,
  linesToParagraphs,
  MAX_PDF_PAGES,
  sniffFileType,
} from './file';
import { MAX_DOCUMENT_CHARS } from './limits';

import type * as UnpdfModule from 'unpdf';

// The real PDF reader; a test can give it a made-up, slow PDF.
jest.mock('unpdf', () => {
  const actual = jest.requireActual<typeof UnpdfModule>('unpdf');
  return { ...actual, getDocumentProxy: jest.fn(actual.getDocumentProxy) };
});
const getDocumentProxyMock = jest.mocked(getDocumentProxy);

const text = (value: string): Uint8Array => new TextEncoder().encode(value);

describe('sniffFileType', () => {
  it('reads the type from the first bytes', () => {
    expect(sniffFileType(text('%PDF-1.7\n'))).toBe('application/pdf');
    expect(sniffFileType(PNG_BYTES)).toBe('image/png');
    expect(sniffFileType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe(
      'image/jpeg',
    );
    expect(sniffFileType(text('RIFF\0\0\0\0WEBPVP8 '))).toBe('image/webp');
  });

  it('refuses any other file, whatever its name says', () => {
    expect(
      sniffFileType(text('<svg xmlns="http://www.w3.org/2000/svg">')),
    ).toBe(null);
    expect(sniffFileType(text('GIF89a'))).toBe(null);
    expect(sniffFileType(text('RIFF\0\0\0\0WAVEfmt '))).toBe(null);
    expect(sniffFileType(new Uint8Array())).toBe(null);
  });
});

describe('cleanFileName', () => {
  it('keeps the last part of a path, on one line', () => {
    expect(cleanFileName('C:\\Users\\sam\\Homework  page 2.png')).toBe(
      'Homework page 2.png',
    );
    expect(cleanFileName('../../etc/passwd')).toBe('passwd');
    expect(cleanFileName('a\nb\u202Egnp.exe')).toBe('abgnp.exe');
  });

  it('names an empty name, and cuts a long one', () => {
    expect(cleanFileName('   ')).toBe('Uploaded file');
    expect(cleanFileName(`${'x'.repeat(300)}.pdf`)).toHaveLength(120);
  });

  it('drops the extension for a title', () => {
    expect(fileTitle('Invoice 12.pdf')).toBe('Invoice 12');
    expect(fileTitle('notes')).toBe('notes');
  });
});

describe('linesToParagraphs', () => {
  it('joins the lines of a paragraph and ends it at a short last line', () => {
    expect(
      linesToParagraphs([
        'Refund rules',
        'A refund is paid within 14 days of the request, to the card',
        'that paid the invoice.',
        'Credit notes are made for every refund. They show the',
        'amount and the date of the refund, for the records.',
        'Each one has a number.',
      ]),
    ).toEqual([
      'Refund rules',
      'A refund is paid within 14 days of the request, to the card that paid the invoice.',
      'Credit notes are made for every refund. They show the amount and the date of the refund, for the records. Each one has a number.',
    ]);
  });

  it('ends a paragraph at a blank line and joins a broken word', () => {
    expect(
      linesToParagraphs([
        'The team plan costs $8 per seat, billed',
        'month-',
        'ly.',
        '',
        'Next part',
      ]),
    ).toEqual([
      'The team plan costs $8 per seat, billed monthly.',
      'Next part',
    ]);
  });
});

describe('imageTextToDocument', () => {
  it('keeps every block of the text, the first short one too', () => {
    expect(
      imageTextToDocument(
        'Invoice 42\n\nTotal due:\n$120\r\n\r\n\n',
        'scan.png',
      ),
    ).toEqual({
      title: 'scan',
      paragraphs: ['Invoice 42', 'Total due: $120'],
      truncated: false,
      totalChars: 'Invoice 42\n\nTotal due: $120'.length,
    });
  });

  it('keeps the text up to the character cap it is given', () => {
    expect(
      imageTextToDocument('Invoice 42\n\nTotal due: $120', 'scan.png', 12),
    ).toMatchObject({ paragraphs: ['Invoice 42'], truncated: true });
  });
});

describe('extractFromPdf', () => {
  it('reads the text of each page as paragraphs, titled by the file name', async () => {
    const pdf = makePdf([
      [
        'Refund rules',
        'A refund is paid within 14 days of the request, to the card',
        'that paid the invoice.',
      ],
      ['Page two has its own paragraph.'],
    ]);
    const document = await extractFromPdf(pdf, 'Refunds.pdf');
    expect(document.title).toBe('Refunds');
    expect(document.paragraphs).toEqual([
      'Refund rules',
      'A refund is paid within 14 days of the request, to the card that paid the invoice.',
      'Page two has its own paragraph.',
    ]);
    expect(document.truncated).toBe(false);
    expect(document.pageCut).toBe(false);
  });

  it(`reads at most ${MAX_PDF_PAGES} pages`, async () => {
    const pages = Array.from({ length: MAX_PDF_PAGES + 2 }, (_, index) => [
      `This is page ${index + 1}.`,
    ]);
    const document = await extractFromPdf(makePdf(pages), 'Long.pdf');
    expect(document.pageCut).toBe(true);
    expect(document.paragraphs).toHaveLength(MAX_PDF_PAGES);
    expect(document.paragraphs.at(-1)).toBe(`This is page ${MAX_PDF_PAGES}.`);
  });

  it('keeps the text up to the character cap it is given', async () => {
    const pages = Array.from({ length: 5 }, (_, index) => [
      `This is page ${index + 1}.`,
    ]);
    const document = await extractFromPdf(makePdf(pages), 'Short.pdf', 40);
    expect(document.paragraphs).toEqual(['This is page 1.', 'This is page 2.']);
    expect(document.truncated).toBe(true);
  });

  it('reads past the page limit for a raised character cap', async () => {
    const pages = Array.from({ length: MAX_PDF_PAGES + 2 }, (_, index) => [
      `This is page ${index + 1}.`,
    ]);
    const document = await extractFromPdf(
      makePdf(pages),
      'Long.pdf',
      MAX_DOCUMENT_CHARS + 1,
    );
    expect(document.pageCut).toBe(false);
    expect(document.paragraphs).toHaveLength(MAX_PDF_PAGES + 2);
  });

  it('gives no paragraphs for a page with no text', async () => {
    const document = await extractFromPdf(makePdf([[]]), 'Scan.pdf');
    expect(document.paragraphs).toEqual([]);
  });

  it('fails as unreadable on a broken file', async () => {
    await expect(
      extractFromPdf(text('%PDF-1.4\nnot really a pdf'), 'Broken.pdf'),
    ).rejects.toEqual(new FileReadError('unreadable'));
  });

  describe('a slow PDF', () => {
    afterEach(() => {
      jest.useRealTimers();
    });

    /**
     * A made-up PDF whose every page takes 10 s to read. Closing it
     * (`loadingTask.destroy`) drops the page in progress, as pdf.js does.
     */
    function slowPdf(): {
      pdf: Awaited<ReturnType<typeof getDocumentProxy>>;
      getPage: jest.Mock;
      destroy: jest.Mock;
      pageDone: jest.Mock;
    } {
      const dropped: (() => void)[] = [];
      const pageDone = jest.fn();
      const getPage = jest.fn(
        () =>
          new Promise((resolve, reject) => {
            dropped.push(() => reject(new Error('Worker was destroyed')));
            setTimeout(() => {
              pageDone();
              resolve({ getTextContent: () => ({ items: [] }) });
            }, 10_000);
          }),
      );
      const destroy = jest.fn(() => {
        for (const drop of dropped) drop();
        return Promise.resolve();
      });
      const pdf = {
        numPages: 50,
        getPage,
        loadingTask: { destroy },
      } as unknown as Awaited<ReturnType<typeof getDocumentProxy>>;
      return { pdf, getPage, destroy, pageDone };
    }

    it('times out after 15 s, and closes the file at once', async () => {
      jest.useFakeTimers();
      const { pdf, getPage, destroy, pageDone } = slowPdf();
      getDocumentProxyMock.mockResolvedValueOnce(pdf);

      const read = extractFromPdf(makePdf([['x']]), 'Slow.pdf');
      const failed = expect(read).rejects.toEqual(new FileReadError('timeout'));
      await jest.advanceTimersByTimeAsync(15_000);
      await failed;
      // Page 2 was in progress at 15 s. The file is closed now, not when
      // that page ends.
      expect(destroy).toHaveBeenCalledTimes(1);
      expect(pageDone).toHaveBeenCalledTimes(1);

      // No page after it is read, and the file is closed only once.
      await jest.advanceTimersByTimeAsync(60_000);
      expect(getPage).toHaveBeenCalledTimes(2);
      expect(destroy).toHaveBeenCalledTimes(1);
    });

    it('closes a file that opens after the time is up, and reads no page', async () => {
      jest.useFakeTimers();
      const { pdf, getPage, destroy } = slowPdf();
      getDocumentProxyMock.mockReturnValueOnce(
        new Promise((resolve) => {
          setTimeout(() => resolve(pdf), 20_000);
        }),
      );

      const read = extractFromPdf(makePdf([['x']]), 'Slow.pdf');
      const failed = expect(read).rejects.toEqual(new FileReadError('timeout'));
      await jest.advanceTimersByTimeAsync(15_000);
      await failed;
      await jest.advanceTimersByTimeAsync(10_000);
      expect(getPage).not.toHaveBeenCalled();
      expect(destroy).toHaveBeenCalledTimes(1);
    });
  });
});
