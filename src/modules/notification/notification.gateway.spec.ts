import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { AppLogger } from '@common/logger/app.logger';
import {
  NotificationGateway,
  describeSocketTokenRejection,
} from './notification.gateway';
import { NotificationPreferenceService } from './notification-preference.service';

describe('NotificationGateway', () => {
  let gateway: NotificationGateway;
  let jwtService: { verify: jest.Mock };
  let logger: { error: jest.Mock; log: jest.Mock; warn: jest.Mock };

  beforeEach(async () => {
    jwtService = { verify: jest.fn() };
    logger = { error: jest.fn(), log: jest.fn(), warn: jest.fn() };
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        NotificationGateway,
        {
          provide: JwtService,
          useValue: jwtService,
        },
        {
          provide: AppLogger,
          useValue: logger,
        },
        {
          provide: NotificationPreferenceService,
          useValue: { filterUserIdsByCategory: jest.fn() },
        },
      ],
    }).compile();

    gateway = module.get<NotificationGateway>(NotificationGateway);
  });

  it('should be defined', () => {
    expect(gateway).toBeDefined();
  });

  const socket = () => ({
    id: 'sock-1',
    handshake: { auth: { token: 'tok' }, headers: {} },
    join: jest.fn().mockResolvedValue(undefined),
    disconnect: jest.fn(),
    data: {} as Record<string, unknown>,
  });

  it('MED-SEC-18: disconnects a medication-support token with a logged reason', async () => {
    jwtService.verify.mockReturnValue({ typ: 'med_support', patientId: 'p1' });
    const client = socket();

    await gateway.handleConnection(client as never);

    expect(client.disconnect).toHaveBeenCalled();
    expect(client.join).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringMatching(/med_support/),
    );
  });

  it('joins the user room for an access token', async () => {
    jwtService.verify.mockReturnValue({ id: 'user-1' });
    const client = socket();

    await gateway.handleConnection(client as never);

    expect(client.join).toHaveBeenCalled();
    expect(client.disconnect).not.toHaveBeenCalled();
    expect(client.data.user).toEqual({ userId: 'user-1' });
  });
});

describe('describeSocketTokenRejection (MED-SEC-18)', () => {
  it('accepts a user access token', () => {
    expect(
      describeSocketTokenRejection({ id: 'user-1', org_id: 'org-1' }),
    ).toBeNull();
  });

  it('rejects a med_support token even if it carries an id', () => {
    expect(
      describeSocketTokenRejection({ typ: 'med_support', id: 'user-1' }),
    ).toMatch(/not an access token/);
  });

  it('rejects a token with no user id', () => {
    expect(describeSocketTokenRejection({ email: 'a@b.c' })).toMatch(/user id/);
  });
});
