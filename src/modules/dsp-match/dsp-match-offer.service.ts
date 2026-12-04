import { createHash, randomBytes } from 'crypto';
import {
  GoneException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { MailService } from '@shared/mail/mail.service';
import {
  ADVISORY_LOCK_KEYS,
  withAdvisoryLock,
} from '@common/utils/advisory-lock.util';
import { DspCareProfile } from '@modules/care-availability/entities/dsp-care-profile.entity';
import { User } from '@modules/user/entities/user.entity';
import { DspMatchMissedEvent } from './entities/dsp-match-missed-event.entity';
import { DspMatchOfferSnooze } from './entities/dsp-match-offer-snooze.entity';
import { DspMatchOfferToken } from './entities/dsp-match-offer-token.entity';

const SNOOZE_MONTHS = 3;
const TOKEN_TTL_DAYS = 14;
const THREE_MONTHS_MS = SNOOZE_MONTHS * 30 * 24 * 60 * 60 * 1000;

@Injectable()
export class DspMatchOfferService {
  private readonly logger = new Logger(DspMatchOfferService.name);

  constructor(
    @InjectRepository(DspMatchMissedEvent)
    private readonly missedRepository: Repository<DspMatchMissedEvent>,
    @InjectRepository(DspMatchOfferSnooze)
    private readonly snoozeRepository: Repository<DspMatchOfferSnooze>,
    @InjectRepository(DspMatchOfferToken)
    private readonly tokenRepository: Repository<DspMatchOfferToken>,
    @InjectRepository(DspCareProfile)
    private readonly profileRepository: Repository<DspCareProfile>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    private readonly mailService: MailService,
    private readonly dataSource: DataSource,
  ) {}

  buildSearchKey(input: {
    orgId: string;
    mode: string;
    latitude: number;
    longitude: number;
    state: string | null;
    county: string | null;
  }): string {
    const payload = [
      input.orgId,
      input.mode,
      input.latitude.toFixed(4),
      input.longitude.toFixed(4),
      (input.state ?? '').trim().toLowerCase(),
      (input.county ?? '').trim().toLowerCase(),
    ].join('|');
    return createHash('sha256').update(payload).digest('hex');
  }

  async recordMissedMatches(input: {
    orgId: string;
    searchKey: string;
    dspUserIds: string[];
  }): Promise<void> {
    if (!input.dspUserIds.length) return;
    const occurredOn = this.utcDateString(new Date());
    const uniqueIds = [...new Set(input.dspUserIds)];

    for (const dspUserId of uniqueIds) {
      try {
        await this.missedRepository
          .createQueryBuilder()
          .insert()
          .into(DspMatchMissedEvent)
          .values({
            orgId: input.orgId,
            dspUserId,
            searchKey: input.searchKey,
            occurredOn,
          })
          .orIgnore()
          .execute();
      } catch (error) {
        this.logger.warn(
          `Missed-match record skipped for dsp=${dspUserId}: ${
            error instanceof Error ? error.message : 'unknown'
          }`,
        );
      }
    }
  }

  /**
   * Scheduled entry point. The advisory lock keeps a second container (each
   * has its own PM2 worker 0) from emailing every DSP a second offer.
   */
  @Cron(CronExpression.EVERY_DAY_AT_7AM)
  async sendDailyOffersCron(): Promise<void> {
    await withAdvisoryLock(
      this.dataSource,
      ADVISORY_LOCK_KEYS.DSP_MATCH_DAILY_OFFERS,
      async () => {
        await this.sendDailyOffers();
      },
    );
  }

  async sendDailyOffers(): Promise<number> {
    const yesterday = this.utcDateString(this.daysAgo(1));
    const rows: Array<{
      orgId: string;
      dspUserId: string;
      matchCount: string;
    }> = await this.missedRepository
      .createQueryBuilder('event')
      .select('event.orgId', 'orgId')
      .addSelect('event.dspUserId', 'dspUserId')
      .addSelect('COUNT(DISTINCT event.searchKey)', 'matchCount')
      .where('event.occurredOn = :yesterday', { yesterday })
      .groupBy('event.orgId')
      .addGroupBy('event.dspUserId')
      .getRawMany();

    let sent = 0;
    for (const row of rows) {
      const matchCount = Number(row.matchCount);
      if (!Number.isFinite(matchCount) || matchCount < 1) continue;
      const delivered = await this.sendOfferIfEligible({
        orgId: row.orgId,
        dspUserId: row.dspUserId,
        matchCount,
        periodOn: yesterday,
      });
      if (delivered) sent += 1;
    }

    this.logger.log(`DSP match offers sent=${sent} period=${yesterday}`);
    return sent;
  }

  async peekOffer(rawToken: string): Promise<{ matchCount: number }> {
    const record = await this.requireFreshToken(rawToken);
    return { matchCount: record.matchCount };
  }

  async respondToOffer(
    rawToken: string,
    choice: 'yes' | 'no',
  ): Promise<{ accepted: boolean }> {
    const record = await this.requireFreshToken(rawToken);

    if (choice === 'yes') {
      const updated = await this.profileRepository.update(
        { orgId: record.orgId, userId: record.dspUserId },
        { acceptingNewClients: true },
      );
      // Local/edge case: token exists but care profile was never created.
      if (!updated.affected) {
        const existing = await this.profileRepository.findOne({
          where: { userId: record.dspUserId },
        });
        if (existing) {
          existing.acceptingNewClients = true;
          existing.orgId = record.orgId;
          await this.profileRepository.save(existing);
        } else {
          await this.profileRepository.save(
            this.profileRepository.create({
              orgId: record.orgId,
              userId: record.dspUserId,
              acceptingNewClients: true,
            }),
          );
        }
      }
    } else {
      const snoozeUntil = new Date(Date.now() + THREE_MONTHS_MS);
      await this.snoozeRepository.save(
        this.snoozeRepository.create({
          dspUserId: record.dspUserId,
          orgId: record.orgId,
          snoozeUntil,
        }),
      );
    }

    record.usedAt = new Date();
    record.decision = choice;
    await this.tokenRepository.save(record);
    this.logger.log(
      `DSP match offer decided choice=${choice} dsp=${record.dspUserId}`,
    );
    return { accepted: choice === 'yes' };
  }

  private async sendOfferIfEligible(input: {
    orgId: string;
    dspUserId: string;
    matchCount: number;
    periodOn: string;
  }): Promise<boolean> {
    const existingToken = await this.tokenRepository.findOne({
      where: { dspUserId: input.dspUserId, periodOn: input.periodOn },
    });
    if (existingToken) return false;

    const snooze = await this.snoozeRepository.findOne({
      where: { dspUserId: input.dspUserId },
    });
    if (snooze && snooze.snoozeUntil.getTime() > Date.now()) {
      return false;
    }

    const profile = await this.profileRepository.findOne({
      where: { orgId: input.orgId, userId: input.dspUserId },
    });
    if (!profile || profile.acceptingNewClients) {
      return false;
    }

    const user = await this.userRepository.findOne({
      where: { id: input.dspUserId },
      select: ['id', 'email', 'firstName', 'deletedAt'],
    });
    if (!user?.email || user.deletedAt) {
      return false;
    }

    const rawToken = randomBytes(32).toString('base64url');
    const frontendBase =
      process.env.FRONTEND_URL?.replace(/\/$/, '') ||
      process.env.FRONTEND_BASE_URL?.replace(/\/$/, '') ||
      'http://localhost:5173';
    // Single landing URL — Yes/No are chosen on the page, not via link scanners.
    const offerUrl = `${frontendBase}/dsp-match-offer/${rawToken}`;

    try {
      await this.mailService.sendDspMatchOfferMail({
        to: user.email,
        firstName: user.firstName || 'there',
        matchCount: input.matchCount,
        offerUrl,
      });
    } catch (error) {
      this.logger.warn(
        `DSP match offer email failed dsp=${input.dspUserId}: ${
          error instanceof Error ? error.message : 'unknown'
        }`,
      );
      return false;
    }

    // Persist token only after a successful send so SMTP failures can retry.
    await this.tokenRepository.save(
      this.tokenRepository.create({
        orgId: input.orgId,
        dspUserId: input.dspUserId,
        tokenHash: this.hashToken(rawToken),
        matchCount: input.matchCount,
        periodOn: input.periodOn,
        expiresAt: this.daysFromNow(TOKEN_TTL_DAYS),
      }),
    );
    return true;
  }

  private async requireFreshToken(
    rawToken: string,
  ): Promise<DspMatchOfferToken> {
    const tokenHash = this.hashToken(rawToken.trim());
    const record = await this.tokenRepository.findOne({ where: { tokenHash } });
    if (!record) {
      throw new NotFoundException('This offer link is not valid');
    }
    if (record.usedAt) {
      throw new GoneException('This offer link was already used');
    }
    if (record.expiresAt.getTime() <= Date.now()) {
      throw new GoneException('This offer link has expired');
    }
    return record;
  }

  private hashToken(value: string): string {
    return createHash('sha256').update(value).digest('hex');
  }

  private utcDateString(date: Date): string {
    return date.toISOString().slice(0, 10);
  }

  private daysAgo(days: number): Date {
    const date = new Date();
    date.setUTCDate(date.getUTCDate() - days);
    return date;
  }

  private daysFromNow(days: number): Date {
    const date = new Date();
    date.setUTCDate(date.getUTCDate() + days);
    return date;
  }
}
