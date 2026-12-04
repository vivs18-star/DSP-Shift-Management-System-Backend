import { Controller, Get, UseGuards } from '@nestjs/common';
import { Roles } from '@common/constants';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { User } from '@common/decorators';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import type { AuthTokenPayload } from '@common/types';
import { FormTemplateService } from './form-template.service';

@Controller('form-template/dsp')
@UseGuards(JwtAuthGuard, RolesGuard)
@RolesDecorator(Roles.DSP)
export class DspFormTemplateController {
  constructor(private readonly formTemplateService: FormTemplateService) {}

  @Get('my-forms')
  findMyForms(@User() user: AuthTokenPayload) {
    return this.formTemplateService.findPublishedForUser(
      user.org_id as string,
      user.id as string,
      user.role_id as string,
    );
  }
}
