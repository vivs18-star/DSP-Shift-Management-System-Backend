import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Roles, RbacModule } from '@common/constants';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { User } from '@common/decorators';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import type { AuthTokenPayload } from '@common/types';
import { ClientChecklistJobService } from './client-checklist-job.service';
import {
  GenerateClientChecklistDto,
  LatestClientChecklistJobQueryDto,
} from './dto/generate-client-checklist.dto';

@ApiTags('AI Assist')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
@RequirePermission(RbacModule.CLIENTS, 'canEdit')
@Controller('ai-assist/client-checklist')
export class ClientChecklistController {
  constructor(
    private readonly clientChecklistJobService: ClientChecklistJobService,
  ) {}

  /** Returns `mode: 'completed'` with results, or `mode: 'queued'` to poll. */
  @Post('generate')
  generate(
    @Body() dto: GenerateClientChecklistDto,
    @User() user: AuthTokenPayload,
  ) {
    return this.clientChecklistJobService.generate(
      dto,
      user.org_id as string,
      user.id as string,
    );
  }

  @Get('jobs/active')
  listActiveJobs(@User() user: AuthTokenPayload) {
    return this.clientChecklistJobService.listActive(
      user.org_id as string,
      user.id as string,
    );
  }

  @Get('jobs/latest')
  getLatestJob(
    @Query() query: LatestClientChecklistJobQueryDto,
    @User() user: AuthTokenPayload,
  ) {
    return this.clientChecklistJobService.getLatest(
      user.org_id as string,
      query.clientId,
      query.fileId,
    );
  }

  @Get('jobs/:id')
  getJob(
    @Param('id', ParseUUIDPipe) id: string,
    @User() user: AuthTokenPayload,
  ) {
    return this.clientChecklistJobService.getJob(id, user.org_id as string);
  }

  @Post('jobs/:id/reviewed')
  markReviewed(
    @Param('id', ParseUUIDPipe) id: string,
    @User() user: AuthTokenPayload,
  ) {
    return this.clientChecklistJobService.markReviewed(
      id,
      user.org_id as string,
    );
  }
}
