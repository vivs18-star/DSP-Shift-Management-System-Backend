import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { User } from '@common/decorators';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { Roles, RbacModule } from '@common/constants';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import type { AuthTokenPayload } from '@common/types';
import {
  MedicationLogDateQueryDto,
  SetMedicationSupportEnabledDto,
  VoidMedicationLogEntryDto,
  CreateMedicationLogEntryDto,
} from './dto/medication-support.dto';
import { MedicationSupportService } from './medication-support.service';

@ApiTags('Medication Support')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Controller('medication-support')
export class MedicationSupportAdminController {
  constructor(
    private readonly medicationSupportService: MedicationSupportService,
  ) {}

  @Get('patients/:patientId/access')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.CLIENTS, 'canView')
  @ApiOperation({ summary: 'Get medication support shared-access status' })
  getAccess(
    @Param('patientId', ParseUUIDPipe) patientId: string,
    @User() user: AuthTokenPayload,
  ) {
    return this.medicationSupportService.getAccessStatus(patientId, user);
  }

  @Patch('patients/:patientId/enabled')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.CLIENTS, 'canEdit')
  @ApiOperation({
    summary: 'Enable or disable medication support for a client',
  })
  setEnabled(
    @Param('patientId', ParseUUIDPipe) patientId: string,
    @User() user: AuthTokenPayload,
    @Body() dto: SetMedicationSupportEnabledDto,
  ) {
    return this.medicationSupportService.setEnabled(
      patientId,
      dto.enabled,
      user,
    );
  }

  @Post('patients/:patientId/access')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.CLIENTS, 'canEdit')
  @ApiOperation({ summary: 'Generate or regenerate shared access password' })
  generateAccess(
    @Param('patientId', ParseUUIDPipe) patientId: string,
    @User() user: AuthTokenPayload,
  ) {
    return this.medicationSupportService.generateAccess(patientId, user);
  }

  @Delete('patients/:patientId/access')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.CLIENTS, 'canEdit')
  @ApiOperation({ summary: 'Revoke shared medication support access' })
  revokeAccess(
    @Param('patientId', ParseUUIDPipe) patientId: string,
    @User() user: AuthTokenPayload,
  ) {
    return this.medicationSupportService.revokeAccess(patientId, user);
  }

  @Get('patients/:patientId/entries')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN, Roles.DSP)
  @RequirePermission(RbacModule.CLIENTS, 'canView')
  @ApiOperation({ summary: 'List medication log entries for a date' })
  listEntries(
    @Param('patientId', ParseUUIDPipe) patientId: string,
    @User() user: AuthTokenPayload,
    @Query() query: MedicationLogDateQueryDto,
  ) {
    return this.medicationSupportService.listAdminEntries(
      patientId,
      user,
      query.date,
    );
  }

  @Post('patients/:patientId/entries')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN, Roles.DSP)
  @RequirePermission(RbacModule.CLIENTS, 'canEdit')
  @ApiOperation({ summary: 'Append a medication log entry for a client' })
  createStaffEntry(
    @Param('patientId', ParseUUIDPipe) patientId: string,
    @User() user: AuthTokenPayload,
    @Body() dto: CreateMedicationLogEntryDto,
  ) {
    return this.medicationSupportService.createStaffEntry(patientId, user, dto);
  }

  @Patch('patients/:patientId/entries/:entryId')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN, Roles.DSP)
  @RequirePermission(RbacModule.CLIENTS, 'canEdit')
  @ApiOperation({
    summary: 'Update a medication log entry you created',
  })
  updateStaffEntry(
    @Param('patientId', ParseUUIDPipe) patientId: string,
    @Param('entryId', ParseUUIDPipe) entryId: string,
    @User() user: AuthTokenPayload,
    @Body() dto: CreateMedicationLogEntryDto,
  ) {
    return this.medicationSupportService.updateStaffEntry(
      patientId,
      entryId,
      user,
      dto,
    );
  }

  @Delete('patients/:patientId/entries/:entryId')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN, Roles.DSP)
  @RequirePermission(RbacModule.CLIENTS, 'canEdit')
  @ApiOperation({
    summary: 'Delete a medication log entry you created',
  })
  deleteStaffEntry(
    @Param('patientId', ParseUUIDPipe) patientId: string,
    @Param('entryId', ParseUUIDPipe) entryId: string,
    @User() user: AuthTokenPayload,
  ) {
    return this.medicationSupportService.deleteStaffEntry(
      patientId,
      entryId,
      user,
    );
  }

  @Post('patients/:patientId/entries/:entryId/void')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.CLIENTS, 'canEdit')
  @ApiOperation({ summary: 'Void (strike) a medication log entry' })
  voidEntry(
    @Param('patientId', ParseUUIDPipe) patientId: string,
    @Param('entryId', ParseUUIDPipe) entryId: string,
    @User() user: AuthTokenPayload,
    @Body() dto: VoidMedicationLogEntryDto,
  ) {
    return this.medicationSupportService.voidEntry(
      patientId,
      entryId,
      user,
      dto,
    );
  }
}
