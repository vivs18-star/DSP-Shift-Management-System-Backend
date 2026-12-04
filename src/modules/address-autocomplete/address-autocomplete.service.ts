import {
  BadGatewayException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

type GoogleAutocompleteResponse = {
  suggestions?: Array<{
    placePrediction?: {
      placeId?: string;
      text?: {
        text?: string;
      };
      structuredFormat?: {
        mainText?: { text?: string };
        secondaryText?: { text?: string };
      };
    };
  }>;
};

type GoogleAddressComponent = {
  longText?: string;
  shortText?: string;
  types?: string[];
};

type GooglePlaceDetailsResponse = {
  formattedAddress?: string;
  addressComponents?: GoogleAddressComponent[];
  location?: {
    latitude?: number;
    longitude?: number;
  };
};

type GoogleGeocodeAddressComponent = {
  long_name?: string;
  short_name?: string;
  types?: string[];
};

type GoogleGeocodeResponse = {
  status?: string;
  results?: Array<{
    formatted_address?: string;
    address_components?: GoogleGeocodeAddressComponent[];
    geometry?: { location?: { lat?: number; lng?: number } };
  }>;
};

export type AddressSuggestion = {
  id: string;
  address: string;
  /** Street line, shown as the emphasized row in the picker. */
  primary: string;
  /** City / state / ZIP remainder, shown beneath the street line. */
  secondary: string;
};

/** Structured parts for forms that keep street, city, state and ZIP separate. */
export type AddressDetails = {
  address: string;
  street: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  /** US county when Google returns administrative_area_level_2. */
  county?: string;
  latitude?: number;
  longitude?: number;
};

export type GeocodedAddress = {
  address: string;
  latitude: number;
  longitude: number;
  state?: string;
  county?: string;
};

const REQUEST_TIMEOUT_MS = 5000;

/** Google returns city under whichever of these the locale happens to use. */
const CITY_TYPES = [
  'locality',
  'postal_town',
  'sublocality_level_1',
  'sublocality',
  'administrative_area_level_3',
];

@Injectable()
export class AddressAutocompleteService {
  private readonly logger = new Logger(AddressAutocompleteService.name);

  constructor(private readonly configService: ConfigService) {}

  private requireApiKey(): string {
    const apiKey =
      this.configService.get<string>('googlePlaces.apiKey')?.trim() ?? '';
    if (!apiKey) {
      throw new ServiceUnavailableException(
        'Address suggestions are not configured',
      );
    }
    return apiKey;
  }

  private async request<T>(
    url: string,
    init: RequestInit,
    fieldMask: string[],
    label: string,
  ): Promise<T> {
    const apiKey = this.requireApiKey();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const response = await fetch(url, {
        ...init,
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask': fieldMask.join(','),
          ...(init.headers as Record<string, string> | undefined),
        },
        signal: controller.signal,
      });

      if (!response.ok) {
        const body = await response.text();
        this.logger.warn(
          `Google Places ${label} failed: ${response.status} ${body}`,
        );
        throw new BadGatewayException('Address suggestions are unavailable');
      }

      return (await response.json()) as T;
    } catch (error) {
      if (error instanceof BadGatewayException) throw error;
      this.logger.warn(
        `Google Places ${label} request error: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      throw new BadGatewayException('Address suggestions are unavailable');
    } finally {
      clearTimeout(timeout);
    }
  }

  async suggest(input: string): Promise<AddressSuggestion[]> {
    const data = await this.request<GoogleAutocompleteResponse>(
      'https://places.googleapis.com/v1/places:autocomplete',
      {
        method: 'POST',
        body: JSON.stringify({
          input: input.trim(),
          includedRegionCodes: ['us'],
          languageCode: 'en',
        }),
      },
      [
        'suggestions.placePrediction.placeId',
        'suggestions.placePrediction.text.text',
        'suggestions.placePrediction.structuredFormat.mainText.text',
        'suggestions.placePrediction.structuredFormat.secondaryText.text',
      ],
      'autocomplete',
    );

    return (data.suggestions ?? [])
      .map((suggestion) => {
        const prediction = suggestion.placePrediction;
        const address = prediction?.text?.text?.trim();
        if (!prediction?.placeId || !address) return null;

        const primary =
          prediction.structuredFormat?.mainText?.text?.trim() || address;
        const secondary =
          prediction.structuredFormat?.secondaryText?.text?.trim() ||
          address.slice(primary.length).replace(/^,\s*/, '');

        return { id: prediction.placeId, address, primary, secondary };
      })
      .filter((value): value is AddressSuggestion => value !== null)
      .slice(0, 5);
  }

  private normalizeUsZipFromGeocodeComponents(
    components: GoogleGeocodeAddressComponent[],
  ): string {
    const postal = components.find((component) =>
      component.types?.includes('postal_code'),
    );
    const raw = postal?.short_name ?? postal?.long_name ?? '';
    return raw.replace(/\D/g, '').slice(0, 5);
  }

  private geocodeResultMatchesZip(
    result: NonNullable<GoogleGeocodeResponse['results']>[number],
    cleanZip: string,
  ): boolean {
    const fromComponents = this.normalizeUsZipFromGeocodeComponents(
      result.address_components ?? [],
    );
    // A formatted address that merely contains the digits is not a ZIP match.
    // "97104 Usage Ln, Irrigon, OR 97844" contains 97104 as a house number.
    return fromComponents === cleanZip;
  }

  private mapGeocodeComponents(
    components: GoogleGeocodeAddressComponent[],
  ): Array<{
    longText?: string;
    shortText?: string;
    types?: string[];
  }> {
    return components.map((component) => ({
      longText: component.long_name,
      shortText: component.short_name,
      types: component.types,
    }));
  }

  private countyFromGeocodeComponents(
    components: GoogleGeocodeAddressComponent[],
  ): string {
    const mapped = this.mapGeocodeComponents(components);
    const match = mapped.find((component) =>
      component.types?.includes('administrative_area_level_2'),
    );
    return match?.longText?.trim() ?? '';
  }

  private pickBestGeocodeZipMatch(
    results: NonNullable<GoogleGeocodeResponse['results']>,
    cleanZip: string,
  ): AddressDetails | null {
    let best: AddressDetails | null = null;
    let countyFromAnyMatch = '';

    for (const result of results) {
      if (!this.geocodeResultMatchesZip(result, cleanZip)) continue;

      const components = result.address_components ?? [];
      const county = this.countyFromGeocodeComponents(components);
      if (county) countyFromAnyMatch = countyFromAnyMatch || county;

      const lat = result.geometry?.location?.lat;
      const lng = result.geometry?.location?.lng;
      const details = this.buildAddressDetailsFromComponents(
        this.mapGeocodeComponents(components),
        result.formatted_address?.trim() ?? cleanZip,
        lat,
        lng,
      );

      if (!details.city.trim() && !details.state.trim()) continue;

      if (!best) {
        best = details;
        continue;
      }

      if (!best.county?.trim() && details.county?.trim()) {
        best = { ...best, county: details.county };
      }

      if (!best.county?.trim() && county) {
        best = { ...best, county };
      }
    }

    if (best && !best.county?.trim() && countyFromAnyMatch) {
      best = { ...best, county: countyFromAnyMatch };
    }

    return best;
  }

  private async fetchLegacyGeocodeJson(
    params: URLSearchParams,
  ): Promise<GoogleGeocodeResponse> {
    const apiKey = this.requireApiKey();
    params.set('key', apiKey);
    const url = `https://maps.googleapis.com/maps/api/geocode/json?${params.toString()}`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) {
        throw new Error(`Google Geocoding failed: ${response.status}`);
      }
      return (await response.json()) as GoogleGeocodeResponse;
    } finally {
      clearTimeout(timeout);
    }
  }

  /** Reverse geocode coordinates to fill county when ZIP geocode omits level_2. */
  private async resolveCountyByCoordinates(
    latitude: number,
    longitude: number,
  ): Promise<string> {
    try {
      const data = await this.fetchLegacyGeocodeJson(
        new URLSearchParams({
          latlng: `${latitude},${longitude}`,
          result_type: 'administrative_area_level_2',
        }),
      );
      if (data.status !== 'OK' || !data.results?.length) return '';

      for (const result of data.results) {
        const county = this.countyFromGeocodeComponents(
          result.address_components ?? [],
        );
        if (county) return county;
      }
      return '';
    } catch (error) {
      this.logger.warn(
        `Reverse geocode for county failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return '';
    }
  }

  private async enrichZipDetailsWithCounty(
    details: AddressDetails,
    cleanZip: string,
  ): Promise<AddressDetails> {
    if (details.county?.trim()) return details;

    let enriched = { ...details };

    if (
      !enriched.county?.trim() &&
      Number.isFinite(enriched.latitude) &&
      Number.isFinite(enriched.longitude)
    ) {
      const county = await this.resolveCountyByCoordinates(
        enriched.latitude as number,
        enriched.longitude as number,
      );
      if (county) enriched = { ...enriched, county };
    }

    if (!enriched.county?.trim()) {
      const viaPlaces = await this.geocodeByZipViaPlaces(cleanZip, {
        countyOnly: true,
      });
      if (viaPlaces?.county?.trim()) {
        enriched = { ...enriched, county: viaPlaces.county.trim() };
      }
    }

    return enriched;
  }

  private buildAddressDetailsFromComponents(
    components: Array<{
      longText?: string;
      shortText?: string;
      types?: string[];
    }>,
    formattedAddress: string,
    latitude?: number,
    longitude?: number,
  ): AddressDetails {
    const pick = (types: string[], useShortText = false): string => {
      const match = components.find((component) =>
        component.types?.some((type) => types.includes(type)),
      );
      const value = useShortText ? match?.shortText : match?.longText;
      return value?.trim() ?? '';
    };

    const streetNumber = pick(['street_number']);
    const route = pick(['route']);
    const street = [streetNumber, route].filter(Boolean).join(' ');
    const address = formattedAddress.trim();
    const county = pick(['administrative_area_level_2']);

    return {
      address,
      street: street || address.split(',')[0]?.trim() || address,
      city: pick(CITY_TYPES),
      state: pick(['administrative_area_level_1']),
      postalCode: pick(['postal_code']),
      country: pick(['country'], true),
      ...(county ? { county } : {}),
      ...(Number.isFinite(latitude) && Number.isFinite(longitude)
        ? { latitude, longitude }
        : {}),
    };
  }

  async details(placeId: string): Promise<AddressDetails> {
    const data = await this.request<GooglePlaceDetailsResponse>(
      `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`,
      { method: 'GET' },
      ['formattedAddress', 'addressComponents', 'location'],
      'place details',
    );

    const latitude = Number(data.location?.latitude);
    const longitude = Number(data.location?.longitude);

    return this.buildAddressDetailsFromComponents(
      data.addressComponents ?? [],
      data.formattedAddress?.trim() ?? '',
      latitude,
      longitude,
    );
  }

  /**
   * Resolves a US ZIP into structured address fields using Google Geocoding API.
   * Returns null when the ZIP cannot be resolved (invalid or ambiguous).
   */
  async geocodeByZip(zipCode: string): Promise<AddressDetails | null> {
    const clean = zipCode.replace(/\D/g, '').slice(0, 5);
    if (clean.length !== 5) return null;

    try {
      const data = await this.fetchLegacyGeocodeJson(
        new URLSearchParams({
          components: `postal_code:${clean}|country:US`,
        }),
      );

      if (
        data.status === 'ZERO_RESULTS' ||
        data.status !== 'OK' ||
        !data.results?.length
      ) {
        this.logger.warn(
          `Google Geocoding ZIP lookup status: ${data.status ?? 'unknown'}`,
        );
        return this.geocodeByZipViaPlaces(clean);
      }

      const best = this.pickBestGeocodeZipMatch(data.results, clean);

      if (!best?.city?.trim() || !best?.state?.trim()) {
        return this.geocodeByZipViaPlaces(clean);
      }

      return this.enrichZipDetailsWithCounty(best, clean);
    } catch (error) {
      this.logger.warn(
        `Google Geocoding ZIP request error: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return this.geocodeByZipViaPlaces(clean);
    }
  }

  /** Fallback when legacy Geocoding API is unavailable; uses Places (New). */
  private async geocodeByZipViaPlaces(
    zipCode: string,
    options: { countyOnly?: boolean } = {},
  ): Promise<AddressDetails | null> {
    try {
      // Try multiple search strategies for better coverage
      const searchQueries = [
        `${zipCode}, USA`,
        `${zipCode}, United States`,
        zipCode,
      ];

      let bestMatch: AddressDetails | null = null;

      for (const query of searchQueries) {
        try {
          const suggestions = await this.suggest(query);
          if (!suggestions.length) continue;

          for (const suggestion of suggestions) {
            try {
              const details = await this.details(suggestion.id);
              const resolvedZip = (details.postalCode ?? '')
                .replace(/\D/g, '')
                .slice(0, 5);
              if (resolvedZip !== zipCode) continue;

              if (options.countyOnly) {
                if (details.county?.trim()) {
                  return { ...details, county: details.county.trim() };
                }
                continue;
              }

              if (!bestMatch) {
                bestMatch = details;
                if (bestMatch.county?.trim()) return bestMatch;
                continue;
              }

              if (!bestMatch.county?.trim() && details.county?.trim()) {
                bestMatch = { ...bestMatch, county: details.county.trim() };
                return bestMatch;
              }
            } catch {
              // Continue to next suggestion
            }
          }
        } catch {
          // Continue to next search query
        }
      }

      return options.countyOnly ? null : bestMatch;
    } catch (error) {
      this.logger.warn(
        `geocodeByZipViaPlaces failed for ${zipCode}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return null;
    }
  }

  /**
   * Free-text address → coordinates for DSP Match distance checks.
   * Uses Google Geocoding first, then Google Places suggest+details.
   * (Same Google key stack as address autocomplete — not Nominatim/OSM.)
   */
  async geocode(address: string): Promise<GeocodedAddress> {
    const trimmed = address.trim();
    if (!trimmed) {
      throw new BadGatewayException('Could not locate that address on the map');
    }

    const fromGeocoding = await this.geocodeViaGoogleGeocoding(trimmed);
    if (fromGeocoding) return fromGeocoding;

    const fromPlaces = await this.geocodeViaGooglePlaces(trimmed);
    if (fromPlaces) return fromPlaces;

    throw new BadGatewayException('Could not locate that address on the map');
  }

  private async geocodeViaGoogleGeocoding(
    address: string,
  ): Promise<GeocodedAddress | null> {
    try {
      const data = await this.fetchLegacyGeocodeJson(
        new URLSearchParams({
          address,
          components: 'country:US',
        }),
      );
      if (data.status !== 'OK' || !data.results?.length) {
        this.logger.warn(
          `Google Geocoding address lookup status: ${data.status ?? 'unknown'}`,
        );
        return null;
      }

      const result = data.results[0];
      const latitude = Number(result.geometry?.location?.lat);
      const longitude = Number(result.geometry?.location?.lng);
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
        return null;
      }

      const components = result.address_components ?? [];
      const state =
        components
          .find((c) => c.types?.includes('administrative_area_level_1'))
          ?.long_name?.trim() || undefined;
      const county = this.countyFromGeocodeComponents(components) || undefined;

      return {
        address: result.formatted_address?.trim() || address,
        latitude,
        longitude,
        ...(state ? { state } : {}),
        ...(county ? { county } : {}),
      };
    } catch (error) {
      this.logger.warn(
        `Google Geocoding address lookup failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return null;
    }
  }

  private async geocodeViaGooglePlaces(
    address: string,
  ): Promise<GeocodedAddress | null> {
    try {
      const suggestions = await this.suggest(address);
      if (!suggestions.length) return null;

      const details = await this.details(suggestions[0].id);
      const latitude = Number(details.latitude);
      const longitude = Number(details.longitude);
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
        return null;
      }

      return {
        address: details.address?.trim() || address,
        latitude,
        longitude,
        ...(details.state?.trim() ? { state: details.state.trim() } : {}),
        ...(details.county?.trim() ? { county: details.county.trim() } : {}),
      };
    } catch (error) {
      this.logger.warn(
        `Google Places address geocode failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return null;
    }
  }
}
