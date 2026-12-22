/** @jest-environment node */
import type { ReactElement, ReactNode } from 'react';

import { renderToStaticMarkup } from 'react-dom/server';

import { getDb } from '@/lib/db/client';
import { currentOwner } from '@/lib/owner';
import type * as OwnerModule from '@/lib/owner';
import { extractFromText } from '@/lib/sources/extract';
import { createSession, saveSessionFile } from '@/lib/sources/sessions';

import HelpSessionPage from './page';

// The owner comes from the request's cookies, which a test has none of.
jest.mock('@/lib/owner', () => {
  const actual = jest.requireActual<typeof OwnerModule>('@/lib/owner');
  return { ...actual, currentOwner: jest.fn() };
});

const owner = {
  kind: 'visitor',
  visitorId: '7b3e1a52-0c4f-4f3a-9a77-3a1b2c4d5e6f',
} as const;

async function noticeOf(slug: string): Promise<string> {
  const page = (await HelpSessionPage({
    params: Promise.resolve({ slug }),
  })) as ReactElement<{ notice: ReactNode }>;
  return renderToStaticMarkup(page.props.notice);
}

const TEXT =
  'You can refund a payment for up to 180 days after it was made, to the card that paid it.';

describe('Help session page', () => {
  it('shows the uploaded file, with a link that opens it', async () => {
    const db = await getDb();
    jest.mocked(currentOwner).mockResolvedValue(owner);
    const session = await createSession(db, owner, extractFromText(TEXT), {
      kind: 'file',
      name: 'Refunds.pdf',
    });
    await saveSessionFile(db, session.id, {
      name: 'Refunds.pdf',
      type: 'application/pdf',
      bytes: new TextEncoder().encode('%PDF-1.4 made-up'),
    });

    const html = await noticeOf(session.article.slug);
    expect(html).toContain('Read from the file you uploaded.');
    expect(html).toContain('Refunds.pdf');
    expect(html).toContain(`href="/api/sessions/${session.article.slug}/file"`);
  });

  it('gives the file reason when only part of a file was read', async () => {
    const db = await getDb();
    jest.mocked(currentOwner).mockResolvedValue(owner);
    const session = await createSession(
      db,
      owner,
      extractFromText(TEXT),
      { kind: 'file', name: 'Long.pdf' },
      { pageCut: true },
    );

    const html = await noticeOf(session.article.slug);
    expect(html).toContain('Only part of this file is here.');
    expect(html).toContain('The file was too long to read to the end.');
    expect(html).not.toContain('2 MB');
  });

  it('tells the reader how much of the text is here, for the audio highlight', async () => {
    const db = await getDb();
    jest.mocked(currentOwner).mockResolvedValue(owner);
    const document = extractFromText(TEXT);
    const shareOf = async (
      totalChars: number,
      pageCut: boolean,
    ): Promise<number | undefined> => {
      const session = await createSession(
        db,
        owner,
        { ...document, totalChars },
        { kind: 'url', url: 'https://news.example.com/story' },
        { pageCut },
      );
      const page = (await HelpSessionPage({
        params: Promise.resolve({ slug: session.article.slug }),
      })) as ReactElement<{ textShare?: number }>;
      return page.props.textShare;
    };
    expect(await shareOf(document.totalChars, false)).toBe(1);
    expect(await shareOf(document.totalChars * 4, false)).toBe(0.25);
    // The end was not read, so the whole length is not known.
    expect(await shareOf(document.totalChars, true)).toBe(0);
  });

  it('shows no file for pasted text', async () => {
    const db = await getDb();
    jest.mocked(currentOwner).mockResolvedValue(owner);
    const session = await createSession(db, owner, extractFromText(TEXT), {
      kind: 'text',
    });

    const html = await noticeOf(session.article.slug);
    expect(html).toContain('Text you pasted.');
    expect(html).not.toContain('Attached file');
  });
});
