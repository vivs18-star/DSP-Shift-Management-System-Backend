import {
  isBareStorageKey,
  isLegacyUploadPath,
  legacyUploadPathToStorageKey,
} from './storage-path.util';

describe('storage-path.util', () => {
  it('detects legacy upload paths', () => {
    expect(isLegacyUploadPath('/uploads/others/foo.jpg')).toBe(true);
    expect(isLegacyUploadPath('https://api.example/uploads/chat/a.pdf')).toBe(
      true,
    );
    expect(isLegacyUploadPath('shift/org/id/file.jpg')).toBe(false);
  });

  it('converts legacy paths to storage keys', () => {
    expect(legacyUploadPathToStorageKey('/uploads/others/foo.jpg')).toBe(
      'others/foo.jpg',
    );
    expect(legacyUploadPathToStorageKey('/uploads/chat/chat-1.pdf')).toBe(
      'chat/chat-1.pdf',
    );
  });

  it('recognizes bare storage keys', () => {
    expect(isBareStorageKey('client/org/id/file.pdf')).toBe(true);
    expect(isBareStorageKey('/uploads/x')).toBe(false);
    expect(isBareStorageKey('https://s3.example/x')).toBe(false);
  });
});
