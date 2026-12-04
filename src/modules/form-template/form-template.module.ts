import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FormTemplate } from './entities/form-template.entity';
import { FormTemplateVersion } from './entities/form-template-version.entity';
import { FormSubmission } from '@modules/form-submission/entities/form-submission.entity';
import { Role } from '@modules/roles/entities/role.entity';
import { User } from '@modules/user/entities/user.entity';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { FormFolder } from '@modules/form-folder/entities/form-folder.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { CaregiverPatient } from '@modules/caregiver-patient/entities/caregiver-patient.entity';
import { ActionItemModule } from '@modules/action-item/action-item.module';
import { NotificationModule } from '@modules/notification/notification.module';
import { FormTemplateService } from './form-template.service';
import { FormTemplateController } from './form-template.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      FormTemplate,
      FormTemplateVersion,
      FormSubmission,
      User,
      Role,
      RolePermission,
      FormFolder,
      Patient,
      CaregiverPatient,
    ]),
    ActionItemModule,
    NotificationModule,
  ],
  controllers: [FormTemplateController],
  providers: [FormTemplateService],
  exports: [FormTemplateService],
})
export class FormTemplateModule {}
