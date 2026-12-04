import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { NotificationModule } from '@modules/notification/notification.module';
import { OrgUser } from '@modules/org-user/entities/org-user.entity';
import { RolePermission } from '@modules/roles/entities/role-permission.entity';
import { User } from '@modules/user/entities/user.entity';
import { HumanReviewItem } from './entities/human-review-item.entity';
import { HumanReviewController } from './human-review.controller';
import { HumanReviewService } from './human-review.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([HumanReviewItem, User, OrgUser, RolePermission]),
    NotificationModule,
  ],
  controllers: [HumanReviewController],
  providers: [HumanReviewService],
  exports: [HumanReviewService],
})
export class HumanReviewModule {}
