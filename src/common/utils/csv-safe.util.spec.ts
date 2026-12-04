import { escapeCsvCell, neutralizeCsvFormula } from './csv-safe.util';
import { rowsToCsv } from './zip-archive.util';
import { buildeXPRESCsv } from '@modules/integrations/eXPRES-export.util';

describe('CSV formula injection guard (MED-SEC-11)', () => {
  it.each(['=HYPERLINK("http://x")', '+SUM(A1)', '-cmd|x', '@SUM(A1)', '\t=1', '\r=1'])(
    'prefixes %j with an apostrophe',
    (value) => {
      expect(neutralizeCsvFormula(value)).toBe(`'${value}`);
    },
  );

  it('leaves ordinary text, numbers and coordinates unchanged', () => {
    expect(neutralizeCsvFormula('Shift went well')).toBe('Shift went well');
    expect(neutralizeCsvFormula('-12.5')).toBe('-12.5');
    expect(neutralizeCsvFormula('-45.500000, -122.600000')).toBe(
      '-45.500000, -122.600000',
    );
    expect(escapeCsvCell(-3)).toBe('"-3"');
  });

  it('still doubles quotes', () => {
    expect(escapeCsvCell('=say "hi"')).toBe(`"'=say ""hi"""`);
  });

  it('neutralises shift notes in report exports', () => {
    const csv = rowsToCsv(['Notes'], [{ Notes: '=WEBSERVICE("http://x")' }]);
    expect(csv).toContain(`"'=WEBSERVICE(""http://x"")"`);
  });

  it('neutralises DSP-controlled text in billing exports', () => {
    const csv = buildeXPRESCsv(
      [
        {
          clientName: 'Alex',
          date: '2026-08-24',
          dspName: '=1+1',
          externalValue: 'R3',
          internalValue: '3:1 Support',
          units: 4,
        },
      ],
      { 'service-code': 'R3' },
    );
    expect(csv).toContain(`"'=1+1"`);
    expect(csv).not.toContain(`"=1+1"`);
  });
});
