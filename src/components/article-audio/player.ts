import { isHls } from '@/lib/sources/audio';
import type { Narration } from '@/lib/sources/audio';

/** The playback speeds, slowest first. */
export const RATES = [0.75, 1, 1.25, 1.5, 2];

/**
 * The speed wheel, like an old iPod's. The current speed is in the middle;
 * the four others go round the disc, the slowest on the left and faster
 * going clockwise. These are their places, as [x, y] in pixels from the
 * middle. While the finger drags, the middle shows the speed under it.
 */
const WHEEL_SPOTS: [number, number][] = [
  [-54, 0],
  [0, -54],
  [54, 0],
  [0, 54],
];

/** Inside this radius the finger is on the middle, not on a speed. */
const WHEEL_HUB = 28;

/** The speeds round the wheel while `hub` is in its middle. */
function ringRates(hub: number): number[] {
  return RATES.filter((r) => r !== hub);
}

/** Where `rate` sits on the wheel while `hub` is in its middle. */
export function wheelSpot(rate: number, hub: number): [number, number] {
  return WHEEL_SPOTS[ringRates(hub).indexOf(rate)] ?? [0, 0];
}

/**
 * The speed at a point `dx`, `dy` pixels from the wheel's middle, while
 * `hub` is in the middle: each speed round it owns a quarter of the wheel.
 * Null on the middle.
 */
export function wheelRate(dx: number, dy: number, hub: number): number | null {
  if (Math.hypot(dx, dy) < WHEEL_HUB) {
    return null;
  }
  // 0° points left, then clockwise: left, top, right, bottom.
  const degrees = (Math.atan2(dy, dx) * 180) / Math.PI + 180;
  const ring = ringRates(hub);
  return ring[Math.round(degrees / 90) % ring.length] ?? null;
}

/** Lines between the speeds, on the diagonals, from the middle outwards. */
export const DIVIDERS: [number, number, number, number][] = [
  -135, -45, 45, 135,
].map((degrees) => {
  const a = (degrees * Math.PI) / 180;
  const [inner, outer] = [WHEEL_HUB + 3, 72];
  const at = (r: number, f: (v: number) => number): number =>
    Math.round(f(a) * r * 10) / 10;
  return [
    at(inner, Math.cos),
    at(inner, Math.sin),
    at(outer, Math.cos),
    at(outer, Math.sin),
  ];
});

/** The disc's radius in pixels: the CSS draws it this size. */
export const DISC_RADIUS = 79;

/** How far the disc reaches from its middle, plus a margin from the edge. */
const RING_REACH_X = DISC_RADIUS + 6;
const RING_REACH_Y = DISC_RADIUS + 6;

/** Words a voice reads in a second at 1×: an estimate for the time left. */
const WORDS_PER_SECOND = 165 / 60;

/** How often a place is kept while the player plays, in milliseconds. */
const SAVE_EVERY = 5000;

/** The longest piece the browser reads in one go, in words. */
const CHUNK_WORDS = 30;

const SENTENCE_END = /[.!?…][”"’)]?$/;

/**
 * Where the piece that starts at word `first` ends (the index after its
 * last word): at the end of a sentence. A sentence longer than a piece is
 * cut after its last comma, so the voice pauses where a reader would.
 */
export function chunkEnd(words: readonly string[], first: number): number {
  let stop = first + 1;
  while (
    stop < words.length &&
    stop - first < CHUNK_WORDS &&
    !SENTENCE_END.test(words[stop - 1] ?? '')
  ) {
    stop += 1;
  }
  if (
    stop - first < CHUNK_WORDS ||
    stop >= words.length ||
    SENTENCE_END.test(words[stop - 1] ?? '')
  ) {
    return stop;
  }
  for (let end = stop - 1; end > first + 5; end -= 1) {
    if (/[,;:—–]$/.test(words[end - 1] ?? '')) {
      return end;
    }
  }
  return stop;
}

/** What the play button shows. */
export type Look = 'listen' | 'pause' | 'resume' | 'replay';

export type PlayerView = {
  /** 'audio': the page's own recording. 'speech': the browser reads. */
  mode: 'audio' | 'speech';
  look: Look;
  playing: boolean;
  ended: boolean;
  /** Seconds (audio) or words (speech) from the start. */
  position: number;
  /** The length in the same unit; 0 while unknown. */
  total: number;
  speed: number;
  message: string;
  /** The browser voice that reads, once it has started. */
  voice: string | null;
  /** The reader has scrolled past: the bar floats at the bottom. */
  floating: boolean;
  /** The floating bar shows all its controls, not only the play button. */
  expanded: boolean;
  fanOpen: boolean;
  /** The speed under the finger on the wheel, shown in its middle. */
  preview: number | null;
  /**
   * The speed in the wheel's middle as it opened. The others keep their
   * places until it closes, even after a pick.
   */
  hub: number;
  /** The speed choice the Tab key reaches while the ring is open. */
  fanFocus: number;
  /** The ring's shift, so that all of it stays on the screen. */
  fanX: number;
  fanY: number;
  size: 'wide' | 'small' | 'tiny';
  /** Where the floating bar sits, from the inline bar's place. */
  x: number;
  width: number;
  /** The height of an on-screen keyboard. */
  keyboard: number;
  /** Keeps the inline space while the bar floats. */
  minHeight: number | null;
};

export function initialView(mode: PlayerView['mode']): PlayerView {
  return {
    mode,
    look: 'listen',
    playing: false,
    ended: false,
    position: 0,
    total: 0,
    speed: 1,
    message: '',
    voice: null,
    floating: false,
    expanded: false,
    fanOpen: false,
    preview: null,
    hub: 1,
    fanFocus: RATES.indexOf(1),
    fanX: 0,
    fanY: 0,
    size: 'wide',
    x: 0,
    width: 0,
    keyboard: 0,
    minHeight: null,
  };
}

function sameView(a: PlayerView, b: PlayerView): boolean {
  return (Object.keys(a) as (keyof PlayerView)[]).every(
    (key) => a[key] === b[key],
  );
}

/** "1:05", or "1:02:05" past an hour. */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds - 0.00001));
  const m = Math.floor(s / 60);
  const pad = (v: number): string => String(v).padStart(2, '0');
  const minutes = m >= 60 ? `${Math.floor(m / 60)}:${pad(m % 60)}` : `${m}`;
  return `${minutes}:${pad(s % 60)}`;
}

/** The time left, for the bar, its title, and the slider's reading. */
export function timeLeft(view: PlayerView): {
  text: string;
  title: string;
  valueText: string;
} {
  const seconds = (v: number): number =>
    view.mode === 'speech' ? v / WORDS_PER_SECOND : v;
  const remaining = clock(seconds(view.total - view.position) / view.speed);
  const approximate = view.mode === 'speech' && view.position < view.total;
  return {
    text: view.total
      ? `${approximate ? '≈ ' : ''}${remaining} left`
      : '–:–– left',
    title: `${approximate ? 'Estimated listening time' : 'Listening time'} remaining at ${view.speed}×`,
    valueText: `${clock(seconds(view.position))} of ${clock(seconds(view.total))}, ${approximate ? 'about ' : ''}${remaining} left`,
  };
}

/**
 * The paragraph that holds `position`, given each paragraph's size in the
 * same unit, such as its number of words (from toWords). Null past the end.
 */
export function paragraphAt(
  counts: readonly number[],
  position: number,
): number | null {
  let end = 0;
  for (const [index, count] of counts.entries()) {
    end += count;
    if (position < end) {
      return index;
    }
  }
  return null;
}

/**
 * The characters a second in a recording that reads the text, slowest to
 * fastest: about 1.5 to 4.5 words. Outside this, the recording is something
 * else, such as a podcast.
 */
const SLOWEST_READING = 9;
const FASTEST_READING = 27;

/** The pause after a paragraph, as the characters read in that time. */
const PAUSE = 10;

/** The part of a recording a text takes, in characters with its pause. */
function readingSpan(text: string): number {
  return text.trim() === '' ? 0 : text.length + PAUSE;
}

function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

/**
 * The paragraph a recording is on at `seconds` of its `length`: an estimate,
 * because a recording has no word timing. Each paragraph gets its share of
 * the time by its length, after what the voice reads first (`narration`).
 * On 7 news recordings (2026-12-22) a paragraph lit up about 2 seconds from
 * its real start and 6 at most, or 10 where the headline was not kept.
 *
 * `textShare` is how much of the recorded text the paragraphs are, from 0 to
 * 1: a long article keeps only its start. 0: not known. Null: no estimate,
 * or the voice is not on a paragraph.
 */
export function paragraphAtTime(
  paragraphs: readonly string[],
  seconds: number,
  length: number,
  { intro, skipsFirst }: Narration,
  textShare = 1,
): number | null {
  if (!(length > 0) || !(textShare > 0)) {
    return null;
  }
  const spans = paragraphs.map((paragraph, index) =>
    skipsFirst && index === 0 ? 0 : readingSpan(paragraph),
  );
  const start = sum(intro.map(readingSpan));
  const whole = start + sum(spans) / textShare;
  const pace = whole / length;
  if (pace < SLOWEST_READING || pace > FASTEST_READING) {
    return null;
  }
  const position = (seconds / length) * whole - start;
  return position < 0 ? null : paragraphAt(spans, position);
}

/** The words the browser reads: each paragraph ends a sentence. */
export function toWords(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .flatMap((line) =>
      (/[.?!…”"]$/.test(line) ? line : `${line}.`).split(/\s+/),
    );
}

/** Voice name words, best first: each browser's most natural voices. */
const VOICE_QUALITY: [RegExp, number][] = [
  // Edge: "Microsoft Aria Online (Natural)"; some systems say "Neural".
  [/natural|neural/i, 4],
  // Safari and Apple devices: voices the reader downloaded.
  [/premium/i, 3],
  [/enhanced/i, 2],
  // Chrome: the site's pick of its Google voices, then the others, all
  // better than the system default.
  [/^google uk english female$/i, 1.6],
  [/google/i, 1],
];

/**
 * How natural `voice` sounds for `language` (such as "en" or "en-US"), by
 * its name: higher is better, 0 for an ordinary voice, null when it speaks
 * another language. Ties go to the exact region, then the default.
 */
function voiceScore(
  voice: SpeechSynthesisVoice,
  language: string,
): number | null {
  const wanted = language.toLowerCase().replace('_', '-');
  const base = wanted.split('-')[0] ?? '';
  const lang = voice.lang.toLowerCase().replace('_', '-');
  if (base === '' || lang.split('-')[0] !== base) {
    return null;
  }
  const quality =
    VOICE_QUALITY.find(([pattern]) => pattern.test(voice.name))?.[1] ?? 0;
  return quality + (lang === wanted ? 0.5 : 0) + (voice.default ? 0.1 : 0);
}

/**
 * The most natural voice the browser offers in `language`. Undefined: none
 * stands out, so the browser's own default speaks. One rule for every
 * browser: each lists its own voices.
 */
export function pickVoice(
  voices: readonly SpeechSynthesisVoice[],
  language: string,
): SpeechSynthesisVoice | undefined {
  let best: { voice: SpeechSynthesisVoice; score: number } | undefined;
  for (const voice of voices) {
    const score = voiceScore(voice, language);
    // An ordinary voice is no better than the browser's default.
    if (score === null || score < 1) {
      continue;
    }
    if (!best || score > best.score) {
      best = { voice, score };
    }
  }
  return best?.voice;
}

/** The Mac's novelty voices (sound effects and songs), not for reading. */
const NOVELTY_VOICES = new Set([
  'Albert',
  'Bad News',
  'Bahh',
  'Bells',
  'Boing',
  'Bubbles',
  'Cellos',
  'Good News',
  'Jester',
  'Organ',
  'Superstar',
  'Trinoids',
  'Whisper',
  'Wobble',
  'Zarvox',
]);

/** The voices that speak `language`, the most natural first, for a menu. */
export function listVoices(
  voices: readonly SpeechSynthesisVoice[],
  language: string,
): SpeechSynthesisVoice[] {
  return voices
    .filter((voice) => !NOVELTY_VOICES.has(voice.name))
    .map((voice) => ({ voice, score: voiceScore(voice, language) }))
    .filter(
      (entry): entry is { voice: SpeechSynthesisVoice; score: number } =>
        entry.score !== null,
    )
    .sort(
      (a, b) => b.score - a.score || a.voice.name.localeCompare(b.voice.name),
    )
    .map((entry) => entry.voice);
}

export type PlayerElements = {
  host: HTMLElement;
  bar: HTMLElement;
  toggle: HTMLButtonElement;
  slider: HTMLInputElement;
  rate: HTMLButtonElement;
  picker: HTMLElement;
  /** The wheel: the disc and the speeds on it. */
  fan: HTMLElement;
  disc: HTMLElement;
  options: HTMLButtonElement[];
  /** Present when the page has its own recording. */
  audio: HTMLAudioElement | null;
};

export type PlayerOptions = {
  elements: PlayerElements;
  words: string[];
  src?: string;
  lang: string;
  /** The height the page covers at the top, such as a sticky header. */
  topInset: () => number;
  /** Called with each new view. */
  onChange: (view: PlayerView) => void;
  /**
   * Where to start in `mode`, paused: seconds into the recording, or words
   * read aloud. Asked as the player opens, and again for the voice when the
   * recording fails. Absent or 0: the start.
   */
  startFor?: (mode: PlayerView['mode']) => number;
  /**
   * Told the place to keep in `mode`: when the player pauses, at most every
   * few seconds while it plays, and as it closes. Null at the end, and back
   * at the start: nothing to keep.
   */
  onPlace?: (mode: PlayerView['mode'], position: number | null) => void;
};

/**
 * The player's behaviour, on markup the caller renders from each view. The
 * recording loads only when the reader presses Listen: it comes from the
 * publisher's server, which then sees the reader's address. An HLS playlist
 * plays natively where the browser can (Safari), and through hls.js
 * elsewhere, loaded only then (its own chunk). Without a recording, or when
 * it fails, the reader's browser reads the words aloud, in short pieces: a
 * long text in one piece can stop part way in Chrome, and short pieces let
 * the reader seek. A voice on the device keeps the text there; an online
 * voice (Chrome's Google voices, Edge's Natural voices) sends it to Google
 * or Microsoft to be spoken.
 */
export function createPlayer({
  elements,
  words,
  src,
  lang,
  topInset,
  onChange,
  startFor,
  onPlace,
}: PlayerOptions): {
  destroy: () => void;
  setVoice: (voiceURI: string | null) => void;
} {
  const { host, bar, toggle, slider, rate, picker, fan, disc, options, audio } =
    elements;
  const synth = 'speechSynthesis' in window ? window.speechSynthesis : null;
  const hasSpeech =
    words.length > 0 &&
    synth !== null &&
    typeof window.SpeechSynthesisUtterance === 'function';

  let view = initialView(audio && src !== undefined ? 'audio' : 'speech');
  let mode = view.mode;
  let speed = 1;
  // Where to start in `m`. A start past the last word is no place to start.
  function startOf(m: PlayerView['mode']): number {
    const start = startFor?.(m) ?? 0;
    if (!Number.isFinite(start) || start <= 0) {
      return 0;
    }
    if (m === 'audio') {
      return start;
    }
    return start < words.length ? Math.floor(start) : 0;
  }
  const begin = startOf(mode);
  let position = begin;
  // A recording's place is set once it has loaded: until then its length is
  // unknown, and the player shows the kept place.
  let pendingSeek: number | null = mode === 'audio' && begin > 0 ? begin : null;
  // The place last handed to onPlace, and when.
  let kept: number | null = begin > 0 ? begin : null;
  let keptAt = 0;
  let playing = false;
  let ended = false;
  let look: Look = 'listen';
  let message = '';
  let voice: string | null = null;
  // The reader's own pick (a voiceURI); null: the most natural one.
  let voicePref: string | null = null;

  // Each play or stop is a new run; an older run's callbacks do nothing.
  let generation = 0;
  let utterance: SpeechSynthesisUtterance | null = null;
  let timer = 0;
  let watchdog = 0;
  let raf = 0;
  let destroyed = false;
  let seeking = false;
  let resumeAfterSeek = false;
  let loaded = false;
  let stream: { destroy: () => void } | undefined;

  let floating = false;
  let expanded = false;
  // A mouse is over the bar.
  let over = false;
  // The reader is using the keyboard on the bar.
  let keyboard = false;
  let hideTimer = 0;
  let pendingTap = false;
  let pointerFocus = false;
  let inlineHeight = 54;
  let fanOpen = false;
  let preview: number | null = null;
  let hub = 1;
  // A press on the wheel or the speed button, until the finger lifts.
  let gesture: { id: number; onHub: boolean } | null = null;
  let settleTimer = 0;
  let fanFocus = view.fanFocus;
  let fanX = 0;
  let fanY = 0;
  let size: PlayerView['size'] = 'wide';
  let box = { x: 0, width: 0, keyboard: 0, minHeight: null as number | null };

  const total = (): number =>
    mode === 'speech'
      ? words.length
      : audio && Number.isFinite(audio.duration)
        ? audio.duration
        : 0;

  function paint(): void {
    const length = total();
    const pos =
      pendingSeek !== null ? position : Math.max(0, Math.min(position, length));
    // While the reader drags the slider, the button keeps its look.
    if (!seeking) {
      look = playing
        ? 'pause'
        : ended
          ? 'replay'
          : pos === 0
            ? 'listen'
            : 'resume';
    }
    slider.max = String(length || 1);
    slider.value = String(pos);
    const next: PlayerView = {
      mode,
      look,
      playing,
      ended,
      position: pos,
      total: length,
      speed,
      message,
      voice,
      floating,
      expanded,
      fanOpen,
      preview,
      hub,
      fanFocus,
      fanX,
      fanY,
      size,
      ...box,
    };
    if (!sameView(view, next)) {
      view = next;
      onChange(next);
    }
    remember(pos);
  }

  // Hands the place to keep to onPlace: at once when it stops or ends,
  // every few seconds while it plays. `now`: also while it plays.
  function remember(pos: number, now = false): void {
    if (!onPlace || seeking) {
      return;
    }
    const next = ended || pos <= 0 ? null : pos;
    if (next === kept) {
      return;
    }
    const time = Date.now();
    if (
      !now &&
      playing &&
      next !== null &&
      kept !== null &&
      time - keptAt < SAVE_EVERY
    ) {
      return;
    }
    kept = next;
    keptAt = time;
    onPlace(mode, next);
  }

  function focused(): Element | null {
    return document.activeElement;
  }

  // The floating bar: a play button that opens to all the controls.
  function reveal(open: boolean): void {
    window.clearTimeout(hideTimer);
    expanded = floating && open;
    paint();
  }

  function collapse(): void {
    if (!floating || !expanded) {
      return;
    }
    closeFan();
    if (bar.contains(focused()) && focused() !== toggle) {
      toggle.focus({ preventScroll: true });
    }
    reveal(false);
    keyboard = false;
  }

  // A mouse that leaves the bar closes it after a moment, so a pointer
  // that crosses a gap on its way to a speed does not close it.
  function deferCollapse(): void {
    window.clearTimeout(hideTimer);
    if (!floating || !expanded || over || keyboard || seeking) {
      return;
    }
    hideTimer = window.setTimeout(() => {
      if (!over && !keyboard && !seeking) {
        collapse();
      }
    }, 260);
  }

  function viewport(): {
    left: number;
    top: number;
    width: number;
    height: number;
  } {
    const vv = window.visualViewport;
    return {
      left: vv?.offsetLeft ?? 0,
      top: vv?.offsetTop ?? 0,
      width: vv?.width ?? window.innerWidth,
      height: vv?.height ?? window.innerHeight,
    };
  }

  function place(): void {
    raf = 0;
    if (destroyed) {
      return;
    }
    const rect = host.getBoundingClientRect();
    if (rect.width > 0) {
      size = rect.width < 328 ? 'tiny' : rect.width <= 480 ? 'small' : 'wide';
    }
    const { top, height } = viewport();
    const cutoff = top + Math.max(0, topInset());
    if (!floating && bar.offsetHeight) {
      inlineHeight = bar.offsetHeight;
    }
    // No floating button before the reader has reached the player.
    const past = rect.width > 0 && rect.top + inlineHeight <= cutoff;
    box = past
      ? {
          x: rect.left,
          width: rect.width,
          keyboard: Math.max(0, window.innerHeight - height - top),
          minHeight: inlineHeight,
        }
      : { x: 0, width: 0, keyboard: 0, minHeight: null };
    if (past === floating) {
      if (fanOpen) {
        positionFan();
      }
      paint();
      return;
    }
    closeFan();
    floating = past;
    over = false;
    pendingTap = false;
    reveal(seeking || (keyboard && bar.contains(focused())));
  }

  function schedule(): void {
    if (!raf) {
      raf = window.requestAnimationFrame(place);
    }
  }

  const listeners: (() => void)[] = [];
  function on<E extends Event>(
    node: EventTarget,
    name: string,
    fn: (event: E) => void,
    options?: AddEventListenerOptions | boolean,
  ): void {
    const listener = fn as EventListener;
    node.addEventListener(name, listener, options);
    listeners.push(() => node.removeEventListener(name, listener, options));
  }

  on<PointerEvent>(bar, 'pointerenter', (e) => {
    if (e.pointerType !== 'mouse') {
      return;
    }
    over = true;
    if (floating) {
      reveal(true);
    }
  });
  on<PointerEvent>(bar, 'pointerleave', (e) => {
    if (e.pointerType !== 'mouse') {
      return;
    }
    over = false;
    deferCollapse();
  });
  // A tap outside the player closes it, and its speeds.
  on<PointerEvent>(
    document,
    'pointerdown',
    (e) => {
      const target = e.target instanceof Node ? e.target : null;
      keyboard = false;
      pointerFocus = true;
      if (!picker.contains(target)) {
        closeFan();
      }
      pendingTap = floating && !expanded && toggle.contains(target);
      if (floating && !bar.contains(target)) {
        collapse();
      }
    },
    true,
  );
  on(
    document,
    'pointerup',
    () => {
      pointerFocus = false;
    },
    true,
  );
  on(
    document,
    'pointercancel',
    () => {
      pointerFocus = false;
      pendingTap = false;
    },
    true,
  );
  on<KeyboardEvent>(
    document,
    'keydown',
    (e) => {
      const target = e.target instanceof Node ? e.target : null;
      keyboard = bar.contains(target) || e.key === 'Tab';
      pointerFocus = false;
      pendingTap = false;
      if (e.key === 'Escape' && fanOpen) {
        e.preventDefault();
        closeFan(true);
        return;
      }
      if (!floating) {
        return;
      }
      if (e.key === 'Escape' && expanded) {
        collapse();
        if (bar.contains(target)) {
          e.preventDefault();
        }
      } else if (bar.contains(target) && e.key === 'Tab') {
        reveal(true);
      }
    },
    true,
  );
  on(bar, 'focusin', () => {
    if (!floating || pointerFocus || pendingTap) {
      return;
    }
    keyboard = true;
    reveal(true);
  });
  on<FocusEvent>(bar, 'focusout', (e) => {
    if (e.relatedTarget instanceof Node && bar.contains(e.relatedTarget)) {
      return;
    }
    keyboard = false;
    if (!over) {
      deferCollapse();
    }
  });

  // The speed ring, around the speed button.
  function positionFan(): void {
    const b = rate.getBoundingClientRect();
    const { left, top, width, height } = viewport();
    const x = b.left + b.width / 2;
    const y = b.top + b.height / 2;
    fanX = Math.max(
      left + RING_REACH_X - x,
      Math.min(0, left + width - RING_REACH_X - x),
    );
    fanY = Math.max(
      top + Math.max(0, topInset()) + RING_REACH_Y - y,
      Math.min(0, top + height - RING_REACH_Y - y),
    );
  }

  function closeFan(returnFocus = false): void {
    window.clearTimeout(settleTimer);
    gesture = null;
    preview = null;
    if (!fanOpen) {
      paint();
      return;
    }
    if (returnFocus || options.some((option) => option === focused())) {
      rate.focus({ preventScroll: true });
    }
    fanOpen = false;
    paint();
  }

  function openFan(focusChoice = false): void {
    window.clearTimeout(hideTimer);
    window.clearTimeout(settleTimer);
    positionFan();
    fanOpen = true;
    preview = null;
    hub = speed;
    fanFocus = RATES.indexOf(speed);
    paint();
    if (focusChoice) {
      options[fanFocus]?.focus({ preventScroll: true });
    }
  }

  function setSpeed(next: number): void {
    if (next === speed) {
      return;
    }
    // A voice keeps its rate to the end of a piece: start the piece again.
    const restart = playing && mode === 'speech';
    if (restart) {
      pause();
    }
    speed = next;
    if (mode === 'audio' && audio) {
      audio.defaultPlaybackRate = speed;
      audio.playbackRate = speed;
    }
    if (restart) {
      play();
    } else {
      paint();
    }
  }

  // From the keyboard: Enter or Space on a speed.
  function chooseSpeed(next: number): void {
    const byKeyboard = keyboard;
    closeFan(true);
    keyboard = byKeyboard;
    setSpeed(next);
  }

  // The wheel shows the picked speed in its middle for a moment, then closes.
  function settle(next: number): void {
    // The speed in the middle: nothing to change.
    if (next === speed) {
      closeFan(true);
      return;
    }
    preview = next;
    setSpeed(next);
    paint();
    window.clearTimeout(settleTimer);
    settleTimer = window.setTimeout(() => closeFan(), 420);
  }

  function showPreview(next: number | null): void {
    if (next === null || next === preview) {
      return;
    }
    preview = next;
    fanFocus = RATES.indexOf(next);
    // A small tick under the finger, where the device can (Android).
    if ('vibrate' in navigator) {
      navigator.vibrate(6);
    }
    paint();
  }

  function rateAt(e: PointerEvent): number | null {
    const r = disc.getBoundingClientRect();
    return wheelRate(
      e.clientX - (r.left + r.width / 2),
      e.clientY - (r.top + r.height / 2),
      hub,
    );
  }

  function optionRate(target: EventTarget | null): number | null {
    const index = options.findIndex(
      (option) => target instanceof Node && option.contains(target),
    );
    return index < 0 ? null : (RATES[index] ?? null);
  }

  // Press the speed button and drag out to a speed, in one move; or click
  // it to open the wheel. While open, the wheel covers the button.
  on<PointerEvent>(rate, 'pointerdown', (e) => {
    if (e.button !== 0) {
      return;
    }
    if (fanOpen) {
      closeFan(true);
      return;
    }
    openFan();
    gesture = { id: e.pointerId, onHub: false };
  });
  // On the wheel: press a speed, or drag round it; the finger picks.
  on<PointerEvent>(fan, 'pointerdown', (e) => {
    if (!fanOpen || e.button !== 0) {
      return;
    }
    window.clearTimeout(settleTimer);
    const pressed = optionRate(e.target) ?? rateAt(e);
    gesture = { id: e.pointerId, onHub: pressed === null };
    if (pressed !== null) {
      showPreview(pressed);
    }
  });
  on<PointerEvent>(
    window,
    'pointermove',
    (e) => {
      if (!gesture || e.pointerId !== gesture.id || !fanOpen) {
        return;
      }
      const under = rateAt(e);
      if (under !== null) {
        gesture.onHub = false;
        showPreview(under);
      }
    },
    true,
  );
  on<PointerEvent>(
    window,
    'pointerup',
    (e) => {
      if (!gesture || e.pointerId !== gesture.id) {
        return;
      }
      const { onHub } = gesture;
      gesture = null;
      if (preview !== null) {
        settle(preview);
      } else if (onHub) {
        // A tap on the middle closes the wheel.
        closeFan(true);
      }
    },
    true,
  );
  on<PointerEvent>(
    window,
    'pointercancel',
    (e) => {
      if (gesture && e.pointerId === gesture.id) {
        gesture = null;
        preview = null;
        paint();
      }
    },
    true,
  );
  on<MouseEvent>(rate, 'click', (e) => {
    // A pointer opened it already: this is Enter or Space (detail 0).
    if (e.detail !== 0) {
      return;
    }
    if (fanOpen) {
      closeFan(true);
    } else {
      openFan(true);
    }
  });
  options.forEach((option, i) => {
    on<MouseEvent>(option, 'click', (e) => {
      if (e.detail === 0) {
        chooseSpeed(RATES[i] ?? 1);
      }
    });
  });
  on<KeyboardEvent>(picker, 'keydown', (e) => {
    const steps: Record<string, number> = {
      ArrowRight: 1,
      ArrowDown: 1,
      ArrowLeft: -1,
      ArrowUp: -1,
    };
    const step = steps[e.key];
    if (step === undefined && e.key !== 'Home' && e.key !== 'End') {
      return;
    }
    e.preventDefault();
    if (!fanOpen) {
      openFan();
    }
    const index = options.findIndex((option) => option === focused());
    const count = RATES.length;
    fanFocus =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? count - 1
          : index < 0
            ? RATES.indexOf(speed)
            : (index + (step ?? 0) + count) % count;
    preview = RATES[fanFocus] ?? null;
    paint();
    options[fanFocus]?.focus({ preventScroll: true });
  });
  on<FocusEvent>(picker, 'focusout', (e) => {
    if (e.relatedTarget instanceof Node) {
      if (!picker.contains(e.relatedTarget)) {
        closeFan();
      }
    } else if (!pointerFocus) {
      queueMicrotask(() => {
        if (!destroyed && !picker.contains(focused())) {
          closeFan();
        }
      });
    }
  });

  on(toggle, 'click', () => {
    // The first press on the floating button opens it; the next one plays.
    const openFirst = floating && (!expanded || pendingTap);
    pendingTap = false;
    if (openFirst) {
      reveal(true);
      return;
    }
    if (playing) {
      pause();
    } else {
      play();
    }
  });

  // Scrolling the page closes the speeds and the floating bar, except
  // under a mouse or while the reader drags the slider.
  on(
    window,
    'scroll',
    () => {
      if (!over && !seeking) {
        closeFan();
        if (!keyboard) {
          collapse();
        }
      }
      schedule();
    },
    { passive: true, capture: true },
  );
  on(window, 'resize', schedule);
  if (window.visualViewport) {
    on(window.visualViewport, 'resize', schedule);
    on(window.visualViewport, 'scroll', schedule);
  }
  const observer =
    typeof ResizeObserver === 'function' ? new ResizeObserver(schedule) : null;
  observer?.observe(host);
  if (host.parentElement) {
    observer?.observe(host.parentElement);
  }

  function notice(text = ''): void {
    if (text && floating) {
      reveal(true);
    }
    message = text;
    paint();
    schedule();
  }

  function cancelSpeech(): void {
    generation += 1;
    window.clearInterval(timer);
    window.clearTimeout(watchdog);
    if (utterance) {
      utterance = null;
      synth?.cancel();
    }
  }

  function pause(): void {
    playing = false;
    if (mode === 'speech') {
      cancelSpeech();
    } else {
      // A recording still loading must not start after this.
      generation += 1;
      audio?.pause();
    }
    paint();
  }

  function finish(): void {
    playing = false;
    ended = true;
    position = total();
    paint();
  }

  function fail(): void {
    pause();
    notice(
      'Narration is unavailable. Try a browser with a speech voice enabled.',
    );
  }

  function speak(): void {
    if (!playing || destroyed || !synth) {
      return;
    }
    const first = Math.floor(position);
    if (first >= words.length) {
      finish();
      return;
    }
    const stop = chunkEnd(words, first);
    const chunk = words.slice(first, stop).join(' ');
    generation += 1;
    const token = generation;
    const valid = (): boolean => token === generation && !destroyed && playing;
    const u = new SpeechSynthesisUtterance(chunk);
    utterance = u;
    // Chrome lists its voices a moment after the page opens: look each time.
    const voices = synth.getVoices();
    const chosen =
      (voicePref === null
        ? undefined
        : voices.find((v) => v.voiceURI === voicePref)) ??
      pickVoice(voices, lang);
    if (chosen) {
      u.voice = chosen;
      u.lang = chosen.lang;
    } else {
      u.lang = lang;
    }
    voice = chosen?.name ?? null;
    u.rate = speed;
    let last = first;
    let anchor = 0;
    let boundarySeen = false;
    u.onstart = () => {
      if (!valid()) {
        return;
      }
      window.clearTimeout(watchdog);
      anchor = performance.now();
      // Between word events (some voices send none), estimate the place.
      timer = window.setInterval(() => {
        if (!valid()) {
          return;
        }
        const advance =
          ((performance.now() - anchor) / 1000) * speed * WORDS_PER_SECOND;
        position = Math.min(
          stop - 0.01,
          last + Math.min(advance, boundarySeen ? 0.99 : Infinity),
        );
        paint();
      }, 250);
    };
    u.onboundary = (e) => {
      if (!valid() || e.name !== 'word') {
        return;
      }
      const spoken = chunk.slice(0, e.charIndex).match(/\S+/g)?.length ?? 0;
      last = Math.min(stop - 1, first + spoken);
      boundarySeen = true;
      anchor = performance.now();
      position = last;
      paint();
    };
    u.onend = () => {
      if (!valid()) {
        return;
      }
      window.clearInterval(timer);
      window.clearTimeout(watchdog);
      utterance = null;
      position = stop;
      if (stop >= words.length) {
        finish();
      } else {
        speak();
      }
    };
    u.onerror = () => {
      if (valid()) {
        fail();
      }
    };
    // A voice that never starts would leave the player stuck.
    watchdog = window.setTimeout(() => {
      if (valid()) {
        fail();
      }
    }, 10_000);
    paint();
    try {
      synth.speak(u);
    } catch {
      fail();
    }
  }

  function attach(media: HTMLAudioElement, url: string): Promise<void> {
    media.preservesPitch = true;
    if (!isHls(url) || media.canPlayType('application/vnd.apple.mpegurl')) {
      media.src = url;
      return Promise.resolve();
    }
    return import('hls.js').then(({ default: Hls }) => {
      if (destroyed) {
        return;
      }
      if (!Hls.isSupported()) {
        throw new Error('This browser cannot stream HLS.');
      }
      const hls = new Hls();
      stream = hls;
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (data.fatal) {
          audioFailed();
        }
      });
      hls.loadSource(url);
      hls.attachMedia(media);
    });
  }

  function audioFailed(): void {
    if (destroyed || mode === 'speech' || !audio) {
      return;
    }
    generation += 1;
    audio.pause();
    stream?.destroy();
    stream = undefined;
    playing = false;
    pendingSeek = null;
    ended = false;
    seeking = false;
    // The recording's place stays kept for a later visit; the voice plays
    // on from its own kept place.
    if (hasSpeech) {
      mode = 'speech';
      position = startOf('speech');
      kept = position > 0 ? position : null;
      notice(
        'The recording is unavailable. Press Listen to use a browser voice.',
      );
    } else {
      position = 0;
      kept = null;
      notice('This recording is unavailable.');
    }
  }

  function play(): void {
    if (destroyed || playing) {
      return;
    }
    notice();
    if (ended) {
      position = 0;
      ended = false;
      if (mode === 'audio' && audio) {
        audio.currentTime = 0;
      }
    }
    playing = true;
    if (mode === 'speech' || !audio || src === undefined) {
      if (!hasSpeech) {
        fail();
        return;
      }
      position = Math.floor(position);
      speak();
      paint();
      return;
    }
    generation += 1;
    const token = generation;
    audio.defaultPlaybackRate = speed;
    audio.playbackRate = speed;
    let ready = Promise.resolve();
    if (!loaded) {
      loaded = true;
      ready = attach(audio, src);
    }
    const current = (): boolean =>
      token === generation && !destroyed && mode === 'audio';
    void ready.then(
      () =>
        current()
          ? audio.play().catch((err: unknown) => {
              if (
                !current() ||
                (err instanceof DOMException && err.name === 'AbortError')
              ) {
                return;
              }
              playing = false;
              notice('Couldn’t play the recording. Press Listen to try again.');
            })
          : undefined,
      () => audioFailed(),
    );
    paint();
  }

  // Dragging the slider pauses; letting go plays on from there.
  function seekTo(): void {
    const target = Number(slider.value);
    if (!seeking) {
      resumeAfterSeek = playing;
      seeking = true;
      if (playing) {
        pause();
      }
    }
    position = target;
    ended = total() > 0 && position >= total();
    if (mode === 'audio' && audio && total()) {
      audio.currentTime = position;
    }
    paint();
  }

  function seekDone(): void {
    if (!seeking) {
      return;
    }
    seeking = false;
    if (resumeAfterSeek && !ended) {
      play();
    } else {
      paint();
    }
  }

  let mouseSeek = false;
  on<PointerEvent>(slider, 'pointerdown', (e) => {
    mouseSeek = e.pointerType === 'mouse';
  });
  on(slider, 'input', seekTo);
  on(slider, 'change', seekDone);
  on(slider, 'blur', seekDone);
  on(slider, 'pointercancel', seekDone);
  on(slider, 'change', () => {
    if (floating && !over && !keyboard && mouseSeek) {
      deferCollapse();
    }
  });

  if (audio) {
    const sync = (): void => {
      if (mode !== 'audio' || seeking) {
        return;
      }
      if (pendingSeek !== null) {
        const length = audio.duration;
        if (Number.isNaN(length) || length === 0) {
          // Not loaded yet: keep showing the kept place.
          playing = !audio.paused && !audio.ended;
          paint();
          return;
        }
        // Loaded: play on from the kept place (a live stream has no end).
        if (Number.isFinite(length)) {
          audio.currentTime = Math.min(pendingSeek, length);
        }
        pendingSeek = null;
      }
      position = audio.currentTime;
      ended = audio.ended;
      playing = !audio.paused && !ended;
      paint();
    };
    for (const name of [
      'loadedmetadata',
      'durationchange',
      'timeupdate',
      'play',
      'pause',
      'ended',
      'seeked',
    ]) {
      on(audio, name, sync);
    }
    on(audio, 'error', audioFailed);
  }

  on(window, 'pagehide', () => {
    closeFan();
    seeking = false;
    resumeAfterSeek = false;
    pause();
  });

  schedule();

  return {
    setVoice(voiceURI: string | null): void {
      if (voiceURI === voicePref) {
        return;
      }
      voicePref = voiceURI;
      // A new voice takes over from the start of the current piece. The
      // caller may be inside a React effect: restart just after it.
      queueMicrotask(() => {
        if (!destroyed && playing && mode === 'speech') {
          pause();
          play();
        }
      });
    },
    destroy(): void {
      // Keep the place a reader leaves mid-play, such as for another page.
      remember(
        pendingSeek !== null ? position : Math.min(position, total()),
        true,
      );
      destroyed = true;
      window.clearTimeout(hideTimer);
      listeners.forEach((off) => off());
      observer?.disconnect();
      window.cancelAnimationFrame(raf);
      cancelSpeech();
      stream?.destroy();
      if (audio && loaded) {
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
      }
    },
  };
}
