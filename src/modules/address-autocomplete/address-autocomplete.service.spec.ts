import {
  BadGatewayException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AddressAutocompleteService } from './address-autocomplete.service';

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

function createService(apiKey = ''): AddressAutocompleteService {
  const configService = {
    get: jest.fn((key: string) =>
      key === 'googlePlaces.apiKey' ? apiKey : undefined,
    ),
  } as unknown as ConfigService;
  return new AddressAutocompleteService(configService);
}

describe('AddressAutocompleteService', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('requires a configured Google Places API key', async () => {
    await expect(createService().suggest('123 Main')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });

  it('returns normalized address predictions', async () => {
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({
          suggestions: [
            {
              placePrediction: {
                placeId: 'place-1',
                text: { text: '123 Main St, Columbus, OH 43215, USA' },
                structuredFormat: {
                  mainText: { text: '123 Main St' },
                  secondaryText: { text: 'Columbus, OH 43215, USA' },
                },
              },
            },
            { placePrediction: { placeId: 'missing-address' } },
          ],
        }),
    } as Response);

    await expect(
      createService('test-key').suggest('123 Main'),
    ).resolves.toEqual([
      {
        id: 'place-1',
        address: '123 Main St, Columbus, OH 43215, USA',
        primary: '123 Main St',
        secondary: 'Columbus, OH 43215, USA',
      },
    ]);

    expect(fetchMock).toHaveBeenCalledWith(
      'https://places.googleapis.com/v1/places:autocomplete',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ 'X-Goog-Api-Key': 'test-key' }),
      }),
    );
  });

  it('splits place details into the parts a client form needs', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({
          formattedAddress: '123 Main St, Keller, VA 23401, USA',
          location: { latitude: 37.6193, longitude: -75.7638 },
          addressComponents: [
            { longText: '123', shortText: '123', types: ['street_number'] },
            { longText: 'Main St', shortText: 'Main St', types: ['route'] },
            { longText: 'Keller', shortText: 'Keller', types: ['locality'] },
            {
              longText: 'Virginia',
              shortText: 'VA',
              types: ['administrative_area_level_1'],
            },
            { longText: '23401', shortText: '23401', types: ['postal_code'] },
            { longText: 'United States', shortText: 'US', types: ['country'] },
          ],
        }),
    } as Response);

    await expect(createService('test-key').details('place-1')).resolves.toEqual(
      {
        address: '123 Main St, Keller, VA 23401, USA',
        street: '123 Main St',
        city: 'Keller',
        state: 'Virginia',
        postalCode: '23401',
        country: 'US',
        latitude: 37.6193,
        longitude: -75.7638,
      },
    );
  });

  it('falls back to the first address line when components are missing', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({
          formattedAddress: '123 Main St, Keller, VA 23401, USA',
        }),
    } as Response);

    await expect(createService('test-key').details('place-1')).resolves.toEqual(
      {
        address: '123 Main St, Keller, VA 23401, USA',
        street: '123 Main St',
        city: '',
        state: '',
        postalCode: '',
        country: '',
      },
    );
  });

  it('does not expose provider errors to the client', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: false,
      status: 429,
      text: () => Promise.resolve('quota exceeded'),
    } as Response);

    await expect(
      createService('test-key').suggest('123 Main'),
    ).rejects.toBeInstanceOf(BadGatewayException);
  });

  it('resolves a US ZIP code with Google Geocoding', async () => {
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({
          status: 'OK',
          results: [
            {
              formatted_address: 'St Helens, OR 97051, USA',
              geometry: { location: { lat: 45.85, lng: -122.81 } },
              address_components: [
                {
                  long_name: '97051',
                  short_name: '97051',
                  types: ['postal_code'],
                },
                {
                  long_name: 'St. Helens',
                  short_name: 'St. Helens',
                  types: ['locality', 'political'],
                },
                {
                  long_name: 'Oregon',
                  short_name: 'OR',
                  types: ['administrative_area_level_1', 'political'],
                },
                {
                  long_name: 'Columbia County',
                  short_name: 'Columbia County',
                  types: ['administrative_area_level_2', 'political'],
                },
                {
                  long_name: 'United States',
                  short_name: 'US',
                  types: ['country', 'political'],
                },
              ],
            },
          ],
        }),
    } as Response);

    await expect(
      createService('test-key').geocodeByZip('97051'),
    ).resolves.toEqual({
      address: 'St Helens, OR 97051, USA',
      street: 'St Helens',
      city: 'St. Helens',
      state: 'Oregon',
      postalCode: '97051',
      country: 'US',
      county: 'Columbia County',
      latitude: 45.85,
      longitude: -122.81,
    });

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('maps.googleapis.com/maps/api/geocode/json'),
      expect.any(Object),
    );
  });

  it('does not treat a house number that contains the digits as the ZIP', async () => {
    jest.spyOn(global, 'fetch').mockImplementation((input) => {
      const url = requestUrl(input);
      if (url.includes('maps.googleapis.com/maps/api/geocode/json')) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              status: 'OK',
              results: [
                {
                  formatted_address: '97104 Usage Ln, Irrigon, OR 97844, USA',
                  geometry: { location: { lat: 45.9, lng: -119.53 } },
                  address_components: [
                    {
                      long_name: '97104',
                      short_name: '97104',
                      types: ['street_number'],
                    },
                    {
                      long_name: 'Usage Lane',
                      short_name: 'Usage Ln',
                      types: ['route'],
                    },
                    {
                      long_name: 'Irrigon',
                      short_name: 'Irrigon',
                      types: ['locality', 'political'],
                    },
                    {
                      long_name: 'Oregon',
                      short_name: 'OR',
                      types: ['administrative_area_level_1', 'political'],
                    },
                    {
                      long_name: '97844',
                      short_name: '97844',
                      types: ['postal_code'],
                    },
                    {
                      long_name: 'United States',
                      short_name: 'US',
                      types: ['country', 'political'],
                    },
                  ],
                },
              ],
            }),
        } as Response);
      }
      if (url.includes('places:autocomplete')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ suggestions: [] }),
        } as Response);
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });

    await expect(
      createService('test-key').geocodeByZip('97104'),
    ).resolves.toBeNull();
  });

  it('returns null when Google Geocoding has no ZIP match', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ status: 'ZERO_RESULTS', results: [] }),
    } as Response);

    await expect(
      createService('test-key').geocodeByZip('00000'),
    ).resolves.toBeNull();
  });

  it('merges county from another geocode result for the same ZIP', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({
          status: 'OK',
          results: [
            {
              formatted_address: "O'Brien, TX 79539, USA",
              geometry: { location: { lat: 33.37, lng: -99.82 } },
              address_components: [
                {
                  long_name: '79539',
                  short_name: '79539',
                  types: ['postal_code'],
                },
                {
                  long_name: "O'Brien",
                  short_name: "O'Brien",
                  types: ['locality', 'political'],
                },
                {
                  long_name: 'Texas',
                  short_name: 'TX',
                  types: ['administrative_area_level_1', 'political'],
                },
                {
                  long_name: 'United States',
                  short_name: 'US',
                  types: ['country', 'political'],
                },
              ],
            },
            {
              formatted_address: 'Haskell County, TX 79539, USA',
              geometry: { location: { lat: 33.37, lng: -99.82 } },
              address_components: [
                {
                  long_name: '79539',
                  short_name: '79539',
                  types: ['postal_code'],
                },
                {
                  long_name: 'Haskell County',
                  short_name: 'Haskell County',
                  types: ['administrative_area_level_2', 'political'],
                },
                {
                  long_name: 'Texas',
                  short_name: 'TX',
                  types: ['administrative_area_level_1', 'political'],
                },
                {
                  long_name: 'United States',
                  short_name: 'US',
                  types: ['country', 'political'],
                },
              ],
            },
          ],
        }),
    } as Response);

    await expect(
      createService('test-key').geocodeByZip('79539'),
    ).resolves.toEqual(
      expect.objectContaining({
        city: "O'Brien",
        state: 'Texas',
        postalCode: '79539',
        county: 'Haskell County',
      }),
    );
  });

  it('fills county via reverse geocode when ZIP geocode omits level_2', async () => {
    jest.spyOn(global, 'fetch').mockImplementation((input) => {
      const url = requestUrl(input);
      if (url.includes('postal_code%3A79539')) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              status: 'OK',
              results: [
                {
                  formatted_address: "O'Brien, TX 79539, USA",
                  geometry: { location: { lat: 33.373, lng: -99.823 } },
                  address_components: [
                    {
                      long_name: '79539',
                      short_name: '79539',
                      types: ['postal_code'],
                    },
                    {
                      long_name: "O'Brien",
                      short_name: "O'Brien",
                      types: ['locality', 'political'],
                    },
                    {
                      long_name: 'Texas',
                      short_name: 'TX',
                      types: ['administrative_area_level_1', 'political'],
                    },
                    {
                      long_name: 'United States',
                      short_name: 'US',
                      types: ['country', 'political'],
                    },
                  ],
                },
              ],
            }),
        } as Response);
      }
      if (url.includes('latlng=33.373%2C-99.823')) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              status: 'OK',
              results: [
                {
                  address_components: [
                    {
                      long_name: 'Haskell County',
                      short_name: 'Haskell County',
                      types: ['administrative_area_level_2', 'political'],
                    },
                  ],
                },
              ],
            }),
        } as Response);
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });

    await expect(
      createService('test-key').geocodeByZip('79539'),
    ).resolves.toEqual(
      expect.objectContaining({
        city: "O'Brien",
        county: 'Haskell County',
      }),
    );
  });

  it('geocodes a custom address with Google Geocoding API', async () => {
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({
          status: 'OK',
          results: [
            {
              formatted_address: '123 Main St, Columbus, OH 43215, USA',
              geometry: { location: { lat: 39.9612, lng: -82.9988 } },
              address_components: [
                {
                  long_name: 'Ohio',
                  short_name: 'OH',
                  types: ['administrative_area_level_1', 'political'],
                },
                {
                  long_name: 'Franklin County',
                  short_name: 'Franklin County',
                  types: ['administrative_area_level_2', 'political'],
                },
              ],
            },
          ],
        }),
    } as Response);

    await expect(
      createService('test-key').geocode('123 Main St, Columbus, OH'),
    ).resolves.toEqual({
      address: '123 Main St, Columbus, OH 43215, USA',
      latitude: 39.9612,
      longitude: -82.9988,
      state: 'Ohio',
      county: 'Franklin County',
    });

    const firstUrl =
      typeof fetchMock.mock.calls[0]?.[0] === 'string'
        ? fetchMock.mock.calls[0][0]
        : '';
    expect(firstUrl).toContain('maps.googleapis.com/maps/api/geocode/json');
    expect(
      fetchMock.mock.calls.some((call) => {
        const url = typeof call[0] === 'string' ? call[0] : '';
        return url.includes('nominatim.openstreetmap.org');
      }),
    ).toBe(false);
  });

  it('falls back to Google Places when Geocoding returns zero results', async () => {
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockImplementation((input: RequestInfo | URL) => {
        const url =
          typeof input === 'string'
            ? input
            : input instanceof URL
              ? input.href
              : input.url;
        if (url.includes('maps.googleapis.com/maps/api/geocode/json')) {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({ status: 'ZERO_RESULTS', results: [] }),
          } as Response);
        }
        if (url.includes('places:autocomplete')) {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                suggestions: [
                  {
                    placePrediction: {
                      placeId: 'places/abc',
                      text: { text: '123 Test St, Galena, OH 43021, USA' },
                      structuredFormat: {
                        mainText: { text: '123 Test St' },
                        secondaryText: { text: 'Galena, OH 43021, USA' },
                      },
                    },
                  },
                ],
              }),
          } as Response);
        }
        if (url.includes('places.googleapis.com/v1/places/')) {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                formattedAddress: '123 Test St, Galena, OH 43021, USA',
                location: { latitude: 40.215, longitude: -82.88 },
                addressComponents: [
                  {
                    longText: 'Ohio',
                    shortText: 'OH',
                    types: ['administrative_area_level_1'],
                  },
                  {
                    longText: 'Delaware County',
                    shortText: 'Delaware County',
                    types: ['administrative_area_level_2'],
                  },
                ],
              }),
          } as Response);
        }
        return Promise.reject(new Error(`Unexpected fetch: ${url}`));
      });

    await expect(
      createService('test-key').geocode('123 Test Street, Galena, Ohio, 43021'),
    ).resolves.toEqual({
      address: '123 Test St, Galena, OH 43021, USA',
      latitude: 40.215,
      longitude: -82.88,
      state: 'Ohio',
      county: 'Delaware County',
    });

    expect(fetchMock).toHaveBeenCalled();
  });
});
