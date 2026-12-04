import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import {
  ApiBearerAuth,
  ApiHeader,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { successResponse } from '@common/utils';
import { DeveloperApplicationsService } from './developer-applications.service';
import { SandboxTokenRequestDto } from './dto/developer-application.dto';
import {
  CurrentSandboxPrincipal,
  SandboxCredentialGuard,
} from './sandbox-credential.guard';
import { SANDBOX_API_KEY_HEADER } from './developer-applications.constants';
import type { SandboxPrincipal } from './developer-applications.constants';

/** Sandbox environment surface authenticated with application credentials. */
@ApiTags('Sandbox')
@Controller('sandbox')
@UseGuards(ThrottlerGuard)
@Throttle({ default: { limit: 60, ttl: 60_000 } })
export class SandboxController {
  constructor(private readonly service: DeveloperApplicationsService) {}

  @Post('token')
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Exchange a Sandbox API key for a short-lived machine access token',
  })
  token(@Body() dto: SandboxTokenRequestDto) {
    return this.service.issueMachineToken(dto.apiKey);
  }

  @Get('whoami')
  @UseGuards(SandboxCredentialGuard)
  @ApiBearerAuth()
  @ApiHeader({ name: SANDBOX_API_KEY_HEADER, required: false })
  @ApiOperation({
    summary: 'Identity of the calling Sandbox credential',
    description:
      'Accepts the x-api-key header or a Bearer machine access token. Returns the trusted org id bound to the application.',
  })
  whoami(@CurrentSandboxPrincipal() principal: SandboxPrincipal) {
    return successResponse(principal, 'Sandbox credential is valid');
  }
}
