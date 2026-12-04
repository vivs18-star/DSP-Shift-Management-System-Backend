import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { User } from '@modules/user/entities/user.entity';
import { SpeechModule as SharedSpeechModule } from '@shared/speech/speech.module';
import { SpeechController } from './speech.controller';

@Module({
  imports: [
    SharedSpeechModule,
    TypeOrmModule.forFeature([User, RolePermission]),
  ],
  controllers: [SpeechController],
})
export class SpeechModule {}
