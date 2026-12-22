import { shortText } from './short-text';

describe('shortText', () => {
  it('keeps a text that fits, and marks one that was cut', () => {
    expect(shortText('abcde', 5)).toBe('abcde');
    expect(shortText('abcdef', 5)).toBe('abcde…');
    expect(shortText('abcd efg', 5)).toBe('abcd…');
  });

  it('never leaves half an emoji at the cut', () => {
    expect(shortText('abcd😀ef', 5)).toBe('abcd…');
    expect(shortText('abc😀ef', 5)).toBe('abc😀…');
  });
});
