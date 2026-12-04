import { IsArray, IsOptional, IsUUID } from 'class-validator';

export class ReplaceTagAssignmentsDto {
  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  tagIds?: string[];
}
