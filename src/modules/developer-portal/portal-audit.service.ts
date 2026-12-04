import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AppLogger } from '@common/logger/app.logger';
import { PortalAuditLog } from './entities/portal-audit-log.entity';
import { PortalAuditAction } from './developer-portal.constants';
import type { PortalSessionContext } from './developer-portal.types';

export interface PortalAuditEntry {
  action: PortalAuditAction;
  targetOrgId?: string | null;
  targetPortalUserId?: string | null;
  details?: Record<string, unknown>;
}

/** Writes the audit trail for privileged / cross-org portal actions. */
@Injectable()
export class PortalAuditService {
  constructor(
    @InjectRepository(PortalAuditLog)
    private readonly auditRepository: Repository<PortalAuditLog>,
    private readonly logger: AppLogger,
  ) {}

  /**
   * Persists one audit row. Failing to audit a privileged action must fail
   * the action, so errors propagate to the caller.
   */
  async record(
    actor: PortalSessionContext,
    entry: PortalAuditEntry,
  ): Promise<PortalAuditLog> {
    const targetOrgId = entry.targetOrgId ?? null;
    const crossOrg =
      targetOrgId !== null &&
      (actor.orgId === null || actor.orgId !== targetOrgId);
    try {
      return await this.auditRepository.save(
        this.auditRepository.create({
          actorPortalUserId: actor.userId,
          actorRole: actor.role,
          actorOrgId: actor.orgId,
          action: entry.action,
          targetOrgId,
          targetPortalUserId: entry.targetPortalUserId ?? null,
          crossOrg,
          details: entry.details ?? null,
        }),
      );
    } catch (error) {
      this.logger.error(
        'Failed to save portal audit log',
        error instanceof Error ? error : { detail: String(error) },
      );
      throw error;
    }
  }
}
