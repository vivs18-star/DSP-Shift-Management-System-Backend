/**
 * Normalize visit/chat legacy `/uploads/...` paths and bare storage keys.
 */

export function isHttpUrl(value: string): boolean {
  const trimmed = value.trim();
  return trimmed.startsWith('http://') || trimmed.startsWith('https://');
}

/** Legacy static path served from local disk (`/uploads/...`). */
export function isLegacyUploadPath(value: string): boolean {
  const trimmed = value.trim().replace(/\\/g, '/');
  if (!trimmed) return false;
  if (isHttpUrl(trimmed)) {
    try {
      return isLegacyUploadPath(new URL(trimmed).pathname);
    } catch {
      return false;
    }
  }
  const normalized = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return normalized.startsWith('/uploads/');
}

/** Bare object key stored in DB (e.g. `shift/org/id/file.jpg`). */
export function isBareStorageKey(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || isHttpUrl(trimmed)) return false;
  return !trimmed.startsWith('/');
}

/** `/uploads/others/foo.jpg` → `others/foo.jpg` */
export function legacyUploadPathToStorageKey(path: string): string | null {
  const trimmed = path.trim().replace(/\\/g, '/');
  if (!trimmed) return null;

  let pathname = trimmed;
  if (isHttpUrl(trimmed)) {
    try {
      pathname = new URL(trimmed).pathname;
    } catch {
      return null;
    }
  }

  const withSlash = pathname.startsWith('/') ? pathname : `/${pathname}`;
  if (!withSlash.startsWith('/uploads/')) return null;

  const key = withSlash.slice('/uploads/'.length);
  return key || null;
}

/** Resolve a stored visit/chat path to a storage object key, if possible. */
export function storedPathToStorageKey(stored: string): string | null {
  const legacy = legacyUploadPathToStorageKey(stored);
  if (legacy) return legacy;
  if (isBareStorageKey(stored)) return stored.trim();
  return null;
}
