// src/auth/jwt-token.service.ts
import { AuthTokenPayload } from '@common/types';
import { Injectable } from '@nestjs/common';
import { JwtService, JwtSignOptions } from '@nestjs/jwt';
import { randomUUID } from 'crypto';

export type ExpiresIn = JwtSignOptions['expiresIn'];

export const ACCESS_TOKEN_TYPE = 'access' as const;
export const REFRESH_TOKEN_TYPE = 'refresh' as const;

@Injectable()
export class JwtTokenService {
  constructor(private readonly jwtService: JwtService) {}

  createJWTToken(
    payload: AuthTokenPayload,
    expiresIn: ExpiresIn = '24h',
  ): string {
    const options: JwtSignOptions = { expiresIn };
    return this.jwtService.sign(
      { ...payload, token_type: ACCESS_TOKEN_TYPE },
      options,
    );
  }

  createJWTRefreshToken(
    payload: AuthTokenPayload,
    expiresIn: ExpiresIn = '7d',
  ): string {
    const options: JwtSignOptions = { expiresIn };
    // A unique `jti` keeps two refresh tokens minted for the same session in
    // the same second distinct, so each one hashes to its own stored row.
    return this.jwtService.sign(
      { ...payload, token_type: REFRESH_TOKEN_TYPE, jti: randomUUID() },
      options,
    );
  }

  verifyJWTToken(token: string): AuthTokenPayload {
    return this.jwtService.verify<AuthTokenPayload>(token);
  }
  decodeJWTToken(token: string): AuthTokenPayload | null {
    return this.jwtService.decode(token);
  }
}
