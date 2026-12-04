import { IsArray, IsOptional, IsString, IsUUID } from 'class-validator';

export class EditAcceptSuggestionDto {
  @IsString()
  editedText: string;
}

export class RejectSuggestionDto {
  @IsOptional()
  @IsString()
  reason?: string;
}

export class AssignSuggestionDto {
  @IsUUID()
  assigneeUserId: string;
}

export class BatchGenerateDto {
  @IsArray()
  @IsUUID('4', { each: true })
  visitIds: string[];
}

export class DismissIncidentDto {
  @IsString()
  reason: string;
}
