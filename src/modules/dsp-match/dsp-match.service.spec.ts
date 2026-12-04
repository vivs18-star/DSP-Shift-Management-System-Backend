import { BadRequestException, NotFoundException } from '@nestjs/common';
import { DspMatchService } from './dsp-match.service';
import { DspMatchMode } from './dto/search-dsp-match.dto';

describe('DspMatchService', () => {
  const orgId = 'org-1';
  const otherOrgClientId = 'client-other-org';

  const patientRepository = {
    findOne: jest.fn(),
    createQueryBuilder: jest.fn(),
  };
  const userRepository = {};
  const careProfileRepository = {
    createQueryBuilder: jest.fn(),
  };
  const applicationRepository = {
    createQueryBuilder: jest.fn(),
  };
  const addressAutocompleteService = {
    geocode: jest.fn(),
  };
  const dspMatchOfferService = {
    recordMissedMatches: jest.fn(),
    buildSearchKey: jest.fn(() => 'search-key'),
  };

  const emptyQb = () => {
    const qb = {
      innerJoinAndSelect: jest.fn().mockReturnThis(),
      innerJoin: jest.fn().mockReturnThis(),
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue([]),
    };
    return qb;
  };

  const storedClientQb = (patient: unknown) => {
    const qb = {
      select: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getOne: jest.fn().mockResolvedValue(patient),
    };
    return qb;
  };

  let service: DspMatchService;

  beforeEach(() => {
    jest.clearAllMocks();
    patientRepository.createQueryBuilder.mockReturnValue(storedClientQb(null));
    careProfileRepository.createQueryBuilder.mockReturnValue(emptyQb());
    applicationRepository.createQueryBuilder.mockReturnValue(emptyQb());
    addressAutocompleteService.geocode.mockResolvedValue({
      address: '123 Main St',
      latitude: 45.5,
      longitude: -122.6,
      state: 'Oregon',
      county: 'Multnomah',
    });
    service = new DspMatchService(
      patientRepository as never,
      userRepository as never,
      careProfileRepository as never,
      applicationRepository as never,
      addressAutocompleteService as never,
      dspMatchOfferService as never,
    );
  });

  it('rejects missing organization', async () => {
    await expect(
      service.search('', {
        mode: DspMatchMode.NORMAL,
        address: '123 Main St',
        county: 'Multnomah',
        latitude: 45.5,
        longitude: -122.6,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects clientId outside the caller org (IDOR)', async () => {
    patientRepository.findOne.mockResolvedValue(null);

    await expect(
      service.search(orgId, {
        mode: DspMatchMode.NORMAL,
        address: '123 Main St',
        county: 'Multnomah',
        clientId: otherOrgClientId,
        latitude: 45.5,
        longitude: -122.6,
      }),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(patientRepository.findOne).toHaveBeenCalledWith({
      where: { id: otherOrgClientId, orgId },
      select: [
        'id',
        'address',
        'county',
        'patientLatitude',
        'patientLongitude',
      ],
    });
  });

  it('geocodes for state when coordinates are known but state is missing', async () => {
    const response = await service.search(orgId, {
      mode: DspMatchMode.NORMAL,
      address: '123 Main St',
      latitude: 45.5,
      longitude: -122.6,
    });

    expect(addressAutocompleteService.geocode).toHaveBeenCalledWith(
      '123 Main St',
    );
    expect(response.state).toBe('Oregon');
    expect(response.county).toBe('Multnomah');
    expect(response.latitude).toBe(45.5);
    expect(response.longitude).toBe(-122.6);
    expect(response.results).toEqual([]);
  });

  it('skips geocode when state is already provided with coordinates', async () => {
    const response = await service.search(orgId, {
      mode: DspMatchMode.EMERGENCY,
      address: '123 Main St',
      county: 'Multnomah',
      state: 'Oregon',
      latitude: 45.5,
      longitude: -122.6,
    });

    expect(addressAutocompleteService.geocode).not.toHaveBeenCalled();
    expect(response.mode).toBe(DspMatchMode.EMERGENCY);
    expect(response.results).toEqual([]);
    expect(response.county).toBe('Multnomah');
    expect(response.state).toBe('Oregon');
  });

  it('keeps stored client coordinates and geocodes only for missing state', async () => {
    patientRepository.createQueryBuilder.mockReturnValue(
      storedClientQb({
        patientLatitude: 45.4367,
        patientLongitude: -122.5794,
        county: 'Clackamas',
      }),
    );
    addressAutocompleteService.geocode.mockResolvedValue({
      address: '12000 SE 82nd Ave, Happy Valley, OR 97086',
      latitude: 45.0,
      longitude: -122.0,
      state: 'Oregon',
      county: 'Clackamas',
    });

    const response = await service.search(orgId, {
      mode: DspMatchMode.NORMAL,
      address: '12000 SE 82nd Ave, Happy Valley, OR 97086',
      county: 'Clackamas',
    });

    expect(response.latitude).toBe(45.4367);
    expect(response.longitude).toBe(-122.5794);
    expect(response.state).toBe('Oregon');
    expect(addressAutocompleteService.geocode).toHaveBeenCalled();
  });

  it('keeps miles limiter and matches ~0 mi when DSP home geocodes to search coords', async () => {
    const profileQb = emptyQb();
    profileQb.getMany.mockResolvedValue([
      {
        acceptingNewClients: true,
        emergencyShiftCoverage: false,
        selections: [
          {
            systemConfig: {
              category: 'CARE_MILES',
              label: '1-5',
            },
          },
        ],
        user: {
          id: 'dsp-doris',
          firstName: 'Doris',
          lastName: 'PersonaTest',
          phone: null,
          email: 'doris@example.test',
          county: 'Delaware County',
          state: 'Ohio',
          address: '123 Test Street',
          city: 'Galena',
          zipCode: '43021',
          stateCounties: [{ state: 'Ohio', counties: ['Delaware County'] }],
        },
      },
    ]);
    careProfileRepository.createQueryBuilder.mockReturnValue(profileQb);
    addressAutocompleteService.geocode.mockResolvedValue({
      address: '123 Test Street, Galena, Ohio, 43021',
      latitude: 40.215,
      longitude: -82.88,
      state: 'Ohio',
      county: 'Delaware County',
    });

    const response = await service.search(orgId, {
      mode: DspMatchMode.NORMAL,
      address: '123 Test St, Galena, OH 43021, USA',
      county: 'Delaware County',
      state: 'Ohio',
      latitude: 40.215,
      longitude: -82.88,
    });

    expect(addressAutocompleteService.geocode).not.toHaveBeenCalled();
    expect(response.results).toHaveLength(1);
    expect(response.results[0]).toMatchObject({
      id: 'dsp-doris',
      distanceMiles: 0,
      distanceLabel: '1-5',
      matchedCriteria: expect.arrayContaining([
        'acceptingNewClients',
        'serviceArea',
        'distance',
      ]),
    });
  });

  const dorisProfile = (overrides: Record<string, unknown> = {}) => ({
    acceptingNewClients: true,
    emergencyShiftCoverage: false,
    selections: [{ systemConfig: { category: 'CARE_MILES', label: '1-5' } }],
    user: {
      id: 'dsp-doris',
      firstName: 'Doris',
      lastName: 'PersonaTest',
      phone: null,
      email: 'doris@example.test',
      county: 'Delaware County',
      state: 'Ohio',
      address: '123 Test Street',
      city: 'Galena',
      zipCode: '43021',
      stateCounties: [{ state: 'Ohio', counties: ['Delaware County'] }],
      ...overrides,
    },
  });

  const dorisSearch = {
    mode: DspMatchMode.NORMAL,
    address: '123 Test St, Galena, OH 43021, USA',
    county: 'Delaware County',
    state: 'Ohio',
    latitude: 40.215,
    longitude: -82.88,
  };

  it('matches a DSP at the searched address at 0 mi even when the DSP geocode fails (#1145)', async () => {
    const profileQb = emptyQb();
    profileQb.getMany.mockResolvedValue([dorisProfile()]);
    careProfileRepository.createQueryBuilder.mockReturnValue(profileQb);
    addressAutocompleteService.geocode.mockRejectedValue(
      new Error('Could not locate that address on the map'),
    );

    const response = await service.search(orgId, dorisSearch);

    expect(response.results.map((r) => r.id)).toEqual(['dsp-doris']);
    expect(response.results[0].distanceMiles).toBe(0);
  });

  it('matches at 0 mi even when the DSP geocode lands on a different point (#1145)', async () => {
    const profileQb = emptyQb();
    profileQb.getMany.mockResolvedValue([dorisProfile()]);
    careProfileRepository.createQueryBuilder.mockReturnValue(profileQb);
    addressAutocompleteService.geocode.mockResolvedValue({
      address: 'Galena, OH',
      latitude: 41.5,
      longitude: -81.0,
      state: 'Ohio',
      county: 'Delaware County',
    });

    const response = await service.search(orgId, dorisSearch);

    expect(response.results.map((r) => r.id)).toEqual(['dsp-doris']);
    expect(response.results[0].distanceMiles).toBe(0);
  });

  it('matches a legacy DSP with no State & County Selections using state/county columns', async () => {
    const profileQb = emptyQb();
    profileQb.getMany.mockResolvedValue([
      dorisProfile({ stateCounties: null }),
    ]);
    careProfileRepository.createQueryBuilder.mockReturnValue(profileQb);

    const response = await service.search(orgId, dorisSearch);

    expect(response.results.map((r) => r.id)).toEqual(['dsp-doris']);
  });

  it('keeps the miles limiter: excludes a DSP geocoded outside the range', async () => {
    const profileQb = emptyQb();
    profileQb.getMany.mockResolvedValue([
      dorisProfile({ address: '999 Far Away Rd', city: 'Columbus' }),
    ]);
    careProfileRepository.createQueryBuilder.mockReturnValue(profileQb);
    addressAutocompleteService.geocode.mockResolvedValue({
      address: '999 Far Away Rd, Columbus, OH',
      latitude: 39.96,
      longitude: -83.0,
      state: 'Ohio',
      county: 'Franklin County',
    });

    const response = await service.search(orgId, dorisSearch);

    expect(addressAutocompleteService.geocode).toHaveBeenCalledWith(
      '999 Far Away Rd, Columbus, Ohio, 43021',
    );
    expect(response.results).toEqual([]);
  });
});
