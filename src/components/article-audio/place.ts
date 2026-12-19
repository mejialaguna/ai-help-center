/**
 * Where a reader stopped listening, kept in this browser so that a refresh
 * or a later visit plays on from there. A place is kept 72 hours after its
 * last save, and removed when the reader listens to the end. The key is a
 * hash of the article, not its address: the browser keeps no list of the
 * pages read, and a changed article starts again from the top.
 */

/** The localStorage key that holds every article's place. */
export const PLACES_KEY = 'article-audio-places';

/** How long a place is kept after its last save: 72 hours. */
export const PLACE_TTL = 72 * 60 * 60 * 1000;

/** The most articles kept; the oldest saves go first. */
const MAX_PLACES = 50;

/** 'audio': seconds into the recording. 'speech': words read aloud. */
export type PlaceMode = 'audio' | 'speech';

/**
 * One article's places: one for each way of listening, so that a reader
 * whose recording fails keeps both the recording's place and the voice's.
 */
type Saved = Partial<Record<PlaceMode, number>> & { savedAt: number };

/** A short, stable id for an article: its recording and its words. */
export function placeKey(src: string | undefined, text: string): string {
  const input = `${src ?? ''}\n${text}`;
  // cyrb53: two 32-bit hashes, 53 bits in all.
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < input.length; i += 1) {
    const c = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

function isPosition(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

/** A stored entry, checked: null when it is broken or holds no place. */
function toSaved(value: unknown): Saved | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const { audio, speech, savedAt } = value as Record<string, unknown>;
  if (typeof savedAt !== 'number' || !Number.isFinite(savedAt)) {
    return null;
  }
  const saved: Saved = { savedAt };
  if (isPosition(audio)) {
    saved.audio = audio;
  }
  if (isPosition(speech)) {
    saved.speech = speech;
  }
  return saved.audio === undefined && saved.speech === undefined ? null : saved;
}

/**
 * The places still kept at `now`: an expired or broken entry is left out.
 * Null when storage is blocked.
 */
function readAll(now: number): Map<string, Saved> | null {
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(PLACES_KEY);
  } catch {
    return null;
  }
  const places = new Map<string, Saved>();
  let parsed: unknown = null;
  try {
    parsed = raw === null ? null : JSON.parse(raw);
  } catch {
    // Not ours, or broken: start a new list.
  }
  if (typeof parsed === 'object' && parsed !== null) {
    for (const [key, value] of Object.entries(parsed)) {
      const saved = toSaved(value);
      // A save from the future (a clock set back) also expires.
      if (
        saved !== null &&
        now - saved.savedAt < PLACE_TTL &&
        saved.savedAt <= now
      ) {
        places.set(key, saved);
      }
    }
  }
  return places;
}

function writeAll(places: Map<string, Saved>): void {
  try {
    if (places.size === 0) {
      window.localStorage.removeItem(PLACES_KEY);
    } else {
      window.localStorage.setItem(
        PLACES_KEY,
        JSON.stringify(Object.fromEntries(places)),
      );
    }
  } catch {
    // Storage blocked or full: the place lasts until the page closes.
  }
}

/**
 * Where the reader stopped in article `key`, in `mode`'s unit; 0 for the
 * start. Removes every place older than 72 hours.
 */
export function loadPlace(
  key: string,
  mode: PlaceMode,
  now: number = Date.now(),
): number {
  const places = readAll(now);
  if (places === null) {
    return 0;
  }
  writeAll(places);
  return places.get(key)?.[mode] ?? 0;
}

/**
 * Keeps the reader's place in article `key`, for 72 hours from `now`. Null
 * removes everything kept for the article: the reader listened to the end,
 * or went back to the start.
 */
export function savePlace(
  key: string,
  mode: PlaceMode,
  position: number | null,
  now: number = Date.now(),
): void {
  const places = readAll(now);
  if (places === null) {
    return;
  }
  if (position === null || !isPosition(position)) {
    places.delete(key);
  } else {
    places.set(key, { ...places.get(key), [mode]: position, savedAt: now });
    // Over the limit: the oldest saves go.
    const oldest = [...places].sort(([, a], [, b]) => a.savedAt - b.savedAt);
    for (const [old] of oldest.slice(
      0,
      Math.max(0, places.size - MAX_PLACES),
    )) {
      places.delete(old);
    }
  }
  writeAll(places);
}
