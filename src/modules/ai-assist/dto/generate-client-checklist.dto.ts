import { IsUUID } from 'class-validator';

export class GenerateClientChecklistDto {
  @IsUUID()
  clientId: string;

  @IsUUID()
  fileId: string;
}

export class LatestClientChecklistJobQueryDto extends GenerateClientChecklistDto {}
