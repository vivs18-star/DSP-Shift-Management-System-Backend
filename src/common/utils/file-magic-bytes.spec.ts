import { validateBufferMagicBytes } from './file-magic-bytes';

describe('validateBufferMagicBytes releaseVideo', () => {
  it('accepts ISO base media files with an ftyp box', () => {
    const mp4 = Buffer.from([
      0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d,
    ]);
    expect(validateBufferMagicBytes(mp4, 'releaseVideo')).toBe(true);
  });

  it('accepts WebM EBML files', () => {
    const webm = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86]);
    expect(validateBufferMagicBytes(webm, 'releaseVideo')).toBe(true);
  });

  it('rejects renamed non-video content', () => {
    expect(
      validateBufferMagicBytes(Buffer.from('not a video'), 'releaseVideo'),
    ).toBe(false);
  });
});
