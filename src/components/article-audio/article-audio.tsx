'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';

import { SECONDARY } from '@/components/modal';
import { isHls } from '@/lib/sources/audio';

const SMALL = `${SECONDARY} min-h-[37px]! px-3.5! text-sm!`;

/**
 * Audio for an article: the page's own audio when it has one, or else the
 * reader's browser reading the paragraphs aloud.
 */
export function ArticleAudio({
  src,
  paragraphs,
}: {
  /** The page's own audio (an https link). Absent: read aloud. */
  src?: string;
  paragraphs: string[];
}): ReactNode {
  if (src !== undefined) {
    return <PageAudio src={src} />;
  }
  return paragraphs.length > 0 ? <ReadAloud paragraphs={paragraphs} /> : null;
}

/**
 * The publisher's audio. Nothing is loaded until the reader presses Listen:
 * the audio comes from the publisher's server, which then sees the reader's
 * address. An HLS playlist plays natively where the browser can (Safari),
 * and through hls.js elsewhere, loaded only then (its own chunk).
 */
function PageAudio({ src }: { src: string }): ReactNode {
  const [started, setStarted] = useState(false);
  const [failed, setFailed] = useState(false);
  const audioRef = useRef<HTMLAudioElement>(null);
  const site = new URL(src).hostname.replace(/^www\./, '');

  useEffect(() => {
    const audio = audioRef.current;
    if (!started || !audio) {
      return undefined;
    }
    let cancelled = false;
    let stream: { destroy: () => void } | undefined;
    const play = (): void => {
      // A refused autoplay leaves the controls for the reader to press.
      audio.play().catch(() => undefined);
    };
    if (!isHls(src) || audio.canPlayType('application/vnd.apple.mpegurl')) {
      audio.src = src;
      play();
    } else {
      import('hls.js')
        .then(({ default: Hls }) => {
          if (cancelled) {
            return;
          }
          if (!Hls.isSupported()) {
            setFailed(true);
            return;
          }
          const hls = new Hls();
          stream = hls;
          hls.on(Hls.Events.ERROR, (_event, data) => {
            if (data.fatal) {
              setFailed(true);
            }
          });
          hls.loadSource(src);
          hls.attachMedia(audio);
          play();
        })
        .catch(() => {
          if (!cancelled) {
            setFailed(true);
          }
        });
    }
    return () => {
      cancelled = true;
      stream?.destroy();
      audio.pause();
    };
  }, [started, src]);

  return (
    <div className='mt-4 flex flex-wrap items-center gap-x-3 gap-y-2'>
      {started ? (
        <audio
          ref={audioRef}
          controls
          preload='none'
          aria-label='Article audio'
          onError={() => setFailed(true)}
          className='h-10 w-full max-w-[420px]'
        />
      ) : (
        <button
          type='button'
          onClick={() => setStarted(true)}
          className={SMALL}
        >
          Listen to this article
        </button>
      )}
      <span className='text-sm text-dim'>Audio from {site}</span>
      {failed && (
        <p role='alert' className='w-full text-sm text-error'>
          The audio could not be played. Try again later.
        </p>
      )}
    </div>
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

type Speaking = 'idle' | 'speaking' | 'paused';

/** Voice name words, best first: each browser's most natural voices. */
const VOICE_QUALITY: [RegExp, number][] = [
  // Edge: "Microsoft Aria Online (Natural)"; some systems say "Neural".
  [/natural|neural/i, 4],
  // Safari and Apple devices: voices the reader downloaded.
  [/premium/i, 3],
  [/enhanced/i, 2],
  // Chrome: "Google US English", better than the system default.
  [/google/i, 1],
];

/**
 * The most natural voice the browser offers in `language` (such as "en" or
 * "en-US"), by its name. Undefined: none stands out, so the browser's own
 * default speaks. One rule for every browser: each lists its own voices.
 */
export function pickVoice(
  voices: readonly SpeechSynthesisVoice[],
  language: string,
): SpeechSynthesisVoice | undefined {
  const wanted = language.toLowerCase().replace('_', '-');
  const base = wanted.split('-')[0] ?? '';
  let best: { voice: SpeechSynthesisVoice; score: number } | undefined;
  for (const voice of voices) {
    const lang = voice.lang.toLowerCase().replace('_', '-');
    if (base === '' || lang.split('-')[0] !== base) {
      continue;
    }
    const quality =
      VOICE_QUALITY.find(([pattern]) => pattern.test(voice.name))?.[1] ?? 0;
    if (quality === 0) {
      continue;
    }
    // Ties go to the exact region ("en-US" for "en-US"), then the default.
    const score =
      quality + (lang === wanted ? 0.5 : 0) + (voice.default ? 0.1 : 0);
    if (!best || score > best.score) {
      best = { voice, score };
    }
  }
  return best?.voice;
}

/** The reader's language for a voice: the page's, else the browser's. */
function readingLanguage(): string {
  return document.documentElement.lang || navigator.language || 'en';
}

/**
 * The reader's own browser reads the paragraphs aloud, one at a time (a long
 * text in one piece can stop part way in Chrome). No text leaves the device.
 */
function ReadAloud({ paragraphs }: { paragraphs: string[] }): ReactNode {
  const supported = useSpeech();
  const [speaking, setSpeaking] = useState<Speaking>('idle');
  // Each start or stop is a new run; an older run's events are ignored.
  const runRef = useRef(0);
  const startedRef = useRef(false);
  // The voice for this reading, picked when it starts.
  const voiceRef = useRef<SpeechSynthesisVoice | undefined>(undefined);
  const [voiceName, setVoiceName] = useState<string | null>(null);
  // Chrome lists its voices a moment after the page opens.
  const voicesRef = useRef<SpeechSynthesisVoice[]>([]);

  useEffect(() => {
    if (!supported) {
      return undefined;
    }
    const synth = window.speechSynthesis;
    const update = (): void => {
      voicesRef.current = synth.getVoices();
    };
    update();
    synth.addEventListener('voiceschanged', update);
    return () => synth.removeEventListener('voiceschanged', update);
  }, [supported]);

  useEffect(
    () => () => {
      if (startedRef.current) {
        runRef.current += 1;
        window.speechSynthesis.cancel();
      }
    },
    [],
  );

  function speak(index: number, run: number): void {
    const text = paragraphs[index];
    if (runRef.current !== run) {
      return;
    }
    if (text === undefined) {
      setSpeaking('idle');
      return;
    }
    const utterance = new SpeechSynthesisUtterance(text);
    const voice = voiceRef.current;
    if (voice) {
      utterance.voice = voice;
      utterance.lang = voice.lang;
    }
    utterance.onend = () => speak(index + 1, run);
    utterance.onerror = (event) => {
      // Stop and a new start cancel the current paragraph on purpose.
      if (event.error !== 'interrupted' && event.error !== 'canceled') {
        if (runRef.current === run) {
          setSpeaking('idle');
        }
      }
    };
    window.speechSynthesis.speak(utterance);
  }

  function start(): void {
    startedRef.current = true;
    runRef.current += 1;
    window.speechSynthesis.cancel();
    const voices =
      voicesRef.current.length > 0
        ? voicesRef.current
        : window.speechSynthesis.getVoices();
    voiceRef.current = pickVoice(voices, readingLanguage());
    setVoiceName(voiceRef.current?.name ?? null);
    setSpeaking('speaking');
    speak(0, runRef.current);
  }

  function stop(): void {
    runRef.current += 1;
    window.speechSynthesis.cancel();
    setSpeaking('idle');
  }

  if (!supported) {
    return null;
  }
  return (
    <div className='mt-4 flex flex-wrap items-center gap-x-3 gap-y-2'>
      {speaking === 'idle' ? (
        <button type='button' onClick={start} className={SMALL}>
          Read aloud
        </button>
      ) : (
        <>
          {speaking === 'speaking' ? (
            <button
              type='button'
              onClick={() => {
                window.speechSynthesis.pause();
                setSpeaking('paused');
              }}
              className={SMALL}
            >
              Pause
            </button>
          ) : (
            <button
              type='button'
              onClick={() => {
                window.speechSynthesis.resume();
                setSpeaking('speaking');
              }}
              className={SMALL}
            >
              Resume
            </button>
          )}
          <button type='button' onClick={stop} className={SMALL}>
            Stop
          </button>
        </>
      )}
      <span className='text-sm text-dim'>
        {speaking === 'idle'
          ? "Your device's voice reads the article."
          : speaking === 'paused'
            ? 'Paused.'
            : 'Reading aloud…'}
        {speaking !== 'idle' && voiceName !== null && ` Voice: ${voiceName}.`}
      </span>
    </div>
  );
}
