import { NotificatinEvent } from '@modules/notification/types';
import {
  ClientChecklistJobNotifier,
  clientChecklistJobChannel,
  clientChecklistJobRecipients,
} from './client-checklist-job.notifier';
import { ClientChecklistJobStatus } from './entities/client-checklist-job.entity';

const CLIENT_ID = '11111111-1111-1111-1111-111111111111';
const JOB_ID = '33333333-3333-3333-3333-333333333333';

function makeJob(overrides: Record<string, unknown> = {}) {
  return {
    id: JOB_ID,
    clientId: CLIENT_ID,
    filename: 'Ada Client ISP.pdf',
    requestedBy: 'user-1',
    notifyUserIds: ['user-2', 'user-1'],
    status: ClientChecklistJobStatus.COMPLETED,
    result: { suggestions: [{}, {}], usage: {}, documentsUsed: [] },
    ...overrides,
  };
}

describe('ClientChecklistJobNotifier', () => {
  const notificationService = { saveAndEmitBulkNotifications: jest.fn() };
  const mailService = { sendClientChecklistReadyMail: jest.fn() };
  const userRepository = { find: jest.fn() };
  const notifier = new ClientChecklistJobNotifier(
    notificationService as never,
    mailService as never,
    userRepository as never,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.FRONTEND_BASE_URL = 'https://app.example.com';
    notificationService.saveAndEmitBulkNotifications.mockResolvedValue([]);
    mailService.sendClientChecklistReadyMail.mockResolvedValue(undefined);
    userRepository.find.mockResolvedValue([
      { id: 'user-1', firstName: 'Riley', lastName: 'Admin', email: 'r@x.io' },
      { id: 'user-2', firstName: null, lastName: null, email: 'b@x.io' },
    ]);
  });

  it('dedupes the requester and joined users', () => {
    expect(clientChecklistJobRecipients(makeJob() as never)).toEqual([
      'user-1',
      'user-2',
    ]);
  });

  it('sends a deep-linked in-app notification to every recipient', async () => {
    await notifier.notifyFinished(makeJob() as never);

    const payloads = notificationService.saveAndEmitBulkNotifications.mock
      .calls[0][0] as Array<Record<string, unknown>>;
    expect(payloads).toHaveLength(2);
    expect(payloads[0]).toEqual(
      expect.objectContaining({
        userId: 'user-1',
        event: NotificatinEvent.CLIENT_CHECKLIST_READY,
        channel: clientChecklistJobChannel(CLIENT_ID, JOB_ID),
      }),
    );
    expect(payloads[0].message).toContain('2 checklist suggestion(s)');
  });

  it('keeps client names and filenames out of the email', async () => {
    await notifier.notifyFinished(makeJob() as never);

    expect(mailService.sendClientChecklistReadyMail).toHaveBeenCalledTimes(2);
    for (const [args] of mailService.sendClientChecklistReadyMail.mock
      .calls as Array<[Record<string, string>]>) {
      expect(Object.keys(args).sort()).toEqual([
        'recipientName',
        'reviewUrl',
        'to',
      ]);
      expect(JSON.stringify(args)).not.toContain('Ada Client');
      expect(args.reviewUrl).toBe(
        `https://app.example.com/admin/client-management/${CLIENT_ID}/edit?checklistJob=${JOB_ID}`,
      );
    }
  });

  it('does not email on failure but still notifies in-app', async () => {
    await notifier.notifyFinished(
      makeJob({
        status: ClientChecklistJobStatus.FAILED,
        result: null,
      }) as never,
    );
    expect(mailService.sendClientChecklistReadyMail).not.toHaveBeenCalled();
    expect(
      notificationService.saveAndEmitBulkNotifications,
    ).toHaveBeenCalledWith([
      expect.objectContaining({ title: 'Checklist generation failed' }),
      expect.objectContaining({ title: 'Checklist generation failed' }),
    ]);
  });

  it('swallows delivery failures', async () => {
    notificationService.saveAndEmitBulkNotifications.mockRejectedValue(
      new Error('socket down'),
    );
    mailService.sendClientChecklistReadyMail.mockRejectedValue(
      new Error('smtp down'),
    );
    await expect(
      notifier.notifyFinished(makeJob() as never),
    ).resolves.toBeUndefined();
  });
});
