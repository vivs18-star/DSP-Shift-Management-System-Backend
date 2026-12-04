/**
 * Stable slug used as the nested update's feature key within a release.
 * Kept separate from admin title display so edits can rename titles without
 * colliding when two titles normalize to the same key.
 */
export function slugifyFeatureKey(title: string): string {
  return title
    .trim()
    .toLowerCase()
    .replace(/['"]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 200);
}
