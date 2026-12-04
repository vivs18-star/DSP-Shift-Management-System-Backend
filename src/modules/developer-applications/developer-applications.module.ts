import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { IJwtOptions } from '@common/types';
import { jwtConfig } from '@config/jwt.config';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { User } from '@modules/user/entities/user.entity';
import { DeveloperApplication } from './entities/developer-application.entity';
import { DeveloperApplicationCredential } from './entities/developer-application-credential.entity';
import { DeveloperApplicationsController } from './developer-applications.controller';
import { DeveloperApplicationsService } from './developer-applications.service';
import { SandboxController } from './sandbox.controller';
import { SandboxCredentialGuard } from './sandbox-credential.guard';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      DeveloperApplication,
      DeveloperApplicationCredential,
      User,
      RolePermission,
    ]),
    JwtModule.registerAsync({
      imports: [ConfigModule],
      useFactory: (configService: ConfigService) => {
        const opts = configService.get<IJwtOptions>('jwt');
        return jwtConfig(opts);
      },
      inject: [ConfigService],
    }),
  ],
  controllers: [DeveloperApplicationsController, SandboxController],
  providers: [DeveloperApplicationsService, SandboxCredentialGuard],
  exports: [DeveloperApplicationsService, SandboxCredentialGuard],
})
export class DeveloperApplicationsModule {}
