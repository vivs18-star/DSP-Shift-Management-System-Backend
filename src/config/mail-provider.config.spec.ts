import {
  decodePem,
  resolveMailProviderConfig,
} from '@config/mail-provider.config';

const PEM =
  '-----BEGIN CERTIFICATE-----\nQUJD\n-----END CERTIFICATE-----\n-----BEGIN PRIVATE KEY-----\nREVG\n-----END PRIVATE KEY-----';

describe('resolveMailProviderConfig', () => {
  it('defaults to smtp and uses SMTP_FROM as the sender', () => {
    const config = resolveMailProviderConfig({
      SMTP_FROM: 'Admin@503cm.com',
      SMTP_USER: 'someone@example.com',
    });
    expect(config).toEqual({
      provider: 'smtp',
      senderAddress: 'Admin@503cm.com',
      senderName: 'Unity',
    });
  });

  it('falls back to a non-personal noreply sender for smtp', () => {
    expect(resolveMailProviderConfig({}).senderAddress).toBe(
      'noreply@unitydsp.com',
    );
  });

  it('rejects unknown providers', () => {
    expect(() => resolveMailProviderConfig({ MAIL_PROVIDER: 'ses' })).toThrow(
      /Invalid MAIL_PROVIDER/,
    );
  });

  it('fails loudly when graph config is missing', () => {
    expect(() => resolveMailProviderConfig({ MAIL_PROVIDER: 'graph' })).toThrow(
      /GRAPH_TENANT_ID, GRAPH_CLIENT_ID, MAIL_SENDER_ADDRESS, GRAPH_CLIENT_CERT_PEM/,
    );
  });

  it('fails when graph has ids but neither cert nor secret', () => {
    expect(() =>
      resolveMailProviderConfig({
        MAIL_PROVIDER: 'graph',
        GRAPH_TENANT_ID: 't',
        GRAPH_CLIENT_ID: 'c',
        MAIL_SENDER_ADDRESS: 'noreply@503cm.com',
      }),
    ).toThrow(/GRAPH_CLIENT_CERT_PEM \(or GRAPH_CLIENT_SECRET\)/);
  });

  it('prefers certificate auth over a client secret', () => {
    const config = resolveMailProviderConfig({
      MAIL_PROVIDER: 'graph',
      GRAPH_TENANT_ID: 't',
      GRAPH_CLIENT_ID: 'c',
      MAIL_SENDER_ADDRESS: 'noreply@503cm.com',
      GRAPH_CLIENT_CERT_PEM: Buffer.from(PEM).toString('base64'),
      GRAPH_CLIENT_SECRET: 'secret',
    });
    expect(config.provider).toBe('graph');
    if (config.provider !== 'graph') return;
    expect(config.credential).toEqual({
      kind: 'certificate',
      certificatePem: PEM,
      certificatePassword: undefined,
    });
    expect(config.senderAddress).toBe('noreply@503cm.com');
  });

  it('uses the client secret when no certificate is configured', () => {
    const config = resolveMailProviderConfig({
      MAIL_PROVIDER: 'GRAPH',
      GRAPH_TENANT_ID: 't',
      GRAPH_CLIENT_ID: 'c',
      MAIL_SENDER_ADDRESS: 'noreply@503cm.com',
      GRAPH_CLIENT_SECRET: 'secret',
    });
    if (config.provider !== 'graph') throw new Error('expected graph');
    expect(config.credential).toEqual({
      kind: 'secret',
      clientSecret: 'secret',
    });
  });
});

describe('decodePem', () => {
  it('accepts raw PEM with escaped newlines', () => {
    expect(decodePem(PEM.replace(/\n/g, '\\n'))).toBe(PEM);
  });

  it('rejects garbage', () => {
    expect(() => decodePem('not-a-pem')).toThrow(/GRAPH_CLIENT_CERT_PEM/);
  });
});
