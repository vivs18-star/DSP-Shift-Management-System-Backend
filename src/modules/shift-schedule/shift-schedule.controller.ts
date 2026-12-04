import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RbacModule, Roles } from '@common/constants';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { User } from '@common/decorators';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import type { AuthTokenPayload } from '@common/types';
import { successResponse } from '@common/utils';
import {
  CalendarQueryDto,
  CancelMultipleShiftOccurrencesDto,
  CancelShiftOccurrenceDto,
  CreateShiftScheduleDto,
  RescheduleShiftOccurrenceDto,
  UpdateShiftScheduleDto,
} from './dto/shift-schedule.dto';
import { ShiftScheduleService } from './shift-schedule.service';

@ApiTags('Shift Scheduling')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@RolesDecorator(
  Roles.ADMIN,
  Roles.CARE_COORDINATOR,
  Roles.SUPERADMIN,
  Roles.DSP,
)
@Controller('shift-schedule')
export class ShiftScheduleController {
  constructor(private readonly shiftScheduleService: ShiftScheduleService) {}

  @Post()
  @ApiOperation({ summary: 'Create recurring shift schedule' })
  @RequirePermission(RbacModule.SHIFT_SCHEDULING, 'canCreate')
  async create(
    @Body() dto: CreateShiftScheduleDto,
    @User() user: AuthTokenPayload,
  ) {
    const result = await this.shiftScheduleService.create(dto, user);
    return successResponse(result, 'Schedule created');
  }

  @Get()
  @ApiOperation({ summary: 'List shift schedules' })
  @RequirePermission(RbacModule.SHIFT_SCHEDULING, 'canView')
  async findAll(
    @User() user: AuthTokenPayload,
    @Query('dspId') dspId?: string,
    @Query('clientId') clientId?: string,
    @Query('status') status?: string,
  ) {
    const data = await this.shiftScheduleService.findAll(user, {
      dspId,
      clientId,
      status,
    });
    return successResponse(data);
  }

  @Get('calendar')
  @ApiOperation({ summary: 'Calendar events for date range' })
  @RequirePermission(RbacModule.SHIFT_SCHEDULING, 'canView')
  async calendar(
    @Query() query: CalendarQueryDto,
    @User() user: AuthTokenPayload,
  ) {
    const data = await this.shiftScheduleService.getCalendar(query, user);
    return successResponse(data);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get shift schedule by id' })
  @RequirePermission(RbacModule.SHIFT_SCHEDULING, 'canView')
  async findOne(@Param('id') id: string, @User() user: AuthTokenPayload) {
    const data = await this.shiftScheduleService.findOne(id, user);
    return successResponse(data);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update shift schedule' })
  @RequirePermission(RbacModule.SHIFT_SCHEDULING, 'canEdit')
  async update(
    @Param('id') id: string,
    @Body() dto: UpdateShiftScheduleDto,
    @User() user: AuthTokenPayload,
  ) {
    const data = await this.shiftScheduleService.update(id, dto, user);
    return successResponse(data, 'Schedule updated');
  }

  @Post(':id/pause')
  @RequirePermission(RbacModule.SHIFT_SCHEDULING, 'canEdit')
  async pause(@Param('id') id: string, @User() user: AuthTokenPayload) {
    const data = await this.shiftScheduleService.pause(id, user);
    return successResponse(data, 'Schedule paused');
  }

  @Post(':id/resume')
  @RequirePermission(RbacModule.SHIFT_SCHEDULING, 'canEdit')
  async resume(@Param('id') id: string, @User() user: AuthTokenPayload) {
    const data = await this.shiftScheduleService.resume(id, user);
    return successResponse(data, 'Schedule resumed');
  }

  @Post(':id/end')
  @RequirePermission(RbacModule.SHIFT_SCHEDULING, 'canEdit')
  async end(@Param('id') id: string, @User() user: AuthTokenPayload) {
    const data = await this.shiftScheduleService.end(id, user);
    return successResponse(data, 'Schedule ended');
  }

  @Post(':id/cancel-occurrence')
  @ApiOperation({ summary: 'Cancel a single scheduled shift occurrence' })
  @RequirePermission(RbacModule.SHIFT_SCHEDULING, 'canEdit')
  async cancelOccurrence(
    @Param('id') id: string,
    @Body() dto: CancelShiftOccurrenceDto,
    @User() user: AuthTokenPayload,
  ) {
    const data = await this.shiftScheduleService.cancelOccurrence(
      id,
      dto.occurrenceDate,
      user,
      dto.reason,
    );
    return successResponse(data, 'Shift occurrence cancelled');
  }

  @Post(':id/reschedule-occurrence')
  @ApiOperation({ summary: 'Reschedule a single shift occurrence' })
  @RequirePermission(RbacModule.SHIFT_SCHEDULING, 'canEdit')
  async rescheduleOccurrence(
    @Param('id') id: string,
    @Body() dto: RescheduleShiftOccurrenceDto,
    @User() user: AuthTokenPayload,
  ) {
    const data = await this.shiftScheduleService.rescheduleOccurrence(
      id,
      dto,
      user,
    );
    return successResponse(data, 'Shift occurrence updated');
  }

  @Post('cancel-multiple-occurrences')
  @ApiOperation({ summary: 'Cancel multiple scheduled shift occurrences' })
  @RequirePermission(RbacModule.SHIFT_SCHEDULING, 'canEdit')
  async cancelMultipleOccurrences(
    @Body() dto: CancelMultipleShiftOccurrencesDto,
    @User() user: AuthTokenPayload,
  ) {
    const data = await this.shiftScheduleService.cancelMultipleOccurrences(
      dto.occurrences,
      user,
    );
    return successResponse(data, 'Shift occurrences cancelled');
  }
}
