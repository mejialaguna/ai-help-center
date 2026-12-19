import { loadPlace, PLACE_TTL, PLACES_KEY, placeKey, savePlace } from './place';

const NOW = Date.UTC(2026, 11, 19, 12);

function stored(): Record<string, unknown> | null {
  const raw = window.localStorage.getItem(PLACES_KEY);
  return raw === null ? null : (JSON.parse(raw) as Record<string, unknown>);
}

beforeEach(() => {
  window.localStorage.clear();
});

describe('placeKey', () => {
  it('is the same for the same article, and new when its words change', () => {
    expect(placeKey(undefined, 'One.\nTwo.')).toBe(
      placeKey(undefined, 'One.\nTwo.'),
    );
    expect(placeKey(undefined, 'One.\nTwo!')).not.toBe(
      placeKey(undefined, 'One.\nTwo.'),
    );
    expect(placeKey('https://cdn.example.com/a.mp3', 'One.')).not.toBe(
      placeKey(undefined, 'One.'),
    );
  });

  it('keeps no address in the key', () => {
    expect(placeKey('https://cdn.example.com/a.mp3', 'One.')).toMatch(
      /^[0-9a-z]+$/,
    );
  });
});

describe('savePlace and loadPlace', () => {
  it('keeps one place for each way of listening', () => {
    savePlace('a', 'speech', 12, NOW);
    savePlace('a', 'audio', 30.5, NOW + 1000);
    expect(loadPlace('a', 'speech', NOW + 2000)).toBe(12);
    expect(loadPlace('a', 'audio', NOW + 2000)).toBe(30.5);
    expect(loadPlace('b', 'speech', NOW + 2000)).toBe(0);
  });

  it('removes a place 72 hours after its last save', () => {
    savePlace('a', 'audio', 30, NOW);
    savePlace('b', 'audio', 40, NOW + PLACE_TTL / 2);
    expect(loadPlace('a', 'audio', NOW + PLACE_TTL - 1)).toBe(30);

    expect(loadPlace('a', 'audio', NOW + PLACE_TTL)).toBe(0);
    // The expired place is gone from storage; the newer one stays.
    expect(Object.keys(stored() ?? {})).toEqual(['b']);

    expect(loadPlace('b', 'audio', NOW + PLACE_TTL * 1.5)).toBe(0);
    expect(stored()).toBeNull();
  });

  it('starts the 72 hours again on each save', () => {
    savePlace('a', 'speech', 5, NOW);
    savePlace('a', 'speech', 9, NOW + PLACE_TTL - 1);
    expect(loadPlace('a', 'speech', NOW + PLACE_TTL + 1000)).toBe(9);
  });

  it('removes everything kept for the article on null', () => {
    savePlace('a', 'audio', 20, NOW);
    savePlace('a', 'speech', 5, NOW);
    savePlace('a', 'speech', null, NOW + 1000);
    expect(stored()).toBeNull();
    expect(loadPlace('a', 'audio', NOW + 2000)).toBe(0);
  });

  it('keeps the 50 newest articles', () => {
    for (let i = 0; i < 52; i += 1) {
      savePlace(String(i), 'speech', 1, NOW + i);
    }
    const keys = Object.keys(stored() ?? {});
    expect(keys).toHaveLength(50);
    expect(keys).not.toContain('0');
    expect(keys).not.toContain('1');
    expect(keys).toContain('51');
  });

  it('drops broken entries and a save from the future', () => {
    window.localStorage.setItem(
      PLACES_KEY,
      JSON.stringify({
        a: { speech: 'x', savedAt: NOW },
        b: { video: 3, savedAt: NOW },
        c: { speech: 3, savedAt: NOW + 60_000 },
        d: { speech: 3, audio: -1, savedAt: NOW },
      }),
    );
    expect(loadPlace('d', 'speech', NOW)).toBe(3);
    expect(loadPlace('d', 'audio', NOW)).toBe(0);
    expect(Object.keys(stored() ?? {})).toEqual(['d']);

    window.localStorage.setItem(PLACES_KEY, 'not json');
    expect(loadPlace('d', 'speech', NOW)).toBe(0);
    expect(stored()).toBeNull();
  });

  it('does nothing when storage is blocked', () => {
    const getItem = jest
      .spyOn(Storage.prototype, 'getItem')
      .mockImplementation(() => {
        throw new Error('SecurityError');
      });
    expect(() => savePlace('a', 'speech', 5, NOW)).not.toThrow();
    expect(loadPlace('a', 'speech', NOW)).toBe(0);
    getItem.mockRestore();
  });
});
