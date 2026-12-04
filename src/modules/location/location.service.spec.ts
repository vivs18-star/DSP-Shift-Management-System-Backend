import { NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { LocationService } from './location.service';
import { Country } from './entities/country.entity';
import { State } from './entities/state.entity';
import { County } from './entities/county.entity';
import { City } from './entities/city.entity';

describe('LocationService', () => {
  let service: LocationService;

  const countryRepo = { find: jest.fn(), findOne: jest.fn() };
  const stateRepo = {
    find: jest.fn(),
    findOne: jest.fn(),
    createQueryBuilder: jest.fn(),
  };
  const countyRepo = { find: jest.fn(), createQueryBuilder: jest.fn() };
  const cityRepo = {
    find: jest.fn(),
    createQueryBuilder: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        LocationService,
        { provide: getRepositoryToken(Country), useValue: countryRepo },
        { provide: getRepositoryToken(State), useValue: stateRepo },
        { provide: getRepositoryToken(County), useValue: countyRepo },
        { provide: getRepositoryToken(City), useValue: cityRepo },
      ],
    }).compile();

    service = moduleRef.get(LocationService);
  });

  it('lists countries', async () => {
    countryRepo.find.mockResolvedValue([
      {
        id: 'c15010e4-d512-4b08-98b7-712aa747a001',
        name: 'United States',
        code: 'US',
      },
    ]);
    const result = await service.listCountries();
    expect(result.data).toHaveLength(1);
  });

  it('throws when state is missing for counties', async () => {
    stateRepo.findOne.mockResolvedValue(null);
    await expect(
      service.listCounties('00000000-0000-4000-8000-000000000099'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('lists counties alphabetically by state code', async () => {
    const stateId = '00000000-0000-4000-8000-000000000041';
    stateRepo.findOne.mockResolvedValue({ id: stateId });
    countyRepo.find.mockResolvedValue([
      { id: 'a', name: 'Baker', stateId },
      { id: 'b', name: 'Benton', stateId },
    ]);

    const result = await service.listCounties(undefined, 'or');

    expect(stateRepo.findOne).toHaveBeenCalledWith({
      where: { code: 'OR' },
      select: ['id'],
    });
    expect(countyRepo.find).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { stateId },
        order: { name: 'ASC' },
      }),
    );
    expect(result.data).toHaveLength(2);
  });

  it('throws when neither state id nor code is given', async () => {
    await expect(service.listCounties()).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(stateRepo.findOne).not.toHaveBeenCalled();
  });
});
