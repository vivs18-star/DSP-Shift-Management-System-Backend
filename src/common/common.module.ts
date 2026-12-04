import { Global, Module } from '@nestjs/common';
import { UserModule } from '@modules/user/user.module';
import { AuthSessionModule } from '@modules/auth/auth-session.module';
import { JwtStrategy } from './strategies/jwt.strategy';
import { AppLogger } from './logger/app.logger';
import { LOGGER_CONTEXT } from './constants';

@Global()
@Module({
  imports: [UserModule, AuthSessionModule],
  providers: [
    {
      provide: AppLogger,
      useFactory: () => new AppLogger(LOGGER_CONTEXT),
    },
    JwtStrategy,
  ],
  exports: [AppLogger, JwtStrategy],
})
export class CommonModule {}
