import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import {
  SystemConfig,
  SystemConfigCategory,
} from '@modules/system-config/entities/system-config.entity';
import { Patient } from '@modules/patient/entities/patient.entity';
import { User } from '@modules/user/entities/user.entity';
import { ActionItemService } from '@modules/action-item/action-item.service';
import {
  findKeywordMatches,
  type KeywordMatch,
  type KeywordScanSource,
} from './incident-keyword-scan.util';

export interface ScanAndAlertParams {
  orgId: string;
  visitId: string;
  dspId: string | null;
  clientId: string | null;
  sources: KeywordScanSource[];
}

@Injectable()
export class IncidentKeywordScanService {
  private readonly logger = new Logger(IncidentKeywordScanService.name);

  constructor(
    @InjectRepository(SystemConfig)
    private readonly systemConfigRepo: Repository<SystemConfig>,
    @InjectRepository(Patient)
    private readonly patientRepo: Repository<Patient>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    private readonly actionItemService: ActionItemService,
  ) {}

  /**
   * Scans the given note/text sources against the org's configured incident
   * keywords and, on any match, creates/upserts a Phase 7 keyword alert via
   * the Action Center pipeline. Swallows internal errors (best-effort side
   * effect on a note save) — callers should not let this block the save.
   */
  async scanAndAlert(params: ScanAndAlertParams): Promise<void> {
    try {
      const keywords = await this.getActiveKeywords(params.orgId);
      if (keywords.length === 0) return;

      const matches = findKeywordMatches(keywords, params.sources);
      if (matches.length === 0) return;

      const [client, dsp] = await Promise.all([
        params.clientId
          ? this.patientRepo.findOne({ where: { id: params.clientId } })
          : Promise.resolve(null),
        params.dspId
          ? this.userRepo.findOne({ where: { id: params.dspId } })
          : Promise.resolve(null),
      ]);

      const clientName = this.formatName(
        client?.firstName,
        client?.lastName,
        'Client',
      );
      const dspName = this.formatName(dsp?.firstName, dsp?.lastName, 'DSP');

      await this.actionItemService.createIncidentKeywordAlert({
        orgId: params.orgId,
        visitId: params.visitId,
        dspId: params.dspId,
        clientId: params.clientId,
        title: `We detected a potential incident with ${clientName} and ${dspName}`,
        details: this.formatDetails(matches),
        context: {
          actionType: 'INCIDENT_KEYWORD_DETECTED',
          clientName,
          dspName,
          matches,
        },
      });
    } catch (error) {
      this.logger.warn(
        `Incident keyword scan failed for visit ${params.visitId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  private async getActiveKeywords(orgId: string): Promise<string[]> {
    const rows = await this.systemConfigRepo.find({
      where: {
        orgId,
        category: SystemConfigCategory.INCIDENT_KEYWORD,
        isActive: true,
        deletedAt: IsNull(),
      },
      select: ['label'],
    });
    return rows.map((row) => row.label);
  }

  private formatDetails(matches: KeywordMatch[]): string {
    return matches
      .map((m) => `Matched "${m.keyword}" in ${m.source}: "${m.excerpt}"`)
      .join('\n');
  }

  private formatName(
    firstName: string | null | undefined,
    lastName: string | null | undefined,
    fallback: string,
  ): string {
    return [firstName, lastName].filter(Boolean).join(' ').trim() || fallback;
  }
}
