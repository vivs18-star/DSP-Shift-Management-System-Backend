import {
  Controller,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { Roles, RbacModule } from '@common/constants';
import { User } from '@common/decorators';
import type { AuthTokenPayload } from '@common/types';
import { ClientCareChangeService } from './client-care-change.service';
import { AcknowledgeCareChangeDto } from './dto/acknowledge-care-change.dto';

@ApiTags('Client Care Change')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Controller('care-change-acknowledgements')
export class ClientCareChangeController {
  constructor(private readonly service: ClientCareChangeService) {}

  @Get('me/pending')
  @ApiOperation({
    summary: 'DSP: pending client care change acknowledgements',
  })
  @RolesDecorator(Roles.DSP)
  @RequirePermission(RbacModule.WORK, 'canView')
  listPending(
    @User() user: AuthTokenPayload,
    @Query('clientId') clientId?: string,
  ) {
    return this.service.listPendingForDsp(user, clientId);
  }

  @Post(':eventId/acknowledge')
  @ApiOperation({ summary: 'DSP: acknowledge a care change event' })
  @RolesDecorator(Roles.DSP)
  @RequirePermission(RbacModule.WORK, 'canCreate')
  acknowledge(
    @Param('eventId') eventId: string,
    @User() user: AuthTokenPayload,
    @Query() query: AcknowledgeCareChangeDto,
  ) {
    return this.service.acknowledge(eventId, user, query.visitId);
  }
}

@ApiTags('Client Care Change')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Controller('clients/:clientId/care-change-events')
export class ClientCareChangeAdminController {
  constructor(private readonly service: ClientCareChangeService) {}

  @Get()
  @ApiOperation({ summary: 'Admin: list care change events for a client' })
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN, Roles.CARE_COORDINATOR)
  @RequirePermission(RbacModule.CLIENTS, 'canView')
  listForClient(
    @Param('clientId') clientId: string,
    @User() user: AuthTokenPayload,
  ) {
    return this.service.listEventsForClient(clientId, user);
  }
}

@ApiTags('Client Care Change')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Controller('care-change-events')
export class ClientCareChangeEventController {
  constructor(private readonly service: ClientCareChangeService) {}

  @Get(':eventId/engagement')
  @ApiOperation({
    summary: 'Admin: pending vs acknowledged DSPs for a care change event',
  })
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN, Roles.CARE_COORDINATOR)
  @RequirePermission(RbacModule.CLIENTS, 'canView')
  engagement(
    @Param('eventId') eventId: string,
    @User() user: AuthTokenPayload,
  ) {
    return this.service.getEventEngagement(eventId, user);
  }
}
