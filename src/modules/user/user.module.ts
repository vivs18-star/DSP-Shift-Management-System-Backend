import { Module } from '@nestjs/common';
import { UserService } from './user.service';
import { UserController } from './user.controller';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from './entities/user.entity';
import { QueryBuilderModule } from '@common/utils/queryBuilder/queryBuilder.module';
import { Role } from '@modules/roles/entities/role.entity';
import { OrgUser } from '@modules/org-user/entities/org-user.entity';
import { MailModule } from '@shared/mail/mail.module';
import { CaregiverPatient } from '@modules/caregiver-patient/entities/caregiver-patient.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { ResponsiblePartyPatient } from '@modules/responsible-party-patient/entities/responsible-party-patient.entity';
import { NotificationModule } from '@modules/notification/notification.module';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { Visit } from '@modules/visit/entities/visit.entity';
import { UserCertificationLicense } from './entities/user-certification-license.entity';
import { UserContinuingEducation } from './entities/user-continuing-education.entity';
import { FileRecord } from '@modules/files/entities/file-record.entity';
import { FilesModule } from '@modules/files/files.module';
import { CareAvailabilityModule } from '@modules/care-availability/care-availability.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      User,
      Role,
      OrgUser,
      CaregiverPatient,
      Patient,
      ResponsiblePartyPatient,
      RolePermission,
      Visit,
      UserCertificationLicense,
      UserContinuingEducation,
      FileRecord,
    ]),
    QueryBuilderModule,
    MailModule,
    NotificationModule,
    FilesModule,
    CareAvailabilityModule,
  ],
  controllers: [UserController],
  exports: [UserService],
  providers: [UserService],
})
export class UserModule {}
