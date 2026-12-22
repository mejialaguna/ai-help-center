/** @jest-environment node */
import { parseHTML } from 'linkedom';

import {
  findArticleAudio,
  hasNarrationControl,
  isHls,
  narrationOf,
  safeAudioUrl,
  siteOf,
} from './audio';

const PAGE = 'https://www.example-news.com/news/committee-20261218.html';

function doc(body: string): Document {
  return parseHTML(`<!DOCTYPE html><html><body>${body}</body></html>`).document;
}

/** The detector's input, with nothing found unless a test adds it. */
function input(
  parts: Partial<Parameters<typeof findArticleAudio>[0]> = {},
): Parameters<typeof findArticleAudio>[0] {
  return {
    html: '',
    url: PAGE,
    content: doc('<p>The mayor named a committee.</p>'),
    metaTags: [],
    schemaOrgData: null,
    narrationControl: false,
    ...parts,
  };
}

describe('safeAudioUrl', () => {
  it('keeps an https address and resolves a relative one', () => {
    expect(safeAudioUrl('https://cdn.example.com/a.mp3', PAGE)).toBe(
      'https://cdn.example.com/a.mp3',
    );
    expect(safeAudioUrl('/audio/a.mp3', PAGE)).toBe(
      'https://www.example-news.com/audio/a.mp3',
    );
  });

  it('refuses http, other schemes, a user name, and what is not a string', () => {
    expect(safeAudioUrl('http://cdn.example.com/a.mp3', PAGE)).toBeUndefined();
    expect(safeAudioUrl('javascript:alert(1)', PAGE)).toBeUndefined();
    expect(safeAudioUrl('data:audio/mp3;base64,AAAA', PAGE)).toBeUndefined();
    expect(
      safeAudioUrl('https://user:pass@cdn.example.com/a.mp3', PAGE),
    ).toBeUndefined();
    expect(safeAudioUrl(42, PAGE)).toBeUndefined();
    expect(safeAudioUrl(`https://a.com/${'x'.repeat(1000)}.mp3`, PAGE)).toBe(
      undefined,
    );
  });
});

describe('siteOf and isHls', () => {
  it('finds the site of a host, country domains included', () => {
    expect(siteOf('media.inquirer.com')).toBe('inquirer.com');
    expect(siteOf('inquirer.com')).toBe('inquirer.com');
    expect(siteOf('news.bbc.co.uk')).toBe('bbc.co.uk');
  });

  it('tells an HLS playlist from a file', () => {
    expect(isHls('https://a.com/article.m3u8')).toBe(true);
    expect(isHls('https://a.com/article.M3U8?x=1')).toBe(true);
    expect(isHls('https://a.com/article.mp3')).toBe(false);
  });
});

describe('narrationOf', () => {
  const INQUIRER = 'https://media.inquirer.com/audio-articles/A/article_1.m3u8';
  const story = {
    title: 'Mayor names a committee',
    author: 'Ana Reyes',
    paragraphs: ['The mayor acted after a death.', 'The mayor on Friday…'],
  };

  it("knows the Inquirer's voice reads the headline and the writer, not the subheader", () => {
    expect(narrationOf(INQUIRER, story)).toEqual({
      intro: [
        'Mayor names a committee',
        'This article is by Ana Reyes and read by an automated voice.',
      ],
      skipsFirst: true,
    });
    const { title, paragraphs } = story;
    expect(narrationOf(INQUIRER, { title, paragraphs }).intro).toEqual([title]);
  });

  it.each([
    'HARRISBURG, Pa. — The federal government sued.',
    'WASHINGTON — A former canoeist sued.',
    'NEW YORK (AP) — Stocks rose.',
  ])('sees a story with no subheader by its dateline: %s', (first) => {
    expect(
      narrationOf(INQUIRER, { ...story, paragraphs: [first] }).skipsFirst,
    ).toBe(false);
  });

  it('does not take a dash in a subheader for a dateline', () => {
    const first = 'A Philadelphia school — the oldest — will close.';
    expect(
      narrationOf(INQUIRER, { ...story, paragraphs: [first] }).skipsFirst,
    ).toBe(true);
  });

  it('expects only the paragraphs from another site', () => {
    expect(narrationOf('https://cdn.example.com/a.mp3', story)).toEqual({
      intro: [],
      skipsFirst: false,
    });
  });
});

describe('hasNarrationControl', () => {
  it('sees an empty audio player or a Listen control', () => {
    expect(hasNarrationControl(doc('<audio></audio>'))).toBe(true);
    expect(
      hasNarrationControl(
        doc(
          '<button type="button"><span>Listen to article • 4 min</span></button>',
        ),
      ),
    ).toBe(true);
    expect(
      hasNarrationControl(doc('<div aria-label="Read aloud"></div>')),
    ).toBe(true);
  });

  it('sees no player on an ordinary page', () => {
    expect(
      hasNarrationControl(
        doc('<button>Share</button><audio src="https://a.com/a.mp3"></audio>'),
      ),
    ).toBe(false);
  });
});

describe('findArticleAudio', () => {
  it('takes an audio file in the article text first', () => {
    expect(
      findArticleAudio(
        input({
          content: doc(
            '<p>Text.</p><audio controls><source src="/audio/story.mp3" type="audio/mpeg"></audio>',
          ),
          metaTags: [
            { property: 'og:audio', content: 'https://a.com/other.mp3' },
          ],
        }),
      ),
    ).toBe('https://www.example-news.com/audio/story.mp3');
  });

  it('reads og:audio, then a schema.org AudioObject', () => {
    expect(
      findArticleAudio(
        input({
          metaTags: [
            { name: 'description', content: 'A story.' },
            {
              property: 'og:audio:secure_url',
              content: 'https://cdn.example.com/story.mp3',
            },
          ],
        }),
      ),
    ).toBe('https://cdn.example.com/story.mp3');
    expect(
      findArticleAudio(
        input({
          schemaOrgData: [
            {
              '@type': 'NewsArticle',
              audio: {
                '@type': 'AudioObject',
                contentUrl: 'https://cdn.example.com/narration.m4a',
              },
            },
          ],
        }),
      ),
    ).toBe('https://cdn.example.com/narration.m4a');
  });

  it("finds a narration a script loads, on the article's own site, and skips an ad", () => {
    // As on the Inquirer: an empty player, the narration link in script
    // data with escaped slashes, and a podcast ad on another site.
    const html = `<button>Listen to article</button><audio></audio>
      <script>{"ad":{"enclosure":{"url":"https://serve.castfire.com/audio/9230247/ep.128.mp3?rssID=4022"}},
      "article-audio-api":{"data":"https:\\/\\/media.example-news.com\\/audio-articles\\/ABC\\/article_123.m3u8"}}</script>`;
    expect(findArticleAudio(input({ html, narrationControl: true }))).toBe(
      'https://media.example-news.com/audio-articles/ABC/article_123.m3u8',
    );
  });

  it('prefers a link that names an article or a narration', () => {
    const html =
      '"https://www.example-news.com/media/theme.mp3" "https://www.example-news.com/narration/story.mp3"';
    expect(findArticleAudio(input({ html, narrationControl: true }))).toBe(
      'https://www.example-news.com/narration/story.mp3',
    );
  });

  it('finds nothing in the raw page without a narration control, or off the site', () => {
    const html = '"https://media.example-news.com/audio-articles/a.mp3"';
    expect(findArticleAudio(input({ html }))).toBeUndefined();
    expect(
      findArticleAudio(
        input({
          html: '"https://serve.castfire.com/audio/ep.mp3" "http://www.example-news.com/a.mp3"',
          narrationControl: true,
        }),
      ),
    ).toBeUndefined();
  });
});
