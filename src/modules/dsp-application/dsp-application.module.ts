import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Organization } from '@modules/organization/entities/organization.entity';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { SystemConfig } from '@modules/system-config/entities/system-config.entity';
import { User } from '@modules/user/entities/user.entity';
import { UserModule } from '@modules/user/user.module';
import { CareAvailabilityModule } from '@modules/care-availability/care-availability.module';
import { MailModule } from '../../shared/mail/mail.module';
import { DspApplication } from './entities/dsp-application.entity';
import { DspApplicationSelection } from './entities/dsp-application-selection.entity';
import { DspApplicationService } from './dsp-application.service';
import { DspApplicationConvertService } from './dsp-application-convert.service';
import { DspApplicationInviteEmailService } from './dsp-application-invite-email.service';
import { DspApplicationPublicController } from './dsp-application-public.controller';
import { DspApplicationAdminController } from './dsp-application-admin.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      DspApplication,
      DspApplicationSelection,
      Organization,
      SystemConfig,
      User,
      RolePermission,
    ]),
    UserModule,
    CareAvailabilityModule,
    MailModule,
  ],
  controllers: [DspApplicationPublicController, DspApplicationAdminController],
  providers: [
    DspApplicationService,
    DspApplicationConvertService,
    DspApplicationInviteEmailService,
  ],
  exports: [DspApplicationService],
})
export class DspApplicationModule {}
