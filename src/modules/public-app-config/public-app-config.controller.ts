import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { resolvePrivacyPolicyUrl } from '@config/app.config';
import { successResponse } from '@common/utils';

/**
 * Unauthenticated app settings for screens shown before sign-in (sign-in,
 * set-password) — no guards on purpose.
 */
@ApiTags('Public App Config')
@Controller('public/app-config')
export class PublicAppConfigController {
  @Get()
  @ApiOperation({
    summary:
      'Public app settings (privacy policy URL) for the sign-in, set-password and Profile Settings screens.',
  })
  getPublicConfig() {
    return successResponse(
      { privacyPolicyUrl: resolvePrivacyPolicyUrl() },
      'Public app config',
    );
  }
}
