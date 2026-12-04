/**
 * Minimal RFC 4180 CSV reader/writer used by bulk import.
 * Handles quoted cells, escaped quotes (""), embedded commas/newlines,
 * CRLF or LF line endings and a leading UTF-8 BOM.
 */

export function parseCsv(input: string): string[][] {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  let i = 0;

  while (i < text.length) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i += 1;
        continue;
      }
      cell += ch;
      i += 1;
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
      i += 1;
      continue;
    }
    if (ch === ',') {
      row.push(cell);
      cell = '';
      i += 1;
      continue;
    }
    if (ch === '\r' || ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      i += ch === '\r' && text[i + 1] === '\n' ? 2 : 1;
      continue;
    }
    cell += ch;
    i += 1;
  }

  if (inQuotes) {
    throw new Error('CSV has an unterminated quoted value');
  }

  if (cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  // Drop fully blank lines (e.g. trailing newlines or spreadsheet padding).
  return rows.filter((r) => r.some((value) => value.trim() !== ''));
}

function escapeCell(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value);
  if (/[",\r\n]/.test(text) || /^\s|\s$/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function toCsv(rows: unknown[][]): string {
  return rows.map((row) => row.map(escapeCell).join(',')).join('\r\n') + '\r\n';
}

/** Header matching ignores case, spaces, underscores, dashes and a trailing `*` marker. */
export function normalizeHeader(header: string): string {
  return header
    .trim()
    .replace(/\*+$/, '')
    .replace(/[\s_-]+/g, '')
    .toLowerCase();
}
