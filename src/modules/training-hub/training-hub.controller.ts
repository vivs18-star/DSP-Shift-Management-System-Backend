import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Roles, RbacModule } from '@common/constants';
import { User } from '@common/decorators';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import type { AuthTokenPayload } from '@common/types';
import { createTrainingHubMulterOptions } from './training-hub-upload.storage';
import { CreateTrainingContentDto } from './dto/create-training-content.dto';
import { ListTrainingContentDto } from './dto/list-training-content.dto';
import { UpdateTrainingContentDto } from './dto/update-training-content.dto';
import { TrainingHubService } from './training-hub.service';

const END_USER_ROLES = [
  Roles.SUPERADMIN,
  Roles.ADMIN,
  Roles.DSP,
  Roles.CARE_COORDINATOR,
];

@ApiTags('Training Hub')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Controller('training-hub')
export class TrainingHubController {
  constructor(private readonly trainingHubService: TrainingHubService) {}

  // ── Learner endpoints (declare before :id) ─────────────────────────

  @Get('me')
  @ApiOperation({ summary: 'Learner: list published training catalog' })
  @RolesDecorator(...END_USER_ROLES)
  @RequirePermission(RbacModule.TRAINING_HUB, 'canView')
  listForMe(
    @Query() dto: ListTrainingContentDto,
    @User() user: AuthTokenPayload,
  ) {
    return this.trainingHubService.listForMe(dto, user);
  }

  @Get('me/recent')
  @ApiOperation({ summary: 'Learner: recently updated published content' })
  @RolesDecorator(...END_USER_ROLES)
  @RequirePermission(RbacModule.TRAINING_HUB, 'canView')
  listRecentForMe(
    @Query('limit') limit: string | undefined,
    @User() user: AuthTokenPayload,
  ) {
    return this.trainingHubService.listRecentForMe(user, limit);
  }

  @Get('me/:id/media')
  @ApiOperation({ summary: 'Learner: signed media URLs for published content' })
  @RolesDecorator(...END_USER_ROLES)
  @RequirePermission(RbacModule.TRAINING_HUB, 'canView')
  getMediaForMe(
    @Param('id', ParseUUIDPipe) id: string,
    @User() user: AuthTokenPayload,
  ) {
    return this.trainingHubService.getMediaForMe(id, user);
  }

  @Get('me/:id')
  @ApiOperation({ summary: 'Learner: published content detail' })
  @RolesDecorator(...END_USER_ROLES)
  @RequirePermission(RbacModule.TRAINING_HUB, 'canView')
  getForMe(
    @Param('id', ParseUUIDPipe) id: string,
    @User() user: AuthTokenPayload,
  ) {
    return this.trainingHubService.getForMe(id, user);
  }

  // ── Admin CRUD ─────────────────────────────────────────────────────

  @Post()
  @ApiOperation({ summary: 'Admin: create training content' })
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.TRAINING_HUB, 'canCreate')
  create(
    @Body() dto: CreateTrainingContentDto,
    @User() user: AuthTokenPayload,
  ) {
    return this.trainingHubService.create(dto, user);
  }

  @Get()
  @ApiOperation({ summary: 'Admin: list training content (all statuses)' })
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.TRAINING_HUB, 'canView')
  listAdmin(
    @Query() dto: ListTrainingContentDto,
    @User() user: AuthTokenPayload,
  ) {
    return this.trainingHubService.listAdmin(dto, user);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Admin: training content detail' })
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.TRAINING_HUB, 'canView')
  getAdmin(
    @Param('id', ParseUUIDPipe) id: string,
    @User() user: AuthTokenPayload,
  ) {
    return this.trainingHubService.getAdmin(id, user);
  }

  @Get(':id/preview-media')
  @ApiOperation({
    summary:
      'Admin: signed media URLs for previewing content in any status (read-only; does not publish or track)',
  })
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.TRAINING_HUB, 'canView')
  getPreviewMedia(
    @Param('id', ParseUUIDPipe) id: string,
    @User() user: AuthTokenPayload,
  ) {
    return this.trainingHubService.getPreviewMedia(id, user);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Admin: update training content' })
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.TRAINING_HUB, 'canEdit')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateTrainingContentDto,
    @User() user: AuthTokenPayload,
  ) {
    return this.trainingHubService.update(id, dto, user);
  }

  @Post(':id/publish')
  @ApiOperation({ summary: 'Admin: publish training content' })
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.TRAINING_HUB, 'canEdit')
  publish(
    @Param('id', ParseUUIDPipe) id: string,
    @User() user: AuthTokenPayload,
  ) {
    return this.trainingHubService.publish(id, user);
  }

  @Post(':id/archive')
  @ApiOperation({ summary: 'Admin: archive training content' })
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.TRAINING_HUB, 'canEdit')
  archive(
    @Param('id', ParseUUIDPipe) id: string,
    @User() user: AuthTokenPayload,
  ) {
    return this.trainingHubService.archive(id, user);
  }

  @Post(':id/asset')
  @ApiOperation({ summary: 'Admin: upload or replace primary asset' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        file: { type: 'string', format: 'binary' },
        kind: { type: 'string', enum: ['asset', 'caption'] },
      },
    },
  })
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.TRAINING_HUB, 'canEdit')
  @UseInterceptors(FileInterceptor('file', createTrainingHubMulterOptions()))
  uploadAsset(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: Express.Multer.File,
    @Body('kind') kind: 'asset' | 'caption' | undefined,
    @User() user: AuthTokenPayload,
  ) {
    return this.trainingHubService.uploadAsset(
      id,
      user,
      file,
      kind === 'caption' ? 'caption' : 'asset',
    );
  }
}
