import { BadRequestException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Patient } from '@modules/patient/entities/patient.entity';
import { User } from '@modules/user/entities/user.entity';
import { Visit } from '@modules/visit/entities/visit.entity';
import {
  CreateMedicationLogEntryDto,
  MedicationLogDateQueryDto,
} from './dto/medication-support.dto';
import {
  MedicationLogEntry,
  MedicationSignerRole,
} from './entities/medication-log-entry.entity';
import {
  MED_SUPPORT_JWT_TYP,
  type MedSupportSessionPayload,
} from './med-support-session.types';
import {
  currentTimeString,
  formatDisplayDate,
  MedicationSupportService,
  normalizeDateParam,
  resolveEntryTime,
} from './medication-support.service';

const SIGNATURE = 'data:image/png;base64,iVBORw0KGgo=';

describe('MedicationSupportService', () => {
  let service: MedicationSupportService;
  let patientRepo: Record<string, jest.Mock>;
  let entryRepo: Record<string, jest.Mock>;

  const patient = {
    id: 'patient-1',
    orgId: 'org-1',
    firstName: 'Ben',
    medicationSupportRequired: true,
    medicationSupportAccessToken: 'token-1',
    medicationSupportPasswordHash: 'hash',
  } as Patient;

  const session: MedSupportSessionPayload = {
    typ: MED_SUPPORT_JWT_TYP,
    patientId: 'patient-1',
    orgId: 'org-1',
    accessToken: 'token-1',
    signerName: 'Family Member',
    signerRole: MedicationSignerRole.FAMILY,
  };

  beforeEach(async () => {
    patientRepo = { findOne: jest.fn().mockResolvedValue(patient) };
    entryRepo = {
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn(),
      create: jest.fn((data: Partial<MedicationLogEntry>) => ({ ...data })),
      save: jest.fn((data: MedicationLogEntry) =>
        Promise.resolve({ id: 'entry-1', createdAt: new Date(), ...data }),
      ),
      remove: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MedicationSupportService,
        { provide: getRepositoryToken(Patient), useValue: patientRepo },
        {
          provide: getRepositoryToken(MedicationLogEntry),
          useValue: entryRepo,
        },
        {
          provide: getRepositoryToken(Visit),
          useValue: { findOne: jest.fn() },
        },
        {
          provide: getRepositoryToken(User),
          useValue: { findOne: jest.fn() },
        },
        { provide: JwtService, useValue: { sign: jest.fn() } },
        { provide: ConfigService, useValue: { get: jest.fn() } },
      ],
    }).compile();

    service = module.get(MedicationSupportService);
  });

  describe('sign without giving medication', () => {
    it('records the signing time when no time is supplied', async () => {
      const result = await service.createPublicEntry('token-1', session, {
        signOffOnly: true,
        byName: 'Family Member',
        signature: SIGNATURE,
      });

      expect(result.isSignOff).toBe(true);
      expect(result.timeGiven).toMatch(/^\d{2}:\d{2}$/);
      expect(entryRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          isSignOff: true,
          medicationGiven: '',
          dosageGiven: '',
          timeGiven: expect.stringMatching(/^\d{2}:\d{2}$/),
        }),
      );
    });

    it('keeps a time the signer entered', async () => {
      const result = await service.createPublicEntry('token-1', session, {
        signOffOnly: true,
        timeGiven: '14:05',
        byName: 'Family Member',
        signature: SIGNATURE,
      });
      expect(result.timeGiven).toBe('14:05');
    });

    it('keeps the original sign-off time when an edit leaves it blank', async () => {
      entryRepo.findOne.mockResolvedValue({
        id: 'entry-1',
        patientId: 'patient-1',
        orgId: 'org-1',
        logDate: '2026-08-20',
        isSignOff: true,
        timeGiven: '09:15',
        signerName: session.signerName,
        signerRole: session.signerRole,
        voidedAt: null,
      });
      const result = await service.updatePublicEntry(
        'token-1',
        session,
        'entry-1',
        {
          signOffOnly: true,
          byName: 'Family Member',
          signature: SIGNATURE,
        },
      );
      expect(result.timeGiven).toBe('09:15');
    });

    it('still requires a time for medication entries', async () => {
      await expect(
        service.createPublicEntry('token-1', session, {
          medicationGiven: 'Dolo',
          dosageGiven: '1',
          byName: 'Family Member',
          signature: SIGNATURE,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('log date', () => {
    it('filters the shared-link log by the requested date', async () => {
      entryRepo.find.mockResolvedValue([
        {
          id: 'entry-1',
          logDate: '2026-08-19',
          medicationGiven: 'Dolo',
          dosageGiven: '1',
          timeGiven: '11:20',
          byName: 'Uttam',
          signerName: 'Uttam',
          signerRole: MedicationSignerRole.EXTERNAL_DSP,
          isSignOff: false,
          signature: SIGNATURE,
          voidedAt: null,
          createdAt: new Date(),
        },
      ]);

      const result = await service.getTodayPublic(
        'token-1',
        session,
        '2026-08-19',
      );

      expect(entryRepo.find).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ logDate: '2026-08-19' }),
        }),
      );
      expect(result.logDate).toBe('2026-08-19');
      expect(result.logDateDisplay).toBe('08/19/26');
      expect(result.isToday).toBe(false);
      expect(result.entries[0].logDateDisplay).toBe('08/19/26');
    });

    it('defaults to today', async () => {
      const result = await service.getTodayPublic('token-1', session);
      expect(result.logDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(result.isToday).toBe(true);
    });

    it('print payload honors the date', async () => {
      const result = await service.getPrintPayload(
        'token-1',
        session,
        '2026-08-20',
      );
      expect(result.logDate).toBe('2026-08-20');
      expect(result.logDateDisplay).toBe('08/20/26');
    });

    it('rejects invalid dates', async () => {
      await expect(
        service.getTodayPublic('token-1', session, '2026-02-30'),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        service.getTodayPublic('token-1', session, '08/20/2026'),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });
});

describe('medication support helpers', () => {
  it('formats dates as MM/DD/YY', () => {
    expect(formatDisplayDate('2026-08-20')).toBe('08/20/26');
    expect(formatDisplayDate('not-a-date')).toBe('not-a-date');
  });

  it('normalizes the date param', () => {
    expect(normalizeDateParam(' 2026-08-20 ')).toBe('2026-08-20');
    expect(() => normalizeDateParam('2026-13-01')).toThrow(
      BadRequestException,
    );
  });

  it('formats the current time as 24h HH:mm in the log time zone', () => {
    // 2026-08-20T19:05:00Z is 14:05 in America/Chicago (CDT, UTC-5).
    expect(
      currentTimeString('America/Chicago', new Date('2026-08-20T19:05:00Z')),
    ).toBe('14:05');
    expect(
      resolveEntryTime(
        { signOffOnly: true },
        new Date('2026-08-20T05:00:00Z'),
      ),
    ).toBe('00:00');
  });
});

describe('medication support DTOs', () => {
  it('allows sign-off without a time', async () => {
    const dto = plainToInstance(CreateMedicationLogEntryDto, {
      signOffOnly: true,
      byName: 'Family Member',
      signature: SIGNATURE,
    });
    await expect(validate(dto)).resolves.toHaveLength(0);
  });

  it('requires a time for medication entries', async () => {
    const dto = plainToInstance(CreateMedicationLogEntryDto, {
      medicationGiven: 'Dolo',
      dosageGiven: '1',
      byName: 'Family Member',
      signature: SIGNATURE,
    });
    const errors = await validate(dto);
    expect(errors.map((e) => e.property)).toContain('timeGiven');
  });

  it('validates the date query as YYYY-MM-DD', async () => {
    const valid = plainToInstance(MedicationLogDateQueryDto, {
      date: '2026-08-20',
    });
    await expect(validate(valid)).resolves.toHaveLength(0);
    const errors = await validate(
      plainToInstance(MedicationLogDateQueryDto, { date: '08/20/26' }),
    );
    expect(errors).toHaveLength(1);
  });
});
