import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FormSubmission } from './entities/form-submission.entity';
import { FormTemplate } from '@modules/form-template/entities/form-template.entity';
import { FormTemplateVersion } from '@modules/form-template/entities/form-template-version.entity';
import { FilesModule } from '@modules/files/files.module';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { User } from '@modules/user/entities/user.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { CaregiverPatient } from '@modules/caregiver-patient/entities/caregiver-patient.entity';
import { FormSubmissionService } from './form-submission.service';
import { FormSubmissionController } from './form-submission.controller';

@Module({
  imports: [
    FilesModule,
    TypeOrmModule.forFeature([
      FormSubmission,
      FormTemplate,
      FormTemplateVersion,
      User,
      RolePermission,
      Patient,
      CaregiverPatient,
    ]),
  ],
  controllers: [FormSubmissionController],
  providers: [FormSubmissionService],
  exports: [FormSubmissionService],
})
export class FormSubmissionModule {}
