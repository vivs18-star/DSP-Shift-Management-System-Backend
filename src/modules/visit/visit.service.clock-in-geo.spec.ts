import { VisitService } from './visit.service';

type GeoHarness = {
  preserveClockInGeo: (
    existing: {
      latitude: number;
      longitude: number;
      gpsAccuracy: number;
    } | null,
    incoming: {
      latitude?: number | null;
      longitude?: number | null;
      gpsAccuracy?: number | null;
    },
  ) => { latitude: number; longitude: number; gpsAccuracy: number };
};

describe('MED-BUG-28: clock-out GPS does not overwrite clock-in coordinates', () => {
  const service = Object.create(VisitService.prototype) as GeoHarness;

  it('keeps the stored clock-in coordinates when a clock-out sync sends new ones', () => {
    const result = service.preserveClockInGeo(
      { latitude: 41.88, longitude: -87.63, gpsAccuracy: 5 },
      { latitude: 41.9, longitude: -87.7, gpsAccuracy: 20 },
    );
    expect(result).toEqual({
      latitude: 41.88,
      longitude: -87.63,
      gpsAccuracy: 5,
    });
  });

  it('uses the incoming coordinates on a new visit (clock-in)', () => {
    const result = service.preserveClockInGeo(null, {
      latitude: 41.9,
      longitude: -87.7,
      gpsAccuracy: 8,
    });
    expect(result).toEqual({
      latitude: 41.9,
      longitude: -87.7,
      gpsAccuracy: 8,
    });
  });

  it('fills in coordinates when the stored ones are missing or invalid', () => {
    const result = service.preserveClockInGeo(
      { latitude: 0, longitude: 0, gpsAccuracy: 0 },
      { latitude: 41.9, longitude: -87.7, gpsAccuracy: 8 },
    );
    expect(result.latitude).toBe(41.9);
    expect(result.longitude).toBe(-87.7);
  });
});
