import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Roles, RbacModule } from '@common/constants';
import { User } from '@common/decorators';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import { RolesGuard } from '@common/guards/roles.guard';
import type { AuthTokenPayload } from '@common/types';
import { createAdminFilesMulterOptions } from '@modules/files/admin-files-upload.storage';
import { CreateVisitFromShiftFormDto } from './dto/create-visit-from-shift-form.dto';
import { ExtractShiftFormDto } from './dto/extract-shift-form.dto';
import { ShiftFormExtractionService } from './shift-form-extraction.service';
import { ShiftFormUploadService } from './shift-form-upload.service';

@Controller('shift-forms')
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
export class ShiftFormsController {
  constructor(
    private readonly shiftFormUploadService: ShiftFormUploadService,
    private readonly shiftFormExtractionService: ShiftFormExtractionService,
  ) {}

  @Get(':dspId')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.FILES, 'canView')
  listForDsp(@Param('dspId') dspId: string, @User() user: AuthTokenPayload) {
    return this.shiftFormUploadService.listFileNamesForDsp(dspId, user);
  }

  @Post(':dspId/extract')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.FILES, 'canView')
  @UseInterceptors(FileInterceptor('file', createAdminFilesMulterOptions()))
  extractForDsp(
    @Param('dspId') dspId: string,
    @Body() dto: ExtractShiftFormDto,
    @User() user: AuthTokenPayload,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return this.shiftFormExtractionService.extractForDsp(
      dspId,
      dto,
      file,
      user,
    );
  }

  @Post(':dspId/create-visit')
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.WORK, 'canCreate')
  createVisitFromExtraction(
    @Param('dspId') dspId: string,
    @Body() dto: CreateVisitFromShiftFormDto,
    @User() user: AuthTokenPayload,
  ) {
    return this.shiftFormExtractionService.createVisitFromExtraction(
      dspId,
      dto,
      user,
    );
  }
}
