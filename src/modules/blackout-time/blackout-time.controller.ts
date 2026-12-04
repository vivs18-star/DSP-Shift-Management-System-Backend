import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Patch,
  Post,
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
import { BlackoutTimeService } from './blackout-time.service';
import {
  CheckBlackoutDto,
  CreateBlackoutExceptionDto,
  CreateBlackoutTimeDto,
  DenyBlackoutExceptionDto,
  UpdateBlackoutTimeDto,
} from './dto/blackout-time.dto';

@ApiTags('Blackout Times')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@RolesDecorator(Roles.ADMIN, Roles.CARE_COORDINATOR, Roles.SUPERADMIN)
@Controller('blackout-times')
export class BlackoutTimeController {
  constructor(private readonly blackoutTimeService: BlackoutTimeService) {}

  @Post()
  @ApiOperation({ summary: 'Create a blackout time' })
  @RequirePermission(RbacModule.BLACKOUT_TIMES, 'canCreate')
  create(@Body() dto: CreateBlackoutTimeDto, @User() user: AuthTokenPayload) {
    return this.blackoutTimeService.create(dto, user);
  }

  @Get()
  @ApiOperation({ summary: 'List blackout times' })
  @RequirePermission(RbacModule.BLACKOUT_TIMES, 'canView')
  findAll(@User() user: AuthTokenPayload) {
    return this.blackoutTimeService.findAll(user);
  }

  @Get('exceptions/pending')
  @ApiOperation({ summary: 'List pending blackout exception requests' })
  @RequirePermission(RbacModule.BLACKOUT_TIMES, 'canView')
  listPendingExceptions(@User() user: AuthTokenPayload) {
    return this.blackoutTimeService.listPendingExceptions(user);
  }

  @Post('check')
  @ApiOperation({ summary: 'Check if a client is currently in a blackout' })
  @RolesDecorator(Roles.DSP)
  check(@Body() dto: CheckBlackoutDto, @User() user: AuthTokenPayload) {
    return this.blackoutTimeService.checkForClient(dto, user);
  }

  @Post('exceptions')
  @ApiOperation({ summary: 'Request a blackout clock-in exception' })
  @RolesDecorator(Roles.DSP)
  requestException(
    @Body() dto: CreateBlackoutExceptionDto,
    @User() user: AuthTokenPayload,
    @Headers('origin') origin?: string,
  ) {
    return this.blackoutTimeService.requestException(dto, user, origin);
  }

  @Post('exceptions/:id/approve')
  @ApiOperation({ summary: 'Approve a blackout exception request' })
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.BLACKOUT_TIMES, 'canEdit')
  approveException(@Param('id') id: string, @User() user: AuthTokenPayload) {
    return this.blackoutTimeService.approveException(id, user);
  }

  @Post('exceptions/:id/deny')
  @ApiOperation({ summary: 'Deny a blackout exception request' })
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.BLACKOUT_TIMES, 'canEdit')
  denyException(
    @Param('id') id: string,
    @Body() dto: DenyBlackoutExceptionDto,
    @User() user: AuthTokenPayload,
  ) {
    return this.blackoutTimeService.denyException(id, dto, user);
  }

  @Get('exceptions/resolve/:token')
  @ApiOperation({ summary: 'Get blackout exception by resolve token' })
  @RequirePermission(RbacModule.BLACKOUT_TIMES, 'canView')
  getResolveDetails(
    @Param('token') token: string,
    @User() user: AuthTokenPayload,
  ) {
    return this.blackoutTimeService.getResolveDetails(token, user);
  }

  @Post('exceptions/resolve/:token/approve')
  @ApiOperation({ summary: 'Approve blackout exception by token' })
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.BLACKOUT_TIMES, 'canEdit')
  approveByToken(
    @Param('token') token: string,
    @User() user: AuthTokenPayload,
  ) {
    return this.blackoutTimeService.approveByToken(token, user);
  }

  @Post('exceptions/resolve/:token/deny')
  @ApiOperation({ summary: 'Deny blackout exception by token' })
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.BLACKOUT_TIMES, 'canEdit')
  denyByToken(
    @Param('token') token: string,
    @Body() dto: DenyBlackoutExceptionDto,
    @User() user: AuthTokenPayload,
  ) {
    return this.blackoutTimeService.denyByToken(token, dto, user);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a blackout time' })
  @RequirePermission(RbacModule.BLACKOUT_TIMES, 'canView')
  findOne(@Param('id') id: string, @User() user: AuthTokenPayload) {
    return this.blackoutTimeService.findOne(id, user);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a blackout time' })
  @RequirePermission(RbacModule.BLACKOUT_TIMES, 'canEdit')
  update(
    @Param('id') id: string,
    @Body() dto: UpdateBlackoutTimeDto,
    @User() user: AuthTokenPayload,
  ) {
    return this.blackoutTimeService.update(id, dto, user);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a blackout time' })
  @RequirePermission(RbacModule.BLACKOUT_TIMES, 'canDelete')
  remove(@Param('id') id: string, @User() user: AuthTokenPayload) {
    return this.blackoutTimeService.remove(id, user);
  }
}
