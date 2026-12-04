import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FileRecord } from '@modules/files/entities/file-record.entity';
import { NotificationModule } from '@modules/notification/notification.module';
import { Organization } from '@modules/organization/entities/organization.entity';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { User } from '@modules/user/entities/user.entity';
import { MailModule } from '@shared/mail/mail.module';
import { DocumentValidationAiReviewer } from './document-validation-ai.reviewer';
import { DocumentValidationController } from './document-validation.controller';
import { DocumentValidationScheduler } from './document-validation.scheduler';
import { DocumentValidationService } from './document-validation.service';
import { DocumentValidationFinding } from './entities/document-validation-finding.entity';
import { DocumentValidationRun } from './entities/document-validation-run.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      DocumentValidationRun,
      DocumentValidationFinding,
      FileRecord,
      Organization,
      User,
      RolePermission,
    ]),
    NotificationModule,
    MailModule,
  ],
  controllers: [DocumentValidationController],
  providers: [
    DocumentValidationService,
    DocumentValidationAiReviewer,
    DocumentValidationScheduler,
  ],
  exports: [DocumentValidationService],
})
export class DocumentValidationModule {}
