import { IsOptional, IsUUID } from 'class-validator';

export class FolderContentsQueryDto {
  @IsOptional()
  @IsUUID('4')
  folderId?: string;
}
