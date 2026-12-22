import {
  fileProblem,
  MAX_DOCUMENT_CHARS,
  MAX_FILE_BYTES,
  MAX_IMAGE_BYTES,
  UPLOAD_CEILING_BYTES,
  UPLOAD_CEILING_CHARS,
  uploadLimitsOf,
} from './limits';

const MB = 1024 * 1024;
const DEFAULT = { maxBytes: MAX_FILE_BYTES, maxChars: MAX_DOCUMENT_CHARS };

describe('uploadLimitsOf', () => {
  it('is the default for a visitor, and for a user with nothing set', () => {
    expect(uploadLimitsOf(null)).toEqual(DEFAULT);
    expect(
      uploadLimitsOf({
        role: 'user',
        uploadCapped: true,
        uploadMaxBytes: null,
        uploadMaxChars: null,
      }),
    ).toEqual(DEFAULT);
  });

  it('is the safety limits for an admin, or what was set for them', () => {
    const admin = {
      role: 'admin' as const,
      uploadCapped: true,
      uploadMaxBytes: null,
      uploadMaxChars: null,
    };
    expect(uploadLimitsOf(admin)).toEqual({
      maxBytes: UPLOAD_CEILING_BYTES,
      maxChars: UPLOAD_CEILING_CHARS,
    });
    expect(uploadLimitsOf({ ...admin, uploadMaxBytes: MB })).toEqual({
      maxBytes: MB,
      maxChars: UPLOAD_CEILING_CHARS,
    });
  });

  it('is what the admin set, each size apart', () => {
    expect(
      uploadLimitsOf({
        role: 'user',
        uploadCapped: true,
        uploadMaxBytes: MB,
        uploadMaxChars: null,
      }),
    ).toEqual({ maxBytes: MB, maxChars: MAX_DOCUMENT_CHARS });
  });

  it('is only the safety limits with the cap off, whatever was set', () => {
    expect(
      uploadLimitsOf({
        role: 'user',
        uploadCapped: false,
        uploadMaxBytes: MB,
        uploadMaxChars: 1000,
      }),
    ).toEqual({
      maxBytes: UPLOAD_CEILING_BYTES,
      maxChars: UPLOAD_CEILING_CHARS,
    });
  });
});

describe('fileProblem', () => {
  const pdf = { name: 'a.pdf', type: 'application/pdf' };
  const png = { name: 'a.png', type: 'image/png' };

  it('uses the size it is given', () => {
    expect(fileProblem({ ...pdf, size: 5 * MB })).toBe(
      'That file is 5.0 MB. The limit is 4.0 MB.',
    );
    expect(fileProblem({ ...pdf, size: 5 * MB }, 10 * MB)).toBeNull();
    expect(fileProblem({ ...pdf, size: 2 * MB }, MB)).toBe(
      'That file is 2.0 MB. The limit is 1.0 MB.',
    );
  });

  it('keeps an image to what the AI can read', () => {
    expect(fileProblem({ ...png, size: MAX_IMAGE_BYTES }, 25 * MB)).toBeNull();
    expect(fileProblem({ ...png, size: 8 * MB }, 25 * MB)).toBe(
      'That file is 8.0 MB. The limit for an image is 7.0 MB.',
    );
    // Its base64 form fits the 10 MB that Claude takes.
    expect(Math.ceil(MAX_IMAGE_BYTES / 3) * 4).toBeLessThanOrEqual(10_000_000);
  });
});
