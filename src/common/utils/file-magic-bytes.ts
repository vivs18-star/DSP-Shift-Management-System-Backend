/**
 * Server-side magic-byte checks (multer disk uploads). Mirrors frontend profiles.
 */

export type FileMagicProfile =
  | 'documentsAndImages'
  | 'shiftPhotos'
  | 'releaseVideo'
  | 'trainingAssets'
  | 'trainingVideo'
  | 'trainingCaption';

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function matchesAt(buf: Buffer, sig: Buffer, offset = 0): boolean {
  if (buf.length < offset + sig.length) return false;
  return sig.equals(buf.subarray(offset, offset + sig.length));
}

function isJpeg(buf: Buffer): boolean {
  return (
    buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff
  );
}

function isPng(buf: Buffer): boolean {
  return matchesAt(buf, PNG_SIG, 0);
}

function isGif(buf: Buffer): boolean {
  if (buf.length < 6) return false;
  const s = buf.subarray(0, 6).toString('ascii');
  return s === 'GIF87a' || s === 'GIF89a';
}

function isWebp(buf: Buffer): boolean {
  if (buf.length < 12) return false;
  if (buf[0] !== 0x52 || buf[1] !== 0x49 || buf[2] !== 0x46 || buf[3] !== 0x46)
    return false;
  return (
    buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50
  );
}

function isPdf(buf: Buffer): boolean {
  return (
    buf.length >= 4 &&
    buf[0] === 0x25 &&
    buf[1] === 0x50 &&
    buf[2] === 0x44 &&
    buf[3] === 0x46
  );
}

/** ZIP / Office Open XML (.xlsx, .docx, .pptx) — local file header. */
function isZipLocalHeader(buf: Buffer): boolean {
  return (
    buf.length >= 4 &&
    buf[0] === 0x50 &&
    buf[1] === 0x4b &&
    buf[2] === 0x03 &&
    buf[3] === 0x04
  );
}

/** Spanned / segmented ZIP (some archives and tooling). */
function isZipSpanOrEocd(buf: Buffer): boolean {
  if (buf.length < 4 || buf[0] !== 0x50 || buf[1] !== 0x4b) return false;
  const a = buf[2];
  const b = buf[3];
  return (
    (a === 0x05 && b === 0x06) ||
    (a === 0x07 && b === 0x08) ||
    (a === 0x03 && b === 0x08)
  );
}

function isZipFamily(buf: Buffer): boolean {
  return isZipLocalHeader(buf) || isZipSpanOrEocd(buf);
}

/** Legacy Microsoft Office (.xls, .doc, .ppt) — compound document. */
function isOleCompoundDocument(buf: Buffer): boolean {
  const OLE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  return matchesAt(buf, OLE, 0);
}

function matchesDocumentsAndImages(buf: Buffer): boolean {
  return (
    isJpeg(buf) ||
    isPng(buf) ||
    isGif(buf) ||
    isWebp(buf) ||
    isPdf(buf) ||
    isZipFamily(buf) ||
    isOleCompoundDocument(buf)
  );
}

function matchesShiftPhotos(buf: Buffer): boolean {
  return isJpeg(buf) || isPng(buf);
}

/** ISO BMFF (MP4 / MOV / M4V) — `ftyp` box at offset 4. */
function isIsoBmff(buf: Buffer): boolean {
  if (buf.length < 8) return false;
  return (
    buf[4] === 0x66 && buf[5] === 0x74 && buf[6] === 0x79 && buf[7] === 0x70
  );
}

/** WebM / Matroska EBML header. */
function isWebm(buf: Buffer): boolean {
  return (
    buf.length >= 4 &&
    buf[0] === 0x1a &&
    buf[1] === 0x45 &&
    buf[2] === 0xdf &&
    buf[3] === 0xa3
  );
}

function matchesReleaseVideo(buf: Buffer): boolean {
  return isIsoBmff(buf) || isWebm(buf);
}

/** Plain-text caption sidecar (VTT/SRT) — allow UTF-8/ASCII text payloads. */
function isTextCaption(buf: Buffer): boolean {
  if (buf.length === 0 || buf.length > 2 * 1024 * 1024) return false;
  const sample = buf.subarray(0, Math.min(buf.length, 512));
  const asAscii = sample.toString('utf8');
  if (
    asAscii.startsWith('WEBVTT') ||
    /^\d+\s*[\r\n]/.test(asAscii) ||
    asAscii.includes('-->')
  ) {
    return true;
  }
  // Reject high ratio of null/control bytes (binary).
  let control = 0;
  for (let i = 0; i < sample.length; i++) {
    const c = sample[i];
    if (c === 0 || (c < 0x09 && c !== 0) || (c > 0x0d && c < 0x20)) {
      control++;
    }
  }
  return control / sample.length < 0.05;
}

function matchesTrainingAssets(buf: Buffer): boolean {
  return (
    matchesDocumentsAndImages(buf) ||
    isIsoBmff(buf) ||
    isWebm(buf) ||
    isTextCaption(buf)
  );
}

export function validateBufferMagicBytes(
  buf: Buffer,
  profile: FileMagicProfile,
): boolean {
  if (buf.length === 0) return false;
  if (profile === 'documentsAndImages') {
    return matchesDocumentsAndImages(buf);
  }
  if (profile === 'shiftPhotos') {
    return matchesShiftPhotos(buf);
  }
  if (profile === 'releaseVideo') {
    return matchesReleaseVideo(buf);
  }
  if (profile === 'trainingAssets') {
    return matchesTrainingAssets(buf);
  }
  if (profile === 'trainingVideo') {
    return isIsoBmff(buf) || isWebm(buf);
  }
  if (profile === 'trainingCaption') {
    return isTextCaption(buf);
  }
  return false;
}
