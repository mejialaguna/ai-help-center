import { metadata } from './page';

describe('sign-in page', () => {
  it('keeps the Origin header on its form post', () => {
    // Under 'no-referrer' browsers send `Origin: null`, and the sign-in
    // route's Origin check would refuse every sign-in.
    expect(metadata.referrer).toBe('same-origin');
  });
});
