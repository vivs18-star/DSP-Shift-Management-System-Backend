import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Organization } from '@modules/organization/entities/organization.entity';
import { PortalUser } from './entities/portal-user.entity';
import { PortalAuditLog } from './entities/portal-audit-log.entity';
import { DeveloperPortalService } from './developer-portal.service';
import { PortalTokenService } from './portal-token.service';
import { PortalAuditService } from './portal-audit.service';
import { PortalAuthGuard } from './guards/portal-auth.guard';
import {
  DeveloperPortalAdminController,
  DeveloperPortalAuthController,
  DeveloperPortalTeamController,
} from './developer-portal.controller';

/**
 * Developer Portal authentication and tenant-scoped roles (#836).
 * Uses its own JwtModule instance: the signing secret and audience are passed
 * per call by PortalTokenService, so portal and DSP/Admin tokens never mix.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([PortalUser, PortalAuditLog, Organization]),
    JwtModule.register({}),
  ],
  controllers: [
    DeveloperPortalAuthController,
    DeveloperPortalTeamController,
    DeveloperPortalAdminController,
  ],
  providers: [
    DeveloperPortalService,
    PortalTokenService,
    PortalAuditService,
    PortalAuthGuard,
  ],
  exports: [PortalTokenService, PortalAuthGuard, PortalAuditService],
})
export class DeveloperPortalModule {}
