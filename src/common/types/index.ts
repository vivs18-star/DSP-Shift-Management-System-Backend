export type IDbOptions = {
  host: string;
  port: number;
  username: string;
  password: string;
  name: string;
};

export type IMailOptions = {
  host?: string;
  port?: number;
  user?: string;
  password?: string;
  from?: string;
};

export type IJwtOptions = {
  jwtSecret: string;
  jwtExpiresIn: string;
};

export type IConfigStoreOptions = {
  port: number;
  database: IDbOptions;
  jwt: IJwtOptions;
  jwtSecret: string;
  jwtExpiresIn: string;
  secretKey: string;
  frontendUrl: string;
  mail: IMailOptions;
  logs_dir: string;
};

export interface AuthTokenPayload {
  id?: string;
  email?: string;
  role?: string;
  role_id?: string;
  org_id?: string;
  is_seeded_superadmin?: boolean;
  login_key?: string;
  /**
   * Distinguishes short-lived access tokens from long-lived refresh tokens.
   * Refresh tokens are only accepted by `POST /auth/refresh-token`; tokens
   * minted before this claim existed have no value and are treated as access.
   */
  token_type?: 'access' | 'refresh';
  /** Unique id of a refresh token (MED-SEC-01: stored, single-use). */
  jti?: string;
  /** JWT expiry (seconds since epoch). Present on verified request users only. */
  exp?: number;
  /** JWT issued-at (seconds since epoch). Present on verified request users only. */
  iat?: number;
}

export interface CommonPaginationOptionType {
  optionsOnly?: string;
  page?: number;
  limit?: number;
  search?: string;
  sortColumn?: string;
  sortOrder?: string;
  searchableFields?: string[];
  all?: boolean | string;
  userType?: string;
  roleId?: string;
  /** Comma-separated role UUIDs — tags assigned to any of these roles. */
  roleIds?: string;
  status?: string;
  dspId?: string;
  /** When `'true'`, list endpoints omit the authenticated user from rows and total. */
  excludeSelf?: string;
  /** Admin client list: filter patients assigned to this DSP user id. */
  caregiverId?: string;
  /** When `'true'`, include completed manual time-entry (shift form) visits. */
  includeFormSubmissions?: string | boolean;
  /** DSP list: match legacy county CSV and stateCounties JSON. */
  county?: string;
  /** DSP list: MALE | FEMALE | OTHER (case-insensitive). */
  gender?: string;
  /** DSP list: minimum age from date_of_birth. */
  ageMin?: string | number;
  /** DSP list: maximum age from date_of_birth. */
  ageMax?: string | number;
  /** DSP list: care availability weekday (e.g. MONDAY). */
  availableWeekday?: string;
  /** DSP list: one or more care availability weekdays. */
  availableWeekdays?: string | string[];
}

export interface CommonPaginationResponse<T> {
  data: T[];
  total: number;
  page: number;
  limit: number;
  hasMore?: boolean;
}
