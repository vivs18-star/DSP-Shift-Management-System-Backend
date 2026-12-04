import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Roles, RbacModule } from '@common/constants';
import { User } from '@common/decorators';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import type { AuthTokenPayload } from '@common/types';
import {
  CreateClientFileTypeDto,
  ListClientFileTypesQueryDto,
  UpdateClientFileTypeDto,
} from './dto/client-file-type.dto';
import { ClientFileTypesService } from './client-file-types.service';

@Controller('client-file-types')
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
export class ClientFileTypesController {
  constructor(
    private readonly clientFileTypesService: ClientFileTypesService,
  ) {}

  @Get()
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.SETTINGS, 'canView')
  findAll(
    @User() user: AuthTokenPayload,
    @Query() query: ListClientFileTypesQueryDto,
  ) {
    return this.clientFileTypesService.findAll(user.org_id as string, query);
  }

  @Post()
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.SETTINGS, 'canCreate')
  create(@User() user: AuthTokenPayload, @Body() dto: CreateClientFileTypeDto) {
    return this.clientFileTypesService.create(
      user.org_id as string,
      user.id as string,
      dto,
    );
  }

  @Patch(':id')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.SETTINGS, 'canEdit')
  update(
    @User() user: AuthTokenPayload,
    @Param('id') id: string,
    @Body() dto: UpdateClientFileTypeDto,
  ) {
    return this.clientFileTypesService.update(
      id,
      user.org_id as string,
      user.id as string,
      dto,
    );
  }

  @Delete(':id')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.SETTINGS, 'canDelete')
  remove(@User() user: AuthTokenPayload, @Param('id') id: string) {
    return this.clientFileTypesService.remove(
      id,
      user.org_id as string,
      user.id as string,
    );
  }
}
