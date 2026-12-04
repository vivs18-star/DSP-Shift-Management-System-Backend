import { BadRequestException } from '@nestjs/common';
import { DspApplicationInviteEmailService } from './dsp-application-invite-email.service';

describe('DspApplicationInviteEmailService.sendSingleInvite (FE-17)', () => {
  const originalFrontend = process.env.FRONTEND_BASE_URL;
  let orgRepository: { findOneBy: jest.Mock; save: jest.Mock };
  let mailService: { sendDspApplicationInviteMail: jest.Mock };
  let service: DspApplicationInviteEmailService;

  beforeEach(() => {
    process.env.FRONTEND_BASE_URL = 'https://app.example.com';
    orgRepository = {
      findOneBy: jest.fn().mockResolvedValue({
        id: 'org-1',
        dspApplicationToken: 'tok123',
        dspApplicationEnabled: true,
        dspApplicationInviteEmailSubject: null,
        dspApplicationInviteEmailBody: null,
      }),
      save: jest.fn(),
    };
    mailService = { sendDspApplicationInviteMail: jest.fn() };
    service = new DspApplicationInviteEmailService(
      orgRepository as never,
      mailService as never,
    );
  });

  afterEach(() => {
    if (originalFrontend === undefined) delete process.env.FRONTEND_BASE_URL;
    else process.env.FRONTEND_BASE_URL = originalFrontend;
  });

  it('builds the link from FRONTEND_BASE_URL, not from the client', async () => {
    await service.sendSingleInvite('org-1', 'dsp@example.com');

    const sent = mailService.sendDspApplicationInviteMail.mock.calls[0][0] as {
      to: string;
      applicationUrl: string;
      text: string;
    };
    expect(sent.to).toBe('dsp@example.com');
    expect(sent.applicationUrl).toBe('https://app.example.com/apply/tok123');
    expect(sent.text).not.toContain('evil.example');
  });

  it('ignores an origin that is not in the allowlist', async () => {
    await service.sendSingleInvite(
      'org-1',
      'dsp@example.com',
      'https://evil.example',
    );
    const sent = mailService.sendDspApplicationInviteMail.mock.calls[0][0] as {
      applicationUrl: string;
    };
    expect(sent.applicationUrl).toBe('https://app.example.com/apply/tok123');
  });

  it('refuses when the application link is disabled', async () => {
    orgRepository.findOneBy.mockResolvedValue({
      id: 'org-1',
      dspApplicationToken: 'tok123',
      dspApplicationEnabled: false,
    });
    await expect(
      service.sendSingleInvite('org-1', 'dsp@example.com'),
    ).rejects.toThrow(BadRequestException);
    expect(mailService.sendDspApplicationInviteMail).not.toHaveBeenCalled();
  });
});
