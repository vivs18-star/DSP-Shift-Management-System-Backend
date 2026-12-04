import {
  createHash,
  createPrivateKey,
  createSign,
  KeyObject,
  randomUUID,
} from 'crypto';
import type { GraphCredentialConfig } from '@config/mail-provider.config';

export const GRAPH_SCOPE = 'https://graph.microsoft.com/.default';
const CLIENT_ASSERTION_TYPE =
  'urn:ietf:params:oauth:client-assertion-type:jwt-bearer';
/** Refresh this long before the token actually expires. */
const EXPIRY_SKEW_MS = 60_000;

export type FetchLike = (
  input: string,
  init?: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
  },
) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
  text(): Promise<string>;
}>;

/** Global fetch (Node 18+), resolved lazily at call time. */
export const defaultFetch: FetchLike = (input, init) => fetch(input, init);

export interface GraphTokenProviderOptions {
  tenantId: string;
  clientId: string;
  credential: GraphCredentialConfig;
  fetchImpl?: FetchLike;
  now?: () => number;
  authorityHost?: string;
}

type SigningMaterial = {
  key: KeyObject;
  thumbprint: string;
};

function base64Url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

function extractPemBlock(pem: string, labelPattern: RegExp): string | null {
  const re = new RegExp(
    `-----BEGIN (${labelPattern.source})-----[\\s\\S]+?-----END \\1-----`,
  );
  const match = pem.match(re);
  return match ? match[0] : null;
}

/**
 * Acquires app-only access tokens for Microsoft Graph using the OAuth 2.0
 * client-credentials flow (Microsoft Entra ID). Certificate auth signs a
 * client assertion JWT with the app's private key; a client secret is the
 * fallback. Tokens are cached until shortly before they expire.
 *
 * The token, private key and secret are never logged or put in errors.
 */
export class GraphTokenProvider {
  private cached: { token: string; expiresAt: number } | null = null;
  private inFlight: Promise<string> | null = null;
  private readonly fetchImpl: FetchLike;
  private readonly now: () => number;
  private readonly tokenEndpoint: string;
  private signingMaterial: SigningMaterial | null = null;

  constructor(private readonly options: GraphTokenProviderOptions) {
    this.fetchImpl = options.fetchImpl ?? defaultFetch;
    this.now = options.now ?? (() => Date.now());
    const host = (
      options.authorityHost ?? 'https://login.microsoftonline.com'
    ).replace(/\/+$/, '');
    this.tokenEndpoint = `${host}/${encodeURIComponent(options.tenantId)}/oauth2/v2.0/token`;

    if (options.credential.kind === 'certificate') {
      // Parse eagerly so a bad certificate fails at startup, not on first send.
      this.signingMaterial = this.loadCertificate(
        options.credential.certificatePem,
        options.credential.certificatePassword,
      );
    }
  }

  getToken(): Promise<string> {
    if (this.cached && this.cached.expiresAt - EXPIRY_SKEW_MS > this.now()) {
      return Promise.resolve(this.cached.token);
    }
    if (!this.inFlight) {
      this.inFlight = this.requestToken().finally(() => {
        this.inFlight = null;
      });
    }
    return this.inFlight;
  }

  private loadCertificate(pem: string, passphrase?: string): SigningMaterial {
    const certBlock = extractPemBlock(pem, /CERTIFICATE/);
    const keyBlock = extractPemBlock(pem, /(?:RSA |ENCRYPTED )?PRIVATE KEY/);
    if (!certBlock || !keyBlock) {
      throw new Error(
        'GRAPH_CLIENT_CERT_PEM must contain both the certificate and its private key',
      );
    }
    const certBody = certBlock
      .replace(/-----(BEGIN|END) CERTIFICATE-----/g, '')
      .replace(/\s+/g, '');
    const der = Buffer.from(certBody, 'base64');
    const thumbprint = base64Url(createHash('sha1').update(der).digest());
    const key = createPrivateKey(
      passphrase ? { key: keyBlock, passphrase } : { key: keyBlock },
    );
    return { key, thumbprint };
  }

  private buildClientAssertion(): string {
    const material = this.signingMaterial!;
    const nowSeconds = Math.floor(this.now() / 1000);
    const header = { alg: 'RS256', typ: 'JWT', x5t: material.thumbprint };
    const payload = {
      aud: this.tokenEndpoint,
      iss: this.options.clientId,
      sub: this.options.clientId,
      jti: randomUUID(),
      nbf: nowSeconds,
      iat: nowSeconds,
      exp: nowSeconds + 600,
    };
    const signingInput = `${base64Url(JSON.stringify(header))}.${base64Url(
      JSON.stringify(payload),
    )}`;
    const signature = createSign('RSA-SHA256')
      .update(signingInput)
      .sign(material.key);
    return `${signingInput}.${base64Url(signature)}`;
  }

  private async requestToken(): Promise<string> {
    const form = new URLSearchParams({
      client_id: this.options.clientId,
      scope: GRAPH_SCOPE,
      grant_type: 'client_credentials',
    });
    if (this.options.credential.kind === 'certificate') {
      form.set('client_assertion_type', CLIENT_ASSERTION_TYPE);
      form.set('client_assertion', this.buildClientAssertion());
    } else {
      form.set('client_secret', this.options.credential.clientSecret);
    }

    const response = await this.fetchImpl(this.tokenEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    });

    const body = (await response.json().catch(() => ({}))) as {
      access_token?: string;
      expires_in?: number | string;
      error?: string;
    };

    if (!response.ok || !body.access_token) {
      throw new Error(
        `Microsoft Entra token request failed (status ${response.status}${
          body.error ? `, error ${body.error}` : ''
        })`,
      );
    }

    const expiresInSeconds = Number(body.expires_in) || 3600;
    this.cached = {
      token: body.access_token,
      expiresAt: this.now() + expiresInSeconds * 1000,
    };
    return body.access_token;
  }
}
