import { loginPath, safeNextPath } from './next-path';

describe('safeNextPath', () => {
  it('keeps a path on this site', () => {
    expect(safeNextPath('/learn')).toBe('/learn');
    expect(safeNextPath('/sessions?saved=1')).toBe('/sessions?saved=1');
  });

  it('refuses anything that could lead to another site', () => {
    expect(safeNextPath('https://other.example')).toBeUndefined();
    expect(safeNextPath('//other.example')).toBeUndefined();
    expect(safeNextPath('/\\other.example')).toBeUndefined();
    // Browsers drop a tab or a newline: '/\t/x' would become '//x'. This is
    // what '?next=/%09/other.example' gives after the query is decoded.
    expect(safeNextPath('/\t/other.example')).toBeUndefined();
    expect(safeNextPath('/\n/other.example')).toBeUndefined();
    expect(safeNextPath('/\r/other.example')).toBeUndefined();
    // The parser drops dot segments, plain or encoded, which leaves '//x'.
    expect(safeNextPath('/.//other.example')).toBeUndefined();
    expect(safeNextPath('/..//other.example')).toBeUndefined();
    expect(safeNextPath('/a/..//other.example')).toBeUndefined();
    expect(safeNextPath('/%2e//other.example')).toBeUndefined();
    // Still encoded, it is only a strange path on this site.
    expect(safeNextPath('/%09/other.example')).toBe('/%09/other.example');
    expect(safeNextPath(['/learn', '/demo'])).toBeUndefined();
    expect(safeNextPath(undefined)).toBeUndefined();
  });
});

describe('loginPath', () => {
  it('adds the page to come back to', () => {
    expect(loginPath('/learn')).toBe('/login?next=%2Flearn');
  });
});
