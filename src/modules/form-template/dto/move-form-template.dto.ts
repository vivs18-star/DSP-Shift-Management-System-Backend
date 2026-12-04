import { IsUUID, IsArray } from 'class-validator';

export class MoveFormTemplateDto {
  @IsUUID('4')
  folderId: string;
}

export class BulkMoveFormTemplateDto {
  @IsArray()
  @IsUUID('4', { each: true })
  templateIds: string[];

  @IsUUID('4')
  folderId: string;
}
