import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles, RbacModule } from '@common/constants';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import { successResponse } from '@common/utils';
import { SpeechService } from '@shared/speech/speech.service';
import { RecognizeSpeechDto } from './dto/recognize-speech.dto';

@ApiTags('Speech')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Controller('speech')
export class SpeechController {
  constructor(private readonly speechService: SpeechService) {}

  @ApiOperation({
    summary: 'Whether cloud speech-to-text is configured on the server',
  })
  @Get('status')
  @RolesDecorator(
    Roles.DSP,
    Roles.ADMIN,
    Roles.SUPERADMIN,
    Roles.CARE_COORDINATOR,
  )
  @RequirePermission(RbacModule.WORK, 'canView')
  getStatus() {
    return successResponse({ available: this.speechService.isConfigured() });
  }

  @ApiOperation({
    summary: 'Transcribe a short audio chunk with Google automatic punctuation',
  })
  @Post('recognize')
  @RolesDecorator(
    Roles.DSP,
    Roles.ADMIN,
    Roles.SUPERADMIN,
    Roles.CARE_COORDINATOR,
  )
  @RequirePermission(RbacModule.WORK, 'canEdit')
  async recognize(@Body() body: RecognizeSpeechDto) {
    const result = await this.speechService.recognize(body);
    return successResponse(result, 'Speech recognized.');
  }
}
