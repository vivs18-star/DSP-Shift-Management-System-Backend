import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from '@modules/user/entities/user.entity';
import { AuthRevokedSession } from './entities/auth-revoked-session.entity';
import { AuthRefreshToken } from './entities/auth-refresh-token.entity';
import { AuthSessionService } from './auth-session.service';
import { AuthRefreshTokenService } from './auth-refresh-token.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([AuthRevokedSession, AuthRefreshToken, User]),
  ],
  providers: [AuthSessionService, AuthRefreshTokenService],
  exports: [AuthSessionService, AuthRefreshTokenService],
})
export class AuthSessionModule {}
