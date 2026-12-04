/** The only product this API serves; applications are always bound to it. */
export const DEVELOPER_APPLICATION_PRODUCT = 'rivergrand' as const;

export enum DeveloperApplicationStatus {
  ACTIVE = 'ACTIVE',
  DISABLED = 'DISABLED',
}

export enum DeveloperCredentialStatus {
  ACTIVE = 'ACTIVE',
  REVOKED = 'REVOKED',
}

/** Production credentials are a follow-on (issue 09); only Sandbox exists today. */
export enum DeveloperCredentialEnvironment {
  SANDBOX = 'sandbox',
}

export enum DeveloperCredentialRevokedReason {
  /** Replaced by a newer credential via rotate. */
  ROTATED = 'ROTATED',
  /** Explicitly revoked by an org admin. */
  REVOKED = 'REVOKED',
}

/** Recognizable prefix of every Sandbox API key. */
export const SANDBOX_API_KEY_PREFIX = 'rg_sandbox_';

/** JWT `aud` claim of machine access tokens; user tokens never carry it. */
export const SANDBOX_TOKEN_AUDIENCE = 'sandbox';

/** JWT `typ` claim that marks a Sandbox machine access token. */
export const SANDBOX_MACHINE_TOKEN_TYP = 'sandbox_machine' as const;

/** Machine access tokens are short lived: 15 minutes. */
export const SANDBOX_MACHINE_TOKEN_TTL_SECONDS = 15 * 60;

/** Header carrying a raw Sandbox API key. */
export const SANDBOX_API_KEY_HEADER = 'x-api-key';

export interface SandboxMachineTokenPayload {
  typ: typeof SANDBOX_MACHINE_TOKEN_TYP;
  /** Credential id the token was exchanged from. */
  cid: string;
  /** Application id. */
  app: string;
  /** Trusted organization id (from the application record). */
  org: string;
  product: string;
  env: DeveloperCredentialEnvironment;
}

/** Identity attached to a request authenticated with a Sandbox credential. */
export interface SandboxPrincipal {
  applicationId: string;
  /** Trusted org id, taken from the stored application, never from the caller. */
  orgId: string;
  product: string;
  environment: DeveloperCredentialEnvironment;
  credentialId: string;
  authMethod: 'api_key' | 'machine_token';
}
