import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { LocationService } from './location.service';
import {
  CityListQueryDto,
  CountyListQueryDto,
  InferStateQueryDto,
  StateListQueryDto,
} from './dto/location-query.dto';

@ApiTags('Locations')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('locations')
export class LocationController {
  constructor(private readonly locationService: LocationService) {}

  @Get('countries')
  @ApiOperation({ summary: 'List reference countries' })
  listCountries() {
    return this.locationService.listCountries();
  }

  @Get('states')
  @ApiOperation({ summary: 'List states for a country' })
  listStates(@Query() query: StateListQueryDto) {
    return this.locationService.listStates(query.countryId);
  }

  @Get('counties')
  @ApiOperation({ summary: 'List counties for a state' })
  listCounties(@Query() query: CountyListQueryDto) {
    return this.locationService.listCounties(query.stateId, query.stateCode);
  }

  @Get('cities')
  @ApiOperation({ summary: 'Search cities for a state' })
  listCities(@Query() query: CityListQueryDto) {
    return this.locationService.listCities(query);
  }

  @Get('infer-state')
  @ApiOperation({
    summary: 'Infer a US state from selected county or city names',
  })
  inferState(@Query() query: InferStateQueryDto) {
    const counties = (query.counties ?? '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);
    const cities = (query.cities ?? '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);
    return this.locationService.inferStateFromLocationNames(counties, cities);
  }
}
