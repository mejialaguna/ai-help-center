/** @jest-environment node */
import {
  extractFromHtml,
  extractFromText,
  htmlToParagraphs,
  limitParagraphs,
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
  });
});
