import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { CHECKLIST_CHANGE_REASON_MAX_LENGTH } from '../client-checklist-change.util';
import { CarePlanLabelItem } from './create-patient.dto';

/** "Why was this change made?" — required when the save changes the checklist. */
class ChecklistChangeReasonField {
  @ApiPropertyOptional({
    description:
      'Why the checklist was changed. Required (non-blank) when the save changes the checklist.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(CHECKLIST_CHANGE_REASON_MAX_LENGTH)
  changeReason?: string;
}

/**
 * Body for the client Checklist tab save (`PUT /patient/:id/checklist-items`).
 * Replaces the full Care Supports Checklist without touching any other client field.
 */
export class ReplacePatientChecklistDto extends ChecklistChangeReasonField {
  @ApiProperty({
    description:
      'Full list of checklist items for the client. An empty array clears the checklist.',
    type: [CarePlanLabelItem],
  })
  @IsArray()
  @Transform(({ value }: { value: unknown }) => {
    if (!Array.isArray(value)) return value;
    return (value as unknown[]).map((item: unknown) =>
      typeof item === 'string' ? { label: item } : item,
    );
  })
  @ValidateNested({ each: true })
  @Type(() => CarePlanLabelItem)
  carePlanLabels: CarePlanLabelItem[];

  @ApiPropertyOptional({
    description: 'Client-specific custom checklist options.',
    type: [String],
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  carePlanCustomOptions?: string[];
}

/** Body for adding one checklist item (`POST /patient/:id/checklist-items`). */
export class CreatePatientChecklistItemDto extends CarePlanLabelItem {
  @ApiPropertyOptional({
    description: 'Why the checklist was changed (required by the save).',
  })
  @IsOptional()
  @IsString()
  @MaxLength(CHECKLIST_CHANGE_REASON_MAX_LENGTH)
  changeReason?: string;
}

/** Body for editing one checklist item (`PUT /patient/:id/checklist-items/:itemId`). */
export class UpdatePatientChecklistItemDto extends PartialType(
  CarePlanLabelItem,
) {
  @ApiPropertyOptional({
    description: 'Why the checklist was changed (required when it changes).',
  })
  @IsOptional()
  @IsString()
  @MaxLength(CHECKLIST_CHANGE_REASON_MAX_LENGTH)
  changeReason?: string;
}
