/** @jest-environment node */
import {
  extractFromHtml,
  extractFromText,
  htmlToParagraphs,
  limitParagraphs,
  publishedDay,
} from './extract';

describe('extractFromText', () => {
  it('splits on blank lines and takes a heading as the title', () => {
    const document = extractFromText(
      'Refund rules\n\nRefunds take 5 days.\nCards may take longer.\n\nCredit notes never expire.',
    );
    expect(document.title).toBe('Refund rules');
    expect(document.paragraphs).toEqual([
      'Refunds take 5 days. Cards may take longer.',
      'Credit notes never expire.',
    ]);
    expect(document.truncated).toBe(false);
  });

  it('keeps a first line that is a sentence as content', () => {
    const document = extractFromText(
      'Refunds take 5 days.\nCredit notes never expire.',
    );
    expect(document.title).toBe('Pasted text');
    expect(document.paragraphs).toEqual([
      'Refunds take 5 days.',
      'Credit notes never expire.',
    ]);
  });
});

describe('limitParagraphs', () => {
  it('keeps whole paragraphs under the limit', () => {
    expect(limitParagraphs(['aaaa', 'bbbb', 'cccc'], 10)).toEqual({
      paragraphs: ['aaaa', 'bbbb'],
      truncated: true,
      totalChars: 16,
    });
  });

  it('cuts a first paragraph that is longer than the limit', () => {
    expect(limitParagraphs(['a'.repeat(20)], 5)).toEqual({
      paragraphs: ['aaaaa'],
      truncated: true,
      totalChars: 20,
    });
  });
});

describe('htmlToParagraphs', () => {
  it('reads each block once, innermost first', () => {
    expect(
      htmlToParagraphs(
        '<h2>Plans</h2><ul><li><p>Free:  10 reminders</p></li><li>Pro</li></ul>',
      ),
    ).toEqual(['Plans', 'Free: 10 reminders', 'Pro']);
  });

  it('leaves out photo captions and credits', () => {
    expect(
      htmlToParagraphs(
        '<p>The mayor named a committee.</p><figure><img src="a.jpg"><figcaption><p>The mayor speaks.</p><p>Jane Doe / Staff Photographer</p></figcaption></figure><p>It has 14 members.</p>',
      ),
    ).toEqual(['The mayor named a committee.', 'It has 14 members.']);
  });

  it('keeps a code sample inside a figure', () => {
    expect(
      htmlToParagraphs(
        '<figure><pre>npm run build</pre><figcaption>Build it</figcaption></figure>',
      ),
    ).toEqual(['npm run build']);
  });
});

describe('publishedDay', () => {
  it('keeps the day the page gives, in its own time zone', () => {
    // 23:30 in New York is the next day in UTC; the page's day is kept.
    expect(publishedDay('2026-12-18T23:30:00-05:00')).toBe('2026-12-18');
    expect(publishedDay('2026-12-18')).toBe('2026-12-18');
  });

  it('reads written dates as the page gives them, even late in the evening', () => {
    expect(publishedDay('Fri, 18 Dec 2026 12:00:00 GMT')).toBe('2026-12-18');
    // 23:30 at -0500 is the next day in UTC; the page's day is kept.
    expect(publishedDay('Fri, 18 Dec 2026 23:30:00 -0500')).toBe('2026-12-18');
    expect(publishedDay('December 18, 2026')).toBe('2026-12-18');
    expect(publishedDay('Dec. 18, 2026, 5:43 p.m. ET')).toBe('2026-12-18');
    expect(publishedDay('Published 9 September 2026')).toBe('2026-09-09');
  });

  it('refuses what is not a real date', () => {
    expect(publishedDay('2026-02-30')).toBeUndefined();
    expect(publishedDay('February 30, 2026')).toBeUndefined();
    // Date.parse would read these as made-up dates.
    expect(publishedDay('1')).toBeUndefined();
    expect(publishedDay('Room 12')).toBeUndefined();
    expect(publishedDay('last week')).toBeUndefined();
    expect(publishedDay('')).toBeUndefined();
    expect(publishedDay(undefined)).toBeUndefined();
  });
});

describe('extractFromHtml', () => {
  it('keeps the article and drops the page chrome', async () => {
    const html = `<!DOCTYPE html><html><head><title>Refunds | Acme Help</title></head>
      <body>
        <nav><a href="/">Home</a><a href="/login">Sign in to your account</a></nav>
        <main><article>
          <h1>Refunds</h1>
          <p>You can refund a paid invoice in full or in part from the invoice page.</p>
          <p>A card refund takes 5 to 10 business days to show on the statement.</p>
          <p>You can refund a payment for up to 180 days after it was made.</p>
        </article></main>
        <footer>Copyright Acme. All rights reserved.</footer>
      </body></html>`;
    const document = await extractFromHtml(
      html,
      'https://help.example.com/refunds',
    );
    expect(document.title).toMatch(/Refunds/);
    expect(document.paragraphs).toEqual(
      expect.arrayContaining([
        'A card refund takes 5 to 10 business days to show on the statement.',
        'You can refund a payment for up to 180 days after it was made.',
      ]),
    );
    expect(document.paragraphs.join(' ')).not.toMatch(
      /Sign in to your account/,
    );
    expect(document.paragraphs.join(' ')).not.toMatch(/All rights reserved/);
    // No byline in the page: none is made up.
    expect(document.author).toBeUndefined();
    expect(document.published).toBeUndefined();
  });

  it("reads the page's writer and publish day from its metadata", async () => {
    const html = `<!DOCTYPE html><html><head><title>Committee named</title>
        <meta name="author" content="Jane Doe">
        <meta property="article:published_time" content="2026-12-18T17:43:26-05:00">
      </head>
      <body><main><article>
        <h1>Committee named</h1>
        <p>The mayor on Friday named the 14 members of a review committee.</p>
        <p>The committee will report its findings to the mayor next year.</p>
      </article></main></body></html>`;
    const document = await extractFromHtml(
      html,
      'https://news.example.com/committee',
    );
    expect(document.author).toBe('Jane Doe');
    expect(document.published).toBe('2026-12-18');
    // No audio in the page: none is made up.
    expect(document.audio).toBeUndefined();
  });

  it("finds the page's own audio of the article", async () => {
    const html = `<!DOCTYPE html><html><head><title>Committee named</title>
        <meta property="og:audio" content="https://cdn.example.com/committee.mp3">
      </head>
      <body><main><article>
        <h1>Committee named</h1>
        <p>The mayor on Friday named the 14 members of a review committee.</p>
        <p>The committee will report its findings to the mayor next year.</p>
      </article></main></body></html>`;
    const document = await extractFromHtml(
      html,
      'https://news.example.com/committee',
    );
    expect(document.audio).toBe('https://cdn.example.com/committee.mp3');
  });

  it('finds a narration a script fills in, from the player the page shows', async () => {
    const html = `<!DOCTYPE html><html><head><title>Committee named</title></head>
      <body><main><article>
        <h1>Committee named</h1>
        <button type="button">Listen to article</button><audio></audio>
        <p>The mayor on Friday named the 14 members of a review committee.</p>
        <p>The committee will report its findings to the mayor next year.</p>
      </article></main>
      <script>window.__DATA__={"audio":"https:\\/\\/media.example.com\\/audio-articles\\/a1\\/article_a1.m3u8"}</script>
      </body></html>`;
    const document = await extractFromHtml(
      html,
      'https://news.example.com/committee',
    );
    expect(document.audio).toBe(
      'https://media.example.com/audio-articles/a1/article_a1.m3u8',
    );
  });
});
