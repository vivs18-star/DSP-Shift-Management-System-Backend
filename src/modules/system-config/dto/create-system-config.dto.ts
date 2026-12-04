import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { SystemConfigCategory } from '../entities/system-config.entity';
import { MAX_SHOW_WHEN_CHECKED_LINKS } from '../care-plan-option-linkage.util';

export class CreateSystemConfigDto {
  @IsEnum(SystemConfigCategory)
  @IsNotEmpty()
  category: SystemConfigCategory;

  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  label: string;

  @ApiPropertyOptional({
    description:
      'Category-specific metadata. For CARE_PLAN_OPTION, `parentIds: string[]` lists every parent item; the legacy `parentId` is still accepted and mapped to `[parentId]`.',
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
      'CARE_PLAN_OPTION only: ids of other care supports items revealed when this item is checked ("If checked, show"). Stored as metadata.showWhenCheckedItemIds.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_SHOW_WHEN_CHECKED_LINKS)
  @IsUUID('all', { each: true })
  showWhenCheckedItemIds?: string[];
}
