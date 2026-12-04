import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FormFolder } from './entities/form-folder.entity';
import { FormTemplate } from '@modules/form-template/entities/form-template.entity';
import { Role } from '@modules/roles/entities/role.entity';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { User } from '@modules/user/entities/user.entity';
import { FormFolderService } from './form-folder.service';
import { FormFolderController } from './form-folder.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      FormFolder,
      FormTemplate,
      Role,
      User,
      RolePermission,
    ]),
  ],
  controllers: [FormFolderController],
  providers: [FormFolderService],
  exports: [FormFolderService],
})
export class FormFolderModule {}
