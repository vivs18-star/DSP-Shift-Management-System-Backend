import { INVITE_TOKEN_EXPIRY_HOURS } from '@common/constants';
import { MailService } from './mail.service';
import { SmtpMailTransport } from './transports/smtp-mail.transport';

describe('MailService', () => {
  const mailerService = { sendMail: jest.fn() };
  const logger = { log: jest.fn(), error: jest.fn() };
  const transport = new SmtpMailTransport(mailerService as never, {
    provider: 'smtp',
    senderAddress: 'noreply@503cm.com',
    senderName: 'Unity',
  });
  const service = new MailService(transport, logger as never);

  beforeEach(() => {
    mailerService.sendMail.mockReset();
    mailerService.sendMail.mockResolvedValue(undefined);
  });

  it('always sends from the configured sender address', async () => {
    await service.sendRawMail({
      to: 'ops@example.com',
      subject: 'Hi',
      html: '<p>Hi</p>',
    });

    expect(mailerService.sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        from: { name: 'Unity', address: 'noreply@503cm.com' },
        replyTo: 'noreply@503cm.com',
        envelope: { from: 'noreply@503cm.com', to: ['ops@example.com'] },
      }),
    );
  });

  it('sends invite mail as MIME multipart with Unity copy and 96-hour expiry', async () => {
    await service.sendInviteMail(
      'riley@example.com',
      'Riley Junkin',
      'SuperAdmin',
      '123456',
      'https://app.example.com/set-password/token',
    );

    expect(mailerService.sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'riley@example.com',
        subject: "You've been invited to join Unity",
        html: expect.stringContaining('Welcome to Unity, Riley Junkin!'),
        text: expect.stringContaining('Welcome to Unity, Riley Junkin!'),
        from: expect.objectContaining({
          name: 'Unity',
        }),
        replyTo: expect.any(String),
        headers: expect.objectContaining({
          'MIME-Version': '1.0',
        }),
      }),
    );
    expect(mailerService.sendMail.mock.calls[0][0]).not.toHaveProperty(
      'template',
    );
    expect(mailerService.sendMail.mock.calls[0][0].text).toContain(
      `${INVITE_TOKEN_EXPIRY_HOURS} hours`,
    );
    expect(mailerService.sendMail.mock.calls[0][0].text).toContain(
      'https://app.example.com/set-password/token',
    );
  });

  it('adds a plain-text fallback when Email Alert sends HTML only', async () => {
    await service.sendRawMail({
      to: 'ops@example.com',
      subject: 'Low hours',
      html: '<p>Hello <strong>Riley</strong></p><a href="https://app.example.com">Open</a>',
    });

    expect(mailerService.sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'ops@example.com',
        subject: 'Low hours',
        html: expect.stringContaining('Riley'),
        text: 'Hello Riley\n\nOpen (https://app.example.com)',
        from: expect.objectContaining({
          name: 'Unity',
        }),
        replyTo: expect.any(String),
        headers: expect.objectContaining({
          'MIME-Version': '1.0',
        }),
      }),
    );
  });

  it('keeps an explicit plain-text part when the caller already provided one', async () => {
    await service.sendRawMail({
      to: 'ops@example.com',
      subject: 'Alert',
      html: '<p>HTML body</p>',
      text: 'Plain body',
    });

    expect(mailerService.sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        html: '<p>HTML body</p>',
        text: 'Plain body',
      }),
    );
  });

  it('sends the DSP match offer with the issue wording and Yes/No links', async () => {
    await service.sendDspMatchOfferMail({
      to: 'dsp@example.com',
      firstName: 'Pat',
      matchCount: 3,
      offerUrl: 'https://app.example.com/dsp-match-offer/tok123',
    });

    const sent = mailerService.sendMail.mock.calls[0][0];
    const message =
      'You had 3 potential matches yesterday. Would you like to take on new clients?';
    expect(sent.subject).toBe('Would you like to take on new clients?');
    expect(sent.html).toContain(message);
    expect(sent.text).toContain(message);
    expect(sent.html).toContain(
      'href="https://app.example.com/dsp-match-offer/tok123?choice=yes"',
    );
    expect(sent.html).toContain(
      'href="https://app.example.com/dsp-match-offer/tok123?choice=no"',
    );
    expect(sent.html).toMatch(/>Yes<\/a>/);
    expect(sent.html).toMatch(/>No<\/a>/);
    expect(sent.text).toContain(
      'Yes: https://app.example.com/dsp-match-offer/tok123?choice=yes',
    );
    expect(sent.text).toContain(
      'No: https://app.example.com/dsp-match-offer/tok123?choice=no',
    );
  });

  it('uses singular wording for a single potential match', async () => {
    await service.sendDspMatchOfferMail({
      to: 'dsp@example.com',
      firstName: 'Pat',
      matchCount: 1,
      offerUrl: 'https://app.example.com/dsp-match-offer/tok123',
    });

    expect(mailerService.sendMail.mock.calls[0][0].text).toContain(
      'You had 1 potential match yesterday.',
    );
  });

  it('strips tags when a caller duplicates HTML into the text part', async () => {
    const html = '<p>Hello <strong>Riley</strong></p>';
    await service.sendRawMail({
      to: 'ops@example.com',
      subject: 'Workflow',
      html,
      text: html,
    });

    expect(mailerService.sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        html,
        text: 'Hello Riley',
      }),
    );
  });
});
