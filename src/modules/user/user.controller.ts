import {
  Controller,
  Get,
  Headers,
  Post,
  Body,
  Param,
  Delete,
  Query,
  UseGuards,
  UnauthorizedException,
  BadRequestException,
  UsePipes,
  Patch,
  Put,
  Res,
  UploadedFile,
  UseInterceptors,
  ClassSerializerInterceptor,
} from '@nestjs/common';
import type { Response } from 'express';
import { FileInterceptor } from '@nestjs/platform-express';
import { UserService } from './user.service';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { UpdateSelfProfileDto } from './dto/self-profile.dto';
import {
  UpdateCommunicationPreferencesDto,
  UpdateDisplayPreferencesDto,
  UpdateNotificationPreferencesDto,
  UpdateSecuritySettingsDto,
  UpdateLanguagePreferenceDto,
  CompleteWelcomePreferencesDto,
} from './dto/user-preferences.dto';
import { User } from '@common/decorators';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import type {
  AuthTokenPayload,
  CommonPaginationOptionType,
} from '@common/types';
import { Roles, RbacModule } from '@common/constants';
import { PermissionsGuard } from '@common/guards/permissions.guard';
import { RequirePermission } from '@common/decorators/permissions.decorator';
import { paginationOption } from '@common/utils';
import { requireOrgId } from '@common/tenant/org-context';
import { RolesGuard } from '@common/guards/roles.guard';
import { RolesDecorator } from '@common/decorators/roles.decorator';
import { CreateUserCertificationLicenseDto } from './dto/create-user-certification-license.dto';
import { UpdateUserCertificationLicenseDto } from './dto/update-user-certification-license.dto';
import { CreateUserContinuingEducationDto } from './dto/create-user-continuing-education.dto';
import { UpdateUserContinuingEducationDto } from './dto/update-user-continuing-education.dto';
import { isUuidSegment } from '@modules/files/upload-destination.util';
import { createUserProfileImageMulterOptions } from './user-profile-upload.storage';
import { FilesService } from '@modules/files/files.service';
import { NotificationPreferenceService } from '@modules/notification/notification-preference.service';
import { CareAvailabilityService } from '@modules/care-availability/care-availability.service';
import { UpsertCareAvailabilityDto } from '@modules/care-availability/dto/upsert-care-availability.dto';
import { listQueryValidationPipe } from '@common/pipes/list-query-validation.pipe';
import { UserListQueryDto } from './dto/user-list-query.dto';
import { resolveAvailableWeekdaysFromParams } from './user-dsp-list-filters';

@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@UseInterceptors(ClassSerializerInterceptor)
@Controller('user')
export class UserController {
  constructor(
    private readonly userService: UserService,
    private readonly filesService: FilesService,
    private readonly notificationPreferenceService: NotificationPreferenceService,
    private readonly careAvailabilityService: CareAvailabilityService,
  ) {}

  //====================Create area====================
  @RolesDecorator(Roles.ADMIN, Roles.CARE_COORDINATOR, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.USERS, 'canCreate')
  @Post('create')
  create(@User() user: AuthTokenPayload, @Body() createUserDto: CreateUserDto) {
    return this.userService.create(createUserDto, user);
  }

  @RolesDecorator(Roles.ADMIN, Roles.CARE_COORDINATOR, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.USERS, 'canCreate')
  @Post('invite')
  invite(
    @User() user: AuthTokenPayload,
    @Body() createUserDto: CreateUserDto,
    @Headers('origin') origin?: string,
  ) {
    return this.userService.inviteUser(createUserDto, user, origin);
  }

  @RolesDecorator(Roles.ADMIN, Roles.CARE_COORDINATOR, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.USERS, 'canCreate')
  @Post('reinvite/:id')
  reinvite(
    @User() user: AuthTokenPayload,
    @Param('id') id: string,
    @Headers('origin') origin?: string,
  ) {
    if (!user.org_id || !user.id) {
      throw new UnauthorizedException('Invalid session');
    }
    return this.userService.reinviteUser(id, user.id, user.org_id, origin);
  }

  //====================Read area====================
  @RolesDecorator(Roles.ADMIN, Roles.CARE_COORDINATOR, Roles.SUPERADMIN)
  @RequirePermission([RbacModule.USERS, RbacModule.DSP_MANAGEMENT], 'canView')
  @UsePipes(listQueryValidationPipe)
  @Get()
  findAll(
    @User() user: AuthTokenPayload,
    @Query('columns[]') columns: string[],
    @Query() params: UserListQueryDto,
  ) {
    const { role, org_id } = user;
    const { optionsOnly } = params;
    if (columns && typeof columns === 'string') {
      columns = [columns];
    }
    if (!org_id || !role) {
      throw new UnauthorizedException('Unauthorized');
    }

    if (optionsOnly === 'true') {
      return this.userService.findAllAsOptions(
        user,
        params.userType,
        params.status,
      );
    }

    const listParams = {
      ...params,
      availableWeekdays: resolveAvailableWeekdaysFromParams(params),
    };

    return this.userService.findAll(
      user,
      paginationOption(listParams as CommonPaginationOptionType),
      columns,
    );
  }

  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.USERS, 'canEdit')
  @Post('assign-client')
  assignClient(
    @Body() assignClientDto: { dspId: string; clientIds: string[] },
    @User() user: AuthTokenPayload,
  ) {
    return this.userService.assignClient(assignClientDto, user);
  }

  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission([RbacModule.USERS, RbacModule.DSP_MANAGEMENT], 'canView')
  @Get('dsp-clients/:id')
  getDSPClients(@Param('id') id: string, @User() user: AuthTokenPayload) {
    return this.userService.findDSPClients(id, user);
  }

  @RolesDecorator(Roles.ADMIN, Roles.CARE_COORDINATOR, Roles.SUPERADMIN)
  @RequirePermission([RbacModule.USERS, RbacModule.DSP_MANAGEMENT], 'canView')
  @Get('many')
  getMany(
    @User() user: AuthTokenPayload,
    @Query('ids[]') ids: string[],
    @Query('columns[]') columns: string[],
  ) {
    if (ids && typeof ids === 'string') {
      ids = [ids];
    }
    if (columns && typeof columns === 'string') {
      columns = [columns];
    }
    return this.userService.findMany(ids, user, columns);
  }

  /** Must be registered before @Get(':id') or `GET /user/chat` is handled as id "chat" and fails validation. */
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN, Roles.DSP)
  // @RequirePermission([RbacModule.USERS, ], 'canView')
  @Get('chat')
  getChatUsers(
    @User() user: AuthTokenPayload,
    @Query() params: CommonPaginationOptionType,
  ) {
    if (!user.org_id || !user.id) {
      throw new UnauthorizedException('Invalid session');
    }
    return this.userService.findUsersForChat(user.id, {
      ...params,
      userId: user.id,
      orgId: user.org_id,
    });
  }

  /** DSP / Family: the user who created this account (`users.created_by`). Must be before `@Get(':id')`. */
  @RolesDecorator(Roles.DSP, Roles.FAMILY)
  @Get('my-chat-admin')
  getMyChatAdmin(@User() user: AuthTokenPayload) {
    if (!user.id) {
      throw new UnauthorizedException('Invalid session');
    }
    return this.userService.getDspInvitingAdmin(user.id);
  }

  /** DSP / Family: Super Admin(s) in org plus inviting admin for new message recipients. */
  @RolesDecorator(Roles.DSP, Roles.FAMILY)
  @Get('my-chat-recipients')
  getMyChatRecipients(@User() user: AuthTokenPayload) {
    if (!user.id || !user.org_id) {
      throw new UnauthorizedException('Invalid session');
    }
    return this.userService.getDspChatRecipients(user.id, user.org_id);
  }

  /** Must be registered before `@Get(':id')`. */
  @RolesDecorator(Roles.ADMIN, Roles.CARE_COORDINATOR, Roles.SUPERADMIN)
  @RequirePermission([RbacModule.USERS, RbacModule.DSP_MANAGEMENT], 'canView')
  @Get('check-user-phone')
  checkUserPhone(
    @User() user: AuthTokenPayload,
    @Query('phone') phone: string,
    @Query('excludeUserId') excludeUserId?: string,
  ) {
    if (!phone?.trim()) {
      throw new BadRequestException('Phone number is required');
    }
    return this.userService.checkUserPhoneAvailable(phone, user, excludeUserId);
  }

  /** Must be registered before `@Get(':id')`. */
  @RolesDecorator(Roles.ADMIN, Roles.CARE_COORDINATOR, Roles.SUPERADMIN)
  @RequirePermission([RbacModule.USERS, RbacModule.DSP_MANAGEMENT], 'canView')
  @Get('check-dsp-phone')
  checkDspPhone(
    @User() user: AuthTokenPayload,
    @Query('phone') phone: string,
    @Query('excludeUserId') excludeUserId?: string,
  ) {
    if (!phone?.trim()) {
      throw new BadRequestException('Phone number is required');
    }
    if (excludeUserId && !isUuidSegment(excludeUserId)) {
      throw new BadRequestException('Invalid excludeUserId');
    }
    return this.userService.checkDspPhoneAvailable(phone, user, excludeUserId);
  }

  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.CERTIFICATIONS_LICENSES, 'canView')
  @Get('certification-licenses')
  getCertificationLicenses(
    @User() user: AuthTokenPayload,
    @Query() params: CommonPaginationOptionType,
  ) {
    return this.userService.listCertificationLicenses(user, params);
  }

  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.CERTIFICATIONS_LICENSES, 'canCreate')
  @Post('certification-licenses')
  createCertificationLicense(
    @User() user: AuthTokenPayload,
    @Body() dto: CreateUserCertificationLicenseDto,
  ) {
    return this.userService.createCertificationLicense(user, dto);
  }

  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.CERTIFICATIONS_LICENSES, 'canEdit')
  @Put('certification-licenses/:id')
  updateCertificationLicense(
    @Param('id') id: string,
    @User() user: AuthTokenPayload,
    @Body() dto: UpdateUserCertificationLicenseDto,
  ) {
    return this.userService.updateCertificationLicense(id, user, dto);
  }

  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.CERTIFICATIONS_LICENSES, 'canDelete')
  @Delete('certification-licenses/:id')
  deleteCertificationLicense(
    @Param('id') id: string,
    @User() user: AuthTokenPayload,
  ) {
    return this.userService.deleteCertificationLicense(id, user);
  }

  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.CONTINUING_EDUCATION, 'canView')
  @Get('continuing-education')
  getContinuingEducation(
    @User() user: AuthTokenPayload,
    @Query() params: CommonPaginationOptionType,
  ) {
    return this.userService.listContinuingEducation(user, params);
  }

  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.CONTINUING_EDUCATION, 'canCreate')
  @Post('continuing-education')
  createContinuingEducation(
    @User() user: AuthTokenPayload,
    @Body() dto: CreateUserContinuingEducationDto,
  ) {
    return this.userService.createContinuingEducation(user, dto);
  }

  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.CONTINUING_EDUCATION, 'canEdit')
  @Put('continuing-education/:id')
  updateContinuingEducation(
    @Param('id') id: string,
    @User() user: AuthTokenPayload,
    @Body() dto: UpdateUserContinuingEducationDto,
  ) {
    return this.userService.updateContinuingEducation(id, user, dto);
  }

  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.CONTINUING_EDUCATION, 'canDelete')
  @Delete('continuing-education/:id')
  deleteContinuingEducation(
    @Param('id') id: string,
    @User() user: AuthTokenPayload,
  ) {
    return this.userService.deleteContinuingEducation(id, user);
  }

  /** Must be registered before `@Get(':id')`. */
  @RolesDecorator(
    Roles.ADMIN,
    Roles.SUPERADMIN,
    Roles.CARE_COORDINATOR,
    Roles.DSP,
    Roles.FAMILY,
  )
  @Get('me')
  getMe(@User() user: AuthTokenPayload) {
    return this.userService.getSelfProfile(user);
  }

  @RolesDecorator(
    Roles.ADMIN,
    Roles.SUPERADMIN,
    Roles.CARE_COORDINATOR,
    Roles.DSP,
    Roles.FAMILY,
  )
  @Put('me')
  updateMe(
    @User() user: AuthTokenPayload,
    @Body() updateSelfProfileDto: UpdateSelfProfileDto,
  ) {
    return this.userService.updateSelfProfile(user, updateSelfProfileDto);
  }

  @RolesDecorator(
    Roles.ADMIN,
    Roles.SUPERADMIN,
    Roles.CARE_COORDINATOR,
    Roles.DSP,
    Roles.FAMILY,
  )
  @Get('me/notification-preferences')
  getMyNotificationPreferences(@User() user: AuthTokenPayload) {
    if (!user.id) {
      throw new UnauthorizedException('Invalid session');
    }
    return this.notificationPreferenceService.getForUser(user.id);
  }

  @RolesDecorator(
    Roles.ADMIN,
    Roles.SUPERADMIN,
    Roles.CARE_COORDINATOR,
    Roles.DSP,
    Roles.FAMILY,
  )
  @Put('me/notification-preferences')
  updateMyNotificationPreferences(
    @User() user: AuthTokenPayload,
    @Body() dto: UpdateNotificationPreferencesDto,
  ) {
    if (!user.id) {
      throw new UnauthorizedException('Invalid session');
    }
    return this.notificationPreferenceService.updateForUser(user.id, dto);
  }

  @RolesDecorator(
    Roles.ADMIN,
    Roles.SUPERADMIN,
    Roles.CARE_COORDINATOR,
    Roles.DSP,
  )
  @Patch('me/security')
  updateMySecuritySettings(
    @User() user: AuthTokenPayload,
    @Body() dto: UpdateSecuritySettingsDto,
  ) {
    return this.userService.updateSelfSecuritySettings(user, dto);
  }

  @RolesDecorator(
    Roles.ADMIN,
    Roles.SUPERADMIN,
    Roles.CARE_COORDINATOR,
    Roles.DSP,
    Roles.FAMILY,
  )
  @Patch('me/language')
  updateMyLanguagePreference(
    @User() user: AuthTokenPayload,
    @Body() dto: UpdateLanguagePreferenceDto,
  ) {
    return this.userService.updateSelfLanguagePreference(user, dto);
  }

  @RolesDecorator(
    Roles.ADMIN,
    Roles.SUPERADMIN,
    Roles.CARE_COORDINATOR,
    Roles.DSP,
    Roles.FAMILY,
  )
  @Put('me/display-preferences')
  updateMyDisplayPreferences(
    @User() user: AuthTokenPayload,
    @Body() dto: UpdateDisplayPreferencesDto,
  ) {
    return this.userService.updateSelfDisplayPreferences(user, dto);
  }

  @RolesDecorator(
    Roles.ADMIN,
    Roles.SUPERADMIN,
    Roles.CARE_COORDINATOR,
    Roles.DSP,
    Roles.FAMILY,
  )
  @Put('me/communication-preferences')
  updateMyCommunicationPreferences(
    @User() user: AuthTokenPayload,
    @Body() dto: UpdateCommunicationPreferencesDto,
  ) {
    return this.userService.updateSelfCommunicationPreferences(user, dto);
  }

  @RolesDecorator(
    Roles.ADMIN,
    Roles.SUPERADMIN,
    Roles.CARE_COORDINATOR,
    Roles.DSP,
    Roles.FAMILY,
  )
  @Put('me/welcome-preferences')
  completeMyWelcomePreferences(
    @User() user: AuthTokenPayload,
    @Body() dto: CompleteWelcomePreferencesDto,
  ) {
    return this.userService.completeSelfWelcomePreferences(user, dto);
  }

  @RolesDecorator(
    Roles.ADMIN,
    Roles.SUPERADMIN,
    Roles.CARE_COORDINATOR,
    Roles.DSP,
  )
  @Get('me/profile-image/download')
  async downloadMyProfileImage(
    @User() user: AuthTokenPayload,
    @Res() res: Response,
  ) {
    if (!user.id) {
      throw new UnauthorizedException('Invalid session');
    }
    const record = await this.userService.findProfileImageFileForDownload(
      user.id,
      user,
    );
    await this.filesService.streamFileToResponse(record, res);
  }

  @RolesDecorator(
    Roles.ADMIN,
    Roles.SUPERADMIN,
    Roles.CARE_COORDINATOR,
    Roles.DSP,
  )
  @Post('me/profile-image')
  @UseInterceptors(
    FileInterceptor('file', createUserProfileImageMulterOptions()),
  )
  uploadMyProfileImage(
    @User() user: AuthTokenPayload,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return this.userService.uploadMyProfileImage(user, file);
  }

  @RolesDecorator(
    Roles.ADMIN,
    Roles.SUPERADMIN,
    Roles.CARE_COORDINATOR,
    Roles.DSP,
  )
  @Delete('me/profile-image')
  removeMyProfileImage(@User() user: AuthTokenPayload) {
    return this.userService.removeMyProfileImage(user);
  }

  //====================DSP care availability====================
  /** Must be registered before `@Get(':id')`. */
  @RolesDecorator(Roles.DSP)
  @Get('me/care-availability')
  getMyCareAvailability(@User() user: AuthTokenPayload) {
    return this.careAvailabilityService.getForUser(
      requireOrgId(user),
      user.id ?? '',
    );
  }

  @RolesDecorator(Roles.DSP)
  @Put('me/care-availability')
  replaceMyCareAvailability(
    @User() user: AuthTokenPayload,
    @Body() dto: UpsertCareAvailabilityDto,
  ) {
    return this.careAvailabilityService.replaceForUser(
      requireOrgId(user),
      user.id ?? '',
      dto,
    );
  }

  @RolesDecorator(Roles.ADMIN, Roles.CARE_COORDINATOR, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.DSP_MANAGEMENT, 'canView')
  @Get(':id/care-availability')
  getCareAvailability(@User() user: AuthTokenPayload, @Param('id') id: string) {
    return this.careAvailabilityService.getForUser(requireOrgId(user), id);
  }

  @RolesDecorator(Roles.ADMIN, Roles.CARE_COORDINATOR, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.DSP_MANAGEMENT, 'canEdit')
  @Put(':id/care-availability')
  replaceCareAvailability(
    @User() user: AuthTokenPayload,
    @Param('id') id: string,
    @Body() dto: UpsertCareAvailabilityDto,
  ) {
    return this.careAvailabilityService.replaceForUser(
      requireOrgId(user),
      id,
      dto,
    );
  }

  @RolesDecorator(Roles.ADMIN, Roles.CARE_COORDINATOR, Roles.SUPERADMIN)
  @RequirePermission([RbacModule.USERS, RbacModule.DSP_MANAGEMENT], 'canView')
  @Get(':id')
  findOne(
    @User() user: AuthTokenPayload,
    @Param('id') id: string,
    @Query('columns[]') columns: string[],
  ) {
    if (columns && typeof columns === 'string') {
      columns = [columns];
    }
    return this.userService.findOne(id, user, columns);
  }

  //====================Update area====================
  @RolesDecorator(Roles.ADMIN, Roles.CARE_COORDINATOR, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.USERS, 'canEdit')
  @Put(':id')
  update(
    @User() user: AuthTokenPayload,
    @Body() updateUserDto: UpdateUserDto,
    @Param('id') id: string,
  ) {
    return this.userService.update(id, updateUserDto, user);
  }

  //====================Delete area====================
  @RolesDecorator(Roles.ADMIN, Roles.SUPERADMIN)
  @RequirePermission(RbacModule.USERS, 'canDelete')
  @Delete(':id')
  remove(@User() user: AuthTokenPayload, @Param('id') id: string) {
    return this.userService.remove(id, user);
  }
}
