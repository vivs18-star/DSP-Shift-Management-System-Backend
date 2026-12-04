import {
  buildeXPRESCsv,
  calculateMileageUnits,
  calculateServiceUnits,
  calculateServiceUnitsByInterval,
  deriveDominantServiceClassification,
  eXPRES_INTERNAL_VALUES,
} from './eXPRES-export.util';
import {
  StaffingProvider,
  StaffingRatio,
} from '@modules/visit/entities/care-staffing-interval.entity';

describe('eXPRES export calculations', () => {
  it('ceil rounds net billable minutes to 15-minute units', () => {
    expect(
      calculateServiceUnits(
        {
          startedAt: '2026-08-27T08:00:00.000Z',
          endedAt: '2026-08-27T09:01:00.000Z',
        },
        [
          {
            startedAt: new Date('2026-08-27T08:20:00.000Z'),
            endedAt: new Date('2026-08-27T08:30:00.000Z'),
          },
        ],
      ),
    ).toBe(4);
  });

  it('subtracts Admin intervals from eXPRES units', () => {
    expect(
      calculateServiceUnits(
        {
          startedAt: '2026-08-27T08:00:00.000Z',
          endedAt: '2026-08-27T10:00:00.000Z',
        },
        [
          {
            startedAt: new Date('2026-08-27T09:00:00.000Z'),
            endedAt: new Date('2026-08-27T09:30:00.000Z'),
          },
        ],
      ),
    ).toBe(6);
  });

  it('does not double-count overlapping lunch and Admin time', () => {
    expect(
      calculateServiceUnits(
        {
          startedAt: '2026-08-27T08:00:00.000Z',
          endedAt: '2026-08-27T10:00:00.000Z',
        },
        [
          {
            startedAt: new Date('2026-08-27T09:00:00.000Z'),
            endedAt: new Date('2026-08-27T09:30:00.000Z'),
          },
          {
            startedAt: new Date('2026-08-27T09:10:00.000Z'),
            endedAt: new Date('2026-08-27T09:20:00.000Z'),
          },
        ],
      ),
    ).toBe(6);
  });

  it('uses a complete scheduled interval when available', () => {
    expect(
      calculateServiceUnits({
        scheduledStartAt: '2026-08-27T08:00:00.000Z',
        scheduledEndAt: '2026-08-27T09:00:00.000Z',
        startedAt: '2026-08-27T08:07:00.000Z',
        endedAt: '2026-08-27T08:50:00.000Z',
      }),
    ).toBe(4);
  });

  it('uses approved mileage as mileage units', () => {
    expect(calculateMileageUnits('18.25')).toBe(18.25);
    expect(calculateMileageUnits(null)).toBe(0);
  });

  it('defines all service and mileage internal values', () => {
    expect(eXPRES_INTERNAL_VALUES).toEqual({
      NA: '1:1',
      ZC: '2:1 Same Agency',
      ZE: '2:1 Separate Agencies',
      R3: '3:1 Support',
      RB: '1:2 Support',
      WE: 'Community Mileage',
      WD: 'To/From Work Mileage',
    });
  });

  it('builds a mapped CSV for billing downloads', () => {
    const csv = buildeXPRESCsv(
      [
        {
          clientName: 'Alex Morgan',
          date: '2026-08-24',
          dspName: 'Jordan Lee',
          externalValue: 'R3',
          internalValue: '3:1 Support',
          units: 4,
        },
      ],
      {
        'service-code': 'R3',
        'mileage-code': 'WE',
      },
    );

    expect(csv).toContain('"Service code","Mileage code"');
    expect(csv).toContain(
      '"Alex Morgan","2026-08-24","Jordan Lee","R3","3:1 Support","4","R3",""',
    );
  });

  it('builds CSV columns from an explicit column layout order', () => {
    const csv = buildeXPRESCsv(
      [
        {
          clientName: 'Alex Morgan',
          date: '2026-08-24',
          dspName: 'Jordan Lee',
          externalValue: 'R3',
          internalValue: '3:1 Support',
          units: 4,
          gpsIn: '45.500000, -122.600000',
          gpsOut: '45.500100, -122.600100',
        },
      ],
      {
        columnLayout: [
          { id: 'date', kind: 'data', field: 'date' },
          { id: 'client', kind: 'data', field: 'client' },
          { id: 'gpsIn', kind: 'data', field: 'gpsIn' },
          {
            id: 'service-code',
            kind: 'expres',
            label: 'Service code',
            code: 'R3',
          },
        ],
      },
    );

    expect(csv).toContain('"Date of service","Client","GPS In","Service code"');
    expect(csv).toContain(
      '"2026-08-24","Alex Morgan","45.500000, -122.600000","R3"',
    );
  });

  describe('calculateServiceUnitsByInterval', () => {
    const visit = {
      startedAt: '2026-08-27T08:00:00.000Z',
      endedAt: '2026-08-27T10:00:00.000Z',
    };

    it('emits NA when no intervals are provided', () => {
      const slices = calculateServiceUnitsByInterval(visit, [], []);
      expect(slices).toEqual([{ code: 'NA', units: 8 }]);
    });

    it('splits visit into NA and ZC slices', () => {
      const intervals = [
        {
          ratio: StaffingRatio.ONE_TO_ONE,
          provider: StaffingProvider.INTERNAL,
          startedAt: '2026-08-27T08:00:00.000Z',
          endedAt: '2026-08-27T09:00:00.000Z',
        },
        {
          ratio: StaffingRatio.TWO_TO_ONE,
          provider: StaffingProvider.INTERNAL,
          startedAt: '2026-08-27T09:00:00.000Z',
          endedAt: '2026-08-27T10:00:00.000Z',
        },
      ];
      const slices = calculateServiceUnitsByInterval(visit, [], intervals);
      expect(slices).toContainEqual({ code: 'NA', units: 4 });
      expect(slices).toContainEqual({ code: 'ZC', units: 4 });
    });

    it('emits ZE for external 2:1 intervals', () => {
      const intervals = [
        {
          ratio: StaffingRatio.ONE_TO_ONE,
          provider: StaffingProvider.INTERNAL,
          startedAt: '2026-08-27T08:00:00.000Z',
          endedAt: '2026-08-27T08:30:00.000Z',
        },
        {
          ratio: StaffingRatio.TWO_TO_ONE,
          provider: StaffingProvider.EXTERNAL,
          startedAt: '2026-08-27T08:30:00.000Z',
          endedAt: '2026-08-27T10:00:00.000Z',
        },
      ];
      const slices = calculateServiceUnitsByInterval(visit, [], intervals);
      expect(slices).toContainEqual({ code: 'NA', units: 2 });
      expect(slices).toContainEqual({ code: 'ZE', units: 6 });
    });

    it('subtracts breaks from interval overlaps', () => {
      const intervals = [
        {
          ratio: StaffingRatio.TWO_TO_ONE,
          provider: StaffingProvider.INTERNAL,
          startedAt: '2026-08-27T08:00:00.000Z',
          endedAt: '2026-08-27T10:00:00.000Z',
        },
      ];
      const breaks = [
        {
          startedAt: new Date('2026-08-27T09:00:00.000Z'),
          endedAt: new Date('2026-08-27T09:15:00.000Z'),
        },
      ];
      const slices = calculateServiceUnitsByInterval(visit, breaks, intervals);
      expect(slices).toEqual([{ code: 'ZC', units: 7 }]);
    });
  });

  describe('deriveDominantServiceClassification', () => {
    const visit = {
      startedAt: '2026-08-27T08:00:00.000Z',
      endedAt: '2026-08-27T10:00:00.000Z',
    };

    it('returns NA when no intervals exist', () => {
      expect(deriveDominantServiceClassification(visit, [], [])).toBe('NA');
    });

    it('returns ZC when internal 2:1 dominates', () => {
      const intervals = [
        {
          ratio: StaffingRatio.ONE_TO_ONE,
          provider: StaffingProvider.INTERNAL,
          startedAt: '2026-08-27T08:00:00.000Z',
          endedAt: '2026-08-27T08:30:00.000Z',
        },
        {
          ratio: StaffingRatio.TWO_TO_ONE,
          provider: StaffingProvider.INTERNAL,
          startedAt: '2026-08-27T08:30:00.000Z',
          endedAt: '2026-08-27T10:00:00.000Z',
        },
      ];
      expect(deriveDominantServiceClassification(visit, [], intervals)).toBe(
        'ZC',
      );
    });

    it('prefers ZC over NA when 2:1 minutes tie on short shifts', () => {
      const shortVisit = {
        startedAt: '2026-08-27T08:00:00.000Z',
        endedAt: '2026-08-27T08:01:00.000Z',
      };
      const intervals = [
        {
          ratio: StaffingRatio.ONE_TO_ONE,
          provider: StaffingProvider.INTERNAL,
          startedAt: '2026-08-27T08:00:00.000Z',
          endedAt: '2026-08-27T08:00:30.000Z',
        },
        {
          ratio: StaffingRatio.TWO_TO_ONE,
          provider: StaffingProvider.INTERNAL,
          startedAt: '2026-08-27T08:00:30.000Z',
          endedAt: '2026-08-27T08:01:00.000Z',
        },
      ];
      expect(
        deriveDominantServiceClassification(shortVisit, [], intervals),
      ).toBe('ZC');
    });

    it('returns ZE when external 2:1 dominates', () => {
      const intervals = [
        {
          ratio: StaffingRatio.TWO_TO_ONE,
          provider: StaffingProvider.EXTERNAL,
          startedAt: '2026-08-27T08:00:00.000Z',
          endedAt: '2026-08-27T10:00:00.000Z',
        },
      ];
      expect(deriveDominantServiceClassification(visit, [], intervals)).toBe(
        'ZE',
      );
    });
  });
});
