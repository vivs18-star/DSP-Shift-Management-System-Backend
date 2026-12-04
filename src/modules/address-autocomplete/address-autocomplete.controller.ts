import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { AddressAutocompleteService } from './address-autocomplete.service';
import { AddressDetailsQueryDto } from './dto/address-details-query.dto';
import { AddressGeocodeZipQueryDto } from './dto/address-geocode-zip-query.dto';
import { AddressGeocodeQueryDto } from './dto/address-map-query.dto';
import { AddressSuggestionsQueryDto } from './dto/address-suggestions-query.dto';

@ApiTags('Address autocomplete')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('address-autocomplete')
export class AddressAutocompleteController {
  constructor(private readonly service: AddressAutocompleteService) {}

  @Get()
  @ApiOperation({ summary: 'Suggest US mailing addresses for clock-in' })
  suggest(@Query() query: AddressSuggestionsQueryDto) {
    return this.service.suggest(query.input);
  }

  @Get('details')
  @ApiOperation({
    summary:
      'Resolve a suggestion into street, city, state, ZIP and coordinates',
  })
  details(@Query() query: AddressDetailsQueryDto) {
    return this.service.details(query.placeId);
  }

  @Get('geocode')
  @ApiOperation({
    summary: 'Geocode a custom address with Nominatim (same as geofencing)',
  })
  geocode(@Query() query: AddressGeocodeQueryDto) {
    return this.service.geocode(query.address);
  }

  @Get('geocode-zip')
  @ApiOperation({
    summary:
      'Resolve a US ZIP code into city, state, county and coordinates (Google Geocoding)',
  })
  geocodeByZip(@Query() query: AddressGeocodeZipQueryDto) {
    return this.service.geocodeByZip(query.zipCode);
  }
}
