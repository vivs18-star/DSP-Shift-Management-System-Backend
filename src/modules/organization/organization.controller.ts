import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  UseGuards,
  Req,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { OrganizationService } from './organization.service';
import { CreateOrganizationDto } from './dto/create-organization.dto';
import { UpdateOrganizationDto } from './dto/update-organization.dto';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import type { AuthTokenPayload } from '@common/types';
import { Roles, RbacModule } from '@common/constants';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { successResponse } from '@common/utils';
import { User } from '@common/decorators';

@Controller('organization')
@UseGuards(JwtAuthGuard)
export class OrganizationController {
  constructor(private readonly organizationService: OrganizationService) {}

  @Get('system-settings')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN, Roles.DSP)
  @UseGuards(RolesGuard, PermissionsGuard)
  @RequirePermission(RbacModule.SETTINGS, 'canView')
  async getSettings(@Req() req: { user: AuthTokenPayload }) {
    const orgId = req.user.org_id as string;
    if (!orgId)
      throw new NotFoundException('Organization ID not found in token');
    return this.organizationService.getSystemSettings(orgId, req.user.id);
  }

  @Post('system-settings')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @UseGuards(RolesGuard, PermissionsGuard)
  @RequirePermission(RbacModule.SETTINGS, 'canEdit')
  async updateSetting(
    @User() user: AuthTokenPayload,
    @Body() updateOrganizationDto: UpdateOrganizationDto,
  ) {
    const orgId = user.org_id as string;
    if (!orgId)
      throw new NotFoundException('Organization ID not found in token');
    const result = await this.organizationService.updateSettings(
      orgId,
      updateOrganizationDto,
      user.id,
    );
    return successResponse(result, 'System settings updated successfully');
  }

  @Post()
  @RolesDecorator(Roles.SUPERADMIN)
  @UseGuards(RolesGuard)
  create(@Body() createOrganizationDto: CreateOrganizationDto) {
    return this.organizationService.create(createOrganizationDto);
  }

  @Get()
  @RolesDecorator(Roles.SUPERADMIN)
  @UseGuards(RolesGuard)
  findAll() {
    return this.organizationService.findAll();
  }

  @Get(':id')
  async findOne(@User() user: AuthTokenPayload, @Param('id') id: string) {
    this.assertCallerOrganization(user, id);
    const organization = await this.organizationService.findById(id);
    if (!organization) {
      throw new NotFoundException(`Organization ${id} not found`);
    }
    return organization;
  }

  @Patch(':id')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @UseGuards(RolesGuard, PermissionsGuard)
  @RequirePermission(RbacModule.SETTINGS, 'canEdit')
  update(
    @User() user: AuthTokenPayload,
    @Param('id') id: string,
    @Body() updateOrganizationDto: UpdateOrganizationDto,
  ) {
    this.assertCallerOrganization(user, id);
    return this.organizationService.update(id, updateOrganizationDto);
  }

  @Delete(':id')
  @RolesDecorator(Roles.SUPERADMIN)
  @UseGuards(RolesGuard)
  remove(@Param('id') id: string) {
    return this.organizationService.remove(id);
  }

  private assertCallerOrganization(
    user: AuthTokenPayload,
    organizationId: string,
  ) {
    const orgId = user.org_id;
    if (!orgId) {
      throw new NotFoundException('Organization ID not found in token');
    }
    if (orgId !== organizationId) {
      throw new ForbiddenException(
        'You do not have access to this organization',
      );
    }
  }
}
