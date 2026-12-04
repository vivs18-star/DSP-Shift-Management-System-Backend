import { GoneException, NotFoundException } from '@nestjs/common';
import { DspMatchOfferService } from './dsp-match-offer.service';
import { ADVISORY_LOCK_KEYS } from '@common/utils/advisory-lock.util';

describe('DspMatchOfferService', () => {
  const missedRepository = {
    createQueryBuilder: jest.fn(),
  };
  const snoozeRepository = {
    findOne: jest.fn(),
    save: jest.fn(),
    create: jest.fn((row: Record<string, unknown>) => row),
  };
  const tokenRepository = {
    findOne: jest.fn(),
    save: jest.fn(),
    create: jest.fn((row: Record<string, unknown>) => row),
  };
  const profileRepository = {
    findOne: jest.fn(),
    update: jest.fn(),
    save: jest.fn(),
    create: jest.fn((row: Record<string, unknown>) => row),
  };
  const userRepository = {
    findOne: jest.fn(),
  };
  const mailService = {
    sendDspMatchOfferMail: jest.fn(),
  };
  const lockRunner = {
    connect: jest.fn().mockResolvedValue(undefined),
    query: jest.fn(),
    release: jest.fn().mockResolvedValue(undefined),
  };
  const dataSource = {
    createQueryRunner: jest.fn(() => lockRunner),
  };

  let service: DspMatchOfferService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new DspMatchOfferService(
      missedRepository as never,
      snoozeRepository as never,
      tokenRepository as never,
      profileRepository as never,
      userRepository as never,
      mailService as never,
      dataSource as never,
    );
  });

  describe('sendDailyOffersCron', () => {
    const mockLock = (locked: boolean) => {
      lockRunner.query.mockImplementation((sql: string) =>
        Promise.resolve(
          sql.includes('pg_try_advisory_lock')
            ? [{ locked }]
            : [{ pg_advisory_unlock: true }],
        ),
      );
    };

    it('sends offers when this container wins the advisory lock', async () => {
      mockLock(true);
      const send = jest.spyOn(service, 'sendDailyOffers').mockResolvedValue(0);

      await service.sendDailyOffersCron();

      expect(send).toHaveBeenCalledTimes(1);
      expect(lockRunner.query).toHaveBeenCalledWith(
        'SELECT pg_try_advisory_lock($1) AS locked',
        [ADVISORY_LOCK_KEYS.DSP_MATCH_DAILY_OFFERS],
      );
      expect(lockRunner.release).toHaveBeenCalledTimes(1);
    });

    it('skips the run when another container holds the lock', async () => {
      mockLock(false);
      const send = jest.spyOn(service, 'sendDailyOffers').mockResolvedValue(0);

      await service.sendDailyOffersCron();

      expect(send).not.toHaveBeenCalled();
      expect(lockRunner.release).toHaveBeenCalledTimes(1);
    });
  });

  it('builds a stable non-address search key', () => {
    const first = service.buildSearchKey({
      orgId: 'org-1',
      mode: 'NORMAL',
      latitude: 45.12344,
      longitude: -122.98765,
      state: 'Oregon',
      county: 'Multnomah',
    });
    const second = service.buildSearchKey({
      orgId: 'org-1',
      mode: 'NORMAL',
      latitude: 45.12341,
      longitude: -122.98765,
      state: 'Oregon',
      county: 'Multnomah',
    });
    expect(first).toHaveLength(64);
    expect(first).toBe(second);
    expect(first).not.toContain('Oregon');
  });

  it('turns accepting new clients on for yes', async () => {
    tokenRepository.findOne.mockResolvedValue({
      orgId: 'org-1',
      dspUserId: 'dsp-1',
      matchCount: 3,
      usedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
    });
    profileRepository.update.mockResolvedValue({ affected: 1 });

    const result = await service.respondToOffer('token-yes', 'yes');

    expect(result).toEqual({ accepted: true });
    expect(profileRepository.update).toHaveBeenCalledWith(
      { orgId: 'org-1', userId: 'dsp-1' },
      { acceptingNewClients: true },
    );
    expect(profileRepository.save).not.toHaveBeenCalled();
    expect(snoozeRepository.save).not.toHaveBeenCalled();
  });

  it('creates a care profile when yes finds none to update', async () => {
    tokenRepository.findOne.mockResolvedValue({
      orgId: 'org-1',
      dspUserId: 'dsp-1',
      matchCount: 3,
      usedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
    });
    profileRepository.update.mockResolvedValue({ affected: 0 });
    profileRepository.findOne.mockResolvedValue(null);

    const result = await service.respondToOffer('token-yes-missing', 'yes');

    expect(result).toEqual({ accepted: true });
    expect(profileRepository.create).toHaveBeenCalledWith({
      orgId: 'org-1',
      userId: 'dsp-1',
      acceptingNewClients: true,
    });
    expect(profileRepository.save).toHaveBeenCalled();
  });

  it('snoozes alerts for 3 months on no', async () => {
    const now = Date.now();
    const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(now);
    tokenRepository.findOne.mockResolvedValue({
      orgId: 'org-1',
      dspUserId: 'dsp-1',
      matchCount: 2,
      usedAt: null,
      expiresAt: new Date(now + 60_000),
    });

    const result = await service.respondToOffer('token-no', 'no');

    expect(result).toEqual({ accepted: false });
    expect(profileRepository.update).not.toHaveBeenCalled();
    expect(snoozeRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({
        dspUserId: 'dsp-1',
        orgId: 'org-1',
        snoozeUntil: new Date(now + 3 * 30 * 24 * 60 * 60 * 1000),
      }),
    );
    nowSpy.mockRestore();
  });

  it('rejects missing and used tokens', async () => {
    tokenRepository.findOne.mockResolvedValue(null);
    await expect(service.peekOffer('missing')).rejects.toBeInstanceOf(
      NotFoundException,
    );

    tokenRepository.findOne.mockResolvedValue({
      usedAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
    });
    await expect(service.peekOffer('used')).rejects.toBeInstanceOf(
      GoneException,
    );
  });

  it('saves the offer token only after email send succeeds', async () => {
    tokenRepository.findOne.mockResolvedValue(null);
    snoozeRepository.findOne.mockResolvedValue(null);
    profileRepository.findOne.mockResolvedValue({
      acceptingNewClients: false,
    });
    userRepository.findOne.mockResolvedValue({
      id: 'dsp-1',
      email: 'dsp@example.test',
      firstName: 'Pat',
      deletedAt: null,
    });
    mailService.sendDspMatchOfferMail.mockResolvedValue(undefined);

    const delivered = await (
      service as unknown as {
        sendOfferIfEligible: (input: {
          orgId: string;
          dspUserId: string;
          matchCount: number;
          periodOn: string;
        }) => Promise<boolean>;
      }
    ).sendOfferIfEligible({
      orgId: 'org-1',
      dspUserId: 'dsp-1',
      matchCount: 2,
      periodOn: '2026-10-29',
    });

    expect(delivered).toBe(true);
    expect(mailService.sendDspMatchOfferMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'dsp@example.test',
        offerUrl: expect.stringMatching(/\/dsp-match-offer\/[^?]+$/),
      }),
    );
    expect(tokenRepository.save).toHaveBeenCalled();
  });

  it('does not save a token when email send fails so cron can retry', async () => {
    tokenRepository.findOne.mockResolvedValue(null);
    snoozeRepository.findOne.mockResolvedValue(null);
    profileRepository.findOne.mockResolvedValue({
      acceptingNewClients: false,
    });
    userRepository.findOne.mockResolvedValue({
      id: 'dsp-1',
      email: 'dsp@example.test',
      firstName: 'Pat',
      deletedAt: null,
    });
    mailService.sendDspMatchOfferMail.mockRejectedValue(new Error('smtp down'));

    const delivered = await (
      service as unknown as {
        sendOfferIfEligible: (input: {
          orgId: string;
          dspUserId: string;
          matchCount: number;
          periodOn: string;
        }) => Promise<boolean>;
      }
    ).sendOfferIfEligible({
      orgId: 'org-1',
      dspUserId: 'dsp-1',
      matchCount: 2,
      periodOn: '2026-10-29',
    });

    expect(delivered).toBe(false);
    expect(tokenRepository.save).not.toHaveBeenCalled();
  });
});
