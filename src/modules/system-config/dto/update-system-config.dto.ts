import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { MAX_SHOW_WHEN_CHECKED_LINKS } from '../care-plan-option-linkage.util';

export class UpdateSystemConfigDto {
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  label?: string;

  @ApiPropertyOptional({
    description:
      'Category-specific metadata. For CARE_PLAN_OPTION, `parentIds: string[]` lists every parent item (each must be flagged isParent, share the category, and not form a cycle); the legacy `parentId` is still accepted and mapped to `[parentId]`. Omit both to keep the current parents.',
    example: {
      categoryKey: 'SUPPORT_NEEDS_ADL_IADL',
      parentIds: ['<behaviors-id>', '<dressing-id>'],
    },
  })
  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown>;

  @ApiPropertyOptional({
    type: [String],
    description:
      'CARE_PLAN_OPTION only: ids of other care supports items revealed when this item is checked. Fully replaces the existing links; send [] to clear.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_SHOW_WHEN_CHECKED_LINKS)
  @IsUUID('all', { each: true })
  showWhenCheckedItemIds?: string[];
}
