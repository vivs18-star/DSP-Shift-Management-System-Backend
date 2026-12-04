import { Type } from 'class-transformer';
import {
  IsArray,
  IsEnum,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { StepType, TargetObject, TriggerType } from '@modules/workflow/types';

export class CreateWorkflowStepDto {
  @IsString()
  label: string;

  @IsEnum(StepType)
  type: StepType;

  @IsInt()
  positionX: number;

  @IsInt()
  positionY: number;

  @IsOptional()
  @IsObject()
  properties?: Record<string, unknown>;

  @IsInt()
  sortOrder: number;
}

export class CreateWorkflowConnectionDto {
  @IsInt()
  fromStepIndex: number;

  @IsInt()
  toStepIndex: number;

  @IsOptional()
  @IsString()
  label?: string;
}

export class CreateWorkflowDto {
  @IsString()
  @MaxLength(100)
  name: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsEnum(TargetObject)
  targetObject: TargetObject;

  @IsEnum(TriggerType)
  triggerType: TriggerType;

  @IsOptional()
  @IsString()
  cronExpression?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateWorkflowStepDto)
  steps?: CreateWorkflowStepDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateWorkflowConnectionDto)
  connections?: CreateWorkflowConnectionDto[];
}
