'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { CSSProperties, ReactNode } from 'react';

import { flushSync } from 'react-dom';

import { Icon } from '@/components/icons';
import type { Narration } from '@/lib/sources/audio';

import { loadPlace, placeKey, savePlace } from './place';
import {
  createPlayer,
  initialView,
  listVoices,
  paragraphAt,
  paragraphAtTime,
  pickVoice,
  RATES,
  DISC_RADIUS,
  DIVIDERS,
  wheelSpot,
  timeLeft,
  toWords,
} from './player';

import type { PlayerView } from './player';

import './article-audio.css';

/** What the player names, in "Listen to this article". */
const LABEL = 'this article';
const TITLE = `Listen to ${LABEL}`;

/** A recording of the paragraphs and nothing else. */
const PLAIN: Narration = { intro: [], skipsFirst: false };

const ICONS = {
  play: 'M6 4Q6 2 8 3L21 11Q22.5 12 21 13L8 21Q6 22 6 20Z',
  pause: 'M5 4H10V20H5ZM14 4H19V20H14Z',
  replay: 'M4 4v5h5L7.1 7.1a7 7 0 1 1-1.9 6.6H2.5A9.5 9.5 0 1 0 5.3 5.3Z',
};

const VERBS: Record<PlayerView['look'], string> = {
  listen: 'Listen',
  pause: 'Pause',
  resume: 'Resume',
  replay: 'Replay',
};

/**
 * Audio for an article: the page's own audio when it has one, or else the
 * reader's browser reading the paragraphs aloud. One player for both.
 */
export function ArticleAudio({
  src,
  paragraphs,
  textShare = 1,
  narration = PLAIN,
  onReading,
}: {
  /** The page's own audio (an https link). Absent: read aloud. */
  src?: string;
  paragraphs: string[];
  /** How much of the page's text `paragraphs` is, 0 to 1. 0: not known. */
  textShare?: number;
  /** What the page's own audio reads besides the paragraphs. */
  narration?: Narration;
  /**
   * Told which paragraph is being read (an index into `paragraphs`), and
   * null when none is. For a recording it is an estimate (`paragraphAtTime`).
   */
  onReading?: (paragraph: number | null) => void;
}): ReactNode {
  const speech = useSpeech();
  const text = paragraphs.join('\n');
  if (src === undefined && (!speech || text.trim() === '')) {
    return null;
  }
  // Another article is a new player: nothing carries over.
  return (
    <Player
      key={src ?? text}
      src={src}
      paragraphs={paragraphs}
      textShare={textShare}
      narration={narration}
      onReading={onReading}
    />
  );
}

function noSubscribe(): () => void {
  return () => undefined;
}

/** True in a browser that can speak; false on the server. */
function useSpeech(): boolean {
  return useSyncExternalStore(
    noSubscribe,
    () =>
      'speechSynthesis' in window &&
      typeof window.SpeechSynthesisUtterance === 'function',
    () => false,
  );
}

/** The reader's language for a voice: the page's, else the browser's. */
function readingLanguage(): string {
  return document.documentElement.lang || navigator.language || 'en';
}

function useLanguage(): string {
  return useSyncExternalStore(noSubscribe, readingLanguage, () => 'en');
}

const NO_VOICES: SpeechSynthesisVoice[] = [];
let voiceCache = { key: '', voices: NO_VOICES };

function subscribeVoices(onChange: () => void): () => void {
  const synth = 'speechSynthesis' in window ? window.speechSynthesis : null;
  // Chrome lists its voices a moment after the page opens.
  synth?.addEventListener('voiceschanged', onChange);
  return () => synth?.removeEventListener('voiceschanged', onChange);
}

/** The browser's voices: the same array while the list is the same. */
function voicesNow(): SpeechSynthesisVoice[] {
  if (!('speechSynthesis' in window)) {
    return NO_VOICES;
  }
  const voices = window.speechSynthesis.getVoices();
  const key = voices.map((voice) => voice.voiceURI).join('\n');
  if (key !== voiceCache.key) {
    voiceCache = { key, voices };
  }
  return voiceCache.voices;
}

function useVoices(): SpeechSynthesisVoice[] {
  return useSyncExternalStore(subscribeVoices, voicesNow, () => NO_VOICES);
}

/** The reader's voice pick, kept in this browser for every article. */
const VOICE_KEY = 'article-audio-voice';
const VOICE_EVENT = 'article-audio-voice';

function subscribeChoice(onChange: () => void): () => void {
  window.addEventListener('storage', onChange);
  window.addEventListener(VOICE_EVENT, onChange);
  return () => {
    window.removeEventListener('storage', onChange);
    window.removeEventListener(VOICE_EVENT, onChange);
  };
}

function choiceNow(): string | null {
  try {
    return window.localStorage.getItem(VOICE_KEY);
  } catch {
    // Storage blocked: no pick is kept.
    return null;
  }
}

function saveChoice(voiceURI: string | null): void {
  try {
    if (voiceURI === null) {
      window.localStorage.removeItem(VOICE_KEY);
    } else {
      window.localStorage.setItem(VOICE_KEY, voiceURI);
    }
  } catch {
    // Storage blocked: the pick lasts until the page closes.
  }
  window.dispatchEvent(new Event(VOICE_EVENT));
}

function useVoiceChoice(): string | null {
  return useSyncExternalStore(subscribeChoice, choiceNow, () => null);
}

/** "Microsoft Aria Online (Natural) - English (United States)": no language. */
function voiceLabel(voice: SpeechSynthesisVoice): string {
  return voice.name.replace(/\s+-\s+.*$/, '');
}

/**
 * The voice menu, for the browser's voice. An online voice (Chrome's Google
 * voices, Edge's Natural voices) sends the text to Google or Microsoft: the
 * menu says so.
 */
function VoicePicker({
  voices,
  auto,
  choice,
}: {
  /** The voices for the article's language, the most natural first. */
  voices: SpeechSynthesisVoice[];
  /** The voice Automatic uses; undefined: the browser's default. */
  auto: SpeechSynthesisVoice | undefined;
  choice: string | null;
}): ReactNode {
  const picked = voices.find((voice) => voice.voiceURI === choice);
  const inUse = picked ?? auto;
  const online = inUse !== undefined && !inUse.localService;
  const autoText = `Automatic${auto ? ` (${voiceLabel(auto)})` : ''}`;
  return (
    <label className='relative mt-2 inline-flex max-w-full items-center gap-1.5 font-ui text-sm text-dim focus-within:outline-2 focus-within:outline-offset-4 focus-within:outline-rose'>
      Voice:
      <span className='min-w-0 truncate font-[550] text-night'>
        {picked ? voiceLabel(picked) : autoText}
      </span>
      {online && <span>· online</span>}
      <Icon name='down' size={14} />
      <select
        aria-label='Reading voice'
        value={picked ? picked.voiceURI : ''}
        onChange={(event) => saveChoice(event.target.value || null)}
        className='absolute inset-0 w-full cursor-pointer opacity-0'
      >
        <option value=''>{autoText}</option>
        {voices.map((voice) => (
          <option key={voice.voiceURI} value={voice.voiceURI}>
            {voiceLabel(voice)}
            {voice.localService ? '' : ' · online'}
          </option>
        ))}
      </select>
    </label>
  );
}

/** The bottom of the site's sticky header: the bar floats once past it. */
function headerBottom(): number {
  return (
    document.querySelector('body > header')?.getBoundingClientRect().bottom ?? 0
  );
}

/** CSS custom properties for a style prop. */
function vars(values: Record<string, string | number>): CSSProperties {
  return values as CSSProperties;
}

function Player({
  src,
  paragraphs,
  textShare,
  narration,
  onReading,
}: {
  src: string | undefined;
  paragraphs: string[];
  textShare: number;
  narration: Narration;
  onReading: ((paragraph: number | null) => void) | undefined;
}): ReactNode {
  const text = paragraphs.join('\n');
  const [view, setView] = useState(() =>
    initialView(src === undefined ? 'speech' : 'audio'),
  );
  const hostRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const sliderRef = useRef<HTMLInputElement>(null);
  const rateRef = useRef<HTMLButtonElement>(null);
  const pickerRef = useRef<HTMLSpanElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const playerRef = useRef<ReturnType<typeof createPlayer> | null>(null);
  const voices = useVoices();
  const language = useLanguage();
  const choice = useVoiceChoice();

  // The player's listeners, timers and speech live outside React; it hands
  // back a view to render. Synchronous, so that focus can move to a speed
  // the moment the ring shows it.
  useEffect(() => {
    const host = hostRef.current;
    const bar = barRef.current;
    const toggle = toggleRef.current;
    const slider = sliderRef.current;
    const rate = rateRef.current;
    const picker = pickerRef.current;
    const fan = picker?.querySelector('.speed-fan');
    const disc = picker?.querySelector('.speed-disc');
    if (
      !host ||
      !bar ||
      !toggle ||
      !slider ||
      !rate ||
      !picker ||
      !(fan instanceof HTMLElement) ||
      !(disc instanceof HTMLElement)
    ) {
      return undefined;
    }
    // Where the reader stopped, kept in this browser for 72 hours.
    const audio = audioRef.current;
    const key = placeKey(src, text);
    const player = createPlayer({
      elements: {
        host,
        bar,
        toggle,
        slider,
        rate,
        picker,
        fan,
        disc,
        options: Array.from(
          picker.querySelectorAll<HTMLButtonElement>('.speed-option'),
        ),
        audio,
      },
      words: toWords(text),
      ...(src !== undefined ? { src } : {}),
      lang: readingLanguage(),
      topInset: headerBottom,
      onChange: (next) => flushSync(() => setView(next)),
      startFor: (mode) => loadPlace(key, mode),
      onPlace: (mode, position) => savePlace(key, mode, position),
    });
    playerRef.current = player;
    return () => {
      playerRef.current = null;
      player.destroy();
    };
  }, [src, text]);

  // The reader's voice pick, kept in this browser: the next piece uses it.
  // A new player (new src or text) starts with no pick: hand it over again.
  useEffect(() => {
    playerRef.current?.setVoice(choice);
  }, [choice, src, text]);

  const listed = listVoices(voices, language);

  // The paragraph being read: while the player plays, and while it is paused.
  // Known for the browser's voice, an estimate for a recording.
  let reading: number | null = null;
  if (view.playing || (view.position > 0 && !view.ended)) {
    reading =
      view.mode === 'speech'
        ? paragraphAt(
            paragraphs.map((paragraph) => toWords(paragraph).length),
            view.position,
          )
        : paragraphAtTime(
            paragraphs,
            view.position,
            view.total,
            narration,
            textShare,
          );
  }
  useEffect(() => {
    onReading?.(reading);
    return () => onReading?.(null);
  }, [reading, onReading]);

  const time = timeLeft(view);
  const progress = `${view.total ? (100 * view.position) / view.total : 0}%`;
  const verb = VERBS[view.look];
  const action = view.look === 'listen' ? TITLE : `${verb} narration`;
  const compact = view.floating && !view.expanded;
  const state = view.playing
    ? 'playing'
    : view.ended
      ? 'finished'
      : view.position > 0
        ? 'paused'
        : 'ready';
  const icon =
    view.look === 'pause'
      ? ICONS.pause
      : view.look === 'replay'
        ? ICONS.replay
        : ICONS.play;
  const hostClass = [
    'article-listen',
    view.floating && 'is-floating',
    view.expanded && 'listen-open',
    view.look === 'pause' && 'is-playing',
    view.size !== 'wide' && 'listen-small',
    view.size === 'tiny' && 'listen-tiny',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className='mt-4'>
      <div
        ref={hostRef}
        className={hostClass}
        style={
          view.floating
            ? {
                minHeight: view.minHeight ?? undefined,
                ...vars({
                  '--listen-x': `${view.x}px`,
                  '--listen-w': `${view.width}px`,
                  '--listen-keyboard': `${view.keyboard}px`,
                }),
              }
            : undefined
        }
      >
        <div
          ref={barRef}
          className='listen-bar'
          role='group'
          aria-label={TITLE}
          style={vars({ '--progress': progress })}
        >
          <button
            ref={toggleRef}
            type='button'
            className='listen-toggle'
            aria-label={
              compact ? `Show audio controls, narration ${state}` : action
            }
            title={compact ? 'Show audio controls' : action}
            aria-expanded={compact ? false : undefined}
          >
            <span className='listen-icon'>
              <svg viewBox='0 0 24 24' aria-hidden='true'>
                <path d={icon} />
              </svg>
            </span>
            <span className='listen-caption'>
              <span className='listen-verb'>{verb}</span>
              {view.look === 'listen' && (
                <span className='listen-extra'> to {LABEL}</span>
              )}
            </span>
          </button>
          <input
            ref={sliderRef}
            className='listen-slider'
            type='range'
            min={0}
            max={1}
            step={1}
            defaultValue={0}
            disabled={!view.total}
            aria-label='Narration position'
            aria-valuetext={time.valueText}
            style={vars({ '--played': progress })}
          />
          <span
            className='listen-time'
            role='timer'
            aria-live='off'
            title={time.title}
          >
            {time.text}
          </span>
          <span
            ref={pickerRef}
            className={`listen-rate${view.fanOpen ? ' fan-open' : ''}`}
          >
            <button
              ref={rateRef}
              type='button'
              className='speed-button'
              aria-haspopup='menu'
              aria-expanded={view.fanOpen}
              aria-label={`Playback speed, ${view.speed} times`}
              title='Playback speed'
            >
              {view.speed}×
            </button>
            <span
              className='speed-fan'
              role='menu'
              aria-label='Playback speed'
              aria-hidden={!view.fanOpen}
              style={vars({
                '--fan-x': `${view.fanX}px`,
                '--fan-y': `${view.fanY}px`,
                '--disc': `${DISC_RADIUS * 2}px`,
              })}
            >
              <span className='speed-disc' aria-hidden='true'>
                {/* Dividers between the speeds on the wheel. */}
                <svg
                  viewBox={`${-DISC_RADIUS} ${-DISC_RADIUS} ${DISC_RADIUS * 2} ${DISC_RADIUS * 2}`}
                >
                  {DIVIDERS.map(([x1, y1, x2, y2]) => (
                    <line key={`${x2},${y2}`} x1={x1} y1={y1} x2={x2} y2={y2} />
                  ))}
                </svg>
              </span>
              {RATES.map((r, i) => (
                <button
                  key={r}
                  type='button'
                  className={`speed-option${r === view.hub ? ' is-hub' : r === view.preview ? ' is-preview' : ''}`}
                  role='menuitemradio'
                  aria-checked={r === view.speed}
                  tabIndex={view.fanOpen && i === view.fanFocus ? 0 : -1}
                  value={r}
                  style={vars({
                    '--i': i,
                    '--dx': `${wheelSpot(r, view.hub)[0]}px`,
                    '--dy': `${wheelSpot(r, view.hub)[1]}px`,
                  })}
                >
                  {r}×
                </button>
              ))}
              {/* The middle: the speed under the finger, else the current. */}
              <span className='speed-hub' aria-hidden='true'>
                <span key={view.preview ?? view.speed}>
                  {view.preview ?? view.speed}×
                </span>
              </span>
            </span>
          </span>
        </div>
        <p className='listen-msg' role='status'>
          {view.message}
        </p>
      </div>
      {src !== undefined && (
        <audio ref={audioRef} preload='none' aria-label='Article audio' />
      )}
      {view.mode === 'speech' && listed.length > 0 ? (
        <VoicePicker
          voices={listed}
          auto={pickVoice(voices, language)}
          choice={choice}
        />
      ) : (
        <p className='mt-2 font-ui text-sm text-dim'>
          {view.mode === 'audio' && src !== undefined
            ? `Audio from ${new URL(src).hostname.replace(/^www\./, '')}`
            : "Your device's voice reads the article."}
        </p>
      )}
    </div>
  );
}
