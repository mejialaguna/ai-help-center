import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { ArticleAudio, pickVoice } from './article-audio';

/** A browser voice, as speechSynthesis.getVoices() lists it. */
function voice(
  name: string,
  lang: string,
  isDefault = false,
): SpeechSynthesisVoice {
  return {
    name,
    lang,
    default: isDefault,
    localService: true,
    voiceURI: name,
  };
}

describe('pickVoice', () => {
  it("picks Edge's Natural voice over its older ones", () => {
    const edge = [
      voice('Microsoft David - English (United States)', 'en-US', true),
      voice(
        'Microsoft Aria Online (Natural) - English (United States)',
        'en-US',
      ),
      voice('Microsoft Denise Online (Natural) - French (France)', 'fr-FR'),
    ];
    expect(pickVoice(edge, 'en')?.name).toBe(
      'Microsoft Aria Online (Natural) - English (United States)',
    );
  });

  it("picks Chrome's Google voice in the reader's region", () => {
    const chrome = [
      voice('Samantha', 'en-US', true),
      voice('Google UK English Female', 'en-GB'),
      voice('Google US English', 'en-US'),
    ];
    expect(pickVoice(chrome, 'en-US')?.name).toBe('Google US English');
  });

  it('picks an Apple Premium voice over an Enhanced one on Safari', () => {
    const safari = [
      voice('Samantha', 'en-US', true),
      voice('Ava (Enhanced)', 'en-US'),
      voice('Zoe (Premium)', 'en-US'),
    ];
    expect(pickVoice(safari, 'en')?.name).toBe('Zoe (Premium)');
  });

  it("leaves the browser's default when no voice stands out, or none speaks the language", () => {
    expect(pickVoice([voice('Samantha', 'en-US', true)], 'en')).toBeUndefined();
    expect(pickVoice([voice('Google español', 'es-ES')], 'en')).toBeUndefined();
    expect(pickVoice([], 'en')).toBeUndefined();
  });
});

const loadSource = jest.fn();
const attachMedia = jest.fn();
const destroy = jest.fn();
const isSupported = jest.fn(() => true);

jest.mock('hls.js', () => ({
  __esModule: true,
  default: Object.assign(
    jest.fn(() => ({ loadSource, attachMedia, destroy, on: jest.fn() })),
    { isSupported: () => isSupported(), Events: { ERROR: 'hlsError' } },
  ),
}));

const play = jest.fn(() => Promise.resolve());
const pause = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  // jsdom has no media playback.
  window.HTMLMediaElement.prototype.play = play;
  window.HTMLMediaElement.prototype.pause = pause;
  window.HTMLMediaElement.prototype.canPlayType = jest.fn(() => '');
});

describe('ArticleAudio with the page audio', () => {
  it('loads nothing until the reader presses Listen, then plays the file', async () => {
    render(
      <ArticleAudio
        src='https://cdn.example.com/story.mp3'
        paragraphs={['One.']}
      />,
    );
    // The publisher's server is not contacted before the reader asks.
    expect(screen.queryByLabelText('Article audio')).not.toBeInTheDocument();
    expect(screen.getByText('Audio from cdn.example.com')).toBeInTheDocument();

    await userEvent.click(
      screen.getByRole('button', { name: 'Listen to this article' }),
    );
    const audio = screen.getByLabelText('Article audio');
    expect(audio).toHaveAttribute('src', 'https://cdn.example.com/story.mp3');
    expect(play).toHaveBeenCalled();
    expect(loadSource).not.toHaveBeenCalled();
  });

  it('streams an HLS playlist through hls.js where the browser cannot', async () => {
    render(
      <ArticleAudio
        src='https://media.example.com/article_a1.m3u8'
        paragraphs={['One.']}
      />,
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Listen to this article' }),
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(loadSource).toHaveBeenCalledWith(
      'https://media.example.com/article_a1.m3u8',
    );
    expect(attachMedia).toHaveBeenCalledWith(
      screen.getByLabelText('Article audio'),
    );
  });

  it('plays an HLS playlist natively where the browser can (Safari)', async () => {
    window.HTMLMediaElement.prototype.canPlayType = jest.fn(() => 'maybe');
    render(
      <ArticleAudio
        src='https://media.example.com/article_a1.m3u8'
        paragraphs={['One.']}
      />,
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Listen to this article' }),
    );
    expect(screen.getByLabelText('Article audio')).toHaveAttribute(
      'src',
      'https://media.example.com/article_a1.m3u8',
    );
    expect(loadSource).not.toHaveBeenCalled();
  });

  it('says so when no player can play the stream', async () => {
    isSupported.mockReturnValueOnce(false);
    render(
      <ArticleAudio
        src='https://media.example.com/article_a1.m3u8'
        paragraphs={['One.']}
      />,
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Listen to this article' }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The audio could not be played.',
    );
  });
});

describe('ArticleAudio reading aloud', () => {
  const speech = {
    speak: jest.fn(),
    cancel: jest.fn(),
    pause: jest.fn(),
    resume: jest.fn(),
    getVoices: jest.fn((): SpeechSynthesisVoice[] => []),
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
  };

  class Utterance {
    text: string;
    voice: SpeechSynthesisVoice | null = null;
    lang = '';
    onend: (() => void) | null = null;
    onerror: ((event: { error: string }) => void) | null = null;
    constructor(text: string) {
      this.text = text;
    }
  }

  beforeEach(() => {
    Object.defineProperty(window, 'speechSynthesis', {
      value: speech,
      configurable: true,
    });
    Object.defineProperty(window, 'SpeechSynthesisUtterance', {
      value: Utterance,
      configurable: true,
      writable: true,
    });
    global.SpeechSynthesisUtterance =
      Utterance as unknown as typeof SpeechSynthesisUtterance;
  });

  function spoken(): Utterance[] {
    return speech.speak.mock.calls.map(([utterance]) => utterance as Utterance);
  }

  it("reads the paragraphs one at a time with the device's voice", async () => {
    render(<ArticleAudio paragraphs={['First.', 'Second.']} />);
    await userEvent.click(screen.getByRole('button', { name: 'Read aloud' }));
    expect(spoken().map((utterance) => utterance.text)).toEqual(['First.']);
    expect(screen.getByText('Reading aloud…')).toBeInTheDocument();

    act(() => spoken()[0]?.onend?.());
    expect(spoken().map((utterance) => utterance.text)).toEqual([
      'First.',
      'Second.',
    ]);

    // After the last one, it is ready to start again.
    act(() => spoken()[1]?.onend?.());
    expect(
      screen.getByRole('button', { name: 'Read aloud' }),
    ).toBeInTheDocument();
  });

  it('pauses, resumes and stops, and a stopped reading does not go on', async () => {
    render(<ArticleAudio paragraphs={['First.', 'Second.']} />);
    await userEvent.click(screen.getByRole('button', { name: 'Read aloud' }));

    await userEvent.click(screen.getByRole('button', { name: 'Pause' }));
    expect(speech.pause).toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Resume' }));
    expect(speech.resume).toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(speech.cancel).toHaveBeenCalled();
    // The browser ends the cancelled paragraph; the next one must not start.
    act(() => spoken()[0]?.onend?.());
    expect(spoken()).toHaveLength(1);
    expect(
      screen.getByRole('button', { name: 'Read aloud' }),
    ).toBeInTheDocument();
  });

  it('stops reading when the reader leaves the page', async () => {
    const { unmount } = render(<ArticleAudio paragraphs={['First.']} />);
    await userEvent.click(screen.getByRole('button', { name: 'Read aloud' }));
    speech.cancel.mockClear();
    unmount();
    expect(speech.cancel).toHaveBeenCalled();
  });

  it("reads with the browser's most natural voice, even one listed late", async () => {
    // Chrome lists its voices a moment after the page opens.
    render(<ArticleAudio paragraphs={['First.']} />);
    const listed = speech.addEventListener.mock.calls.find(
      ([type]) => type === 'voiceschanged',
    )?.[1] as (() => void) | undefined;
    speech.getVoices.mockReturnValue([
      voice('Microsoft David - English (United States)', 'en-US', true),
      voice(
        'Microsoft Aria Online (Natural) - English (United States)',
        'en-US',
      ),
    ]);
    act(() => listed?.());

    await userEvent.click(screen.getByRole('button', { name: 'Read aloud' }));
    expect(spoken()[0]?.voice?.name).toBe(
      'Microsoft Aria Online (Natural) - English (United States)',
    );
    expect(spoken()[0]?.lang).toBe('en-US');
    expect(
      screen.getByText(/Voice: Microsoft Aria Online \(Natural\)/),
    ).toBeInTheDocument();
  });

  it('shows nothing in a browser that cannot speak', () => {
    Reflect.deleteProperty(window, 'speechSynthesis');
    const { container } = render(<ArticleAudio paragraphs={['First.']} />);
    expect(container).toBeEmptyDOMElement();
  });
});
