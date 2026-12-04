import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { successResponse } from '@common/utils';
import { Country } from './entities/country.entity';
import { State } from './entities/state.entity';
import { County } from './entities/county.entity';
import { City } from './entities/city.entity';
import {
  CityListQueryDto,
  resolveCityListLimit,
  resolveCityListOffset,
} from './dto/location-query.dto';

export type LocationOption = {
  id: string;
  name: string;
  code?: string;
};

@Injectable()
export class LocationService {
  constructor(
    @InjectRepository(Country)
    private readonly countryRepo: Repository<Country>,
    @InjectRepository(State)
    private readonly stateRepo: Repository<State>,
    @InjectRepository(County)
    private readonly countyRepo: Repository<County>,
    @InjectRepository(City)
    private readonly cityRepo: Repository<City>,
  ) {}

  async listCountries() {
    const rows = await this.countryRepo.find({
      order: { name: 'ASC' },
      select: ['id', 'name', 'code'],
    });
    return successResponse(rows, 'Countries fetched');
  }

  async listStates(countryId: string) {
    const country = await this.countryRepo.findOne({
      where: { id: countryId },
      select: ['id'],
    });
    if (!country) {
      throw new NotFoundException('Country not found');
    }

    const rows = await this.stateRepo.find({
      where: { countryId },
      order: { name: 'ASC' },
      select: ['id', 'name', 'code', 'countryId'],
    });
    return successResponse(rows, 'States fetched');
  }

  async listCounties(stateId?: string, stateCode?: string) {
    const code = stateCode?.trim().toUpperCase();
    const state = stateId
      ? await this.stateRepo.findOne({
          where: { id: stateId },
          select: ['id'],
        })
      : code
        ? await this.stateRepo.findOne({
            where: { code },
            select: ['id'],
          })
        : null;
    if (!state) {
      throw new NotFoundException('State not found');
    }

    const rows = await this.countyRepo.find({
      where: { stateId: state.id },
      order: { name: 'ASC' },
      select: ['id', 'name', 'stateId'],
    });
    return successResponse(rows, 'Counties fetched');
  }

  async listCities(query: CityListQueryDto) {
    const state = await this.stateRepo.findOne({
      where: { id: query.stateId },
      select: ['id'],
    });
    if (!state) {
      throw new NotFoundException('State not found');
    }

    const limit = resolveCityListLimit(query.limit);
    const offset = resolveCityListOffset(query.offset);
    const search = query.search?.trim() ?? '';
    const includeNames = (query.includeNames ?? '')
      .split(',')
      .map((name) => name.trim())
      .filter(Boolean);

    const included =
      includeNames.length > 0
        ? await this.cityRepo.find({
            where: {
              stateId: query.stateId,
              name: In(includeNames),
            },
            select: ['id', 'name', 'stateId'],
          })
        : [];

    const qb = this.cityRepo
      .createQueryBuilder('city')
      .select(['city.id', 'city.name', 'city.stateId'])
      .where('city.state_id = :stateId', { stateId: query.stateId });

    if (search.length > 0) {
      qb.andWhere('LOWER(city.name) LIKE LOWER(:search)', {
        search: `%${search}%`,
      });
    }

    qb.orderBy('city.name', 'ASC').take(limit).skip(offset);

    const [pageItems, total] = await qb.getManyAndCount();

    const merged = new Map<string, City>();
    for (const row of [...included, ...pageItems]) {
      merged.set(row.id, row);
    }

    return successResponse(
      {
        items: [...merged.values()].sort((a, b) =>
          a.name.localeCompare(b.name),
        ),
        total,
        limit,
        offset,
      },
      'Cities fetched',
    );
  }

  async inferStateFromLocationNames(counties: string[], cities: string[]) {
    const normalizedCounties = counties
      .map((value) => value.trim())
      .filter(Boolean);
    const normalizedCities = cities
      .map((value) => value.trim())
      .filter(Boolean);

    if (normalizedCounties.length === 0 && normalizedCities.length === 0) {
      return successResponse(null, 'No location names provided');
    }

    if (normalizedCounties.length > 0) {
      const countyMatch = await this.stateRepo
        .createQueryBuilder('state')
        .innerJoin(County, 'county', 'county.state_id = state.id')
        .where('LOWER(county.name) IN (:...names)', {
          names: normalizedCounties.map((name) => name.toLowerCase()),
        })
        .orderBy('state.name', 'ASC')
        .select(['state.id', 'state.name', 'state.code', 'state.countryId'])
        .getOne();

      if (countyMatch) {
        return successResponse(countyMatch, 'State inferred from county');
      }
    }

    if (normalizedCities.length > 0) {
      const cityMatch = await this.stateRepo
        .createQueryBuilder('state')
        .innerJoin(City, 'city', 'city.state_id = state.id')
        .where('LOWER(city.name) IN (:...names)', {
          names: normalizedCities.map((name) => name.toLowerCase()),
        })
        .orderBy('state.name', 'ASC')
        .select(['state.id', 'state.name', 'state.code', 'state.countryId'])
        .getOne();

      if (cityMatch) {
        return successResponse(cityMatch, 'State inferred from city');
      }
    }

    return successResponse(null, 'State could not be inferred');
  }
}
