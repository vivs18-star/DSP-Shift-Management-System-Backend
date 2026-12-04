import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AddressAutocompleteService } from '@modules/address-autocomplete/address-autocomplete.service';
import {
  haversineDistanceKm,
  isPlausibleGpsCoordinate,
} from '@common/utils/geofence-net.util';
import { Roles, UserStatus } from '@common/constants';
import { Patient } from '@modules/patient/entities/patient.entity';
import { User } from '@modules/user/entities/user.entity';
import { DspCareProfile } from '@modules/care-availability/entities/dsp-care-profile.entity';
import {
  DspApplication,
  DspApplicationStatus,
} from '@modules/dsp-application/entities/dsp-application.entity';
import {
  addressesLikelySame,
  distanceWithinRange,
  dspServiceAreaSelections,
  milesFromKm,
  normalizeAddressForComparison,
  serviceAreaMatches,
} from './dsp-match.distance';
import {
  DspMatchMode,
  DspMatchResultItem,
  DspMatchSearchResponse,
  SearchDspMatchDto,
} from './dto/search-dsp-match.dto';
import { DspMatchOfferService } from './dsp-match-offer.service';

type DistanceSelection = {
  label: string;
  category: string;
};

@Injectable()
export class DspMatchService {
  private readonly logger = new Logger(DspMatchService.name);

  constructor(
    @InjectRepository(Patient)
    private readonly patientRepository: Repository<Patient>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(DspCareProfile)
    private readonly careProfileRepository: Repository<DspCareProfile>,
    @InjectRepository(DspApplication)
    private readonly applicationRepository: Repository<DspApplication>,
    private readonly addressAutocompleteService: AddressAutocompleteService,
    private readonly dspMatchOfferService: DspMatchOfferService,
  ) {}

  async search(
    orgId: string,
    dto: SearchDspMatchDto,
  ): Promise<DspMatchSearchResponse> {
    if (!orgId) {
      throw new BadRequestException('Organization is required');
    }

    const resolved = await this.resolveSearchLocation(orgId, dto);
    const distanceCategory =
      dto.mode === DspMatchMode.EMERGENCY
        ? 'CARE_EMERGENCY_DISTANCE'
        : 'CARE_MILES';

    const location = {
      address: resolved.address,
      state: resolved.state,
      county: resolved.county,
      latitude: resolved.latitude,
      longitude: resolved.longitude,
    };

    const [dspMatch, potentialResults] = await Promise.all([
      this.matchCurrentDsps(orgId, dto.mode, distanceCategory, location),
      this.matchPotentialDsps(orgId, dto.mode, distanceCategory, location),
    ]);

    if (
      dto.mode === DspMatchMode.NORMAL &&
      dspMatch.missedAcceptingIds.length
    ) {
      void this.dspMatchOfferService.recordMissedMatches({
        orgId,
        searchKey: this.dspMatchOfferService.buildSearchKey({
          orgId,
          mode: dto.mode,
          latitude: location.latitude,
          longitude: location.longitude,
          state: location.state,
          county: location.county,
        }),
        dspUserIds: dspMatch.missedAcceptingIds,
      });
    }

    const results = [...dspMatch.results, ...potentialResults].sort((a, b) => {
      const aDist = a.distanceMiles ?? Number.POSITIVE_INFINITY;
      const bDist = b.distanceMiles ?? Number.POSITIVE_INFINITY;
      if (aDist !== bDist) return aDist - bDist;
      return `${a.lastName}${a.firstName}`.localeCompare(
        `${b.lastName}${b.firstName}`,
      );
    });

    return {
      mode: dto.mode,
      address: resolved.address,
      county: resolved.county,
      state: resolved.state,
      latitude: resolved.latitude,
      longitude: resolved.longitude,
      clientId: resolved.clientId,
      results,
    };
  }

  private async resolveSearchLocation(
    orgId: string,
    dto: SearchDspMatchDto,
  ): Promise<{
    address: string;
    county: string | null;
    state: string | null;
    latitude: number;
    longitude: number;
    clientId: string | null;
  }> {
    let address = dto.address.trim();
    let county = dto.county?.trim() || null;
    let state = dto.state?.trim() || null;
    let latitude = dto.latitude;
    let longitude = dto.longitude;
    let clientId: string | null = null;

    if (dto.clientId) {
      const patient = await this.patientRepository.findOne({
        where: { id: dto.clientId, orgId },
        select: [
          'id',
          'address',
          'county',
          'patientLatitude',
          'patientLongitude',
        ],
      });
      if (!patient) {
        throw new NotFoundException('Client not found');
      }
      clientId = patient.id;
      if (!address && patient.address) {
        address = patient.address;
      }
      if (!county && patient.county) {
        county = patient.county;
      }
      const pLat = Number(patient.patientLatitude);
      const pLng = Number(patient.patientLongitude);
      if (
        (latitude == null || longitude == null) &&
        isPlausibleGpsCoordinate(pLat, pLng)
      ) {
        latitude = pLat;
        longitude = pLng;
      }
    }

    if (!address) {
      throw new BadRequestException('Address is required');
    }

    if (
      latitude == null ||
      longitude == null ||
      !isPlausibleGpsCoordinate(latitude, longitude)
    ) {
      const storedLocation = await this.findStoredClientLocation(
        orgId,
        address,
        county,
      );
      if (storedLocation) {
        latitude = storedLocation.latitude;
        longitude = storedLocation.longitude;
        county = county || storedLocation.county;
      } else {
        const geocoded = await this.addressAutocompleteService.geocode(address);
        latitude = geocoded.latitude;
        longitude = geocoded.longitude;
        if (!address.trim()) {
          address = geocoded.address;
        }
        if (!state && geocoded.state) {
          state = geocoded.state;
        }
        if (!county && geocoded.county) {
          county = geocoded.county;
        }
      }
    }

    // Client records have no state column; selecting a client often arrives with
    // known lat/lng and an empty state. Geocode for state/county so service-area
    // matching still runs, without replacing already-known coordinates.
    if (!state) {
      try {
        const geocoded = await this.addressAutocompleteService.geocode(address);
        if (!state && geocoded.state) {
          state = geocoded.state;
        }
        if (!county && geocoded.county) {
          county = geocoded.county;
        }
        if (
          (latitude == null ||
            longitude == null ||
            !isPlausibleGpsCoordinate(latitude, longitude)) &&
          isPlausibleGpsCoordinate(geocoded.latitude, geocoded.longitude)
        ) {
          latitude = geocoded.latitude;
          longitude = geocoded.longitude;
        }
      } catch {
        // Keep search with whatever location we already resolved.
      }
    }

    return {
      address,
      county,
      state,
      latitude,
      longitude,
      clientId,
    };
  }

  private async findStoredClientLocation(
    orgId: string,
    address: string,
    county: string | null,
  ): Promise<{
    latitude: number;
    longitude: number;
    county: string | null;
  } | null> {
    const query = this.patientRepository
      .createQueryBuilder('patient')
      .select([
        'patient.id',
        'patient.county',
        'patient.patientLatitude',
        'patient.patientLongitude',
      ])
      .where('patient.orgId = :orgId', { orgId })
      .andWhere('patient.deletedAt IS NULL')
      .andWhere('lower(trim(patient.address)) = lower(trim(:address))', {
        address,
      });

    if (county?.trim()) {
      query.andWhere(
        `regexp_replace(lower(trim(patient.county)), '\\s+county$', '') = regexp_replace(lower(trim(:county)), '\\s+county$', '')`,
        { county },
      );
    }

    const patient = await query.getOne();
    if (!patient) return null;

    const latitude = Number(patient.patientLatitude);
    const longitude = Number(patient.patientLongitude);
    if (!isPlausibleGpsCoordinate(latitude, longitude)) return null;

    return {
      latitude,
      longitude,
      county: patient.county ?? null,
    };
  }

  private async matchCurrentDsps(
    orgId: string,
    mode: DspMatchMode,
    distanceCategory: string,
    location: {
      address: string;
      state: string | null;
      county: string | null;
      latitude: number;
      longitude: number;
    },
  ): Promise<{
    results: DspMatchResultItem[];
    missedAcceptingIds: string[];
  }> {
    const qb = this.careProfileRepository
      .createQueryBuilder('profile')
      .innerJoinAndSelect('profile.user', 'user')
      .innerJoinAndSelect('user.role', 'role')
      .innerJoin('user.userOrgs', 'orgUser', 'orgUser.orgId = :orgId', {
        orgId,
      })
      .leftJoinAndSelect('profile.selections', 'selection')
      .leftJoinAndSelect('selection.systemConfig', 'config')
      .where('profile.orgId = :orgId', { orgId })
      .andWhere('role.slug = :dspSlug', { dspSlug: Roles.DSP })
      .andWhere('user.status = :active', { active: UserStatus.ACTIVE })
      .andWhere('user.deletedAt IS NULL');

    if (mode === DspMatchMode.EMERGENCY) {
      qb.andWhere('profile.emergencyShiftCoverage = true');
    }

    const profiles = await qb.getMany();
    const geocodeCache = new Map<string, { lat: number; lng: number } | null>();
    const results: DspMatchResultItem[] = [];
    const missedAcceptingIds: string[] = [];

    for (const profile of profiles) {
      const user = profile.user;
      if (!user) continue;

      if (
        !serviceAreaMatches(
          { state: location.state, county: location.county },
          dspServiceAreaSelections({
            state: user.state,
            county: user.county,
            stateCounties: user.stateCounties,
          }),
        )
      ) {
        continue;
      }

      const distanceSelection = this.pickDistanceSelection(
        profile.selections?.map((row) => ({
          label: row.systemConfig?.label ?? '',
          category: row.systemConfig?.category ?? '',
        })) ?? [],
        distanceCategory,
      );
      if (!distanceSelection) continue;

      const coords = await this.geocodePersonAddress(
        {
          address: user.address,
          city: user.city,
          state: user.state,
          zip: user.zipCode,
        },
        geocodeCache,
        location,
        `DSP ${user.id}`,
      );
      if (!coords) continue;

      const distanceMiles = milesFromKm(
        haversineDistanceKm(
          location.latitude,
          location.longitude,
          coords.lat,
          coords.lng,
        ),
      );
      if (!distanceWithinRange(distanceMiles, distanceSelection.label)) {
        continue;
      }

      if (mode === DspMatchMode.NORMAL && !profile.acceptingNewClients) {
        missedAcceptingIds.push(user.id);
        continue;
      }

      const matchedCriteria = [
        ...(location.state || location.county ? ['serviceArea'] : []),
        'distance',
      ];
      if (mode === DspMatchMode.NORMAL) {
        matchedCriteria.unshift('acceptingNewClients');
      } else {
        matchedCriteria.unshift('emergencyShiftCoverage', 'emergencyDistance');
      }

      results.push({
        sourceType: 'DSP',
        id: user.id,
        firstName: user.firstName,
        lastName: user.lastName,
        phone: user.phone ?? null,
        email: user.email ?? null,
        county: user.county ?? null,
        state: user.state ?? null,
        distanceMiles: Number(distanceMiles.toFixed(1)),
        distanceLabel: distanceSelection.label,
        acceptingNewClients: profile.acceptingNewClients,
        emergencyShiftCoverage: profile.emergencyShiftCoverage,
        matchedCriteria,
      });
    }

    return { results, missedAcceptingIds };
  }

  private async matchPotentialDsps(
    orgId: string,
    mode: DspMatchMode,
    distanceCategory: string,
    location: {
      address: string;
      state: string | null;
      county: string | null;
      latitude: number;
      longitude: number;
    },
  ): Promise<DspMatchResultItem[]> {
    const qb = this.applicationRepository
      .createQueryBuilder('app')
      .leftJoinAndSelect('app.selections', 'selection')
      .leftJoinAndSelect('selection.systemConfig', 'config')
      .where('app.orgId = :orgId', { orgId })
      .andWhere('app.status = :status', { status: DspApplicationStatus.NEW });

    if (mode === DspMatchMode.EMERGENCY) {
      qb.andWhere('app.emergencyShiftCoverage = true');
    }

    const applications = await qb.getMany();
    const geocodeCache = new Map<string, { lat: number; lng: number } | null>();
    const results: DspMatchResultItem[] = [];

    for (const app of applications) {
      if (
        !serviceAreaMatches(
          { state: location.state, county: location.county },
          [
            {
              state: app.state,
              counties: app.county ? [app.county] : [],
            },
          ],
        )
      ) {
        continue;
      }

      const distanceSelection = this.pickDistanceSelection(
        app.selections?.map((row) => ({
          label: row.systemConfig?.label ?? '',
          category: row.systemConfig?.category ?? '',
        })) ?? [],
        distanceCategory,
      );
      if (!distanceSelection) continue;

      const coords = await this.geocodePersonAddress(
        {
          address: app.addressLine1,
          city: app.city,
          state: app.state,
          zip: app.zip,
        },
        geocodeCache,
        location,
        `application ${app.id}`,
      );
      if (!coords) continue;

      const distanceMiles = milesFromKm(
        haversineDistanceKm(
          location.latitude,
          location.longitude,
          coords.lat,
          coords.lng,
        ),
      );
      if (!distanceWithinRange(distanceMiles, distanceSelection.label)) {
        continue;
      }

      const matchedCriteria = [
        ...(location.state || location.county ? ['serviceArea'] : []),
        'distance',
        'potential',
      ];
      if (mode === DspMatchMode.EMERGENCY) {
        matchedCriteria.unshift('emergencyShiftCoverage', 'emergencyDistance');
      }

      results.push({
        sourceType: 'POTENTIAL_DSP',
        id: app.id,
        firstName: app.firstName,
        lastName: app.lastName,
        phone: app.phone ?? null,
        email: app.email ?? null,
        county: app.county ?? null,
        state: app.state ?? null,
        distanceMiles: Number(distanceMiles.toFixed(1)),
        distanceLabel: distanceSelection.label,
        acceptingNewClients: null,
        emergencyShiftCoverage: app.emergencyShiftCoverage,
        matchedCriteria,
      });
    }

    return results;
  }

  private pickDistanceSelection(
    selections: DistanceSelection[],
    category: string,
  ): DistanceSelection | null {
    const match = selections.find(
      (row) => row.category === category && row.label.trim().length > 0,
    );
    return match ?? null;
  }

  private async geocodePersonAddress(
    parts: {
      address?: string | null;
      city?: string | null;
      state?: string | null;
      zip?: string | null;
    },
    cache: Map<string, { lat: number; lng: number } | null>,
    search?: { address: string; latitude: number; longitude: number },
    label = 'candidate',
  ): Promise<{ lat: number; lng: number } | null> {
    const composed = composePersonAddress(parts);
    if (!composed) {
      this.logger.warn(
        `DSP Match: ${label} has no home address; excluded from distance match`,
      );
      return null;
    }

    // Same address as the search -> 0 miles, regardless of how a second
    // geocoder lookup of differently spelled text would resolve.
    if (
      search &&
      isPlausibleGpsCoordinate(search.latitude, search.longitude) &&
      (addressesLikelySame(search.address, composed) ||
        addressesLikelySame(search.address, parts.address))
    ) {
      return { lat: search.latitude, lng: search.longitude };
    }

    if (cache.has(composed)) {
      return cache.get(composed) ?? null;
    }

    const candidates = [composed];
    const street = parts.address?.trim();
    if (street && street !== composed) candidates.push(street);

    for (const query of candidates) {
      try {
        const geocoded = await this.addressAutocompleteService.geocode(query);
        if (isPlausibleGpsCoordinate(geocoded.latitude, geocoded.longitude)) {
          const coords = { lat: geocoded.latitude, lng: geocoded.longitude };
          cache.set(composed, coords);
          return coords;
        }
      } catch {
        // Try the next candidate query.
      }
    }

    this.logger.warn(
      `DSP Match: could not geocode home address for ${label}; excluded from distance match`,
    );
    cache.set(composed, null);
    return null;
  }
}

/**
 * Join street/city/state/ZIP into one geocoder query, skipping parts the
 * street line already contains (autocomplete often stores the full
 * formatted address in the street field).
 */
export function composePersonAddress(parts: {
  address?: string | null;
  city?: string | null;
  state?: string | null;
  zip?: string | null;
}): string {
  const street = parts.address?.trim() ?? '';
  const commaIndex = street.indexOf(',');
  const streetTailNorm =
    commaIndex >= 0
      ? normalizeAddressForComparison(street.slice(commaIndex + 1))
      : '';
  const extras = [parts.city, parts.state, parts.zip]
    .map((part) => part?.trim())
    .filter((part): part is string => Boolean(part))
    .filter((part) => {
      if (!streetTailNorm) return true;
      const partNorm = normalizeAddressForComparison(part);
      if (!partNorm) return false;
      return !` ${streetTailNorm} `.includes(` ${partNorm} `);
    });
  return [street, ...extras].filter(Boolean).join(', ');
}
