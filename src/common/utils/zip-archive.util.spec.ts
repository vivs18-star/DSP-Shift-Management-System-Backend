import {
  buildZipBuffer,
  mergeCsvSections,
  rowsToCsv,
} from './zip-archive.util';

describe('zip-archive.util', () => {
  it('rowsToCsv escapes quotes and nulls', () => {
    const csv = rowsToCsv(
      ['a', 'b'],
      [
        { a: 'hello', b: 'world' },
        { a: 'say "hi"', b: null },
      ],
    );
    expect(csv).toContain('"hello","world"');
    expect(csv).toContain('"say ""hi""",""');
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv.includes('\r\n')).toBe(true);
  });

  it('buildZipBuffer produces a zip local file signature', () => {
    const buf = buildZipBuffer([
      { path: 'readme.txt', data: 'hello audit' },
      { path: 'data.csv', data: 'a,b\n1,2\n' },
    ]);
    expect(buf.readUInt32LE(0)).toBe(0x04034b50);
    expect(buf.length).toBeGreaterThan(50);
  });

  it('mergeCsvSections produces one Category column spreadsheet', () => {
    const chats = rowsToCsv(
      ['Client Name', 'Message'],
      [{ 'Client Name': 'Wilson Fisk', Message: 'Hello' }],
    );
    const notes = rowsToCsv(
      ['Client Name', 'Notes'],
      [{ 'Client Name': 'Wilson Fisk', Notes: 'Shift note' }],
    );
    const merged = mergeCsvSections([
      { category: 'Chats', csv: chats },
      { category: 'Notes', csv: notes },
    ]);
    expect(merged).toContain('"Category"');
    expect(merged).toContain('"Chats"');
    expect(merged).toContain('"Notes"');
    expect(merged).toContain('"Hello"');
    expect(merged).toContain('"Shift note"');
  });
});
