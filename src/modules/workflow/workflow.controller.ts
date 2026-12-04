import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  UnauthorizedException,
} from '@nestjs/common';
import { WorkflowService } from './workflow.service';
import { CreateWorkflowDto } from './dto/create-workflow.dto';
import { UpdateWorkflowDto } from './dto/update-workflow.dto';
import { UpdateWorkflowStatusDto } from './dto/update-workflow-status.dto';
import { TestWorkflowDto } from './dto/test-workflow.dto';
import { GetWorkflowVariablesQueryDto } from './dto/get-workflow-variables-query.dto';
import { User } from '@common/decorators';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { Roles, RbacModule } from '@common/constants';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { paginationOption } from '@common/utils';
import type {
  AuthTokenPayload,
  CommonPaginationOptionType,
} from '@common/types';

@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Controller('workflow')
export class WorkflowController {
  constructor(private readonly workflowService: WorkflowService) {}

  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.WORKFLOWS, 'canCreate')
  @Post()
  create(@User() user: AuthTokenPayload, @Body() dto: CreateWorkflowDto) {
    if (!user.org_id) {
      throw new UnauthorizedException('Invalid session');
    }
    return this.workflowService.create(dto, user);
  }

  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN, Roles.DSP)
  @RequirePermission(RbacModule.WORKFLOWS, 'canView')
  @Get()
  findAll(
    @User() user: AuthTokenPayload,
    @Query() params: CommonPaginationOptionType,
  ) {
    if (!user.org_id) {
      throw new UnauthorizedException('Unauthorized');
    }
    return this.workflowService.findAll(user, paginationOption(params));
  }

  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN, Roles.DSP)
  @RequirePermission(RbacModule.WORKFLOWS, 'canView')
  @Get('variables')
  getVariables(
    @User() user: AuthTokenPayload,
    @Query() query: GetWorkflowVariablesQueryDto,
  ) {
    if (!user.org_id) {
      throw new UnauthorizedException('Unauthorized');
    }
    return this.workflowService.getVariablesByTarget(query.targetObject);
  }

  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN, Roles.DSP)
  @RequirePermission(RbacModule.WORKFLOWS, 'canView')
  @Get(':id/logs')
  getLogs(
    @User() user: AuthTokenPayload,
    @Param('id') id: string,
    @Query() params: CommonPaginationOptionType,
  ) {
    if (!user.org_id) {
      throw new UnauthorizedException('Unauthorized');
    }
    return this.workflowService.getLogs(id, user, paginationOption(params));
  }

  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN, Roles.DSP)
  @RequirePermission(RbacModule.WORKFLOWS, 'canView')
  @Get(':id')
  findOne(@User() user: AuthTokenPayload, @Param('id') id: string) {
    if (!user.org_id) {
      throw new UnauthorizedException('Unauthorized');
    }
    return this.workflowService.findOne(id, user.org_id);
  }

  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.WORKFLOWS, 'canEdit')
  @Put(':id/status')
  updateStatus(
    @User() user: AuthTokenPayload,
    @Param('id') id: string,
    @Body() dto: UpdateWorkflowStatusDto,
  ) {
    if (!user.org_id) {
      throw new UnauthorizedException('Unauthorized');
    }
    return this.workflowService.updateStatus(id, dto, user);
  }

  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.WORKFLOWS, 'canEdit')
  @Post(':id/test')
  testRun(
    @User() user: AuthTokenPayload,
    @Param('id') id: string,
    @Body() body: TestWorkflowDto,
  ) {
    if (!user.org_id) {
      throw new UnauthorizedException('Unauthorized');
    }
    return this.workflowService.testRun(id, user, body);
  }

  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.WORKFLOWS, 'canEdit')
  @Post(':id/retry/:logId')
  retryFromLog(
    @User() user: AuthTokenPayload,
    @Param('id') id: string,
    @Param('logId') logId: string,
  ) {
    if (!user.org_id) {
      throw new UnauthorizedException('Unauthorized');
    }
    return this.workflowService.retryFromLog(id, logId, user);
  }

  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.WORKFLOWS, 'canEdit')
  @Put(':id')
  update(
    @User() user: AuthTokenPayload,
    @Param('id') id: string,
    @Body() dto: UpdateWorkflowDto,
  ) {
    if (!user.org_id) {
      throw new UnauthorizedException('Unauthorized');
    }
    return this.workflowService.update(id, dto, user);
  }

  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.WORKFLOWS, 'canDelete')
  @Delete(':id')
  remove(@User() user: AuthTokenPayload, @Param('id') id: string) {
    if (!user.org_id) {
      throw new UnauthorizedException('Unauthorized');
    }
    return this.workflowService.remove(id, user);
  }
}
