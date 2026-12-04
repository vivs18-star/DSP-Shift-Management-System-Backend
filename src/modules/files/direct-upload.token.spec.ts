import {
  directUploadPartCount,
  normalizePartEtag,
  signDirectUploadClaim,
  verifyDirectUploadClaim,
  type DirectUploadClaim,
} from './direct-upload.token';

const claim: DirectUploadClaim = {
  orgId: 'org-1',
  userId: 'user-1',
  key: 'dsp/org-1/dsp-1/file.pdf',
  uploadId: 'upload-1',
  byteSize: 20 * 1024 * 1024,
  originalFilename: 'packet.pdf',
  mimeType: 'application/pdf',
  relatedEntityType: 'DSP',
  relatedEntityId: 'dsp-1',
  documentType: 'Other',
  clientFileTypeId: null,
  effectiveDate: null,
  expirationDate: null,
  expiresAt: null,
  tags: null,
  exp: Date.now() + 60_000,
};

describe('direct upload token', () => {
  const originalSecret = process.env.JWT_SECRET;

  beforeAll(() => {
    process.env.JWT_SECRET = 'unit-test-secret';
  });

  afterAll(() => {
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
  });

  it('plans 8MB parts up to the 50MB cap', () => {
    expect(directUploadPartCount(8 * 1024 * 1024)).toBe(1);
    expect(directUploadPartCount(8 * 1024 * 1024 + 1)).toBe(2);
    expect(directUploadPartCount(50 * 1024 * 1024)).toBe(7);
  });

  it('round-trips a signed claim', () => {
    const token = signDirectUploadClaim(claim);
    expect(verifyDirectUploadClaim(token)).toMatchObject({
      key: claim.key,
      uploadId: claim.uploadId,
      byteSize: claim.byteSize,
    });
  });

  it('rejects a tampered claim', () => {
    const token = signDirectUploadClaim(claim);
    const [payload, signature] = token.split('.');
    const flipped = `${payload.slice(0, -1)}${payload.endsWith('a') ? 'b' : 'a'}.${signature}`;
    expect(() => verifyDirectUploadClaim(flipped)).toThrow(
      'Invalid upload token',
    );
  });

  it('keeps quoted etags and quotes bare ones', () => {
    expect(normalizePartEtag('"abc"')).toBe('"abc"');
    expect(normalizePartEtag('abc')).toBe('"abc"');
  });
});
