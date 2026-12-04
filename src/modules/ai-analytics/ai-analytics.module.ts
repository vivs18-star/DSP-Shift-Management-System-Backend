import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwtAuthGuard } from '@common/guards/jwt-auth.guard';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { ActionItem } from '@modules/action-item/entities/action-item.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { SupportTicket } from '@modules/support-tickets/entities/support-ticket.entity';
import { User } from '@modules/user/entities/user.entity';
import { UserCertificationLicense } from '@modules/user/entities/user-certification-license.entity';
import { DspAvailability } from '@modules/dsp-availability/entities/dsp-availability.entity';
import { Visit } from '@modules/visit/entities/visit.entity';
import { DashboardModule } from '@modules/dashboard/dashboard.module';
import { AiAssistModule } from '@modules/ai-assist/ai-assist.module';
import { VisitModule } from '@modules/visit/visit.module';
import { AiAnalyticsLookupProvider } from './ai-analytics-lookup.provider';
import { AiAnalyticsSqlProvider } from './ai-analytics-sql.provider';
import { AiAnalyticsSession } from './entities/ai-analytics-session.entity';
import { AiAnalyticsController } from './ai-analytics.controller';
import { AiAnalyticsService } from './ai-analytics.service';
import { AiAnalyticsAgentClient } from './ai-analytics-agent.client';
import { AiAnalyticsSessionService } from './ai-analytics-session.service';
import { AiAnalyticsToolRegistry } from './tools/registry';
import { AiAnalyticsToolsGuard } from './guards/ai-analytics-tools.guard';
import { AiAnalyticsPrincipalService } from './ai-analytics-principal.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      AiAnalyticsSession,
      RolePermission,
      User,
      Visit,
      ActionItem,
      SupportTicket,
      Patient,
      UserCertificationLicense,
      DspAvailability,
    ]),
    DashboardModule,
    forwardRef(() => AiAssistModule),
    forwardRef(() => VisitModule),
  ],
  controllers: [AiAnalyticsController],
  providers: [
    AiAnalyticsService,
    AiAnalyticsLookupProvider,
    AiAnalyticsSqlProvider,
    AiAnalyticsAgentClient,
    AiAnalyticsSessionService,
    AiAnalyticsToolRegistry,
    AiAnalyticsToolsGuard,
    AiAnalyticsPrincipalService,
    JwtAuthGuard,
  ],
  exports: [AiAnalyticsService, AiAnalyticsToolRegistry],
})
export class AiAnalyticsModule {}
