/**
 * MED-SEC-11: spreadsheet formula injection guard for CSV exports.
 *
 * A cell that starts with `=`, `+`, `-`, `@`, a tab or a carriage return is
 * run as a formula when the CSV is opened in Excel / Sheets, so a DSP could
 * put `=HYPERLINK(...)` in shift notes and have it execute on an admin's
 * machine. Such cells are prefixed with `'`, which spreadsheets show as text.
 *
 * Plain numbers and coordinate pairs (e.g. `-12.5` or `-45.5, -122.6`) cannot
 * call a function, so they are left unchanged to keep numeric columns usable.
 */
const FORMULA_TRIGGER = /^[=+\-@\t\r]/;
const NUMERIC_LIKE = /^[-+]?\d[\d.,\s-]*$/;

export function neutralizeCsvFormula(value: string): string {
  if (!FORMULA_TRIGGER.test(value)) return value;
  if (NUMERIC_LIKE.test(value)) return value;
  return `'${value}`;
}

/** Quote a cell for CSV (RFC 4180) after neutralising formula triggers. */
export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '""';
  const raw =
    typeof value === 'number'
      ? String(value)
      : neutralizeCsvFormula(String(value));
  return `"${raw.replace(/"/g, '""')}"`;
}
