import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { User } from '@common/decorators';
import type { AuthTokenPayload } from '@common/types';
import { Roles } from '@common/constants';
import {
  ApproveClockOutTimeChangeDto,
  CreateClockOutTimeChangeDto,
  CreateTimeCardAdjustmentDto,
  DenyTimeCardAdjustmentDto,
  RejectClockOutTimeChangeDto,
} from './dto/time-card-adjustment.dto';
import { TimeCardAdjustmentService } from './time-card-adjustment.service';

@ApiTags('Time Card Adjustments')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('time-card-adjustments')
export class TimeCardAdjustmentController {
  constructor(
    private readonly timeCardAdjustmentService: TimeCardAdjustmentService,
  ) {}

  @Get('eligible-shifts')
  @RolesDecorator(Roles.DSP)
  getEligibleShifts(@User() user: AuthTokenPayload) {
    return this.timeCardAdjustmentService.getEligibleShifts(user);
  }

  @Get('pending-visit-ids')
  @RolesDecorator(Roles.DSP, Roles.ADMIN, Roles.SUPERADMIN)
  getPendingVisitIds(
    @User() user: AuthTokenPayload,
    @Query('visitIds') visitIds?: string | string[],
    @Query('requestSource') requestSource?: string,
  ) {
    const ids = visitIds
      ? Array.isArray(visitIds)
        ? visitIds
        : visitIds.split(',').filter(Boolean)
      : undefined;
    return this.timeCardAdjustmentService.getPendingVisitIds(
      user,
      ids,
      requestSource,
    );
  }

  @Post()
  @RolesDecorator(Roles.DSP)
  create(
    @User() user: AuthTokenPayload,
    @Body() dto: CreateTimeCardAdjustmentDto,
    @Headers('origin') origin?: string,
  ) {
    return this.timeCardAdjustmentService.create(dto, user, origin);
  }

  @Post('clock-out')
  @RolesDecorator(Roles.DSP)
  createClockOutTimeChange(
    @User() user: AuthTokenPayload,
    @Body() dto: CreateClockOutTimeChangeDto,
  ) {
    return this.timeCardAdjustmentService.createClockOutTimeChangeRequest(
      dto,
      user,
    );
  }

  @Post(':id/action-center/approve')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  approveFromActionCenter(
    @Param('id') id: string,
    @User() user: AuthTokenPayload,
    @Body() dto: ApproveClockOutTimeChangeDto,
  ) {
    return this.timeCardAdjustmentService.approveFromActionCenter(
      id,
      dto,
      user,
    );
  }

  @Post(':id/action-center/reject')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  rejectFromActionCenter(
    @Param('id') id: string,
    @User() user: AuthTokenPayload,
    @Body() dto: RejectClockOutTimeChangeDto,
  ) {
    return this.timeCardAdjustmentService.rejectFromActionCenter(id, dto, user);
  }

  @Get('resolve/:token')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN, Roles.CARE_COORDINATOR)
  getResolveDetails(
    @Param('token') token: string,
    @User() user: AuthTokenPayload,
  ) {
    return this.timeCardAdjustmentService.getResolveDetails(token, user);
  }

  @Post('resolve/:token/deny')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN, Roles.CARE_COORDINATOR)
  deny(
    @Param('token') token: string,
    @User() user: AuthTokenPayload,
    @Body() dto: DenyTimeCardAdjustmentDto,
  ) {
    return this.timeCardAdjustmentService.deny(token, dto, user);
  }

  @Post('resolve/:token/implement')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN, Roles.CARE_COORDINATOR)
  implement(@Param('token') token: string, @User() user: AuthTokenPayload) {
    return this.timeCardAdjustmentService.implement(token, user);
  }
}
