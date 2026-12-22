import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { ArticleAudio } from './article-audio';
import {
  chunkEnd,
  listVoices,
  paragraphAtTime,
  pickVoice,
  toWords,
} from './player';
import { PLACE_TTL, PLACES_KEY, placeKey, savePlace } from './place';

/** A browser voice, as speechSynthesis.getVoices() lists it. */
function voice(
  name: string,
  lang: string,
  isDefault = false,
  online = false,
): SpeechSynthesisVoice {
  return {
    name,
    lang,
    default: isDefault,
    localService: !online,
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

  it("picks Chrome's Google UK English Female, then its other Google voices", () => {
    const chrome = [
      voice('Samantha', 'en-US', true),
      voice('Google UK English Male', 'en-GB'),
      voice('Google US English', 'en-US'),
      voice('Google UK English Female', 'en-GB'),
    ];
    expect(pickVoice(chrome, 'en-US')?.name).toBe('Google UK English Female');
    expect(pickVoice(chrome.slice(0, 3), 'en-US')?.name).toBe(
      'Google US English',
    );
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

describe('listVoices', () => {
  it("lists the language's voices, the most natural first, without novelty voices", () => {
    const mac = [
      voice('Bubbles', 'en-US'),
      voice('Samantha', 'en-US', true),
      voice('Thomas', 'fr-FR'),
      voice('Google US English', 'en-US', false, true),
      voice('Zoe (Premium)', 'en-US'),
    ];
    expect(listVoices(mac, 'en-US').map((v) => v.name)).toEqual([
      'Zoe (Premium)',
      'Google US English',
      'Samantha',
    ]);
  });
});

describe('chunkEnd', () => {
  it('ends a piece at the end of a sentence', () => {
    expect(chunkEnd(toWords('One two. Three four.'), 0)).toBe(2);
  });

  it('cuts a long sentence after its last comma, not mid-phrase', () => {
    const long = `${'word '.repeat(11)}pause, ${'word '.repeat(30)}end.`;
    expect(chunkEnd(toWords(long), 0)).toBe(12);
  });
});

describe('paragraphAtTime', () => {
  const plain = { intro: [], skipsFirst: false };
  // With 10 characters of pause each: 100, 60 and 40 of 200, in 10 seconds.
  const paragraphs = ['a'.repeat(90), 'b'.repeat(50), 'c'.repeat(30)];

  it('gives each paragraph its share of the time, with the pause after it', () => {
    expect(paragraphAtTime(paragraphs, 0, 10, plain)).toBe(0);
    expect(paragraphAtTime(paragraphs, 4.9, 10, plain)).toBe(0);
    expect(paragraphAtTime(paragraphs, 5.1, 10, plain)).toBe(1);
    expect(paragraphAtTime(paragraphs, 7.9, 10, plain)).toBe(1);
    expect(paragraphAtTime(paragraphs, 8.1, 10, plain)).toBe(2);
    expect(paragraphAtTime(paragraphs, 10, 10, plain)).toBeNull();
  });

  it('waits while the voice reads the headline and the writer', () => {
    // 60 and 40 characters of intro: 100 of 300, in 15 seconds.
    const narration = {
      intro: ['t'.repeat(50), 'w'.repeat(30)],
      skipsFirst: false,
    };
    expect(paragraphAtTime(paragraphs, 0, 15, narration)).toBeNull();
    expect(paragraphAtTime(paragraphs, 4.9, 15, narration)).toBeNull();
    expect(paragraphAtTime(paragraphs, 5.1, 15, narration)).toBe(0);
    expect(paragraphAtTime(paragraphs, 10.1, 15, narration)).toBe(1);
  });

  it('gives no time to a subheader the voice does not read', () => {
    // 60 and 40 of 100, in 5 seconds.
    const narration = { intro: [], skipsFirst: true };
    expect(paragraphAtTime(paragraphs, 0, 5, narration)).toBe(1);
    expect(paragraphAtTime(paragraphs, 2.9, 5, narration)).toBe(1);
    expect(paragraphAtTime(paragraphs, 3.1, 5, narration)).toBe(2);
  });

  it('stops at the end of the kept text, when the recording reads more', () => {
    // Half of the text is here: the same places, in a recording twice as long.
    expect(paragraphAtTime(paragraphs, 5.1, 20, plain, 0.5)).toBe(1);
    expect(paragraphAtTime(paragraphs, 9.9, 20, plain, 0.5)).toBe(2);
    expect(paragraphAtTime(paragraphs, 10.1, 20, plain, 0.5)).toBeNull();
  });

  it('makes no guess without a length, or for a recording of something else', () => {
    expect(paragraphAtTime(paragraphs, 1, 0, plain)).toBeNull();
    expect(paragraphAtTime(paragraphs, 1, 10, plain, 0)).toBeNull();
    // Too long and too short for 200 characters.
    expect(paragraphAtTime(paragraphs, 1, 1800, plain)).toBeNull();
    expect(paragraphAtTime(paragraphs, 1, 5, plain)).toBeNull();
    expect(paragraphAtTime([], 5, 20, plain)).toBeNull();
  });
});

describe('toWords', () => {
  it('ends each paragraph with a full stop', () => {
    expect(toWords('A heading\nOne sentence.\n\n  ')).toEqual([
      'A',
      'heading.',
      'One',
      'sentence.',
    ]);
  });
});

const loadSource = jest.fn();
const attachMedia = jest.fn();
const destroy = jest.fn();
const isSupported = jest.fn(() => true);
const hlsOn = jest.fn();

jest.mock('hls.js', () => ({
  __esModule: true,
  default: Object.assign(
    jest.fn(() => ({ loadSource, attachMedia, destroy, on: hlsOn })),
    { isSupported: () => isSupported(), Events: { ERROR: 'hlsError' } },
  ),
}));

const play = jest.fn(() => Promise.resolve());
const pause = jest.fn();

const speech = {
  speak: jest.fn(),
  cancel: jest.fn(),
  getVoices: jest.fn((): SpeechSynthesisVoice[] => []),
  addEventListener: jest.fn(),
  removeEventListener: jest.fn(),
};

class Utterance {
  text: string;
  voice: SpeechSynthesisVoice | null = null;
  lang = '';
  rate = 1;
  onstart: (() => void) | null = null;
  onend: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(text: string) {
    this.text = text;
  }
}

function canSpeak(): void {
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
}

function cannotSpeak(): void {
  Reflect.deleteProperty(window, 'speechSynthesis');
}

function spoken(): Utterance[] {
  return speech.speak.mock.calls.map(([utterance]) => utterance as Utterance);
}

beforeEach(() => {
  jest.clearAllMocks();
  window.localStorage.clear();
  speech.getVoices.mockReturnValue([]);
  // jsdom has no media playback.
  window.HTMLMediaElement.prototype.play = play;
  window.HTMLMediaElement.prototype.pause = pause;
  window.HTMLMediaElement.prototype.load = jest.fn();
  window.HTMLMediaElement.prototype.canPlayType = jest.fn(() => '');
});

afterEach(cannotSpeak);

const LISTEN = { name: 'Listen to this article' };

describe('ArticleAudio with the page audio', () => {
  beforeEach(cannotSpeak);

  it('loads nothing until the reader presses Listen, then plays the file', async () => {
    render(
      <ArticleAudio
        src='https://cdn.example.com/story.mp3'
        paragraphs={['One.']}
      />,
    );
    // The publisher's server is not contacted before the reader asks.
    const audio = screen.getByLabelText('Article audio');
    expect(audio).not.toHaveAttribute('src');
    expect(screen.getByText('Audio from cdn.example.com')).toBeInTheDocument();
    expect(screen.getByText('–:–– left')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', LISTEN));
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
    await userEvent.click(screen.getByRole('button', LISTEN));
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
    await userEvent.click(screen.getByRole('button', LISTEN));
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
    await userEvent.click(screen.getByRole('button', LISTEN));
    expect(await screen.findByRole('status')).toHaveTextContent(
      'This recording is unavailable.',
    );
  });

  it('keeps its status message on the page, so a screen reader hears a new one', async () => {
    render(
      <ArticleAudio
        src='https://cdn.example.com/story.mp3'
        paragraphs={['One.']}
      />,
    );
    const status = screen.getByRole('status');
    expect(status).toBeEmptyDOMElement();

    await userEvent.click(screen.getByRole('button', LISTEN));
    fireEvent.error(screen.getByLabelText('Article audio'));
    expect(screen.getByRole('status')).toBe(status);
    expect(status).toHaveTextContent('This recording is unavailable.');
  });

  it('says so when hls.js reports a fatal error', async () => {
    render(
      <ArticleAudio
        src='https://media.example.com/article_a1.m3u8'
        paragraphs={['One.']}
      />,
    );
    await userEvent.click(screen.getByRole('button', LISTEN));
    await act(async () => {
      await Promise.resolve();
    });
    const onError = hlsOn.mock.calls.find(
      ([event]) => event === 'hlsError',
    )?.[1] as ((event: string, data: { fatal: boolean }) => void) | undefined;
    if (!onError) {
      throw new Error('No hls.js error handler');
    }
    // A passing error changes nothing; a fatal one stops the recording.
    act(() => onError('hlsError', { fatal: false }));
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    act(() => onError('hlsError', { fatal: true }));
    expect(screen.getByRole('status')).toHaveTextContent(
      'This recording is unavailable.',
    );
  });

  it('asks the reader to try again when the browser will not play', async () => {
    play.mockImplementationOnce(() =>
      Promise.reject(new DOMException('Blocked', 'NotAllowedError')),
    );
    render(
      <ArticleAudio
        src='https://cdn.example.com/story.mp3'
        paragraphs={['One.']}
      />,
    );
    await userEvent.click(screen.getByRole('button', LISTEN));
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Couldn’t play the recording. Press Listen to try again.',
    );
  });

  it('says about which paragraph the recording is on, also while paused', async () => {
    const onReading = jest.fn();
    render(
      <ArticleAudio
        src='https://cdn.example.com/story.mp3'
        // With the pauses: 20 of intro, 120 and 60 of 200, in 10 seconds.
        narration={{ intro: ['A headline'], skipsFirst: false }}
        paragraphs={['a'.repeat(110), 'b'.repeat(50)]}
        onReading={onReading}
      />,
    );
    const audio = screen.getByLabelText('Article audio');
    let paused = true;
    Object.defineProperties(audio, {
      duration: { value: 10, configurable: true },
      paused: { get: () => paused, configurable: true },
    });
    const at = (seconds: number): void => {
      (audio as HTMLAudioElement).currentTime = seconds;
      fireEvent.timeUpdate(audio);
    };
    await userEvent.click(screen.getByRole('button', LISTEN));
    paused = false;
    fireEvent.loadedMetadata(audio);
    expect(onReading).toHaveBeenLastCalledWith(null);
    at(1.1);
    expect(onReading).toHaveBeenLastCalledWith(0);
    at(6.9);
    expect(onReading).toHaveBeenLastCalledWith(0);
    at(7.1);
    expect(onReading).toHaveBeenLastCalledWith(1);
    paused = true;
    fireEvent.pause(audio);
    expect(onReading).toHaveBeenLastCalledWith(1);

    Object.defineProperty(audio, 'ended', { value: true, configurable: true });
    fireEvent.ended(audio);
    expect(onReading).toHaveBeenLastCalledWith(null);
  });

  it("falls back to the browser's voice when the recording fails", async () => {
    canSpeak();
    render(
      <ArticleAudio
        src='https://cdn.example.com/story.mp3'
        paragraphs={['One.']}
      />,
    );
    await userEvent.click(screen.getByRole('button', LISTEN));
    fireEvent.error(screen.getByLabelText('Article audio'));
    expect(screen.getByRole('status')).toHaveTextContent(
      'The recording is unavailable. Press Listen to use a browser voice.',
    );
    expect(
      screen.getByText("Your device's voice reads the article."),
    ).toBeInTheDocument();
  });
});

describe('ArticleAudio reading aloud', () => {
  beforeEach(canSpeak);

  it('says which paragraph it is reading, also while paused', async () => {
    const onReading = jest.fn();
    render(
      <ArticleAudio
        paragraphs={['First one. Second one.', 'Third']}
        onReading={onReading}
      />,
    );
    expect(onReading).toHaveBeenLastCalledWith(null);

    await userEvent.click(screen.getByRole('button', LISTEN));
    expect(onReading).toHaveBeenLastCalledWith(0);
    act(() => spoken()[0]?.onend?.());
    act(() => spoken()[1]?.onend?.());
    expect(onReading).toHaveBeenLastCalledWith(1);

    await userEvent.click(
      screen.getByRole('button', { name: 'Pause narration' }),
    );
    expect(onReading).toHaveBeenLastCalledWith(1);

    await userEvent.click(
      screen.getByRole('button', { name: 'Resume narration' }),
    );
    act(() => spoken().at(-1)?.onend?.());
    // Finished: no paragraph is marked.
    expect(onReading).toHaveBeenLastCalledWith(null);
  });

  it('reads a sentence at a time, then offers to replay', async () => {
    render(<ArticleAudio paragraphs={['First one. Second one.', 'Third']} />);
    await userEvent.click(screen.getByRole('button', LISTEN));
    expect(spoken().map((u) => u.text)).toEqual(['First one.']);

    act(() => spoken()[0]?.onend?.());
    act(() => spoken()[1]?.onend?.());
    expect(spoken().map((u) => u.text)).toEqual([
      'First one.',
      'Second one.',
      'Third.',
    ]);

    act(() => spoken()[2]?.onend?.());
    expect(
      screen.getByRole('button', { name: 'Replay narration' }),
    ).toBeInTheDocument();
  });

  it('pauses, then resumes where it stopped', async () => {
    render(<ArticleAudio paragraphs={['First one.', 'Second one.']} />);
    await userEvent.click(screen.getByRole('button', LISTEN));
    act(() => spoken()[0]?.onend?.());

    await userEvent.click(
      screen.getByRole('button', { name: 'Pause narration' }),
    );
    expect(speech.cancel).toHaveBeenCalled();
    // The browser ends the cancelled piece; the next one must not start.
    act(() => spoken()[1]?.onend?.());
    expect(spoken()).toHaveLength(2);

    await userEvent.click(
      screen.getByRole('button', { name: 'Resume narration' }),
    );
    expect(spoken().map((u) => u.text)).toEqual([
      'First one.',
      'Second one.',
      'Second one.',
    ]);
  });

  /** A touch event at a point on the screen (jsdom has no PointerEvent). */
  function touch(target: EventTarget, type: string, x = 0, y = 0): void {
    const event = new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: x,
      clientY: y,
      button: 0,
    });
    Object.defineProperty(event, 'pointerId', { value: 7 });
    Object.defineProperty(event, 'pointerType', { value: 'touch' });
    act(() => {
      target.dispatchEvent(event);
    });
  }

  it('picks a speed with a click on the wheel, shows it, then closes', async () => {
    const { container } = render(
      <ArticleAudio paragraphs={['First one.', 'Second one.']} />,
    );
    const speed = screen.getByRole('button', {
      name: 'Playback speed, 1 times',
    });
    await userEvent.click(speed);
    expect(speed).toHaveAttribute('aria-expanded', 'true');

    await userEvent.click(screen.getByRole('menuitemradio', { name: '1.5×' }));
    // The middle shows the pick for a moment before the wheel closes.
    expect(container.querySelector('.speed-hub')).toHaveTextContent('1.5×');
    expect(
      screen.getByRole('button', { name: 'Playback speed, 1.5 times' }),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(speed).toHaveAttribute('aria-expanded', 'false'),
    );

    await userEvent.click(screen.getByRole('button', LISTEN));
    expect(spoken()[0]?.rate).toBe(1.5);
  });

  it('picks the speed under the finger as it drags round the wheel', () => {
    const { container } = render(<ArticleAudio paragraphs={['First one.']} />);
    const disc = container.querySelector('.speed-disc');
    const hub = container.querySelector('.speed-hub');
    if (!(disc instanceof HTMLElement) || !hub) {
      throw new Error('No wheel');
    }
    // The wheel's middle is at (100, 100).
    disc.getBoundingClientRect = () =>
      ({ left: 21, top: 21, width: 158, height: 158 }) as DOMRect;
    const speed = screen.getByRole('button', {
      name: 'Playback speed, 1 times',
    });

    // Press the speed button and drag out, round the wheel, in one move.
    // 1× is in the middle; the four others go round it.
    touch(speed, 'pointerdown', 100, 100);
    expect(speed).toHaveAttribute('aria-expanded', 'true');
    expect(hub).toHaveTextContent('1×');
    touch(window, 'pointermove', 46, 100);
    expect(hub).toHaveTextContent('0.75×');
    touch(window, 'pointermove', 100, 46);
    expect(hub).toHaveTextContent('1.25×');
    touch(window, 'pointermove', 154, 100);
    expect(hub).toHaveTextContent('1.5×');
    touch(window, 'pointermove', 100, 154);
    expect(hub).toHaveTextContent('2×');
    // Back over the middle, the last speed stays.
    touch(window, 'pointermove', 102, 101);
    expect(hub).toHaveTextContent('2×');

    touch(window, 'pointerup', 102, 101);
    expect(
      screen.getByRole('button', { name: 'Playback speed, 2 times' }),
    ).toBeInTheDocument();
  });

  it('keeps the speed and closes on a tap on the middle', () => {
    const { container } = render(<ArticleAudio paragraphs={['First one.']} />);
    const speed = screen.getByRole('button', {
      name: 'Playback speed, 1 times',
    });
    touch(speed, 'pointerdown');
    touch(window, 'pointerup');
    expect(speed).toHaveAttribute('aria-expanded', 'true');

    const middle = container.querySelector('.speed-option.is-hub');
    if (!middle) {
      throw new Error('No middle');
    }
    expect(middle).toHaveAccessibleName('1×');
    touch(middle, 'pointerdown');
    touch(window, 'pointerup');
    expect(speed).toHaveAttribute('aria-expanded', 'false');
    expect(speed).toHaveAccessibleName('Playback speed, 1 times');
  });

  it('picks a speed from the keyboard', async () => {
    const { container } = render(<ArticleAudio paragraphs={['First one.']} />);
    const speed = screen.getByRole('button', {
      name: 'Playback speed, 1 times',
    });
    speed.focus();
    await userEvent.keyboard('{Enter}');
    expect(screen.getByRole('menuitemradio', { name: '1×' })).toHaveFocus();

    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByRole('menuitemradio', { name: '1.25×' })).toHaveFocus();
    expect(container.querySelector('.speed-hub')).toHaveTextContent('1.25×');

    await userEvent.keyboard('{Enter}');
    expect(
      screen.getByRole('button', { name: 'Playback speed, 1.25 times' }),
    ).toHaveFocus();
  });

  it('closes the speeds on Escape and on a scroll', async () => {
    render(<ArticleAudio paragraphs={['First one.']} />);
    const speed = screen.getByRole('button', {
      name: 'Playback speed, 1 times',
    });
    await userEvent.click(speed);
    await userEvent.keyboard('{Escape}');
    expect(speed).toHaveAttribute('aria-expanded', 'false');

    await userEvent.click(speed);
    expect(speed).toHaveAttribute('aria-expanded', 'true');
    // Under a mouse, a scroll leaves the speeds open; away from it, it closes them.
    fireEvent.scroll(window);
    expect(speed).toHaveAttribute('aria-expanded', 'true');
    await userEvent.unhover(speed);
    fireEvent.scroll(window);
    expect(speed).toHaveAttribute('aria-expanded', 'false');
  });

  it('stops reading when the reader leaves the page', async () => {
    const { unmount } = render(<ArticleAudio paragraphs={['First.']} />);
    await userEvent.click(screen.getByRole('button', LISTEN));
    speech.cancel.mockClear();
    unmount();
    expect(speech.cancel).toHaveBeenCalled();
  });

  it("reads with the most natural voice, then the reader's pick, and keeps it", async () => {
    speech.getVoices.mockReturnValue([
      voice('Microsoft David - English (United States)', 'en-US', true),
      voice(
        'Microsoft Aria Online (Natural) - English (United States)',
        'en-US',
        false,
        true,
      ),
    ]);
    const { unmount } = render(
      <ArticleAudio paragraphs={['First one.', 'Second one.']} />,
    );
    // Automatic: the most natural voice, which is online.
    expect(
      screen.getByText('Automatic (Microsoft Aria Online (Natural))', {
        selector: 'span',
      }),
    ).toBeInTheDocument();
    expect(screen.getByText('· online')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', LISTEN));
    expect(spoken()[0]?.voice?.name).toBe(
      'Microsoft Aria Online (Natural) - English (United States)',
    );
    expect(spoken()[0]?.lang).toBe('en-US');

    // A pick takes over at once, from the start of the current piece.
    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'Reading voice' }),
      'Microsoft David',
    );
    expect(spoken().at(-1)?.voice?.name).toBe(
      'Microsoft David - English (United States)',
    );
    expect(spoken().at(-1)?.text).toBe('First one.');

    // The next article remembers it.
    unmount();
    render(<ArticleAudio paragraphs={['Another.']} />);
    expect(screen.getByRole('combobox', { name: 'Reading voice' })).toHaveValue(
      'Microsoft David - English (United States)',
    );
  });

  it('floats once scrolled past, opens on a tap, and closes on a scroll', async () => {
    const { container } = render(<ArticleAudio paragraphs={['First.']} />);
    const host = container.querySelector('.article-listen');
    if (!(host instanceof HTMLElement)) {
      throw new Error('No player');
    }
    // The player is above the top of the screen.
    host.getBoundingClientRect = () =>
      ({ left: 20, top: -300, width: 600, height: 54 }) as DOMRect;
    fireEvent.scroll(window);
    await act(
      () =>
        new Promise<void>((resolve) => {
          requestAnimationFrame(() => resolve());
        }),
    );
    const toggle = screen.getByRole('button', {
      name: 'Show audio controls, narration ready',
    });

    // A tap opens the floating bar; it does not play yet.
    await userEvent.pointer({ keys: '[TouchA]', target: toggle });
    expect(speech.speak).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Listen to this article' })).toBe(
      toggle,
    );
    // There is no button to close it.
    expect(
      screen.queryByRole('button', { name: /collapse/i }),
    ).not.toBeInTheDocument();

    fireEvent.scroll(window);
    expect(toggle).toHaveAccessibleName('Show audio controls, narration ready');
  });

  it('plays on from where the reader lets go of the slider', async () => {
    render(<ArticleAudio paragraphs={['First one.', 'Second one.']} />);
    await userEvent.click(screen.getByRole('button', LISTEN));
    const slider = screen.getByRole('slider', { name: 'Narration position' });

    fireEvent.input(slider, { target: { value: '2' } });
    // While the reader drags, the voice stops.
    expect(speech.cancel).toHaveBeenCalled();
    fireEvent.change(slider, { target: { value: '2' } });
    expect(spoken().map((u) => u.text)).toEqual(['First one.', 'Second one.']);
    expect(
      screen.getByRole('button', { name: 'Pause narration' }),
    ).toBeInTheDocument();
  });

  it('reads the current piece again at a new speed picked while it plays', async () => {
    render(<ArticleAudio paragraphs={['First one.', 'Second one.']} />);
    await userEvent.click(screen.getByRole('button', LISTEN));
    await userEvent.click(
      screen.getByRole('button', { name: 'Playback speed, 1 times' }),
    );
    await userEvent.click(screen.getByRole('menuitemradio', { name: '2×' }));
    expect(spoken().map((u) => [u.text, u.rate])).toEqual([
      ['First one.', 1],
      ['First one.', 2],
    ]);
  });

  it('stops and says so when the voice fails', async () => {
    render(<ArticleAudio paragraphs={['First one.']} />);
    await userEvent.click(screen.getByRole('button', LISTEN));
    act(() => spoken()[0]?.onerror?.());
    expect(screen.getByRole('status')).toHaveTextContent(
      'Narration is unavailable. Try a browser with a speech voice enabled.',
    );
    expect(screen.getByRole('button', LISTEN)).toBeInTheDocument();
  });

  it('stops and says so when the voice never starts', () => {
    jest.useFakeTimers();
    try {
      render(<ArticleAudio paragraphs={['First one.']} />);
      fireEvent.click(screen.getByRole('button', LISTEN));
      expect(screen.getByRole('status')).toBeEmptyDOMElement();
      act(() => {
        jest.advanceTimersByTime(10_000);
      });
      expect(screen.getByRole('status')).toHaveTextContent(
        'Narration is unavailable.',
      );
      expect(screen.getByRole('button', LISTEN)).toBeInTheDocument();
    } finally {
      jest.useRealTimers();
    }
  });

  it('shows nothing in a browser that cannot speak', () => {
    cannotSpeak();
    const { container } = render(<ArticleAudio paragraphs={['First.']} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('ArticleAudio keeps the place', () => {
  const PARAGRAPHS = ['First one.', 'Second one.'];
  const KEY = placeKey(undefined, PARAGRAPHS.join('\n'));
  const START = Date.UTC(2026, 11, 19, 12);

  type Stored = { audio?: number; speech?: number; savedAt: number };

  function places(): Record<string, Stored> {
    return JSON.parse(
      window.localStorage.getItem(PLACES_KEY) ?? '{}',
    ) as Record<string, Stored>;
  }

  /** Reads `count` one-word paragraphs aloud, with a clock the test moves. */
  async function readAloud(count: number): Promise<{
    key: string;
    tick: (ms: number) => void;
    unmount: () => void;
  }> {
    let now = START;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    const paragraphs = ['One.', 'Two.', 'Three.', 'Four.'].slice(0, count);
    const { unmount } = render(<ArticleAudio paragraphs={paragraphs} />);
    await userEvent.click(screen.getByRole('button', LISTEN));
    return {
      key: placeKey(undefined, paragraphs.join('\n')),
      tick: (ms) => {
        now += ms;
      },
      unmount,
    };
  }

  beforeEach(canSpeak);

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('plays on from where the reader stopped, after a refresh', async () => {
    const { unmount } = render(<ArticleAudio paragraphs={PARAGRAPHS} />);
    await userEvent.click(screen.getByRole('button', LISTEN));
    act(() => spoken()[0]?.onend?.());
    await userEvent.click(
      screen.getByRole('button', { name: 'Pause narration' }),
    );
    expect(places()[KEY]?.speech).toBe(2);

    // A refresh: a new player on the same article.
    unmount();
    speech.speak.mockClear();
    const onReading = jest.fn();
    render(<ArticleAudio paragraphs={PARAGRAPHS} onReading={onReading} />);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Resume narration' }),
    );
    expect(onReading).toHaveBeenCalledWith(1);
    expect(spoken().map((u) => u.text)).toEqual(['Second one.']);
  });

  it('saves every few seconds while it plays', async () => {
    const { key, tick } = await readAloud(4);
    act(() => spoken()[0]?.onend?.());
    expect(places()[key]?.speech).toBe(1);

    // Within a few seconds: not saved yet.
    act(() => spoken()[1]?.onend?.());
    expect(places()[key]?.speech).toBe(1);

    // Still playing, five seconds on: saved.
    tick(5000);
    act(() => spoken()[2]?.onend?.());
    expect(places()[key]?.speech).toBe(3);
    expect(
      screen.getByRole('button', { name: 'Pause narration' }),
    ).toBeInTheDocument();
  });

  it('saves at once as the page closes', async () => {
    const { key } = await readAloud(4);
    act(() => spoken()[0]?.onend?.());
    act(() => spoken()[1]?.onend?.());
    expect(places()[key]?.speech).toBe(1);

    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });
    expect(places()[key]?.speech).toBe(2);
  });

  it('saves at once when the reader leaves for another page mid-play', async () => {
    const { key, unmount } = await readAloud(4);
    act(() => spoken()[0]?.onend?.());
    act(() => spoken()[1]?.onend?.());
    expect(places()[key]?.speech).toBe(1);

    unmount();
    expect(places()[key]?.speech).toBe(2);
  });

  it('forgets the place at the end, and keeps a new one on Replay', async () => {
    render(<ArticleAudio paragraphs={PARAGRAPHS} />);
    await userEvent.click(screen.getByRole('button', LISTEN));
    act(() => spoken()[0]?.onend?.());
    expect(places()[KEY]).toBeDefined();

    act(() => spoken()[1]?.onend?.());
    expect(window.localStorage.getItem(PLACES_KEY)).toBeNull();

    await userEvent.click(
      screen.getByRole('button', { name: 'Replay narration' }),
    );
    act(() => spoken().at(-1)?.onend?.());
    expect(places()[KEY]?.speech).toBe(2);
  });

  it('starts from the top 72 hours after the last save', async () => {
    savePlace(KEY, 'speech', 2, START);
    jest.spyOn(Date, 'now').mockReturnValue(START + PLACE_TTL);
    render(<ArticleAudio paragraphs={PARAGRAPHS} />);
    await act(
      () =>
        new Promise<void>((resolve) => {
          requestAnimationFrame(() => resolve());
        }),
    );
    expect(screen.getByRole('button', LISTEN)).toBeInTheDocument();
    expect(window.localStorage.getItem(PLACES_KEY)).toBeNull();
  });

  it('plays a recording on from the kept second once it loads', async () => {
    cannotSpeak();
    const src = 'https://cdn.example.com/story.mp3';
    savePlace(placeKey(src, 'One.'), 'audio', 42);
    render(<ArticleAudio src={src} paragraphs={['One.']} />);
    const audio = screen.getByLabelText('Article audio');
    if (!(audio instanceof HTMLAudioElement)) {
      throw new Error('No audio');
    }
    await userEvent.click(
      await screen.findByRole('button', { name: 'Resume narration' }),
    );
    // Still loading: nothing is set, and the place is kept.
    expect(audio.currentTime).toBe(0);

    Object.defineProperty(audio, 'duration', {
      value: 120,
      configurable: true,
    });
    fireEvent.loadedMetadata(audio);
    expect(audio.currentTime).toBe(42);
  });

  it("reads on from the voice's place when the recording fails, and keeps the recording's", async () => {
    const src = 'https://cdn.example.com/story.mp3';
    const key = placeKey(src, PARAGRAPHS.join('\n'));
    savePlace(key, 'audio', 42);
    savePlace(key, 'speech', 2);
    render(<ArticleAudio src={src} paragraphs={PARAGRAPHS} />);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Resume narration' }),
    );
    fireEvent.error(screen.getByLabelText('Article audio'));
    expect(places()[key]).toMatchObject({ audio: 42, speech: 2 });

    await userEvent.click(
      screen.getByRole('button', { name: 'Resume narration' }),
    );
    expect(spoken().map((u) => u.text)).toEqual(['Second one.']);
    expect(places()[key]?.audio).toBe(42);
  });

  it("keeps the recording's place when it fails and no voice can read", async () => {
    cannotSpeak();
    const src = 'https://cdn.example.com/story.mp3';
    const key = placeKey(src, 'One.');
    savePlace(key, 'audio', 42);
    render(<ArticleAudio src={src} paragraphs={['One.']} />);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Resume narration' }),
    );
    fireEvent.error(screen.getByLabelText('Article audio'));
    expect(screen.getByRole('status')).toHaveTextContent(
      'This recording is unavailable.',
    );
    expect(places()[key]?.audio).toBe(42);
  });
});
