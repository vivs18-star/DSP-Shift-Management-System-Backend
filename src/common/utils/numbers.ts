/** Safely coerce a value to a finite number, defaulting to 0. */
export function toNumber(value: number | string | null | undefined): number {
  if (value == null) return 0;
  const n = Number(value);
  return Number.isNaN(n) ? 0 : n;
}
