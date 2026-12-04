import { createVerify, generateKeyPairSync } from 'crypto';
import type { GraphProviderConfig } from '@config/mail-provider.config';
import { GraphMailTransport } from './graph-mail.transport';
import { GraphTokenProvider } from './graph-token.provider';
import { createMailTransport } from './mail-transport.factory';
import { SmtpMailTransport } from './smtp-mail.transport';

const graphConfig: GraphProviderConfig = {
  provider: 'graph',
  tenantId: 'tenant-1',
  clientId: 'client-1',
  credential: { kind: 'secret', clientSecret: 'shh' },
  senderAddress: 'noreply@503cm.com',
  senderName: 'Unity',
};

function response(status: number, body: unknown = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
    text: () => Promise.resolve(JSON.stringify(body)),
  };
}

describe('createMailTransport', () => {
  const logger = { error: jest.fn() };
  const mailer = { sendMail: jest.fn() };

  it('selects SMTP for the smtp provider', () => {
    const transport = createMailTransport(
      { provider: 'smtp', senderAddress: 'a@b.com', senderName: 'Unity' },
      mailer as never,
      logger,
    );
    expect(transport).toBeInstanceOf(SmtpMailTransport);
    expect(transport.name).toBe('smtp');
  });

  it('selects Graph for the graph provider', () => {
    const transport = createMailTransport(graphConfig, mailer as never, logger);
    expect(transport).toBeInstanceOf(GraphMailTransport);
    expect(transport.name).toBe('graph');
  });
});

describe('GraphMailTransport', () => {
  const logger = { error: jest.fn() };

  beforeEach(() => logger.error.mockReset());

  it('posts the Graph message payload from the configured mailbox', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(response(202));
    const tokenProvider = { getToken: jest.fn().mockResolvedValue('tok') };
    const transport = new GraphMailTransport(graphConfig, logger, {
      fetchImpl,
      tokenProvider,
    });

    await transport.send({
      to: 'riley@example.com, ops@example.com',
      cc: ['cc@example.com'],
      subject: 'Invite',
      html: '<p>Hi</p>',
      text: 'Hi',
      attachments: [
        { filename: 'a.txt', content: 'hello', contentType: 'text/plain' },
      ],
    });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe(
      'https://graph.microsoft.com/v1.0/users/noreply%40503cm.com/sendMail',
    );
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('Bearer tok');
    expect(JSON.parse(init.body)).toEqual({
      message: {
        subject: 'Invite',
        body: { contentType: 'HTML', content: '<p>Hi</p>' },
        from: {
          emailAddress: { name: 'Unity', address: 'noreply@503cm.com' },
        },
        replyTo: [{ emailAddress: { address: 'noreply@503cm.com' } }],
        toRecipients: [
          { emailAddress: { address: 'riley@example.com' } },
          { emailAddress: { address: 'ops@example.com' } },
        ],
        ccRecipients: [{ emailAddress: { address: 'cc@example.com' } }],
        attachments: [
          {
            '@odata.type': '#microsoft.graph.fileAttachment',
            name: 'a.txt',
            contentType: 'text/plain',
            contentBytes: Buffer.from('hello').toString('base64'),
          },
        ],
        internetMessageHeaders: [
          { name: 'X-Auto-Response-Suppress', value: 'OOF, AutoReply' },
        ],
      },
      saveToSentItems: false,
    });
  });

  it('logs status and code (never the token) and rethrows on failure', async () => {
    const fetchImpl = jest
      .fn()
      .mockResolvedValue(
        response(403, { error: { code: 'ErrorAccessDenied', message: 'x' } }),
      );
    const transport = new GraphMailTransport(graphConfig, logger, {
      fetchImpl,
      tokenProvider: { getToken: () => Promise.resolve('secret-token') },
    });

    await expect(
      transport.send({ to: 'a@b.com', subject: 's', html: 'h', text: 't' }),
    ).rejects.toThrow('status 403, code ErrorAccessDenied');
    expect(logger.error).toHaveBeenCalledWith(
      'Microsoft Graph sendMail failed',
      { status: 403, code: 'ErrorAccessDenied' },
    );
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain(
      'secret-token',
    );
  });
});

describe('GraphTokenProvider', () => {
  it('uses the client secret and caches the token until expiry', async () => {
    let now = 1_000_000;
    const fetchImpl = jest
      .fn()
      .mockResolvedValue(
        response(200, { access_token: 'tok-1', expires_in: 3600 }),
      );
    const provider = new GraphTokenProvider({
      tenantId: 'tenant-1',
      clientId: 'client-1',
      credential: { kind: 'secret', clientSecret: 'shh' },
      fetchImpl,
      now: () => now,
    });

    await expect(provider.getToken()).resolves.toBe('tok-1');
    await expect(provider.getToken()).resolves.toBe('tok-1');
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe(
      'https://login.microsoftonline.com/tenant-1/oauth2/v2.0/token',
    );
    const form = new URLSearchParams(init.body);
    expect(form.get('grant_type')).toBe('client_credentials');
    expect(form.get('scope')).toBe('https://graph.microsoft.com/.default');
    expect(form.get('client_secret')).toBe('shh');

    now += 3600 * 1000;
    await provider.getToken();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('signs a client assertion with the certificate private key', async () => {
    const { privateKey, publicKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
    });
    const keyPem = privateKey.export({ type: 'pkcs8', format: 'pem' });
    const certPem =
      '-----BEGIN CERTIFICATE-----\n' +
      Buffer.from('fake-der-bytes').toString('base64') +
      '\n-----END CERTIFICATE-----\n';
    const fetchImpl = jest
      .fn()
      .mockResolvedValue(response(200, { access_token: 'tok', expires_in: 60 }));
    const provider = new GraphTokenProvider({
      tenantId: 'tenant-1',
      clientId: 'client-1',
      credential: {
        kind: 'certificate',
        certificatePem: `${certPem}${String(keyPem)}`,
      },
      fetchImpl,
    });

    await provider.getToken();
    const form = new URLSearchParams(fetchImpl.mock.calls[0][1].body);
    expect(form.get('client_secret')).toBeNull();
    expect(form.get('client_assertion_type')).toBe(
      'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
    );
    const [header, payload, signature] = form
      .get('client_assertion')!
      .split('.');
    const decodedHeader = JSON.parse(
      Buffer.from(header, 'base64url').toString(),
    );
    expect(decodedHeader.alg).toBe('RS256');
    expect(typeof decodedHeader.x5t).toBe('string');
    const decodedPayload = JSON.parse(
      Buffer.from(payload, 'base64url').toString(),
    );
    expect(decodedPayload.iss).toBe('client-1');
    expect(decodedPayload.sub).toBe('client-1');
    expect(decodedPayload.aud).toBe(
      'https://login.microsoftonline.com/tenant-1/oauth2/v2.0/token',
    );
    const valid = createVerify('RSA-SHA256')
      .update(`${header}.${payload}`)
      .verify(publicKey, Buffer.from(signature, 'base64url'));
    expect(valid).toBe(true);
  });

  it('rejects a certificate PEM without a private key', () => {
    expect(
      () =>
        new GraphTokenProvider({
          tenantId: 't',
          clientId: 'c',
          credential: {
            kind: 'certificate',
            certificatePem:
              '-----BEGIN CERTIFICATE-----\nQUJD\n-----END CERTIFICATE-----',
          },
          fetchImpl: jest.fn(),
        }),
    ).toThrow(/private key/);
  });

  it('surfaces token errors without leaking the secret', async () => {
    const provider = new GraphTokenProvider({
      tenantId: 't',
      clientId: 'c',
      credential: { kind: 'secret', clientSecret: 'super-secret' },
      fetchImpl: jest
        .fn()
        .mockResolvedValue(response(401, { error: 'invalid_client' })),
    });
    const error = await provider.getToken().catch((e: Error) => e);
    expect(String(error)).toContain('status 401, error invalid_client');
    expect(String(error)).not.toContain('super-secret');
  });
});
