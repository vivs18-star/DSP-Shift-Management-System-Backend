import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { User } from '@modules/user/entities/user.entity';
import { MailModule } from '@shared/mail/mail.module';
import { AiAuditCollector } from './ai-audit.collector';
import { AiAuditController } from './ai-audit.controller';
import { AiAuditScheduler } from './ai-audit.scheduler';
import { AiAuditService } from './ai-audit.service';
import { AiAuditResult } from './entities/ai-audit-result.entity';
import { AiAuditRun } from './entities/ai-audit-run.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([AiAuditRun, AiAuditResult, User, RolePermission]),
    MailModule,
  ],
  controllers: [AiAuditController],
  providers: [AiAuditService, AiAuditCollector, AiAuditScheduler],
  exports: [AiAuditService],
})
export class AiAuditModule {}
