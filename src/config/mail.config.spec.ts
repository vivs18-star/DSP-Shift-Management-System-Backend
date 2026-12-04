import { mailConfig, resolveSmtpPort, smtpTlsSettings } from './mail.config';

type Transport = { port: number; secure: boolean; requireTLS: boolean };

const transportOf = (config: ReturnType<typeof mailConfig>): Transport =>
  config.transport as unknown as Transport;

describe('mailConfig SMTP TLS (LOW-BUG-04)', () => {
  const originalPort = process.env.SMTP_PORT;

  afterEach(() => {
    if (originalPort === undefined) delete process.env.SMTP_PORT;
    else process.env.SMTP_PORT = originalPort;
  });

  it('treats SMTP_PORT=465 from the environment as implicit TLS', () => {
    process.env.SMTP_PORT = '465';
    const transport = transportOf(mailConfig());
    expect(transport.port).toBe(465);
    expect(transport.secure).toBe(true);
    expect(transport.requireTLS).toBe(false);
  });

  it('requires STARTTLS on 587', () => {
    process.env.SMTP_PORT = '587';
    const transport = transportOf(mailConfig());
    expect(transport.port).toBe(587);
    expect(transport.secure).toBe(false);
    expect(transport.requireTLS).toBe(true);
  });

  it('prefers the injected port over the environment', () => {
    process.env.SMTP_PORT = '587';
    const transport = transportOf(mailConfig({ port: 465 }));
    expect(transport.port).toBe(465);
    expect(transport.secure).toBe(true);
  });

  it('defaults to 587 when no port is configured', () => {
    delete process.env.SMTP_PORT;
    expect(resolveSmtpPort()).toBe(587);
    expect(smtpTlsSettings(587)).toEqual({ secure: false, requireTLS: true });
  });
});
