import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Role } from '@modules/roles/entities/role.entity';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { User } from '@modules/user/entities/user.entity';
import { ClientFileTypesController } from './client-file-types.controller';
import { ClientFileTypesService } from './client-file-types.service';
import { ClientFileType } from './entities/client-file-type.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([ClientFileType, User, RolePermission, Role]),
  ],
  controllers: [ClientFileTypesController],
  providers: [ClientFileTypesService],
  exports: [ClientFileTypesService],
})
export class ClientFileTypesModule {}
