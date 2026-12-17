import { emailSchema, tokenSchema } from './validation';

describe('emailSchema', () => {
  it('trims and lowercases', () => {
    expect(emailSchema.parse('  Ana@Example.COM ')).toBe('ana@example.com');
  });

  it.each([
    'not-an-email',
    'ana@example.com\r\nBcc: everyone@example.com',
    'ana@example.com\nSubject: hi',
    '<script>alert(1)</script>@example.com',
    "ana'; DROP TABLE users; --@example.com",
    `${'a'.repeat(250)}@example.com`,
    '',
  ])('refuses %j', (input) => {
    expect(emailSchema.safeParse(input).success).toBe(false);
  });
});

describe('tokenSchema', () => {
  it('accepts a 43-character URL-safe token only', () => {
    expect(tokenSchema.safeParse('a'.repeat(43)).success).toBe(true);
    expect(tokenSchema.safeParse('a'.repeat(42)).success).toBe(false);
    expect(tokenSchema.safeParse(`${'a'.repeat(42)}'`).success).toBe(false);
  });
});
