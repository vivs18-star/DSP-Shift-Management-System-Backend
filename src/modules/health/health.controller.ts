import { BadRequestException, Controller, Get, Query } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiQuery } from '@nestjs/swagger';
import {
  API_VERSION,
  evaluateAppCompatibility,
  parseSemver,
} from '@common/constants/api-compatibility';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  private readonly buildVersion = process.env.APP_VERSION ?? 'dev';

  @Get()
  @ApiOperation({ summary: 'Health check endpoint for ECS' })
  check() {
    return {
      status: 'ok',
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      buildVersion: this.buildVersion,
      apiVersion: API_VERSION,
    };
  }

  @Get('compatibility')
  @ApiOperation({
    summary:
      'Native app compatibility check: is this mobile app version supported by this backend?',
  })
  @ApiQuery({
    name: 'appVersion',
    required: false,
    description: 'Native app version (semver, e.g. 1.2.3)',
  })
  compatibility(@Query('appVersion') appVersion?: string) {
    const trimmed = appVersion?.trim();
    if (trimmed && !parseSemver(trimmed)) {
      throw new BadRequestException(
        'appVersion must be a semantic version such as 1.2.3',
      );
    }
    return {
      ...evaluateAppCompatibility(appVersion),
      buildVersion: this.buildVersion,
    };
  }
}
