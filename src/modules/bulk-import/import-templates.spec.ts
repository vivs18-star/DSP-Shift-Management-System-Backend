import { normalizeHeader, parseCsv, toCsv } from './csv.util';
import {
  buildTemplateCsv,
  IMPORT_TEMPLATES,
  ImportEntity,
  readRowValues,
  resolveHeaders,
} from './import-templates';

describe('csv.util', () => {
  it('parses quoted cells, escaped quotes, CRLF and a BOM', () => {
    const csv =
      '\uFEFFname,notes\r\n"Doe, Jane","said ""hi""\nthen left"\r\n\r\nBob,\n';
    expect(parseCsv(csv)).toEqual([
      ['name', 'notes'],
      ['Doe, Jane', 'said "hi"\nthen left'],
      ['Bob', ''],
    ]);
  });

  it('rejects an unterminated quote', () => {
    expect(() => parseCsv('a,"b\n')).toThrow(/unterminated/);
  });

  it('round-trips values through toCsv', () => {
    const rows = [
      ['a', 'b,c', 'say "x"'],
      ['1', '', 'line\nbreak'],
    ];
    expect(parseCsv(toCsv(rows))).toEqual(rows);
  });

  it('normalizes headers', () => {
    expect(normalizeHeader(' First Name* ')).toBe('firstname');
    expect(normalizeHeader('zip_code')).toBe('zipcode');
  });
});

describe('import templates', () => {
  it('lists entities in dependency order', () => {
    expect(IMPORT_TEMPLATES.map((t) => t.entity)).toEqual([
      ImportEntity.DSP,
      ImportEntity.CARE_COORDINATOR,
      ImportEntity.CLIENT,
      ImportEntity.RESPONSIBLE_PARTY,
    ]);
  });

  it('marks required columns with * and can include an example row', () => {
    const [header, example] = parseCsv(
      buildTemplateCsv(ImportEntity.DSP, true),
    );
    expect(header).toContain('firstName*');
    expect(header).toContain('county');
    expect(header).toContain('documents');
    expect(example).toHaveLength(header.length);
  });

  it('every template header is accepted by the importer', () => {
    for (const template of IMPORT_TEMPLATES) {
      const [header] = parseCsv(buildTemplateCsv(template.entity));
      const resolved = resolveHeaders(template.entity, header);
      expect(resolved.missingRequired).toEqual([]);
      expect(resolved.unknown).toEqual([]);
    }
  });

  it('reports missing required and unknown columns', () => {
    const resolved = resolveHeaders(ImportEntity.CLIENT, [
      'First Name',
      'last_name',
      'legacyId',
    ]);
    expect(resolved.unknown).toEqual(['legacyId']);
    expect(resolved.missingRequired).toEqual([
      'phone',
      'address',
      'availableHours',
    ]);
  });

  it('types cell values by column kind', () => {
    const header = ['availableHours', 'mileageAllowed', 'dspEmails', 'notes'];
    const resolved = resolveHeaders(ImportEntity.CLIENT, header);
    expect(
      readRowValues(ImportEntity.CLIENT, resolved, [
        '1,200.5',
        'Yes',
        'a@x.com; b@x.com',
        '',
      ]),
    ).toEqual({
      availableHours: 1200.5,
      mileageAllowed: true,
      dspEmails: ['a@x.com', 'b@x.com'],
    });
    expect(
      readRowValues(ImportEntity.CLIENT, resolved, ['lots', 'maybe', '', '']),
    ).toEqual({ availableHours: 'lots', mileageAllowed: 'maybe' });
  });
});
