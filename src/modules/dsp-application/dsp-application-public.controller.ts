import {
  Body,
  Controller,
  Get,
  Ip,
  Param,
  Post,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { DspApplicationService } from './dsp-application.service';
import { SubmitApplicationDto } from './dto/submit-application.dto';

@Controller('public/dsp-application')
export class DspApplicationPublicController {
  constructor(private readonly service: DspApplicationService) {}

  @Get(':token')
  getFormContext(@Param('token') token: string) {
    return this.service.getFormContext(token);
  }

  @Post(':token')
  @UsePipes(new ValidationPipe({ whitelist: true, transform: true }))
  submit(
    @Param('token') token: string,
    @Body() dto: SubmitApplicationDto,
    @Ip() ip: string,
  ) {
    return this.service.submitApplication(token, dto, ip || null);
  }
}
