import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FilesModule } from '@modules/files/files.module';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { User } from '@modules/user/entities/user.entity';
import { StorageModule } from '@shared/storage/storage.module';
import { TrainingContent } from './entities/training-content.entity';
import { TrainingHubController } from './training-hub.controller';
import { TrainingHubService } from './training-hub.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([TrainingContent, User, RolePermission]),
    FilesModule,
    StorageModule,
  ],
  controllers: [TrainingHubController],
  providers: [TrainingHubService],
  exports: [TrainingHubService],
})
export class TrainingHubModule {}
