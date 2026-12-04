/**
 * Outbound mail provider selection (issue #922).
 *
 * MAIL_PROVIDER=smtp  (default) — existing nodemailer/SMTP transport.
 * MAIL_PROVIDER=graph            — Microsoft Graph `Mail.Send` via an Entra app
 *                                  registration (application permissions,
 *                                  restricted with Exchange Online Application
 *                                  RBAC to the single MAIL_SENDER_ADDRESS mailbox).
 *
 * Sensitive values (GRAPH_CLIENT_CERT_PEM, GRAPH_CLIENT_CERT_PASSWORD,
 * GRAPH_CLIENT_SECRET, SMTP_PASSWORD) come from AWS Secrets Manager in AWS.
 */

export type MailProvider = 'smtp' | 'graph';

export const DEFAULT_MAIL_SENDER_NAME = 'Unity';
export const DEFAULT_MAIL_SENDER_ADDRESS = 'noreply@unitydsp.com';

export type GraphCredentialConfig =
  | {
      kind: 'certificate';
      /** PEM text containing the certificate and its private key. */
      certificatePem: string;
      certificatePassword?: string;
    }
  | {
      kind: 'secret';
      clientSecret: string;
    };

export type SmtpProviderConfig = {
  provider: 'smtp';
  senderAddress: string;
  senderName: string;
};

export type GraphProviderConfig = {
  provider: 'graph';
  tenantId: string;
  clientId: string;
  credential: GraphCredentialConfig;
  senderAddress: string;
  senderName: string;
};

export type MailProviderConfig = SmtpProviderConfig | GraphProviderConfig;

type Env = Record<string, string | undefined>;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function read(env: Env, key: string): string | undefined {
  const value = env[key]?.trim();
  return value ? value : undefined;
}

/**
 * Accepts the PEM either raw (with real or `\n`-escaped newlines, as often
 * happens when stored in a JSON secret) or base64-encoded.
 */
export function decodePem(value: string): string {
  const trimmed = value.trim();
  if (trimmed.includes('-----BEGIN')) {
    return trimmed.replace(/\\n/g, '\n');
  }
  const decoded = Buffer.from(trimmed, 'base64').toString('utf-8');
  if (!decoded.includes('-----BEGIN')) {
    throw new Error(
      'GRAPH_CLIENT_CERT_PEM is neither a PEM document nor base64-encoded PEM',
    );
  }
  return decoded.trim();
}

/**
 * Resolves and validates the mail provider configuration. Throws (so the app
 * fails at startup) when `graph` is selected but required values are missing.
 */
export function resolveMailProviderConfig(
  env: Env = process.env,
): MailProviderConfig {
  const rawProvider = (read(env, 'MAIL_PROVIDER') ?? 'smtp').toLowerCase();
  const senderName = read(env, 'MAIL_SENDER_NAME') ?? DEFAULT_MAIL_SENDER_NAME;

  if (rawProvider === 'smtp') {
    return {
      provider: 'smtp',
      senderName,
      senderAddress:
        read(env, 'SMTP_FROM') ??
        read(env, 'MAIL_SENDER_ADDRESS') ??
        read(env, 'SMTP_USER') ??
        DEFAULT_MAIL_SENDER_ADDRESS,
    };
  }

  if (rawProvider !== 'graph') {
    throw new Error(
      `Invalid MAIL_PROVIDER "${rawProvider}". Expected "smtp" or "graph".`,
    );
  }

  const tenantId = read(env, 'GRAPH_TENANT_ID');
  const clientId = read(env, 'GRAPH_CLIENT_ID');
  const senderAddress = read(env, 'MAIL_SENDER_ADDRESS');
  const certificatePem = read(env, 'GRAPH_CLIENT_CERT_PEM');
  const certificatePassword = read(env, 'GRAPH_CLIENT_CERT_PASSWORD');
  const clientSecret = read(env, 'GRAPH_CLIENT_SECRET');

  const missing: string[] = [];
  if (!tenantId) missing.push('GRAPH_TENANT_ID');
  if (!clientId) missing.push('GRAPH_CLIENT_ID');
  if (!senderAddress) missing.push('MAIL_SENDER_ADDRESS');
  if (!certificatePem && !clientSecret) {
    missing.push('GRAPH_CLIENT_CERT_PEM (or GRAPH_CLIENT_SECRET)');
  }
  if (missing.length) {
    throw new Error(
      `MAIL_PROVIDER=graph is missing required configuration: ${missing.join(', ')}`,
    );
  }

  if (!EMAIL_PATTERN.test(senderAddress!)) {
    throw new Error('MAIL_SENDER_ADDRESS must be a valid email address');
  }

  const credential: GraphCredentialConfig = certificatePem
    ? {
        kind: 'certificate',
        certificatePem: decodePem(certificatePem),
        certificatePassword,
      }
    : { kind: 'secret', clientSecret: clientSecret! };

  return {
    provider: 'graph',
    tenantId: tenantId!,
    clientId: clientId!,
    credential,
    senderAddress: senderAddress!,
    senderName,
  };
}
